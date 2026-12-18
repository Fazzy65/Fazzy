import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import type { Database } from '../db.js';
import { hashIp, hashToken, newId, newToken } from '../lib/security.js';

export const SESSION_COOKIE = 'moneva_session';

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  secure: config.isProduction,
};

export function sessionCookieOptions(maxAgeSeconds: number) {
  return { ...COOKIE_OPTIONS, maxAge: maxAgeSeconds };
}

export async function createSession(
  db: Database,
  input: { userId: string; activeOrgId: string | null; request: FastifyRequest },
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const ttlMs = config.sessionTtlDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, active_org_id, user_agent, ip_hash, expires_at, last_seen_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      input.userId,
      hashToken(token),
      input.activeOrgId,
      (input.request.headers['user-agent'] ?? '').slice(0, 250) || null,
      hashIp(input.request.ip, config.sessionSecret || 'dev'),
      expiresAt.toISOString(),
      now,
      now,
    ],
  );

  return { token, expiresAt };
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date): void {
  const maxAge = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(maxAge));
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { ...COOKIE_OPTIONS });
}

export async function revokeSession(db: Database, sessionId: string): Promise<void> {
  await db.run('UPDATE sessions SET revoked_at = ? WHERE id = ?', [new Date().toISOString(), sessionId]);
}

export async function revokeAllSessions(db: Database, userId: string): Promise<void> {
  await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
    new Date().toISOString(),
    userId,
  ]);
}

export async function setActiveOrg(db: Database, sessionId: string, orgId: string): Promise<void> {
  await db.run('UPDATE sessions SET active_org_id = ? WHERE id = ?', [orgId, sessionId]);
}
