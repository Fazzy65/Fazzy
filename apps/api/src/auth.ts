import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import type { Database } from './db.js';
import { ApiError } from './http.js';

const scrypt = promisify(_scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;
const PASSWORD_SALT = 'fazzy-clips-owner-salt-v1';

let expectedHashPromise: Promise<Buffer> | null = null;
function expectedHash(): Promise<Buffer> {
  if (!config.ownerPassword) {
    return Promise.reject(new ApiError(503, 'owner_setup_required', 'Owner login is not configured yet.'));
  }
  if (!expectedHashPromise) {
    expectedHashPromise = scrypt(config.ownerPassword, PASSWORD_SALT, 32);
  }
  return expectedHashPromise;
}

export async function verifyOwnerPassword(candidate: string): Promise<boolean> {
  const expected = await expectedHash();
  const actual = await scrypt(candidate, PASSWORD_SALT, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Email is optional for the single owner; if supplied it must match. */
export function emailMatches(candidate: string | undefined | null): boolean {
  if (!candidate || candidate.trim().length === 0) return true;
  const a = createHash('sha256').update(candidate.trim().toLowerCase()).digest();
  const b = createHash('sha256').update(config.ownerEmail).digest();
  return timingSafeEqual(a, b);
}

/* ── Login rate limiting (in-memory, per client IP) ─────────────────────── */
const attempts = new Map<string, { count: number; firstAt: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export function checkLoginRate(ip: string): void {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (rec && now - rec.firstAt > WINDOW_MS) {
    attempts.delete(ip);
    return;
  }
  if (rec && rec.count >= MAX_ATTEMPTS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((WINDOW_MS - (now - rec.firstAt)) / 1000));
    throw new ApiError(429, 'too_many_attempts', 'Too many sign-in attempts. Please wait and try again.', {
      retryAfterSeconds,
    });
  }
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec) attempts.set(ip, { count: 1, firstAt: now });
  else rec.count += 1;
}

export function clearLoginFailures(ip: string): void {
  attempts.delete(ip);
}

/* ── Sessions ────────────────────────────────────────────────────────────── */
function cookieSecure(request: FastifyRequest): boolean {
  const proto = String(request.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  if (proto === 'https' || request.protocol === 'https') return true;
  const host = String(request.headers.host || '').split(':')[0] || '';
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  return config.isProduction && !local;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(
  db: Database,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + config.sessionTtlDays * 86_400_000);
  await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now.toISOString()]);
  await db.run('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)', [
    hashToken(token),
    now.toISOString(),
    expires.toISOString(),
  ]);
  reply.setCookie(config.cookieName, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(request),
    maxAge: config.sessionTtlDays * 86_400,
  });
}

export interface OwnerSession {
  email: string;
}

export async function getSession(db: Database, request: FastifyRequest): Promise<OwnerSession | null> {
  const raw = request.cookies?.[config.cookieName];
  if (!raw || raw.length < 16) return null;
  const hash = hashToken(raw);
  const row = await db.get<{ expires_at: string }>('SELECT expires_at FROM sessions WHERE token_hash = ?', [
    hash,
  ]);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [hash]);
    return null;
  }
  return { email: config.ownerEmail };
}

export async function destroySession(
  db: Database,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const raw = request.cookies?.[config.cookieName];
  if (raw) await db.run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(raw)]);
  reply.clearCookie(config.cookieName, { path: '/' });
}

export interface AuthedRequest extends FastifyRequest {
  owner?: OwnerSession;
}

export function requireAuth(db: Database) {
  return async (request: AuthedRequest): Promise<void> => {
    const session = await getSession(db, request);
    if (!session) throw new ApiError(401, 'unauthorized', 'Please sign in to continue.');
    request.owner = session;
  };
}
