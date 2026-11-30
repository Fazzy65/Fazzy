import type { Entitlement } from '@moneva/shared';
import { getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { ensureEntitlements, hasQuota } from './entitlements.js';

export type Meter = { orgId: string; planCode: string; entitlements: Entitlement[] };

type OrgRow = { name: string; plan_code: string; currency: string };

export async function loadMeter(db: Database, orgId: string): Promise<Meter> {
  const org = await db.get<OrgRow>('SELECT name, plan_code, currency FROM orgs WHERE id = ?', [orgId]);
  if (!org) throw ApiError.notFound('Workspace not found.');
  const entitlements = await ensureEntitlements(db, orgId, org.plan_code);
  return { orgId, planCode: org.plan_code, entitlements };
}

/** Refuses the request before any generation work when the monthly quota is spent. */
export function requireGenerations(meter: Meter, needed = 1): void {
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
