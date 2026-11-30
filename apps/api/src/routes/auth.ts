import type { FastifyInstance } from 'fastify';
import type { SessionEnvelope } from '@moneva/shared';
import { signInSchema, signUpSchema, supabaseExchangeSchema } from '@moneva/shared';
import { config } from '../config.js';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { RateLimiter, hashIp, hashPassword, newId, verifyPassword } from '../lib/security.js';
import { clientIp, parseBody, requireAuth, resolveAuth } from '../http.js';
import { buildSessionPayload, createOrgForOwner, ensureProfile, listUserOrgs } from '../services/accounts.js';
import { writeAudit } from '../services/entitlements.js';
import {
  clearSessionCookie,
  createSession,
  revokeAllSessions,
  revokeSession,
  setSessionCookie,
} from '../services/sessions.js';
import { verifySupabaseToken } from '../auth/supabase.js';

const authLimiter = new RateLimiter(10, 60_000);

type UserAuthRow = {
  id: string;
  email: string;
  password_hash: string | null;
  auth_provider: string;
  status: string;
};

function envelope(authenticated: boolean, session: SessionEnvelope['session']): SessionEnvelope {
  return { authenticated, authMode: config.authMode, session };
}

function enforceLimit(key: string): void {
  const result = authLimiter.hit(key);
  if (!result.allowed) {
    throw ApiError.tooManyRequests('Too many attempts. Please wait a moment and try again.', result.retryAfterSeconds);
  }
}

