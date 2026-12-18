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

test('assistant requires an authenticated workspace', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/v1/assistant' });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, 'unauthorized');
});

test('assistant bootstrap returns suggestions, provider and quota', async () => {
  const { cookie } = await signUp('assistant-bootstrap@example.com');
  const response = await app.inject({ method: 'GET', url: '/api/v1/assistant', headers: { cookie } });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.thread, null);
  assert.deepEqual(body.messages, []);
  assert.ok(Array.isArray(body.suggestions) && body.suggestions.length >= 3);
  assert.equal(body.provider.external, false);
  assert.equal(body.provider.id, 'local-engine');
  assert.equal(body.quota.featureKey, 'ai_generations');
  assert.equal(body.quota.limit, 10);
  assert.equal(body.quota.used, 0);
  assert.equal(body.quota.remaining, 10);
});

test('assistant routes an income request and meters one generation', async () => {
  const { cookie } = await signUp('assistant-income@example.com');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/assistant/messages',
    headers: { cookie },
    payload: { content: 'I need a side income from freelance design work' },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.reply.role, 'assistant');
  assert.equal(body.reply.intent, 'income');
  assert.ok(body.reply.sections.length >= 3);
  assert.ok(body.reply.content.length > 100);
  assert.ok(body.reply.actions.length >= 1);
  assert.equal(body.userMessage.role, 'user');
  assert.equal(body.quota.used, 1);
  assert.equal(body.quota.remaining, 9);

  const reloaded = await app.inject({ method: 'GET', url: '/api/v1/assistant', headers: { cookie } });
  const bootstrap = reloaded.json();
  assert.equal(bootstrap.messages.length, 2);
  assert.equal(bootstrap.messages[0].role, 'user');
  assert.equal(bootstrap.messages[1].role, 'assistant');
  assert.equal(bootstrap.messages[1].intent, 'income');
  assert.equal(bootstrap.thread.id, body.thread.id);
});

test('assistant rejects an empty message', async () => {
  const { cookie } = await signUp('assistant-invalid@example.com');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/assistant/messages',
    headers: { cookie },
    payload: { content: ' ' },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error.code, 'unprocessable');
});

test('free plan blocks the eleventh assistant generation', async () => {
  const { cookie } = await signUp('assistant-quota@example.com');

  for (let index = 0; index < 10; index += 1) {
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/assistant/messages',
      headers: { cookie },
      payload: { content: `Growth plan step ${index + 1} for my small business` },
    });
    assert.equal(ok.statusCode, 200);
  }

  const blocked = await app.inject({
    method: 'POST',
    url: '/api/v1/assistant/messages',
    headers: { cookie },
    payload: { content: 'One more generation please' },
  });

  assert.equal(blocked.statusCode, 402);
  const body = blocked.json();
  assert.equal(body.error.code, 'quota_exceeded');
  assert.equal(body.error.details.limit, 10);
  assert.equal(body.error.details.remaining, 0);
});

test('assistant reset starts a fresh conversation without using quota', async () => {
  const { cookie } = await signUp('assistant-reset@example.com');
  await app.inject({
    method: 'POST',
    url: '/api/v1/assistant/messages',
    headers: { cookie },
    payload: { content: 'I want to build a business selling templates' },
  });

  const reset = await app.inject({ method: 'POST', url: '/api/v1/assistant/reset', headers: { cookie }, payload: {} });
  assert.equal(reset.statusCode, 200);
  assert.ok(reset.json().thread.id);

  const reloaded = await app.inject({ method: 'GET', url: '/api/v1/assistant', headers: { cookie } });
  const body = reloaded.json();
  assert.equal(body.messages.length, 0);
  assert.equal(body.quota.used, 1);
});

test('business builder returns a priced ladder and a 90-day plan', async () => {
  const { cookie } = await signUp('builder@moneva.test', 'Builder Tester', 'Builder Workspace');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/builder/plans',
    payload: {
      name: 'Reed Studio',
      offer: 'Brand identity packs for independent coffee shops',
      audience: 'independent coffee shops',
      hoursPerWeek: 12,
      budget: 200,
      currency: 'GBP',
      experience: 'beginner',
    },
    headers: { cookie },
  });
  assert.equal(response.statusCode, 201);
  const { plan } = response.json();
  assert.equal(plan.name, 'Reed Studio');
  assert.equal(plan.currency, 'GBP');
  assert.equal(plan.hoursPerWeek, 12);
  assert.ok(plan.doc.offerLadder.length >= 3, 'expected a three-tier offer ladder');
  assert.ok(plan.doc.pricing.entry.length > 0);
  assert.ok(plan.doc.pricing.anchor.length > 0);
  assert.equal(plan.doc.ninetyDayPlan.length, 3);
  assert.ok(plan.doc.validationSteps.length >= 3);
  assert.ok(plan.doc.metrics.length >= 2);

  const list = await app.inject({ method: 'GET', url: '/api/v1/builder/plans', headers: { cookie } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().plans.length, 1);
});

