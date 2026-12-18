import type { FastifyReply, FastifyRequest } from 'fastify';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function securityHeaders(reply: FastifyReply): void {
  reply.header('x-content-type-options', 'nosniff');
  reply.header('x-frame-options', 'DENY');
  reply.header('referrer-policy', 'no-referrer');
  reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  // This is a private, owner-only application: keep every response out of search indexes.
  reply.header('x-robots-tag', 'noindex, nofollow, noarchive');
  reply.header(
    'content-security-policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
}

/**
 * Rejects cross-site unsafe requests. SameSite cookies already limit CSRF; this
 * adds an explicit Origin check when the browser sends one.
 */
export function guardUnsafeRequest(request: FastifyRequest): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const origin = request.headers.origin;
  if (!origin) return;
  try {
    const originHost = new URL(origin).host;
    const host = request.headers['x-forwarded-host'] || request.headers.host;
    if (typeof host === 'string' && originHost !== host) {
      throw new ApiError(403, 'cross_origin', 'This request came from a different origin and was blocked.');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, 'cross_origin', 'Invalid Origin header.');
  }
}

export function clientIp(request: FastifyRequest): string {
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() || request.ip;
  }
  return request.ip;
}
