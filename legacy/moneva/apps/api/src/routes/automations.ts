import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { automationInputSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { recordUsage, writeAudit } from '../services/entitlements.js';
import { loadMeter, requireGenerations } from '../services/meter.js';
import { getAnalytics } from '../services/analytics.js';
import {
  countAutomations,
  deleteAutomation,
  listAutomations,
  saveAutomation,
  setAutomationActive,
} from '../services/automations.js';

const toggleSchema = z.object({ active: z.boolean() });

export async function registerAutomationRoutes(app: FastifyInstance, db: Database): Promise<void> {
  /* ──────────────────────── AI Automation Assistant ───────────────────────── */

  app.get('/automations', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const automations = await listAutomations(db, auth.activeOrgId);
    return { automations };
  });

  app.post('/automations', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const input = parseBody(automationInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter);

    const row = meter.entitlements.find((item) => item.featureKey === 'automations');
    const limit = row?.limit ?? 1;
    const existing = await countAutomations(db, auth.activeOrgId);
    if (existing >= limit) {
      throw new ApiError(
        402,
        'quota_exceeded',
        `Your plan includes ${limit} automation${limit === 1 ? '' : 's'}. Delete one or upgrade to add another.`,
        { featureKey: 'automations', limit, used: existing, remaining: 0, upgradeTo: 'starter' },
      );
    }

    const automation = await saveAutomation(db, input, auth.userId, auth.activeOrgId);

    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'automation',
      refId: automation.id,
    });
    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'automations',
      refType: 'automation',
      refId: automation.id,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'automation.created',
      entityType: 'automation',
      entityId: automation.id,
      meta: { trigger: automation.trigger, channel: automation.channel },
    });

    reply.code(201);
    return { automation };
  });

  app.patch('/automations/:id', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const { id } = request.params as { id: string };
    const input = parseBody(toggleSchema, request.body ?? {});
    const automation = await setAutomationActive(db, auth.activeOrgId, id, input.active);

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'automation.updated',
      entityType: 'automation',
      entityId: id,
      meta: { active: automation.active },
    });

    return { automation };
  });

  app.delete('/automations/:id', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const { id } = request.params as { id: string };
    const removed = await deleteAutomation(db, auth.activeOrgId, id);
    if (!removed) throw ApiError.notFound('That automation could not be found in this workspace.');

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'automation.deleted',
      entityType: 'automation',
      entityId: id,
    });

    reply.code(204);
    return null;
  });

  /* ─────────────────────────── Business analytics ─────────────────────────── */

  app.get('/analytics', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');

    const meter = await loadMeter(db, auth.activeOrgId);
    const analytics = await getAnalytics(db, auth.activeOrgId, meter);
    return { analytics };
  });
}
