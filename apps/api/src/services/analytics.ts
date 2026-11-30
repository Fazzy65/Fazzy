import type { AnalyticsCounts, AnalyticsEvent, AnalyticsSnapshot, AnalyticsUsageRow } from '@moneva/shared';
import { FEATURE_LABELS } from '@moneva/shared';
import type { Database } from '../db.js';
import type { Meter } from './meter.js';
import { getLedger } from './products.js';

const ACTION_LABELS: Record<string, string> = {
  'product.created': 'Created a digital product',
  'product.published': 'Published a product to the marketplace',
  'product.deleted': 'Deleted a digital product',
  'site.created': 'Built a website',
  'site.deleted': 'Deleted a website',
  'business_plan.created': 'Generated a business plan',
  'opportunities.scored': 'Scored income opportunities',
  'content.generated': 'Generated content',
  'automation.created': 'Created an automation',
  'automation.updated': 'Changed an automation',
  'automation.deleted': 'Deleted an automation',
  'marketplace.purchased': 'Bought a marketplace product',
  'assistant.message': 'Used the AI assistant',
};

type CountRow = { n: number };

async function count(db: Database, sql: string, params: (string | number)[] = []): Promise<number> {
  const row = await db.get<CountRow>(sql, params);
  return Number(row?.n ?? 0);
}

function humanise(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, ' ');
}

export async function getAnalytics(db: Database, orgId: string, meter: Meter): Promise<AnalyticsSnapshot> {
  const [
    sites,
    products,
    listings,
    orders,
    automations,
    businessPlans,
    contentPieces,
    opportunityRuns,
    ledger,
    auditRows,
  ] = await Promise.all([
    count(db, `SELECT COUNT(*) AS n FROM sites WHERE org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM products WHERE org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM marketplace_listings WHERE seller_org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM orders WHERE buyer_org_id = ? OR seller_org_id = ?`, [orgId, orgId]),
    count(db, `SELECT COUNT(*) AS n FROM automations WHERE org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM business_plans WHERE org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM content_pieces WHERE org_id = ?`, [orgId]),
    count(db, `SELECT COUNT(*) AS n FROM opportunity_runs WHERE org_id = ?`, [orgId]),
    getLedger(db, orgId),
    db.all<{ action: string; created_at: string }>(
      `SELECT action, created_at FROM audit_logs WHERE org_id = ? ORDER BY created_at DESC LIMIT 8`,
      [orgId],
    ),
  ]);

  const counts: AnalyticsCounts = {
    sites,
    products,
    listings,
    orders,
    automations,
    businessPlans,
    contentPieces,
    opportunityRuns,
  };

  const usage: AnalyticsUsageRow[] = meter.entitlements.map((item) => ({
    featureKey: item.featureKey,
    label: FEATURE_LABELS[item.featureKey],
    used: Number(item.used ?? 0),
    limit: item.limit === null || item.limit === undefined ? null : Number(item.limit),
  }));

  const timeline: AnalyticsEvent[] = auditRows.map((row) => ({
    action: row.action,
    label: humanise(row.action),
    at: row.created_at,
  }));

  return {
    counts,
    money: {
      currency: ledger.currency,
      earnedMinor: ledger.earnedMinor,
      spentMinor: ledger.spentMinor,
      netMinor: ledger.netMinor,
    },
    usage,
    timeline,
  };
}
