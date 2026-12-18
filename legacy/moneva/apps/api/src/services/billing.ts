import type {
  BillingCycle,
  BillingState,
  PlanChangeRequest,
  SubscriptionSummary,
} from '@moneva/shared';
import { PLANS, getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { newId } from '../lib/security.js';
import { ensureEntitlements, writeAudit } from './entitlements.js';

type OrgRow = { plan_code: string; currency: string };

type RequestRow = {
  id: string;
  org_id: string;
  from_plan: string;
  to_plan: string;
  cycle: string;
  status: string;
  amount_minor: number;
  currency: string;
  note: string | null;
  created_at: string;
  decided_at: string | null;
};

type SubscriptionRow = {
  plan_code: string;
  status: string;
  provider: string;
  period_start: string | null;
  period_end: string | null;
};

const REQUEST_COLUMNS =
  'id, org_id, from_plan, to_plan, cycle, status, amount_minor, currency, note, created_at, decided_at';

const DAY_MS = 86_400_000;

function mapRequest(row: RequestRow): PlanChangeRequest {
  return {
    id: row.id,
    orgId: row.org_id,
    fromPlan: row.from_plan,
    planCode: row.to_plan,
    cycle: row.cycle as BillingCycle,
    status: row.status as PlanChangeRequest['status'],
    amountMinor: row.amount_minor,
    currency: row.currency,
    note: row.note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export function priceFor(planCode: string, cycle: BillingCycle): number {
  const plan = getPlan(planCode);
  if (!plan) return 0;
  return cycle === 'year' ? plan.priceYearMinor : plan.priceMonthMinor;
}

export async function getBillingState(db: Database, orgId: string): Promise<BillingState> {
  const org = await db.get<OrgRow>('SELECT plan_code, currency FROM orgs WHERE id = ?', [orgId]);
  if (!org) throw ApiError.notFound('That workspace does not exist.');

  const plan = getPlan(org.plan_code) ?? getPlan('free');
  if (!plan) throw ApiError.serviceUnavailable('The plan catalogue is unavailable.');

  const subscription = await db.get<SubscriptionRow>(
    `SELECT plan_code, status, provider, period_start, period_end
       FROM subscriptions
      WHERE org_id = ?
      ORDER BY created_at DESC
      LIMIT 1`,
    [orgId],
  );

  const rows = await db.all<RequestRow>(
    `SELECT ${REQUEST_COLUMNS}
       FROM plan_change_requests
      WHERE org_id = ?
      ORDER BY created_at DESC
      LIMIT 20`,
    [orgId],
  );

  const summary: SubscriptionSummary | null = subscription
    ? {
        planCode: subscription.plan_code,
        status: subscription.status,
        provider: subscription.provider,
        periodStart: subscription.period_start,
        periodEnd: subscription.period_end,
      }
    : null;

  return { plan, subscription: summary, requests: rows.map(mapRequest), plans: [...PLANS] };
}

/**
 * Records an upgrade intent. Deliberately does not touch the workspace plan:
 * no card details are collected and no payment provider is connected yet, so a
 * plan only changes once an operator (or a future provider webhook) approves it.
 */
export async function createPlanChangeRequest(
  db: Database,
  input: { orgId: string; userId: string; planCode: string; cycle: BillingCycle; note?: string },
): Promise<PlanChangeRequest> {
  const org = await db.get<OrgRow>('SELECT plan_code, currency FROM orgs WHERE id = ?', [input.orgId]);
  if (!org) throw ApiError.notFound('That workspace does not exist.');

  const target = getPlan(input.planCode);
  if (!target) {
    throw ApiError.unprocessable('Choose a plan from the list.', [
      { path: 'planCode', message: 'Unknown plan.' },
    ]);
  }
  if (target.code === org.plan_code) throw ApiError.badRequest('You are already on that plan.');
  if (target.priceMonthMinor <= 0) {
    throw ApiError.badRequest('The free plan needs no upgrade request.');
  }

  const pending = await db.get<RequestRow>(
    `SELECT ${REQUEST_COLUMNS}
       FROM plan_change_requests
      WHERE org_id = ? AND status = 'pending' AND to_plan = ?`,
    [input.orgId, target.code],
  );
  if (pending) throw ApiError.conflict('That upgrade is already waiting for approval.');

  const now = new Date().toISOString();
  const id = newId();
  const amountMinor = priceFor(target.code, input.cycle);
  const note = input.note?.trim() ? input.note.trim() : null;

  await db.run(
    `INSERT INTO plan_change_requests
       (id, org_id, requested_by, from_plan, to_plan, cycle, status, amount_minor, currency, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    [id, input.orgId, input.userId, org.plan_code, target.code, input.cycle, amountMinor, org.currency, note, now],
  );

  await writeAudit(db, {
    orgId: input.orgId,
    actorId: input.userId,
    action: 'billing.upgrade_requested',
    entityType: 'plan_change_request',
    entityId: id,
    meta: { fromPlan: org.plan_code, toPlan: target.code, cycle: input.cycle, amountMinor },
  });

  return {
    id,
    orgId: input.orgId,
    fromPlan: org.plan_code,
    planCode: target.code,
    cycle: input.cycle,
    status: 'pending',
    amountMinor,
    currency: org.currency,
    note,
    createdAt: now,
    decidedAt: null,
  };
}

export async function cancelPlanChangeRequest(
  db: Database,
  input: { orgId: string; userId: string; requestId: string },
): Promise<void> {
  const row = await db.get<RequestRow>(
    `SELECT ${REQUEST_COLUMNS} FROM plan_change_requests WHERE id = ? AND org_id = ?`,
    [input.requestId, input.orgId],
  );
  if (!row) throw ApiError.notFound('That request does not exist.');
  if (row.status !== 'pending') throw ApiError.badRequest('Only pending requests can be cancelled.');

  const now = new Date().toISOString();
  await db.run(
    `UPDATE plan_change_requests SET status = 'canceled', decided_by = ?, decided_at = ? WHERE id = ?`,
    [input.userId, now, row.id],
  );
  await writeAudit(db, {
    orgId: input.orgId,
    actorId: input.userId,
    action: 'billing.upgrade_canceled',
    entityType: 'plan_change_request',
    entityId: row.id,
    meta: { toPlan: row.to_plan },
  });
}

/**
 * Applies an operator decision. Approval is the only path that changes a
 * workspace plan, so paid quotas can never be self-granted by a user.
 */
export async function decidePlanChangeRequest(
  db: Database,
  input: { requestId: string; operatorId: string; approve: boolean },
): Promise<{ request: PlanChangeRequest; planCode: string }> {
  const row = await db.get<RequestRow>(
    `SELECT ${REQUEST_COLUMNS} FROM plan_change_requests WHERE id = ?`,
    [input.requestId],
  );
  if (!row) throw ApiError.notFound('That request does not exist.');
  if (row.status !== 'pending') throw ApiError.badRequest('That request has already been decided.');

  const now = new Date().toISOString();

  if (!input.approve) {
    await db.run(
      `UPDATE plan_change_requests SET status = 'declined', decided_by = ?, decided_at = ? WHERE id = ?`,
      [input.operatorId, now, row.id],
    );
    await writeAudit(db, {
      orgId: row.org_id,
      actorId: input.operatorId,
      action: 'billing.upgrade_declined',
      entityType: 'plan_change_request',
      entityId: row.id,
      meta: { toPlan: row.to_plan },
    });
    return {
      request: mapRequest({ ...row, status: 'declined', decided_at: now }),
      planCode: row.from_plan,
    };
  }

  const plan = getPlan(row.to_plan);
  if (!plan) throw ApiError.unprocessable('That plan is no longer available.');

  const periodEnd = new Date(Date.now() + (row.cycle === 'year' ? 365 : 30) * DAY_MS).toISOString();

  await db.run('UPDATE orgs SET plan_code = ?, updated_at = ? WHERE id = ?', [plan.code, now, row.org_id]);
  await db.run(
    `UPDATE plan_change_requests SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?`,
    [input.operatorId, now, row.id],
  );

  const existing = await db.get<{ id: string }>(
    'SELECT id FROM subscriptions WHERE org_id = ? ORDER BY created_at DESC LIMIT 1',
    [row.org_id],
  );
  if (existing) {
    await db.run(
      `UPDATE subscriptions
          SET plan_code = ?, status = 'active', provider = 'manual',
              period_start = ?, period_end = ?, updated_at = ?
        WHERE id = ?`,
      [plan.code, now, periodEnd, now, existing.id],
    );
  } else {
    await db.run(
      `INSERT INTO subscriptions
         (id, org_id, plan_code, status, provider, period_start, period_end, created_at, updated_at)
       VALUES (?, ?, ?, 'active', 'manual', ?, ?, ?, ?)`,
      [newId(), row.org_id, plan.code, now, periodEnd, now, now],
    );
  }

  // Re-seed quotas for the current period so the new limits apply immediately.
  await ensureEntitlements(db, row.org_id, plan.code);

  await writeAudit(db, {
    orgId: row.org_id,
    actorId: input.operatorId,
    action: 'billing.plan_activated',
    entityType: 'org',
    entityId: row.org_id,
    meta: { fromPlan: row.from_plan, toPlan: plan.code, cycle: row.cycle, provider: 'manual' },
  });

  return {
    request: mapRequest({ ...row, status: 'approved', decided_at: now }),
    planCode: plan.code,
  };
}
