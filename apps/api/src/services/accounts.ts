import type { OrgSummary, Plan, Role, SessionPayload, ProfileSummary, ExperienceLevel } from '@moneva/shared';
import { FREE_PLAN_CODE, ROLE_PERMISSIONS, getPlan } from '@moneva/shared';
import type { Database } from '../db.js';
import { newId, uniqueSlug } from '../lib/security.js';
import { ensureEntitlements, writeAudit } from './entitlements.js';

export type UserRow = {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  platform_role: string;
  status: string;
  created_at: string;
};

export type OrgRow = {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  plan_code: string;
  currency: string;
  status: string;
};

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

function parseList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function profileCompletion(profile: ProfileRow | null): number {
  if (!profile) return 0;
  const checks = [
    Boolean(profile.headline && profile.headline.trim().length > 2),
    Boolean(profile.experience_level),
    parseList(profile.goals_json).length > 0,
    parseList(profile.skills_json).length > 0,
    Boolean(profile.country),
    Boolean(profile.bio && profile.bio.trim().length > 10),
  ];
  const done = checks.filter(Boolean).length;
  return Math.round((done / checks.length) * 100);
}

export function toProfileSummary(profile: ProfileRow | null): ProfileSummary {
  return {
    headline: profile?.headline ?? null,
    bio: profile?.bio ?? null,
    country: profile?.country ?? null,
    experienceLevel: (profile?.experience_level as ExperienceLevel | null) ?? null,
    goals: parseList(profile?.goals_json),
    skills: parseList(profile?.skills_json),
    onboardingStep: profile?.onboarding_step ?? 0,
    onboardingCompletedAt: profile?.onboarding_completed_at ?? null,
    completion: profileCompletion(profile),
  };
}

export async function ensureProfile(db: Database, userId: string): Promise<ProfileRow> {
  const existing = await db.get<ProfileRow>('SELECT * FROM profiles WHERE user_id = ?', [userId]);
  if (existing) return existing;
  await db.run(
    `INSERT INTO profiles (user_id, goals_json, skills_json, interests_json, onboarding_step, updated_at)
     VALUES (?, '[]', '[]', '[]', 0, ?)`,
    [userId, new Date().toISOString()],
  );
  return (await db.get<ProfileRow>('SELECT * FROM profiles WHERE user_id = ?', [userId]))!;
}

export async function listUserOrgs(db: Database, userId: string): Promise<OrgSummary[]> {
  const rows = await db.all<OrgRow & { role: Role }>(
    `SELECT o.id, o.name, o.slug, o.owner_id, o.plan_code, o.currency, o.status, m.role
       FROM org_members m
       JOIN orgs o ON o.id = m.org_id
      WHERE m.user_id = ? AND m.status = 'active' AND o.status = 'active'
      ORDER BY m.created_at ASC`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    planCode: row.plan_code,
    currency: row.currency,
  }));
}

export async function createOrgForOwner(
  db: Database,
  input: { name: string; currency: string; ownerId: string; planCode?: string },
): Promise<OrgSummary> {
  const planCode = input.planCode ?? FREE_PLAN_CODE;
  const orgId = newId();
  const now = new Date().toISOString();

  let slug = uniqueSlug(input.name);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await db.get<{ id: string }>('SELECT id FROM orgs WHERE slug = ?', [slug]);
    if (!clash) break;
    slug = uniqueSlug(input.name);
  }

  await db.run(
    `INSERT INTO orgs (id, name, slug, owner_id, plan_code, currency, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [orgId, input.name, slug, input.ownerId, planCode, input.currency, now, now],
  );
  await db.run(
    `INSERT INTO org_members (id, org_id, user_id, role, status, created_at)
     VALUES (?, ?, ?, 'owner', 'active', ?)`,
    [newId(), orgId, input.ownerId, now],
  );
  await db.run(
    `INSERT INTO subscriptions (id, org_id, plan_code, status, provider, period_start, period_end, created_at, updated_at)
     VALUES (?, ?, ?, 'active', 'internal', ?, ?, ?, ?)`,
    [newId(), orgId, planCode, now, null, now, now],
  );
  await ensureEntitlements(db, orgId, planCode);
  await writeAudit(db, {
    orgId,
    actorId: input.ownerId,
    action: 'org.created',
    entityType: 'org',
    entityId: orgId,
    meta: { name: input.name, planCode },
  });

  return { id: orgId, name: input.name, slug, role: 'owner', planCode, currency: input.currency };
}

export async function membershipRole(db: Database, orgId: string, userId: string): Promise<Role | null> {
  const row = await db.get<{ role: Role }>(
    `SELECT role FROM org_members WHERE org_id = ? AND user_id = ? AND status = 'active'`,
    [orgId, userId],
  );
  return row?.role ?? null;
}

export async function buildSessionPayload(
  db: Database,
  userId: string,
  activeOrgId: string | null,
): Promise<SessionPayload> {
  const user = await db.get<UserRow>(
    'SELECT id, email, name, avatar_url, platform_role, status, created_at FROM users WHERE id = ? AND deleted_at IS NULL',
    [userId],
  );
  if (!user) throw new Error('user_not_found');

  const profile = await ensureProfile(db, userId);
  const orgs = await listUserOrgs(db, userId);

  const chosen = orgs.find((org) => org.id === activeOrgId) ?? orgs[0] ?? null;
  let plan: Plan | null = null;
  let entitlements: SessionPayload['entitlements'] = [];

  if (chosen) {
    plan = getPlan(chosen.planCode);
    entitlements = await ensureEntitlements(db, chosen.id, chosen.planCode);
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatar_url,
      platformRole: user.platform_role,
      createdAt: user.created_at,
    },
    profile: toProfileSummary(profile),
    orgs,
    activeOrgId: chosen?.id ?? null,
    activeRole: chosen?.role ?? null,
    permissions: chosen ? [...ROLE_PERMISSIONS[chosen.role]] : [],
    plan,
    entitlements,
  };
}