export async function registerAuthRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.post('/auth/signup', async (request, reply) => {
    enforceLimit(`signup:${clientIp(request)}`);
    const body = parseBody(signUpSchema, request.body);

    if (config.authMode === 'supabase') {
      throw ApiError.badRequest('Email sign-up is handled by Supabase. Use the Supabase sign-in flow.');
    }

    const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [body.email]);
    if (existing) throw ApiError.conflict('An account with that email already exists. Try signing in.');

    const userId = newId();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(body.password);

    await db.run(
      `INSERT INTO users (id, email, password_hash, auth_provider, name, platform_role, status, created_at, updated_at)
       VALUES (?, ?, ?, 'local', ?, 'user', 'active', ?, ?)`,
      [userId, body.email, passwordHash, body.name, now, now],
    );
    await ensureProfile(db, userId);

    const workspaceName = body.workspaceName?.trim() || `${body.name.split(' ')[0]}'s workspace`;
    const org = await createOrgForOwner(db, { name: workspaceName, currency: 'GBP', ownerId: userId });

    const { token, expiresAt } = await createSession(db, {
      userId,
      activeOrgId: org.id,
      request,
    });
    setSessionCookie(reply, token, expiresAt);

    await writeAudit(db, {
      orgId: org.id,
      actorId: userId,
      action: 'auth.signup',
      entityType: 'user',
      entityId: userId,
      ipHash: hashIp(clientIp(request), config.sessionSecret || 'dev'),
    });

    const session = await buildSessionPayload(db, userId, org.id);
    reply.code(201);
    return envelope(true, session);
  });

  app.post('/auth/signin', async (request, reply) => {
    const body = parseBody(signInSchema, request.body);
    enforceLimit(`signin:${clientIp(request)}:${body.email}`);

    const user = await db.get<UserAuthRow>(
      `SELECT id, email, password_hash, auth_provider, status FROM users
        WHERE email = ? AND deleted_at IS NULL`,
      [body.email],
    );

    const valid = user ? await verifyPassword(body.password, user.password_hash) : false;
    if (!user || !valid || user.status !== 'active') {
      throw ApiError.unauthorized('That email and password combination does not match an account.');
    }

    authLimiter.reset(`signin:${clientIp(request)}:${body.email}`);

    const orgs = await listUserOrgs(db, user.id);
    const activeOrgId = orgs[0]?.id ?? null;
    const { token, expiresAt } = await createSession(db, { userId: user.id, activeOrgId, request });
    setSessionCookie(reply, token, expiresAt);

    await db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [
      new Date().toISOString(),
      new Date().toISOString(),
      user.id,
    ]);
    await writeAudit(db, {
      orgId: activeOrgId,
      actorId: user.id,
      action: 'auth.signin',
      entityType: 'user',
      entityId: user.id,
      ipHash: hashIp(clientIp(request), config.sessionSecret || 'dev'),
    });

    const session = await buildSessionPayload(db, user.id, activeOrgId);
    return envelope(true, session);
  });

  /**
   * Exchanges a Supabase access token for a MONEVA session. Works only when
   * SUPABASE_URL and SUPABASE_ANON_KEY are configured; no service key is used.
   */
  app.post('/auth/supabase', async (request, reply) => {
    enforceLimit(`supabase:${clientIp(request)}`);
    const body = parseBody(supabaseExchangeSchema, request.body);
    const supabaseUser = await verifySupabaseToken(body.accessToken);

    let user = await db.get<UserAuthRow>(
      'SELECT id, email, password_hash, auth_provider, status FROM users WHERE auth_provider = ? AND provider_user_id = ?',
      ['supabase', supabaseUser.id],
    );

    if (!user) {
      const byEmail = await db.get<UserAuthRow>(
        'SELECT id, email, password_hash, auth_provider, status FROM users WHERE email = ? AND deleted_at IS NULL',
        [supabaseUser.email],
      );
      if (byEmail) {
        await db.run(
          `UPDATE users SET auth_provider = 'supabase', provider_user_id = ?, avatar_url = COALESCE(?, avatar_url), updated_at = ? WHERE id = ?`,
          [supabaseUser.id, supabaseUser.avatarUrl, new Date().toISOString(), byEmail.id],
        );
        user = { ...byEmail, auth_provider: 'supabase' };
      } else {
        const userId = newId();
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO users (id, email, auth_provider, provider_user_id, name, avatar_url, platform_role, status, email_verified_at, created_at, updated_at)
           VALUES (?, ?, 'supabase', ?, ?, ?, 'user', 'active', ?, ?, ?)`,
          [userId, supabaseUser.email, supabaseUser.id, supabaseUser.name, supabaseUser.avatarUrl, now, now, now],
        );
        await ensureProfile(db, userId);
        await createOrgForOwner(db, {
          name: `${supabaseUser.name.split(' ')[0]}'s workspace`,
          currency: 'GBP',
          ownerId: userId,
        });
        user = { id: userId, email: supabaseUser.email, password_hash: null, auth_provider: 'supabase', status: 'active' };
      }
    }

    if (user.status !== 'active') throw ApiError.forbidden('This account is not active.');

    const orgs = await listUserOrgs(db, user.id);
    const activeOrgId = orgs[0]?.id ?? null;
    const { token, expiresAt } = await createSession(db, { userId: user.id, activeOrgId, request });
    setSessionCookie(reply, token, expiresAt);

    const session = await buildSessionPayload(db, user.id, activeOrgId);
    return envelope(true, session);
  });

  app.get('/auth/session', async (request) => {
    const auth = await resolveAuth(db, request);
    if (!auth) return envelope(false, null);
    const session = await buildSessionPayload(db, auth.userId, auth.activeOrgId);
    return envelope(true, session);
  });

  app.post('/auth/signout', async (request, reply) => {
    const auth = await resolveAuth(db, request);
    if (auth) {
      await revokeSession(db, auth.sessionId);
      await writeAudit(db, {
        orgId: auth.activeOrgId,
        actorId: auth.userId,
        action: 'auth.signout',
        entityType: 'session',
        entityId: auth.sessionId,
      });
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.post('/auth/signout-all', async (request, reply) => {
    const auth = await requireAuth(db, request);
    await revokeAllSessions(db, auth.userId);
    clearSessionCookie(reply);
    return { ok: true };
  });
}
