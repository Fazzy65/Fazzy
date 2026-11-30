import type { FastifyInstance } from 'fastify';
import type { Role, TeamMember } from '@moneva/shared';
import { createOrgSchema, inviteMemberSchema, updateMemberRoleSchema, updateOrgSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { buildSessionPayload, createOrgForOwner, listUserOrgs } from '../services/accounts.js';
import { ensureEntitlements, writeAudit } from '../services/entitlements.js';
import { setActiveOrg } from '../services/sessions.js';

type OrgParams = { orgId: string };

export async function registerOrgRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.get('/orgs', async (request) => {
    const auth = await requireAuth(db, request);
    return { orgs: await listUserOrgs(db, auth.userId) };
  });

  app.post('/orgs', async (request, reply) => {
    const auth = await requireAuth(db, request);
    const body = parseBody(createOrgSchema, request.body);
    const existing = await listUserOrgs(db, auth.userId);
    const owned = existing.filter((org) => org.role === 'owner').length;
    if (owned >= 10) throw ApiError.conflict('You have reached the workspace limit for this account.');

    const org = await createOrgForOwner(db, {
      name: body.name,
      currency: body.currency,
      ownerId: auth.userId,
    });
    await setActiveOrg(db, auth.sessionId, org.id);
    reply.code(201);
    return { org, session: await buildSessionPayload(db, auth.userId, org.id) };
  });

  app.patch('/orgs/:orgId', async (request) => {
    const auth = await requireAuth(db, request);
    const { orgId } = request.params as OrgParams;
    await requireOrgAccess(db, auth, orgId, 'org.update');
    const body = parseBody(updateOrgSchema, request.body);

    const current = await db.get<{ name: string; currency: string }>('SELECT name, currency FROM orgs WHERE id = ?', [orgId]);
    if (!current) throw ApiError.notFound('Workspace not found.');

    await db.run('UPDATE orgs SET name = ?, currency = ?, updated_at = ? WHERE id = ?', [
      body.name ?? current.name,
      body.currency ?? current.currency,
      new Date().toISOString(),
      orgId,
    ]);
    await writeAudit(db, {
      orgId,
      actorId: auth.userId,
      action: 'org.updated',
      entityType: 'org',
      entityId: orgId,
      meta: body,
    });

    return { session: await buildSessionPayload(db, auth.userId, orgId) };
  });

  app.post('/orgs/:orgId/active', async (request) => {
    const auth = await requireAuth(db, request);
    const { orgId } = request.params as OrgParams;
    await requireOrgAccess(db, auth, orgId, 'org.read');
    await setActiveOrg(db, auth.sessionId, orgId);
    return { session: await buildSessionPayload(db, auth.userId, orgId) };
  });

  app.get('/orgs/:orgId/members', async (request) => {
    const auth = await requireAuth(db, request);
    const { orgId } = request.params as OrgParams;
    await requireOrgAccess(db, auth, orgId, 'org.read');
    return { members: await listMembers(db, orgId) };
  });

  app.post('/orgs/:orgId/members', async (request, reply) => {
    const auth = await requireAuth(db, request);
    const { orgId } = request.params as OrgParams;
    await requireOrgAccess(db, auth, orgId, 'member.invite');
    const body = parseBody(inviteMemberSchema, request.body);

    const org = await db.get<{ plan_code: string }>('SELECT plan_code FROM orgs WHERE id = ?', [orgId]);
    if (!org) throw ApiError.notFound('Workspace not found.');
    const entitlements = await ensureEntitlements(db, orgId, org.plan_code);
    const seats = entitlements.find((item) => item.featureKey === 'team_seats');
    const members = await listMembers(db, orgId);
    const activeSeats = members.filter((member) => member.status === 'active').length;
    if (seats && activeSeats + 1 > seats.limit) {
      throw ApiError.conflict(
        `Your ${org.plan_code} plan includes ${seats.limit} team seat${seats.limit === 1 ? '' : 's'}. Upgrade to add more members.`,
      );
    }

    const invitee = await db.get<{ id: string; name: string; email: string }>(
      'SELECT id, name, email FROM users WHERE email = ? AND deleted_at IS NULL',
      [body.email],
    );
    if (!invitee) {
      throw ApiError.notFound(
        'No MONEVA account uses that email yet. Ask them to create a free account first — email invitations arrive in a later phase.',
      );
    }
    if (members.some((member) => member.userId === invitee.id)) {
      throw ApiError.conflict('That person is already a member of this workspace.');
    }

    await db.run(
      `INSERT INTO org_members (id, org_id, user_id, role, status, invited_by, created_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      [crypto.randomUUID(), orgId, invitee.id, body.role, auth.userId, new Date().toISOString()],
    );
    await writeAudit(db, {
      orgId,
      actorId: auth.userId,
      action: 'member.added',
      entityType: 'user',
      entityId: invitee.id,
      meta: { role: body.role },
    });

    reply.code(201);
    return { members: await listMembers(db, orgId) };
  });

  app.patch('/orgs/:orgId/members/:userId', async (request) => {
    const auth = await requireAuth(db, request);
    const { orgId, userId } = request.params as OrgParams & { userId: string };
    await requireOrgAccess(db, auth, orgId, 'member.role.update');
    const body = parseBody(updateMemberRoleSchema, request.body);

    if (userId === auth.userId && body.role !== 'owner') {
      throw ApiError.conflict('You cannot remove your own owner role. Ask another owner to change it.');
    }

    const target = await db.get<{ role: Role }>(
      `SELECT role FROM org_members WHERE org_id = ? AND user_id = ? AND status = 'active'`,
      [orgId, userId],
    );
    if (!target) throw ApiError.notFound('That member is not part of this workspace.');

    if (target.role === 'owner' && body.role !== 'owner') {
      const owners = await db.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM org_members WHERE org_id = ? AND role = 'owner' AND status = 'active'`,
        [orgId],
      );
      if ((owners?.count ?? 0) <= 1) throw ApiError.conflict('A workspace must keep at least one owner.');
    }

    await db.run('UPDATE org_members SET role = ? WHERE org_id = ? AND user_id = ?', [body.role, orgId, userId]);
    await writeAudit(db, {
      orgId,
      actorId: auth.userId,
      action: 'member.role_changed',
      entityType: 'user',
      entityId: userId,
      meta: { role: body.role },
    });

    return { members: await listMembers(db, orgId) };
  });

  app.delete('/orgs/:orgId/members/:userId', async (request) => {
    const auth = await requireAuth(db, request);
    const { orgId, userId } = request.params as OrgParams & { userId: string };
    await requireOrgAccess(db, auth, orgId, 'member.remove');

    if (userId === auth.userId) throw ApiError.conflict('You cannot remove yourself from the workspace.');

    const target = await db.get<{ role: Role }>(
      `SELECT role FROM org_members WHERE org_id = ? AND user_id = ? AND status = 'active'`,
      [orgId, userId],
    );
    if (!target) throw ApiError.notFound('That member is not part of this workspace.');
    if (target.role === 'owner') throw ApiError.conflict('Transfer ownership before removing an owner.');

    await db.run(`UPDATE org_members SET status = 'removed' WHERE org_id = ? AND user_id = ?`, [orgId, userId]);
    await writeAudit(db, {
      orgId,
      actorId: auth.userId,
      action: 'member.removed',
      entityType: 'user',
      entityId: userId,
    });

    return { members: await listMembers(db, orgId) };
  });
}

async function listMembers(db: Database, orgId: string): Promise<TeamMember[]> {
  const rows = await db.all<{
    user_id: string;
    name: string;
    email: string;
    role: Role;
    status: string;
    created_at: string;
  }>(
    `SELECT m.user_id, u.name, u.email, m.role, m.status, m.created_at
       FROM org_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.org_id = ? AND m.status <> 'removed'
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, m.created_at`,
    [orgId],
  );

  return rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    joinedAt: row.created_at,
  }));
}
