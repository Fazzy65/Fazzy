import type { FastifyInstance } from 'fastify';
import { deleteAccountSchema, onboardingSchema, updateProfileSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth } from '../http.js';
import { buildSessionPayload, ensureProfile } from '../services/accounts.js';
import { createOrgForOwner, listUserOrgs } from '../services/accounts.js';
import { revokeAllSessions } from '../services/sessions.js';
import { writeAudit } from '../services/entitlements.js';
import { clearSessionCookie } from '../services/sessions.js';

type ProfileRow = {
  headline: string | null;
  bio: string | null;
  country: string | null;
  experience_level: string | null;
  goals_json: string;
  skills_json: string;
  onboarding_step: number;
  onboarding_completed_at: string | null;
};

export async function registerAccountRoutes(app: FastifyInstance, db: Database): Promise<void> {
  app.patch('/me/profile', async (request) => {
    const auth = await requireAuth(db, request);
    const body = parseBody(updateProfileSchema, request.body);
    await ensureProfile(db, auth.userId);

    if (body.name) {
      await db.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [
        body.name,
        new Date().toISOString(),
        auth.userId,
      ]);
    }

    const current = (await db.get<ProfileRow>('SELECT * FROM profiles WHERE user_id = ?', [auth.userId]))!;
    await db.run(
      `UPDATE profiles SET
         headline = ?, bio = ?, country = ?, experience_level = ?,
         goals_json = ?, skills_json = ?, updated_at = ?
       WHERE user_id = ?`,
      [
        body.headline ?? current.headline,
        body.bio ?? current.bio,
        body.country ?? current.country,
        body.experienceLevel ?? current.experience_level,
        body.goals ? JSON.stringify(body.goals) : current.goals_json,
        body.skills ? JSON.stringify(body.skills) : current.skills_json,
        new Date().toISOString(),
        auth.userId,
      ],
    );

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'profile.updated',
      entityType: 'profile',
      entityId: auth.userId,
    });

    return { session: await buildSessionPayload(db, auth.userId, auth.activeOrgId) };
  });

  app.post('/me/onboarding', async (request) => {
    const auth = await requireAuth(db, request);
    const body = parseBody(onboardingSchema, request.body);
    const profile = await ensureProfile(db, auth.userId);

    const goals = body.goals ?? [];
    const skills = body.skills ?? [];

    await db.run(
      `UPDATE profiles SET
         headline = ?, experience_level = ?,
         goals_json = ?, skills_json = ?,
         onboarding_step = 3, onboarding_completed_at = ?, updated_at = ?
       WHERE user_id = ?`,
      [
        body.headline ?? profile.headline,
        body.experienceLevel ?? profile.experience_level,
        JSON.stringify(goals.length ? goals : JSON.parse(profile.goals_json)),
        JSON.stringify(skills.length ? skills : JSON.parse(profile.skills_json)),
        new Date().toISOString(),
        new Date().toISOString(),
        auth.userId,
      ],
    );

    let activeOrgId = auth.activeOrgId;
    const orgs = await listUserOrgs(db, auth.userId);
    const active = orgs.find((org) => org.id === activeOrgId) ?? orgs[0];

    if (active && body.workspaceName) {
      await db.run('UPDATE orgs SET name = ?, updated_at = ? WHERE id = ?', [
        body.workspaceName,
        new Date().toISOString(),
        active.id,
      ]);
    }
    if (active && body.currency) {
      await db.run('UPDATE orgs SET currency = ?, updated_at = ? WHERE id = ?', [
        body.currency,
        new Date().toISOString(),
        active.id,
      ]);
    }
    if (!active && body.workspaceName) {
      const created = await createOrgForOwner(db, {
        name: body.workspaceName,
        currency: body.currency ?? 'GBP',
        ownerId: auth.userId,
      });
      activeOrgId = created.id;
    } else if (active) {
      activeOrgId = active.id;
    }

    await writeAudit(db, {
      orgId: activeOrgId,
      actorId: auth.userId,
      action: 'onboarding.completed',
      entityType: 'profile',
      entityId: auth.userId,
      meta: { goals, skills },
    });

    return { session: await buildSessionPayload(db, auth.userId, activeOrgId) };
  });

  /** GDPR-style export: every record we hold about the signed-in user. */
  app.get('/me/export', async (request, reply) => {
    const auth = await requireAuth(db, request);
    const user = await db.get('SELECT id, email, name, country, locale, created_at FROM users WHERE id = ?', [auth.userId]);
    const profile = await db.get('SELECT * FROM profiles WHERE user_id = ?', [auth.userId]);
    const orgs = await listUserOrgs(db, auth.userId);
    const sessions = await db.all(
      'SELECT id, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      [auth.userId],
    );
    const audit = await db.all(
      'SELECT action, entity_type, created_at FROM audit_logs WHERE actor_id = ? ORDER BY created_at DESC LIMIT 200',
      [auth.userId],
    );

    reply.header('Content-Disposition', `attachment; filename="moneva-account-${auth.userId}.json"`);
    return { exportedAt: new Date().toISOString(), user, profile, orgs, sessions, activity: audit };
  });

  app.delete('/me', async (request, reply) => {
    const auth = await requireAuth(db, request);
    parseBody(deleteAccountSchema, request.body);

    const ownedOrgs = await db.all<{ id: string; owner_id: string }>(
      `SELECT o.id, o.owner_id FROM orgs o
        JOIN org_members m ON m.org_id = o.id
       WHERE m.user_id = ? AND m.role = 'owner' AND m.status = 'active'`,
      [auth.userId],
    );
    for (const org of ownedOrgs) {
      const otherOwners = await db.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM org_members WHERE org_id = ? AND role = 'owner' AND user_id <> ? AND status = 'active'`,
        [org.id, auth.userId],
      );
      if ((otherOwners?.count ?? 0) === 0) {
        throw ApiError.conflict(
          'Transfer ownership of your workspace to another member, or delete the workspace first. This protects shared data.',
        );
      }
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE users SET email = ?, name = 'Deleted account', password_hash = NULL, status = 'deleted',
              avatar_url = NULL, country = NULL, deleted_at = ?, updated_at = ?
        WHERE id = ?`,
      [`deleted+${auth.userId}@invalid.local`, now, now, auth.userId],
    );
    await db.run(
      `UPDATE profiles SET headline = NULL, bio = NULL, goals_json = '[]', skills_json = '[]', updated_at = ? WHERE user_id = ?`,
      [now, auth.userId],
    );
    await db.run(`UPDATE org_members SET status = 'removed' WHERE user_id = ?`, [auth.userId]);
    await revokeAllSessions(db, auth.userId);

    await writeAudit(db, {
      orgId: null,
      actorId: null,
      action: 'account.deleted',
      entityType: 'user',
      entityId: auth.userId,
    });

    clearSessionCookie(reply);
    return { ok: true };
  });
}