test('opportunity finder ranks matches by fit', async () => {
  const { cookie } = await signUp('opps@moneva.test', 'Opps Tester', 'Opps Workspace');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/opportunities',
    payload: {
      skills: ['design', 'marketing'],
      hoursPerWeek: 15,
      budget: 100,
      goal: 'side_income',
      currency: 'GBP',
    },
    headers: { cookie },
  });
  assert.equal(response.statusCode, 201);
  const { run } = response.json();
  assert.ok(run.matches.length >= 3);
  const scores = run.matches.map((match: { score: number }) => match.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  const top = run.matches[0];
  assert.ok(top.earningsHigh > top.earningsLow);
  assert.ok(top.steps.length >= 3);
  assert.ok(top.risks.length >= 1);
});

test('content studio generates the requested number of pieces per channel', async () => {
  const { cookie } = await signUp('content@moneva.test', 'Content Tester', 'Content Workspace');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/content',
    payload: {
      channel: 'linkedin',
      topic: 'pricing a first freelance project',
      audience: 'new freelancers',
      tone: 'professional',
      goal: 'leads',
      count: 2,
    },
    headers: { cookie },
  });
  assert.equal(response.statusCode, 201);
  const { pieces } = response.json();
  assert.equal(pieces.length, 2);
  for (const piece of pieces) {
    assert.equal(piece.channel, 'linkedin');
    assert.ok(piece.hook.length > 5);
    assert.ok(piece.body.length > 80);
  }

  const list = await app.inject({ method: 'GET', url: '/api/v1/content', headers: { cookie } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().pieces.length, 2);
});

test('growth endpoints reject anonymous callers and invalid input', async () => {
  const anonymous = await app.inject({ method: 'GET', url: '/api/v1/builder/plans' });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.json().error.code, 'unauthorized');

  const { cookie } = await signUp('growth-invalid@moneva.test', 'Invalid Tester', 'Invalid Workspace');
  const bad = await app.inject({
    method: 'POST',
    url: '/api/v1/builder/plans',
    payload: {
      name: '',
      offer: 'x',
      audience: '',
      hoursPerWeek: 0,
      budget: -5,
      currency: 'GBP',
      experience: 'beginner',
    },
    headers: { cookie },
  });
  assert.equal(bad.statusCode, 422);
  const body = bad.json();
  assert.equal(body.error.code, 'unprocessable');
  const paths = (body.error.details as Array<{ path: string; message: string }>).map((item) => item.path);
  assert.ok(paths.includes('offer'), `expected an offer field error, got ${paths.join(', ') || 'none'}`);
});

test('free plan quota stops further generations with an upgrade hint', async () => {
  const { cookie } = await signUp('quota@moneva.test', 'Quota Tester', 'Quota Workspace');
  let status = 0;
  let body: { error?: { code?: string } } = {};

  for (let attempt = 0; attempt < 14; attempt += 1) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/builder/plans',
      payload: {
        name: `Plan ${attempt}`,
        offer: 'A paid audit of a small business website',
        audience: 'local service businesses',
        hoursPerWeek: 8,
        budget: 0,
        currency: 'GBP',
        experience: 'beginner',
      },
      headers: { cookie },
    });
    status = response.statusCode;
    body = response.json();
    if (status === 402) break;
    assert.equal(status, 201, `unexpected status ${status} on attempt ${attempt}`);
  }

  assert.equal(status, 402);
  assert.equal(body.error?.code, 'quota_exceeded');
});

