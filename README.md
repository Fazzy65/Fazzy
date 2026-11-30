# MONEVA AI

An AI-powered business ecosystem for ordinary people: find an income opportunity, validate it, build a
website, create digital products, sell them, automate the follow-up and watch the numbers. Mobile-first and
usable on iPhone, Android, tablet and desktop.

Everything here runs on free and open-source infrastructure. There are no paid APIs, no paid services and no
paid deployment in the current build.

## Status

Phase 1 (foundation) through Phase 7 (monetisation requests) are implemented and covered by API tests.
Nothing is deployed: no public URL exists yet, by request.

## Stack

| Layer     | Choice                                                                 |
| --------- | ---------------------------------------------------------------------- |
| Frontend  | React 18, TypeScript, Vite, React Router, hand-written CSS design system |
| Backend   | Node, Fastify, Zod validation, typed SQL layer                          |
| Shared    | `packages/shared` — types, Zod schemas, plan catalogue, permissions     |
| Storage   | SQLite by default (zero cost, file-based), PostgreSQL/Supabase ready    |
| Auth      | Local scrypt password hashing + HTTP-only session cookies; Supabase Auth can be enabled |
| AI        | Pluggable provider layer with a free deterministic provider built in    |
| Monorepo  | npm workspaces                                                         |

## Repository layout

```
apps/web            Vite + React client (served by the API in production)
apps/api            Fastify API, services, SQLite migrations, tests
packages/shared     Contracts shared by client and server
data/               Local SQLite database file (git-ignored)
```

## Quick start

```bash
npm install          # install workspaces
npm run build        # build the web client into apps/web/dist
npm start            # serve API + built client on http://localhost:8787
npm test             # API test suite (node:test)
npm run typecheck    # tsc --noEmit across workspaces
npm run dev          # API with watch + Vite dev server
```

`npm start` serves the prebuilt client, so run `npm run build` after changing frontend code.

## Environment variables

All optional for local development; the app starts with safe defaults.

| Variable                     | Purpose                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `PORT`                       | API port (default `8787`)                                       |
| `HOST`                       | Bind address (default `0.0.0.0`)                                |
| `DATABASE_FILE`              | SQLite file path (default `data/moneva.db`)                     |
| `SESSION_SECRET`             | Required in production, min 24 chars                            |
| `AUTH_MODE`                  | `local`, `supabase` or `both` (auto-detected)                   |
| `SUPABASE_URL`               | Supabase project URL — enables Supabase auth                    |
| `SUPABASE_ANON_KEY`          | Supabase anon key                                               |
| `AI_API_KEY`                 | Optional user-supplied key for a hosted model                   |
| `OPERATOR_EMAILS`            | Comma-separated emails allowed to approve plan changes          |

Never commit real secrets. Add them in Settings → Environment variables.

## Features

| Module                  | What it does                                                                 |
| ----------------------- | ---------------------------------------------------------------------------- |
| Accounts & profiles     | Signup, sign-in, sessions, profile edits, password change, onboarding        |
| Workspaces & roles      | Multi-tenant orgs with owner/admin/member/viewer roles and permissions       |
| AI Business Builder     | Business idea, positioning, offer, pricing and 30-day plan from a prompt     |
| Income Opportunity Finder | Scored opportunities by skill, budget and time, with first-step guidance   |
| Website & App Builder   | Generated multi-section sites, editable copy, publish/unpublish             |
| AI Content Studio       | Channel-aware copy generation with tone and audience controls               |
| Digital Product Creator | Products, pricing, sales copy, markdown export                              |
| Marketplace             | Public listings, orders, 15% commission recorded on each sale               |
| AI Automation Assistant | Goal → trigger/channel automation plans, toggle and delete                  |
| Business Analytics      | Usage vs plan quota, revenue, activity timeline                             |
| Subscription system     | Plan catalogue, quota enforcement, upgrade requests, operator approval      |
| Central AI Assistant    | Chat panel that routes requests to the right module                         |

## API overview

Base path `/api/v1`. All mutating routes require a session cookie and same-origin requests.

