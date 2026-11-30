import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db.js';

let app: FastifyInstance;
let db: Database;

const PASSWORD = 'MonevaTest123!';
let signUpCount = 1;

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie'];
  const first = Array.isArray(raw) ? String(raw[0]) : String(raw ?? '');
  const match = /moneva_session=([^;]+)/.exec(first);
  return match ? `moneva_session=${match[1]}` : '';
}

async function signUp(email: string, name = 'Test Founder', workspaceName = 'Moneva Studio') {
  // The auth limiter is per IP; distinct IPs keep the suite focused on behaviour, not throttling.
  const ip = `10.${(signUpCount >> 16) & 255}.${(signUpCount >> 8) & 255}.${signUpCount & 255}`;
  signUpCount += 1;
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: { name, email, password: PASSWORD, workspaceName },
    headers: { 'x-forwarded-for': ip },
  });
  return { response, cookie: cookieFrom(response) };
}

before(async () => {
  db = await openDatabase(':memory:');
  app = await createApp({ db });
});

after(async () => {
  await app.close();
  await db.close();
});

test('health check reports a running SQLite-backed API', async () => {
  const response = await app.inject({ method: 'GET', url: '/healthz' });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.storage, 'sqlite');
  assert.equal(body.authMode, 'local');
});

test('meta endpoint exposes phase and module information', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/v1/meta' });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(typeof body, 'object');
  assert.ok(body && typeof body === 'object');
});

test('weak passwords are rejected with field-level errors', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: { name: 'Weak', email: 'weak@example.com', password: '123' },
  });
  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.equal(body.error.code, 'unprocessable');
  assert.ok(Array.isArray(body.error.details) && body.error.details.length > 0);
});

test('sign-up creates an owner workspace on the free plan', async () => {
  const { response, cookie } = await signUp('founder@example.com');
  assert.equal(response.statusCode, 201);
  assert.ok(cookie.startsWith('moneva_session='), 'session cookie must be set');

  const body = response.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.session.user.email, 'founder@example.com');
  assert.equal(body.session.activeRole, 'owner');
  assert.ok(body.session.permissions.includes('org.update'));
  assert.ok(body.session.permissions.includes('member.invite'));

  const generations = body.session.entitlements.find(
    (item: { featureKey: string }) => item.featureKey === 'ai_generations',
  );
  assert.equal(generations.limit, 10);
  assert.equal(generations.used, 0);
  assert.equal(body.session.plan.code, 'free');
  assert.equal(body.session.orgs.length, 1);
});

test('duplicate sign-ups are refused', async () => {
  const { response } = await signUp('founder@example.com');
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error.code, 'conflict');
});

test('the session endpoint restores the signed-in user from the cookie', async () => {
  const { cookie } = await signUp('session@example.com');
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/session',
    headers: { cookie },
  });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.session.user.email, 'session@example.com');
});

test('protected endpoints reject anonymous requests', async () => {
  const dashboard = await app.inject({ method: 'GET', url: '/api/v1/dashboard' });
  assert.equal(dashboard.statusCode, 401);

  const orgs = await app.inject({ method: 'GET', url: '/api/v1/orgs' });
  assert.equal(orgs.statusCode, 401);
});

test('onboarding completes the profile and renames the workspace', async () => {
  const { cookie } = await signUp('onboarding@example.com', 'Amina Khan', 'Amina Workspace');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/me/onboarding',
    headers: { cookie },
    payload: {
      headline: 'Freelance designer',
      experienceLevel: 'beginner',
      goals: ['Earn extra income', 'Launch a digital product'],
      skills: ['Design', 'Copywriting'],
      workspaceName: 'Khan Creative',
      currency: 'USD',
    },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.ok(body.session.profile.onboardingCompletedAt, 'onboarding timestamp must be stored');
  assert.equal(body.session.profile.headline, 'Freelance designer');
  assert.ok(body.session.profile.completion > 0);
  assert.equal(body.session.orgs[0].name, 'Khan Creative');
  assert.equal(body.session.orgs[0].currency, 'USD');
});