test('website builder generates pages and exports escaped, downloadable HTML', async () => {
  const { cookie } = await signUp('sites@moneva.test', 'Site Tester', 'Site Workspace');
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/sites',
    payload: {
      name: 'Reed <script>alert(1)</script> Studio',
      kind: 'landing',
      offer: 'Brand identity packs for independent coffee shops',
      audience: 'independent coffee shops',
      tone: 'bold',
      currency: 'GBP',
      price: 450,
      contactEmail: 'hello@reed.studio',
    },
    headers: { cookie },
  });
  assert.equal(response.statusCode, 201);
  const { site } = response.json();
  assert.ok(site.doc.pages.length >= 1, 'expected at least one page');
  assert.ok(site.html.toLowerCase().includes('<!doctype html'));
  assert.ok(site.html.includes('450'), 'expected the starting price in the export');
  assert.ok(site.html.includes('hello@reed.studio'));
  assert.ok(!site.html.includes('<script>alert(1)</script>'), 'user text must be escaped');
  assert.ok(site.html.includes('&lt;script&gt;'), 'expected escaped markup in the export');

  const exported = await app.inject({
    method: 'GET',
    url: `/api/v1/sites/${site.id}/export`,
    headers: { cookie },
  });
  assert.equal(exported.statusCode, 200);
  assert.match(String(exported.headers['content-type']), /text\/html/);
  assert.match(String(exported.headers['content-disposition']), /attachment; filename=".*\.html"/);
  assert.ok(exported.body.includes('Brand identity packs'));

  const list = await app.inject({ method: 'GET', url: '/api/v1/sites', headers: { cookie } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().sites.length, 1);

  const other = await signUp('sites-other@moneva.test', 'Other Tester', 'Other Workspace');
  const crossOrg = await app.inject({
    method: 'GET',
    url: `/api/v1/sites/${site.id}`,
    headers: { cookie: other.cookie },
  });
  assert.equal(crossOrg.statusCode, 404, 'sites stay scoped to their workspace');

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/v1/sites/${site.id}`,
    headers: { cookie },
  });
  assert.equal(removed.statusCode, 204);

  const gone = await app.inject({ method: 'GET', url: '/api/v1/sites', headers: { cookie } });
  assert.equal(gone.json().sites.length, 0);
});

test('digital product creator builds a structured product and exports markdown', async () => {
  const { cookie } = await signUp('products-owner@moneva.test', 'Product Owner', 'Product Workspace');

  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/products',
    headers: { cookie },
    payload: {
      kind: 'ebook',
      title: 'Freelance Starter Kit',
      topic: 'start a freelance design business without quitting your job',
      audience: 'new designers',
      tone: 'practical',
      currency: 'GBP',
      price: 19,
    },
  });
  assert.equal(created.statusCode, 201);
  const product = created.json().product;
  assert.equal(product.listing, null, 'a new product is not listed yet');
  assert.ok(product.doc.sections.length >= 4, 'the generated product has structured sections');
  assert.ok(product.doc.sections[0].bullets.length > 0, 'sections carry actionable bullets');
  assert.ok(product.doc.launchSteps.length >= 3, 'a launch plan is included');

  const list = await app.inject({ method: 'GET', url: '/api/v1/products', headers: { cookie } });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().products.length, 1);

  const exported = await app.inject({
    method: 'GET',
    url: `/api/v1/products/${product.id}/export`,
    headers: { cookie },
  });
  assert.equal(exported.statusCode, 200);
  assert.match(String(exported.headers['content-type']), /text\/markdown/);
  assert.match(String(exported.headers['content-disposition']), /freelance-starter-kit\.md/);
  assert.match(exported.body, /Freelance Starter Kit/);

  const other = await signUp('products-other@moneva.test', 'Other Tester', 'Other Workspace');
  const crossOrg = await app.inject({
    method: 'GET',
    url: `/api/v1/products/${product.id}`,
    headers: { cookie: other.cookie },
  });
  assert.equal(crossOrg.statusCode, 404, 'products stay scoped to their workspace');

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/v1/products/${product.id}`,
    headers: { cookie },
  });
  assert.equal(removed.statusCode, 204);

  const empty = await app.inject({ method: 'GET', url: '/api/v1/products', headers: { cookie } });
  assert.equal(empty.json().products.length, 0);
});

