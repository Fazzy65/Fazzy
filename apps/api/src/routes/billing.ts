import type { FastifyInstance, FastifyRequest } from 'fastify';
import { planChangeRequestSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import {
  cancelPlanChangeRequest,
  createPlanChangeRequest,
  decidePlanChangeRequest,
  getBillingState,
} from '../services/billing.js';

/** Comma-separated operator emails, read per request so no restart is needed. */
function operatorEmails(): string[] {
  return (process.env.OPERATOR_EMAILS ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Plan changes are money, so approval sits behind a platform operator identity
 * that is separate from workspace roles. A workspace owner cannot approve their
 * own upgrade request.
 */
async function requireOperator(db: Database, request: FastifyRequest): Promise<{ userId: string }> {
  const auth = await requireAuth(db, request);
  const user = await db.get<{ email: string }>('SELECT email FROM users WHERE id = ?', [auth.userId]);
  const allowed = operatorEmails();
  if (!user || allowed.length === 0 || !allowed.includes(user.email.toLowerCase())) {
    throw ApiError.forbidden('Only a MONEVA platform operator can approve plan changes.');
  }
  return { userId: auth.userId };
}

export async function registerBillingRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.get('/billing', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.badRequest('Select a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'billing.read');
    return { billing: await getBillingState(db, auth.activeOrgId) };
  });

  app.post('/billing/requests', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.badRequest('Select a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'billing.manage');

    const body = parseBody(planChangeRequestSchema, request.body);
    const record = await createPlanChangeRequest(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      planCode: body.planCode,
      cycle: body.cycle,
      note: body.note,
    });

    reply.code(201);
    return { request: record };
  });

  app.delete('/billing/requests/:id', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.badRequest('Select a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'billing.manage');

    const { id } = request.params as { id: string };
    await cancelPlanChangeRequest(db, { orgId: auth.activeOrgId, userId: auth.userId, requestId: id });
    return reply.code(204).send();
  });

  app.post('/billing/requests/:id/approve', async (request) => {
    const operator = await requireOperator(db, request);
    const { id } = request.params as { id: string };
    return decidePlanChangeRequest(db, { requestId: id, operatorId: operator.userId, approve: true });
  });

  app.post('/billing/requests/:id/decline', async (request) => {
    const operator = await requireOperator(db, request);
    const { id } = request.params as { id: string };
    return decidePlanChangeRequest(db, { requestId: id, operatorId: operator.userId, approve: false });
  });
}
