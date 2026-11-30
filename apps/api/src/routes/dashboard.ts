import type { FastifyInstance } from 'fastify';
import type { ActivityItem, DashboardPayload, Entitlement } from '@moneva/shared';
import { FEATURE_LABELS, getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { requireAuth, requireOrgAccess } from '../http.js';
import { buildSessionPayload } from '../services/accounts.js';

const ROADMAP = [
  {
    id: 'onboarding',
    title: 'Complete your profile',
    description: 'Tell MONEVA your skills, goals and experience so recommendations fit you.',
    phase: 'Available now',
  },
  {
    id: 'workspace',
    title: 'Set up your workspace',
    description: 'Rename your workspace and choose the currency you report revenue in.',
    phase: 'Available now',
  },
  {
    id: 'assistant',
    title: 'Meet the Central AI Assistant',
    description: 'One chat that routes work to every MONEVA module.',
    phase: 'Phase 2',
  },
  {
    id: 'opportunities',
    title: 'Find an income opportunity',
    description: 'Scored, explained matches against your profile and available hours.',
    phase: 'Phase 3',
  },
  {
    id: 'website',
    title: 'Generate a website',
    description: 'Describe your business and publish a mobile-ready site.',
    phase: 'Phase 4',
  },
  {
    id: 'marketplace',
    title: 'Sell a digital product',
    description: 'List products, take orders and track commission.',
    phase: 'Phase 5',
  },
];

export async function registerDashboardRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.get('/dashboard', async (request) => {
    const auth = await requireAuth(db, request);
    const orgId = auth.activeOrgId;
    if (!orgId) throw ApiError.notFound('Create a workspace to see your dashboard.');

    const session = await buildSessionPayload(db, auth.userId, orgId);
    const org = session.orgs.find((item) => item.id === orgId);
    if (!org) throw ApiError.notFound('Workspace not found.');
    await requireOrgAccess(db, auth, orgId, 'org.read');

    const plan = getPlan(org.planCode) ?? session.plan;
    const usage = session.entitlements.map((item: Entitlement) => ({
      ...item,
      label: FEATURE_LABELS[item.featureKey],
    }));

    const activityRows = await db.all<{
      id: string;
      action: string;
      entity_type: string | null;
      created_at: string;
      actor_name: string | null;
    }>(
      `SELECT a.id, a.action, a.entity_type, a.created_at, u.name AS actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
        WHERE a.org_id = ?
        ORDER BY a.created_at DESC
        LIMIT 8`,
      [orgId],
    );

    const activity: ActivityItem[] = activityRows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entity_type,
      actorName: row.actor_name,
      createdAt: row.created_at,
    }));

    const memberRows = await db.all<{
      user_id: string;
      name: string;
      email: string;
      role: DashboardPayload['team']['members'][number]['role'];
      status: string;
      created_at: string;
    }>(
      `SELECT m.user_id, u.name, u.email, m.role, m.status, m.created_at
         FROM org_members m JOIN users u ON u.id = m.user_id
        WHERE m.org_id = ? AND m.status <> 'removed'
        ORDER BY m.created_at ASC
        LIMIT 25`,
      [orgId],
    );

    const usedOf = (key: Entitlement['featureKey']): number =>
      session.entitlements.find((item) => item.featureKey === key)?.used ?? 0;

    const payload: DashboardPayload = {
      org,
      plan,
      usage,
      profileCompletion: session.profile.completion,
      activity,
      team: {
        total: memberRows.length,
        members: memberRows.map((row) => ({
          userId: row.user_id,
          name: row.name,
          email: row.email,
          role: row.role,
          status: row.status,
          joinedAt: row.created_at,
        })),
      },
      stats: {
        websites: usedOf('websites'),
        products: usedOf('digital_products'),
        automations: usedOf('automations'),
        listings: usedOf('marketplace_listings'),
        generationsUsed: usedOf('ai_generations'),
      },
      nextSteps: ROADMAP,
    };

    return payload;
  });
}