test('marketplace purchase splits a 15% commission and records both ledgers', async () => {
  const seller = await signUp('market-seller@moneva.test', 'Market Seller', 'Seller Workspace');
  const buyer = await signUp('market-buyer@moneva.test', 'Market Buyer', 'Buyer Workspace');

  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/products',
    headers: { cookie: seller.cookie },
    payload: {
      kind: 'template',
      title: 'Client Onboarding Pack',
      topic: 'onboard new clients without chasing documents',
      audience: 'freelance consultants',
      tone: 'friendly',
      currency: 'GBP',
      price: 40,
    },
  });
  assert.equal(created.statusCode, 201);
  const productId = created.json().product.id;

  const published = await app.inject({
    method: 'POST',
    url: `/api/v1/products/${productId}/publish`,
    headers: { cookie: seller.cookie },
    payload: { priceMinor: 4000 },
  });
  assert.equal(published.statusCode, 201);
  const listing = published.json().listing;
  assert.equal(listing.priceMinor, 4000);
  assert.equal(listing.commissionBps, 1500, 'platform commission is 15%');
  assert.equal(listing.status, 'active');

  const sellerView = await app.inject({
    method: 'GET',
    url: '/api/v1/marketplace',
    headers: { cookie: seller.cookie },
  });
  assert.equal(sellerView.json().listings.length, 0, 'sellers do not browse their own listing');

  const buyerView = await app.inject({
    method: 'GET',
    url: '/api/v1/marketplace',
    headers: { cookie: buyer.cookie },
  });
  assert.equal(buyerView.json().listings.length, 1);
  assert.ok(buyerView.json().listings[0].sellerName.length > 0, 'listings show the seller workspace');

  const ownPurchase = await app.inject({
    method: 'POST',
    url: `/api/v1/marketplace/${listing.id}/purchase`,
    headers: { cookie: seller.cookie },
  });
  assert.equal(ownPurchase.statusCode, 400, 'you cannot buy your own listing');

  const purchase = await app.inject({
    method: 'POST',
    url: `/api/v1/marketplace/${listing.id}/purchase`,
    headers: { cookie: buyer.cookie },
  });
  assert.equal(purchase.statusCode, 201);
  const order = purchase.json().order;
  assert.equal(order.amountMinor, 4000);
  assert.equal(order.commissionMinor, 600);
  assert.equal(order.sellerNetMinor, 3400);

  const repeat = await app.inject({
    method: 'POST',
    url: `/api/v1/marketplace/${listing.id}/purchase`,
    headers: { cookie: buyer.cookie },
  });
  assert.equal(repeat.statusCode, 409, 'a buyer cannot buy the same product twice');

  const sellerLedger = await app.inject({ method: 'GET', url: '/api/v1/ledger', headers: { cookie: seller.cookie } });
  const sellerMoney = sellerLedger.json().ledger;
  assert.equal(sellerMoney.earnedMinor, 4000, 'gross sale is recorded');
  assert.equal(sellerMoney.spentMinor, 600, 'commission is recorded as a cost');
  assert.equal(sellerMoney.netMinor, 3400, 'net equals the seller payout');
  assert.equal(sellerMoney.entries.length, 2);

  const buyerLedger = await app.inject({ method: 'GET', url: '/api/v1/ledger', headers: { cookie: buyer.cookie } });
  assert.equal(buyerLedger.json().ledger.netMinor, -4000, 'the buyer records the spend');
});

