import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiConfigured, config, ownerSetupState } from '../config.js';
import type { Database } from '../db.js';
import {
  checkLoginRate,
  clearLoginFailures,
  createSession,
  destroySession,
  emailMatches,
  getSession,
  recordLoginFailure,
  verifyOwnerPassword,
} from '../auth.js';
import { ApiError, clientIp } from '../http.js';

const loginSchema = z.object({
  password: z.string().min(1).max(200),
  email: z.string().max(200).optional(),
});

export function registerAuthRoutes(api: FastifyInstance, db: Database): void {
  api.get('/auth/session', async (request) => {
    const setup = ownerSetupState();
    const session = setup.configured ? await getSession(db, request) : null;
    return {
      appName: config.appName,
      tagline: 'One video in. Multiple viral clips out.',
      authenticated: Boolean(session),
      setupRequired: !setup.configured,
      setupMessage: setup.reason,
      ownerEmail: config.ownerEmail,
      aiConfigured: aiConfigured(),
    };
  });

  api.post('/auth/login', async (request, reply) => {
    const setup = ownerSetupState();
    if (!setup.configured) {
      throw new ApiError(503, 'owner_setup_required', setup.reason ?? 'Owner login is not configured.');
    }
    const ip = clientIp(request);
    checkLoginRate(ip);
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(422, 'invalid_input', 'Enter your owner password to sign in.');
    }
    if (!emailMatches(parsed.data.email)) {
      recordLoginFailure(ip);
      throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password.');
    }
    const ok = await verifyOwnerPassword(parsed.data.password);
    if (!ok) {
      recordLoginFailure(ip);
      throw new ApiError(401, 'invalid_credentials', 'Incorrect password. Try again.');
    }
    clearLoginFailures(ip);
    await createSession(db, request, reply);
    return { authenticated: true, ownerEmail: config.ownerEmail };
  });

  api.post('/auth/logout', async (request, reply) => {
    await destroySession(db, request, reply);
    return { ok: true };
  });
}
