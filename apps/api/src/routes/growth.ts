import type { FastifyInstance } from 'fastify';
import type { BusinessPlan, ContentPiece, Entitlement, OpportunityRun } from '@moneva/shared';
import {
  builderInputSchema,
  contentInputSchema,
  getPlan,
  opportunityInputSchema,
} from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { ensureEntitlements, hasQuota, recordUsage, writeAudit } from '../services/entitlements.js';
import {
  generateContent,
  listBusinessPlans,
  listContentPieces,
  listOpportunityRuns,
  saveBusinessPlan,
  saveContentPieces,
  saveOpportunityRun,
  scoreOpportunities,
} from '../services/growth.js';

type OrgRow = { name: string; plan_code: string; currency: string };

type Meter = { orgId: string; planCode: string; entitlements: Entitlement[] };

async function loadMeter(db: Database, orgId: string): Promise<Meter> {
  const org = await db.get<OrgRow>('SELECT name, plan_code, currency FROM orgs WHERE id = ?', [orgId]);
  if (!org) throw ApiError.notFound('Workspace not found.');
  const entitlements = await ensureEntitlements(db, orgId, org.plan_code);
  return { orgId, planCode: org.plan_code, entitlements };
}

/** Refuses the request before any generation work when the monthly quota is spent. */
function requireGenerations(meter: Meter, needed = 1): void {
  if (hasQuota(meter.entitlements, 'ai_generations', needed)) return;
  const row = meter.entitlements.find((item) => item.featureKey === 'ai_generations');
  const limit = row?.limit ?? 0;
  const used = row?.used ?? 0;
  throw new ApiError(
    402,
    'quota_exceeded',
    `You have used all ${limit} AI generations on the ${getPlan(meter.planCode)?.name ?? 'Free'} plan this month. Upgrade or wait until your quota resets.`,
    {
      featureKey: 'ai_generations',
      limit,
      used,
      remaining: Math.max(0, limit - used),
      periodEnd: row?.periodEnd ?? new Date().toISOString(),
      upgradeTo: 'starter',
    },
  );
}

export async function registerGrowthRoutes(app: FastifyInstance, db: Database): Promise<void> {
  /* ───────────────────────────── Business builder ─────────────────────────── */

  app.get('/builder/plans', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const plans = await listBusinessPlans(db, auth.activeOrgId);
    return { plans };
  });

  app.post('/builder/plans', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const input = parseBody(builderInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter);

    const plan = await saveBusinessPlan(db, input, auth.userId, auth.activeOrgId);
    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'business_plan',
      refId: plan.id,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'builder.plan_created',
      entityType: 'business_plan',
      entityId: plan.id,
      meta: { experience: input.experience, currency: plan.currency },
    });

    reply.code(201);
    return { plan };
  });

  /* ────────────────────────── Opportunity finder ──────────────────────────── */

  app.get('/opportunities', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const runs = await listOpportunityRuns(db, auth.activeOrgId);
    return { runs };
  });

  app.post('/opportunities', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const input = parseBody(opportunityInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter);

    const matches = scoreOpportunities(input);
    const run = await saveOpportunityRun(db, input, matches, auth.userId, auth.activeOrgId);

    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'opportunity_run',
      refId: run.id,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'opportunities.scored',
      entityType: 'opportunity_run',
      entityId: run.id,
      meta: { goal: input.goal, topMatch: matches[0]?.id ?? null },
    });

    reply.code(201);
    return { run };
  });

  /* ───────────────────────────── Content studio ───────────────────────────── */

  app.get('/content', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const pieces = await listContentPieces(db, auth.activeOrgId);
    return { pieces };
  });

  app.post('/content', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const input = parseBody(contentInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter, input.count);

    const pieces = generateContent(input);
    await saveContentPieces(db, input, pieces, auth.userId, auth.activeOrgId);

    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      quantity: pieces.length,
      refType: 'content_batch',
      refId: pieces[0]?.id ?? null,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'content.generated',
      entityType: 'content_piece',
      entityId: pieces[0]?.id ?? null,
      meta: { channel: input.channel, count: pieces.length, tone: input.tone },
    });

    reply.code(201);
    return { pieces };
  });
}

export type { BusinessPlan, ContentPiece, OpportunityRun };