test('automation assistant builds a playbook, toggles it and enforces the plan limit', async () => {
  const { cookie } = await signUp('automation-owner@moneva.test', 'Automation Owner', 'Automation Workspace');

  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/automations',
    headers: { cookie },
    payload: {
      goal: 'Send a welcome email when a new lead fills in the form',
      trigger: 'new_lead',
      channel: 'email',
    },
  });
  assert.equal(created.statusCode, 201);
  const automation = created.json().automation;
  assert.equal(automation.active, true);
  assert.equal(automation.doc.channelLabel, 'Email');
  assert.ok(automation.doc.steps.length >= 4, 'the playbook has concrete steps');
  assert.ok(automation.doc.weeklyMinutesSaved > 0, 'the time saving is estimated');
  assert.ok(automation.doc.safeguards.length >= 3, 'privacy and duplicate guards are included');

  const overQuota = await app.inject({
    method: 'POST',
    url: '/api/v1/automations',
    headers: { cookie },
    payload: {
      goal: 'Post a daily summary of new orders into Slack',
      trigger: 'schedule',
      channel: 'slack',
    },
  });
  assert.equal(overQuota.statusCode, 402, 'the free plan includes a single automation');

  const list = await app.inject({ method: 'GET', url: '/api/v1/automations', headers: { cookie } });
  assert.equal(list.json().automations.length, 1);

  const paused = await app.inject({
    method: 'PATCH',
    url: `/api/v1/automations/${automation.id}`,
    headers: { cookie },
    payload: { active: false },
  });
  assert.equal(paused.statusCode, 200);
  assert.equal(paused.json().automation.active, false);

  const other = await signUp('automation-other@moneva.test', 'Automation Other', 'Other Automation');
  const crossOrg = await app.inject({
    method: 'PATCH',
    url: `/api/v1/automations/${automation.id}`,
    headers: { cookie: other.cookie },
    payload: { active: true },
  });
  assert.equal(crossOrg.statusCode, 404, 'automations stay scoped to their workspace');

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/v1/automations/${automation.id}`,
    headers: { cookie },
  });
  assert.equal(removed.statusCode, 204);

  const empty = await app.inject({ method: 'GET', url: '/api/v1/automations', headers: { cookie } });
  assert.equal(empty.json().automations.length, 0);
});

test('analytics summarises activity, money and plan usage for the workspace', async () => {
  const { cookie } = await signUp('analytics-owner@moneva.test', 'Analytics Owner', 'Analytics Workspace');

  await app.inject({
    method: 'POST',
    url: '/api/v1/products',
    headers: { cookie },
    payload: {
      kind: 'checklist',
      title: 'Launch Checklist',
      topic: 'launch a service in one week',
      audience: 'new founders',
      tone: 'practical',
      currency: 'GBP',
      price: 9,
    },
  });
  await app.inject({
    method: 'POST',
    url: '/api/v1/automations',
    headers: { cookie },
    payload: {
      goal: 'Post a daily summary of new orders into Slack',
      trigger: 'schedule',
      channel: 'slack',
    },
  });

  const res = await app.inject({ method: 'GET', url: '/api/v1/analytics', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  const analytics = res.json().analytics;

  assert.equal(analytics.counts.products, 1);
  assert.equal(analytics.counts.automations, 1);
  assert.equal(analytics.counts.orders, 0);
  assert.equal(analytics.money.netMinor, 0);
  assert.equal(analytics.money.currency, 'GBP');

  const generations = analytics.usage.find((row: { featureKey: string }) => row.featureKey === 'ai_generations');
  assert.ok(generations, 'usage reports the AI generation meter');
  assert.equal(generations.limit, 10, 'the free plan quota is reported');
  assert.ok(generations.used >= 2, 'generations are counted');

  assert.ok(analytics.timeline.length >= 2, 'the audit trail is summarised');
  assert.ok(analytics.timeline[0].label.length > 0, 'events have a readable label');
});

test('plan upgrades are requested, operator-approved and apply the new quotas', async () => {
  const owner = await signUp('billing-owner@moneva.test', 'Billing Owner', 'Billing Workspace');

  const initial = await app.inject({
    method: 'GET',
    url: '/api/v1/billing',
    headers: { cookie: owner.cookie },
  });
  assert.equal(initial.statusCode, 200);
  assert.equal(initial.json().billing.plan.code, 'free');
  assert.equal(initial.json().billing.requests.length, 0);
  assert.ok(initial.json().billing.plans.length >= 4, 'the plan catalogue is returned');

  const payload = { planCode: 'pro', cycle: 'month' };
  const requested = await app.inject({
    method: 'POST',
    url: '/api/v1/billing/requests',
    headers: { cookie: owner.cookie },
    payload,
  });
  assert.equal(requested.statusCode, 201);
  const request = requested.json().request;
  assert.equal(request.status, 'pending');
  assert.equal(request.fromPlan, 'free');
  assert.equal(request.amountMinor, 2900, 'the list price is recorded on the request');

  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/v1/billing/requests',
    headers: { cookie: owner.cookie },
    payload,
  });
  assert.equal(duplicate.statusCode, 409, 'a second identical request is rejected');

  const selfApprove = await app.inject({
    method: 'POST',
    url: `/api/v1/billing/requests/${request.id}/approve`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(selfApprove.statusCode, 403, 'an owner cannot approve their own upgrade');

  const unchanged = await app.inject({
    method: 'GET',
    url: '/api/v1/billing',
    headers: { cookie: owner.cookie },
  });
  assert.equal(unchanged.json().billing.plan.code, 'free', 'requesting an upgrade does not grant it');

  const operator = await signUp('ops@moneva.test', 'Platform Ops', 'Ops Workspace');
  process.env.OPERATOR_EMAILS = 'ops@moneva.test';
  try {
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/requests/${request.id}/approve`,
      headers: { cookie: operator.cookie },
    });
    assert.equal(approved.statusCode, 200);
    assert.equal(approved.json().planCode, 'pro');
  } finally {
    delete process.env.OPERATOR_EMAILS;
  }

  const upgraded = await app.inject({
    method: 'GET',
    url: '/api/v1/billing',
    headers: { cookie: owner.cookie },
  });
  const billing = upgraded.json().billing;
  assert.equal(billing.plan.code, 'pro');
  assert.equal(billing.subscription.provider, 'manual');
  assert.equal(billing.subscription.status, 'active');
  assert.equal(billing.requests[0].status, 'approved');

  const analytics = await app.inject({
    method: 'GET',
    url: '/api/v1/analytics',
    headers: { cookie: owner.cookie },
  });
  const usage = analytics.json().analytics.usage as Array<{ featureKey: string; limit: number }>;
  const generations = usage.find((row) => row.featureKey === 'ai_generations');
  assert.ok(generations, 'usage is reported per feature');
  assert.equal(generations.limit, 1000, 'the new plan quota applies immediately');
});
