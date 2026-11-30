import type { FastifyInstance } from 'fastify';
import type { AssistantBootstrap, AssistantQuota, AssistantReplyPayload, Entitlement } from '@moneva/shared';
import { assistantMessageSchema, getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { ensureEntitlements, hasQuota, recordUsage, writeAudit } from '../services/entitlements.js';
import {
  appendMessage,
  createThread,
  getOrCreateThread,
  latestThread,
  listMessages,
  mapThread,
  touchThread,
} from '../services/assistant.js';
import { buildDraft, starterSuggestions, type AssistantContext } from '../services/ai/engine.js';
import { composeReply, getProviderInfo } from '../services/ai/provider.js';

type OrgRow = { name: string; plan_code: string; currency: string };
type ProfileRow = { goals_json: string; skills_json: string; experience_level: string | null };

function parseList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

async function loadContext(db: Database, userId: string, orgId: string): Promise<AssistantContext> {
  const org = await db.get<OrgRow>('SELECT name, plan_code, currency FROM orgs WHERE id = ?', [orgId]);
  if (!org) throw ApiError.notFound('Workspace not found.');
  const user = await db.get<{ name: string }>('SELECT name FROM users WHERE id = ?', [userId]);
  const profile = await db.get<ProfileRow>(
    'SELECT goals_json, skills_json, experience_level FROM profiles WHERE user_id = ?',
    [userId],
  );

  return {
    name: user?.name ?? 'there',
    workspaceName: org.name,
    planName: getPlan(org.plan_code)?.name ?? 'Free',
    currency: org.currency,
    goals: parseList(profile?.goals_json),
    skills: parseList(profile?.skills_json),
    experienceLevel: profile?.experience_level ?? null,
  };
}

function quotaOf(entitlements: Entitlement[]): AssistantQuota {
  const row = entitlements.find((item) => item.featureKey === 'ai_generations');
  const limit = row?.limit ?? 0;
  const used = row?.used ?? 0;
  return {
    featureKey: 'ai_generations',
    limit,
    used,
    remaining: Math.max(0, limit - used),
    periodEnd: row?.periodEnd ?? new Date().toISOString(),
  };
}

export async function registerAssistantRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.get('/assistant', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace to use the assistant.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const org = await db.get<OrgRow>('SELECT name, plan_code, currency FROM orgs WHERE id = ?', [auth.activeOrgId]);
    if (!org) throw ApiError.notFound('Workspace not found.');

    const entitlements = await ensureEntitlements(db, auth.activeOrgId, org.plan_code);
    const ctx = await loadContext(db, auth.userId, auth.activeOrgId);
    const thread = await latestThread(db, auth.activeOrgId, auth.userId);
    const messages = thread ? await listMessages(db, thread.id) : [];

    const payload: AssistantBootstrap = {
      thread: thread ? mapThread(thread) : null,
      messages,
      suggestions: starterSuggestions(ctx),
      quota: quotaOf(entitlements),
      provider: getProviderInfo(),
      planName: ctx.planName,
    };
    return payload;
  });

  app.post('/assistant/messages', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace to use the assistant.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const body = parseBody(assistantMessageSchema, request.body);
    const orgId = auth.activeOrgId;
    const org = await db.get<OrgRow>('SELECT name, plan_code, currency FROM orgs WHERE id = ?', [orgId]);
    if (!org) throw ApiError.notFound('Workspace not found.');

    const entitlements = await ensureEntitlements(db, orgId, org.plan_code);
    if (!hasQuota(entitlements, 'ai_generations')) {
      const quota = quotaOf(entitlements);
      throw new ApiError(
        402,
        'quota_exceeded',
        `You have used all ${quota.limit} AI generations on the ${getPlan(org.plan_code)?.name ?? 'Free'} plan this month. Upgrade or wait until your quota resets.`,
        { ...quota, upgradeTo: 'starter' },
      );
    }

    const ctx = await loadContext(db, auth.userId, orgId);
    const thread = await getOrCreateThread(db, orgId, auth.userId);

    const userMessage = await appendMessage(db, {
      threadId: thread.id,
      orgId,
      userId: auth.userId,
      role: 'user',
      content: body.content,
    });

    const draft = buildDraft(body.content, ctx);
    const completion = await composeReply(draft, ctx);

    const reply = await appendMessage(db, {
      threadId: thread.id,
      orgId,
      userId: auth.userId,
      role: 'assistant',
      content: completion.text,
      intent: draft.intent,
      sections: draft.sections,
      actions: draft.actions,
      provider: completion.provider.id,
    });

    const previousCount = await db.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM assistant_messages WHERE thread_id = ?',
      [thread.id],
    );
    const title = (previousCount?.total ?? 0) <= 2 ? body.content.slice(0, 70) : thread.title;
    await touchThread(db, thread.id, title);

    const updated = await recordUsage(db, {
      orgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'assistant_message',
      refId: reply.id,
    });

    await writeAudit(db, {
      orgId,
      actorId: auth.userId,
      action: 'assistant.message',
      entityType: 'assistant_message',
      entityId: reply.id,
      meta: { intent: draft.intent, provider: completion.provider.id },
    });

    const payload: AssistantReplyPayload = {
      thread: { ...mapThread(thread), title, updatedAt: new Date().toISOString() },
      userMessage,
      reply,
      quota: quotaOf(updated ? [updated] : entitlements),
    };
    return payload;
  });

  app.post('/assistant/reset', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace to use the assistant.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const thread = await createThread(db, auth.activeOrgId, auth.userId);
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'assistant.thread_created',
      entityType: 'assistant_thread',
      entityId: thread.id,
    });

    return { thread: mapThread(thread), messages: [] };
  });
}
