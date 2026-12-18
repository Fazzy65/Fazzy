import type { Entitlement, FeatureKey, Plan } from '@moneva/shared';
import { FEATURE_KEYS, getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { currentPeriod } from '../db.js';
import { newId } from '../lib/security.js';

type EntitlementRow = {
  feature_key: string;
  limit_value: number;
  used_value: number;
  period_start: string;
  period_end: string;
};

export async function writeAudit(
  db: Database,
  entry: {
    orgId: string | null;
    actorId: string | null;
    action: string;
    entityType?: string | null;
    entityId?: string | null;
    meta?: unknown;
    ipHash?: string | null;
  },
): Promise<void> {
  await db.run(
    `INSERT INTO audit_logs (id, org_id, actor_id, action, entity_type, entity_id, meta_json, ip_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      entry.orgId,
      entry.actorId,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      entry.meta === undefined ? null : JSON.stringify(entry.meta),
      entry.ipHash ?? null,
      new Date().toISOString(),
    ],
  );
}

/**
 * Ensures the org has a quota row for every feature key in the current month.
 * Limits follow the org's plan, so a downgrade never leaves stale generous limits.
 */
export async function ensureEntitlements(db: Database, orgId: string, planCode: string): Promise<Entitlement[]> {
  const plan: Plan | null = getPlan(planCode);
  const quotas = plan?.quotas ?? getPlan('free')!.quotas;
  const period = currentPeriod();
  const now = new Date().toISOString();

  const existing = await db.all<EntitlementRow>(
    `SELECT feature_key, limit_value, used_value, period_start, period_end
       FROM entitlements WHERE org_id = ? AND period_start = ?`,
    [orgId, period.start],
  );
  const byKey = new Map(existing.map((row) => [row.feature_key, row]));

  for (const key of FEATURE_KEYS) {
    const limit = quotas[key] ?? 0;
    const row = byKey.get(key);
    if (!row) {
      await db.run(
        `INSERT INTO entitlements (id, org_id, feature_key, limit_value, used_value, period_start, period_end, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
        [newId(), orgId, key, limit, period.start, period.end, now],
      );
      byKey.set(key, { feature_key: key, limit_value: limit, used_value: 0, period_start: period.start, period_end: period.end });
    } else if (row.limit_value !== limit) {
      await db.run(`UPDATE entitlements SET limit_value = ?, updated_at = ? WHERE org_id = ? AND feature_key = ? AND period_start = ?`, [
        limit,
        now,
        orgId,
        key,
        period.start,
      ]);
      row.limit_value = limit;
    }
  }

  return FEATURE_KEYS.map((key) => {
    const row = byKey.get(key)!;
    return {
      featureKey: key as FeatureKey,
      limit: row.limit_value,
      used: row.used_value,
      periodStart: row.period_start,
      periodEnd: row.period_end,
    };
  });
}

/** Records consumption and keeps the aggregate counter in step. Never throws on over-quota. */
export async function recordUsage(
  db: Database,
  input: { orgId: string; userId: string | null; featureKey: FeatureKey; quantity?: number; refType?: string; refId?: string },
): Promise<Entitlement | null> {
  const quantity = input.quantity ?? 1;
  const period = currentPeriod();
  await db.run(
    `INSERT INTO usage_events (id, org_id, user_id, feature_key, quantity, ref_type, ref_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId(), input.orgId, input.userId, input.featureKey, quantity, input.refType ?? null, input.refId ?? null, new Date().toISOString()],
  );
  await db.run(
    `UPDATE entitlements SET used_value = used_value + ?, updated_at = ?
      WHERE org_id = ? AND feature_key = ? AND period_start = ?`,
    [quantity, new Date().toISOString(), input.orgId, input.featureKey, period.start],
  );
  const row = await db.get<EntitlementRow>(
    `SELECT feature_key, limit_value, used_value, period_start, period_end FROM entitlements
      WHERE org_id = ? AND feature_key = ? AND period_start = ?`,
    [input.orgId, input.featureKey, period.start],
  );
  if (!row) return null;
  return {
    featureKey: row.feature_key as FeatureKey,
    limit: row.limit_value,
    used: row.used_value,
    periodStart: row.period_start,
    periodEnd: row.period_end,
  };
}

export function hasQuota(entitlements: Entitlement[], key: FeatureKey, needed = 1): boolean {
  const row = entitlements.find((item) => item.featureKey === key);
  if (!row) return false;
  return row.used + needed <= row.limit;
}