| Method | Path                          | Purpose                                    |
| ------ | ----------------------------- | ------------------------------------------ |
| GET    | `/healthz`                    | Liveness, storage kind, auth mode          |
| GET    | `/meta`                       | App metadata and feature flags             |
| GET    | `/plans`                      | Public plan catalogue                      |
| POST   | `/auth/signup`                | Create account + first workspace           |
| POST   | `/auth/signin` `/auth/signout`| Session lifecycle                          |
| GET    | `/auth/session`               | Current user, plan, entitlements           |
| GET    | `/dashboard`                  | Aggregated workspace overview              |
| POST   | `/assistant`                  | Central assistant routing                  |
| POST   | `/businesses`                 | AI business blueprint                      |
| POST   | `/opportunities`              | Opportunity matches                        |
| GET    | `/opportunities`              | Saved matches                              |
| POST   | `/content`                    | Content generation                         |
| GET    | `/sites` `POST /sites`        | List / generate websites                   |
| PATCH  | `/sites/:id`                  | Edit or publish a site                     |
| GET    | `/products` `POST /products`  | List / create digital products             |
| PATCH  | `/products/:id`               | Edit product                               |
| POST   | `/products/:id/listings`      | Publish to marketplace                     |
| GET    | `/marketplace`                | Public listings                            |
| POST   | `/marketplace/:id/purchase`   | Record an order with commission            |
| GET    | `/automations` `POST /automations` | List / create automations              |
| PATCH  | `/automations/:id`            | Toggle automation                          |
| GET    | `/analytics`                  | Usage, revenue and activity                |
| GET    | `/billing`                    | Plan, subscription and request history     |
| POST   | `/billing/requests`           | Request a paid plan                        |
| DELETE | `/billing/requests/:id`       | Cancel a pending request                   |
| POST   | `/billing/requests/:id/approve` | Operator approves (plan activates)       |
| POST   | `/billing/requests/:id/decline` | Operator declines                        |

## Data model

`users`, `sessions`, `orgs`, `org_members`, `plans`, `subscriptions`, `plan_change_requests`,
`entitlements`, `usage_events`, `audit_log`, `businesses`, `opportunities`, `content_pieces`, `sites`,
`products`, `listings`, `marketplace_orders`, `automations`.

Migrations are plain SQL statements in `apps/api/src/schema.ts` and are applied idempotently at boot, so a
fresh database needs no manual setup.

## Monetisation

- Free tier with enforced monthly quotas (AI generations, websites, products, automations, seats).
- Paid tiers: Starter £9, Pro £29, Business £99 per month, with discounted yearly pricing.
- Marketplace commission of 15% recorded on each order.
- Upgrade requests are provider-agnostic: a user requests a plan, nothing is charged, and a MONEVA operator
  approves it. Approval flips the workspace plan, upserts a `manual` subscription and re-seeds entitlements so
  new quotas apply immediately. A payment provider (Stripe, Paddle, Lemon Squeezy) can later approve requests
  from a webhook without changing this flow.

## Security model

- Scrypt password hashing with per-user salts; sessions are opaque tokens stored server-side and sent as
  HTTP-only, SameSite=Lax cookies.
- Every workspace route re-checks membership and role permission server-side; the client never decides access.
- All input validated with Zod; SQL uses parameter binding throughout.
- Cross-origin state-changing requests are rejected, responses carry hardened security headers, and API bodies
  are capped at 1 MB.
- AI output is untrusted: generated copy is sanitised before it is stored or rendered.
- Role-based access: owner, admin, member, viewer, with a shared permission matrix in `packages/shared`.
- Audit log records authentication, billing and destructive actions.

## Testing

```bash
npm test        # node:test API suite (auth, tenancy, quotas, modules, billing)
npm run typecheck
npm run build
```

## Known limitations

- Not deployed, so there is no public URL yet.
- Supabase is optional and not connected in this build; local auth and SQLite are used.
- AI runs on the built-in free deterministic provider. A hosted model can be plugged into
  `apps/api/src/services/ai/provider.ts` without touching pages.
- Payments are manual approvals; no card processing or provider webhook is wired up.
- No service worker, so the installable app has no offline caching.

## Roadmap

1. Payment provider webhooks to replace manual approval.
2. Supabase Postgres migration path for multi-region scale.
3. Team invitations and seat management UI.
4. Public marketplace storefronts and payouts.
5. Deployment once you approve publishing.