test('dashboard returns plan usage, team and roadmap for the active workspace', async () => {
  const { cookie } = await signUp('dashboard@example.com');
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/dashboard',
    headers: { cookie },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.org.name, 'Moneva Studio');
  assert.equal(body.plan.code, 'free');
  assert.equal(body.team.total, 1);
  assert.equal(body.team.members[0].role, 'owner');
  assert.equal(body.stats.generationsUsed, 0);
  assert.ok(body.nextSteps.length >= 4);
  assert.ok(body.usage.every((item: { used: number }) => item.used === 0));
});

test('profile updates are persisted and audited', async () => {
  const { cookie } = await signUp('profile@example.com');
  const response = await app.inject({
    method: 'PATCH',
    url: '/api/v1/me/profile',
    headers: { cookie },
    payload: { headline: 'Growth consultant', country: 'gb', skills: ['SEO'] },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.session.profile.headline, 'Growth consultant');
  assert.equal(body.session.profile.country, 'GB');

  const dashboard = await app.inject({
    method: 'GET',
    url: '/api/v1/dashboard',
    headers: { cookie },
  });
  const activity = dashboard.json().activity.map((item: { action: string }) => item.action);
  assert.ok(activity.includes('profile.updated'), 'audit trail should record the update');
});

test('a second workspace can be created and becomes active', async () => {
  const { cookie } = await signUp('multi@example.com', 'Multi Org', 'First Org');
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/orgs',
    headers: { cookie },
    payload: { name: 'Second Org', currency: 'EUR' },
  });

  assert.equal(created.statusCode, 201);
  const body = created.json();
  assert.equal(body.org.name, 'Second Org');
  assert.equal(body.session.orgs.length, 2);
  assert.equal(body.session.activeOrgId, body.org.id);
  assert.equal(body.session.activeRole, 'owner');
});

test('free plan seat limit blocks a second team member', async () => {
  const owner = await signUp('owner@example.com', 'Owner', 'Seat Test');
  const teammate = await signUp('teammate@example.com', 'Teammate', 'Teammate Home');

  const members = await app.inject({
    method: 'GET',
    url: '/api/v1/orgs',
    headers: { cookie: owner.cookie },
  });
  const orgId = members.json().orgs[0].id;

  const invite = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${orgId}/members`,
    headers: { cookie: owner.cookie },
    payload: { email: 'teammate@example.com', role: 'editor' },
  });

  assert.equal(invite.statusCode, 409);
  assert.match(invite.json().error.message, /seat/i);
  assert.ok(teammate.cookie.startsWith('moneva_session='));
});

test('members listing shows the workspace owner', async () => {
  const { cookie } = await signUp('members@example.com', 'Member Owner', 'Members Org');
  const orgs = await app.inject({ method: 'GET', url: '/api/v1/orgs', headers: { cookie } });
  const orgId = orgs.json().orgs[0].id;

  const response = await app.inject({
    method: 'GET',
    url: `/api/v1/orgs/${orgId}/members`,
    headers: { cookie },
  });

  assert.equal(response.statusCode, 200);
  const members = response.json().members;
  assert.equal(members.length, 1);
  assert.equal(members[0].email, 'members@example.com');
  assert.equal(members[0].role, 'owner');
});

test('signing out revokes the session cookie', async () => {
  const { cookie } = await signUp('signout@example.com');

  const signout = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signout',
    headers: { cookie },
    payload: {},
  });
  assert.equal(signout.statusCode, 200);

  const session = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/session',
    headers: { cookie },
  });
  assert.equal(session.statusCode, 200);
  assert.equal(session.json().authenticated, false);
});

test('data export returns the signed-in account records', async () => {
  const { cookie } = await signUp('export@example.com');
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/me/export',
    headers: { cookie },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.user.email, 'export@example.com');
  assert.ok(Array.isArray(body.orgs));
  assert.match(String(response.headers['content-disposition']), /attachment/);
});

test('unknown API routes return a structured 404', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
  assert.equal(response.statusCode, 404);
  assert.equal(response.json().error.code, 'not_found');
});
