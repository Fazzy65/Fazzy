import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Permission, Role } from '@moneva/shared';
import { can } from '@moneva/shared';
import { config } from './config.js';
import type { Database } from './db.js';
import { ApiError } from './lib/errors.js';
import { hashToken } from './lib/security.js';
import { SESSION_COOKIE } from './services/sessions.js';
import { membershipRole } from './services/accounts.js';

export type AuthContext = {
  userId: string;
  sessionId: string;
  activeOrgId: string | null;
};

type SessionRow = {
  id: string;
  user_id: string;
  active_org_id: string | null;
  expires_at: string;
  revoked_at: string | null;
  status: string;
};

export function parseBody<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw ApiError.unprocessable(
      'Please check the highlighted fields and try again.',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        message: issue.message,
      })),
    );
  }
  return result.data as z.infer<T>;
}

export async function resolveAuth(db: Database, request: FastifyRequest): Promise<AuthContext | null> {
  const token = request.cookies?.[SESSION_COOKIE];
  if (!token) return null;

  const row = await db.get<SessionRow>(
    `SELECT s.id, s.user_id, s.active_org_id, s.expires_at, s.revoked_at, u.status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
    [hashToken(token)],
  );

  if (!row || row.revoked_at || row.status !== 'active') return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;

  await db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [new Date().toISOString(), row.id]);

  return { userId: row.user_id, sessionId: row.id, activeOrgId: row.active_org_id };
}

export async function requireAuth(db: Database, request: FastifyRequest): Promise<AuthContext> {
  const auth = await resolveAuth(db, request);
  if (!auth) throw ApiError.unauthorized();
  return auth;
}

export async function requireOrgAccess(
  db: Database,
  auth: AuthContext,
  orgId: string,
  permission: Permission,
): Promise<{ orgId: string; role: Role }> {
  const role = await membershipRole(db, orgId, auth.userId);
  if (!role) throw ApiError.notFound('That workspace does not exist or you are not a member.');
  if (!can(role, permission)) throw ApiError.forbidden();
  return { orgId, role };
}

/** Rejects cross-site state-changing requests and non-JSON bodies. */
export function guardUnsafeRequest(request: FastifyRequest): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const origin = request.headers.origin;
  if (origin) {
    const host = request.headers.host;
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = '';
    }
    if (!originHost || !host || originHost !== host) {
      throw ApiError.forbidden('Cross-site request blocked.');
    }
  }

  const contentType = String(request.headers['content-type'] ?? '');
  const contentLength = request.headers['content-length'];
  // A body-less DELETE/GET carries neither header; only enforce JSON when a body is present.
  const hasBody = contentType !== '' || (contentLength !== undefined && contentLength !== '0');
  if (hasBody && !contentType.includes('application/json')) {
    throw ApiError.badRequest('Requests must be sent as application/json.');
  }
}

export function clientIp(request: FastifyRequest): string {
  return request.ip || 'unknown';
}

export function securityHeaders(reply: FastifyReply): void {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  reply.header(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "connect-src 'self'",
      "font-src 'self' data:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  if (config.isProduction) {
    reply.header('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
}
