/**
 * Schema migrations for the local SQLite runtime (development, tests and the
 * zero-cost AppJet Free deployment).
 *
 * The authoritative production schema for Supabase Postgres lives in
 * `supabase/migrations/`. Table and column names are kept identical so the
 * repository layer can move between the two without changing call sites.
 */

export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  {
    id: '0001_foundation',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        auth_provider TEXT NOT NULL DEFAULT 'local',
        provider_user_id TEXT,
        name TEXT NOT NULL,
        avatar_url TEXT,
        country TEXT,
        locale TEXT NOT NULL DEFAULT 'en',
        timezone TEXT,
        platform_role TEXT NOT NULL DEFAULT 'user'
          CHECK (platform_role IN ('user', 'moderator', 'admin')),
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'suspended', 'deleted')),
        email_verified_at TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_provider
        ON users (auth_provider, provider_user_id)
        WHERE provider_user_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        active_org_id TEXT,
        user_agent TEXT,
        ip_hash TEXT,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        last_seen_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id, expires_at);

      CREATE TABLE IF NOT EXISTS profiles (
        user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        headline TEXT,
        bio TEXT,
        experience_level TEXT,
        goals_json TEXT NOT NULL DEFAULT '[]',
        skills_json TEXT NOT NULL DEFAULT '[]',
        interests_json TEXT NOT NULL DEFAULT '[]',
        onboarding_step INTEGER NOT NULL DEFAULT 0,
        onboarding_completed_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orgs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        owner_id TEXT NOT NULL REFERENCES users (id),
        plan_code TEXT NOT NULL DEFAULT 'free',
        country TEXT,
        currency TEXT NOT NULL DEFAULT 'GBP',
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'suspended', 'archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS org_members (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('invited', 'active', 'removed')),
        invited_by TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (org_id, user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_org_members_user ON org_members (user_id, status);

      CREATE TABLE IF NOT EXISTS plans (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price_month_minor INTEGER NOT NULL DEFAULT 0,
        price_year_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'GBP',
        tagline TEXT,
        features_json TEXT NOT NULL DEFAULT '[]',
        quotas_json TEXT NOT NULL DEFAULT '{}',
        is_public INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS subscriptions (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        plan_code TEXT NOT NULL REFERENCES plans (code),
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')),
        provider TEXT NOT NULL DEFAULT 'internal',
        provider_ref TEXT,
        period_start TEXT,
        period_end TEXT,
        cancel_at TEXT,
        seats INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_subscriptions_org ON subscriptions (org_id, status);

      CREATE TABLE IF NOT EXISTS entitlements (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        feature_key TEXT NOT NULL,
        limit_value INTEGER NOT NULL,
        used_value INTEGER NOT NULL DEFAULT 0,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (org_id, feature_key, period_start)
      );

      CREATE TABLE IF NOT EXISTS usage_events (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL,
        user_id TEXT,
        feature_key TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        model TEXT,
        tokens_in INTEGER,
        tokens_out INTEGER,
        ref_type TEXT,
        ref_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_usage_org ON usage_events (org_id, created_at);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        org_id TEXT,
        actor_id TEXT,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id TEXT,
        meta_json TEXT,
        ip_hash TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs (org_id, created_at);

      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `,
  },
  {
    id: '0002_profiles_country',
    sql: `
      ALTER TABLE profiles ADD COLUMN country TEXT;
    `,
  },
  {
    id: '0003_assistant',
    sql: `
      CREATE TABLE IF NOT EXISTS assistant_threads (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT 'New conversation',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_threads_owner
        ON assistant_threads (org_id, user_id, updated_at);

      CREATE TABLE IF NOT EXISTS assistant_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES assistant_threads (id) ON DELETE CASCADE,
        org_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        intent TEXT,
        payload_json TEXT,
        provider TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_messages_thread
        ON assistant_messages (thread_id, created_at);
    `,
  },
  {
    id: '0004_growth_modules',
    sql: `
      CREATE TABLE IF NOT EXISTS business_plans (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        offer TEXT NOT NULL,
        audience TEXT NOT NULL,
        currency TEXT NOT NULL,
        hours_per_week INTEGER NOT NULL,
        budget INTEGER NOT NULL,
        experience TEXT NOT NULL,
        doc_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_business_plans_org
        ON business_plans (org_id, created_at);

      CREATE TABLE IF NOT EXISTS opportunity_runs (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        input_json TEXT NOT NULL,
        matches_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_opportunity_runs_org
        ON opportunity_runs (org_id, created_at);

      CREATE TABLE IF NOT EXISTS content_pieces (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        channel TEXT NOT NULL,
        topic TEXT NOT NULL,
        tone TEXT NOT NULL,
        goal TEXT NOT NULL,
        title TEXT NOT NULL,
        hook TEXT NOT NULL,
        body TEXT NOT NULL,
        hashtags_json TEXT NOT NULL,
        cta TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_content_pieces_org
        ON content_pieces (org_id, created_at);
    `,
  },
  {
    id: '0005_sites',
    sql: `
      CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        offer TEXT NOT NULL,
        audience TEXT NOT NULL,
        tone TEXT NOT NULL,
        currency TEXT NOT NULL,
        price INTEGER NOT NULL DEFAULT 0,
        doc_json TEXT NOT NULL,
        html TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sites_org ON sites (org_id, created_at);
    `,
  },
  {
    id: '0006_products_marketplace',
    sql: `
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        topic TEXT NOT NULL,
        audience TEXT NOT NULL,
        tone TEXT NOT NULL,
        currency TEXT NOT NULL,
        price INTEGER NOT NULL DEFAULT 0,
        doc_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_org ON products (org_id, created_at);

      CREATE TABLE IF NOT EXISTS marketplace_listings (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL UNIQUE REFERENCES products (id) ON DELETE CASCADE,
        seller_org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        price_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL,
        commission_bps INTEGER NOT NULL DEFAULT 1500,
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'paused')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_listings_status
        ON marketplace_listings (status, created_at);

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL REFERENCES marketplace_listings (id) ON DELETE CASCADE,
        buyer_org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        seller_org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        amount_minor INTEGER NOT NULL,
        commission_minor INTEGER NOT NULL,
        seller_net_minor INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'paid'
          CHECK (status IN ('paid', 'refunded')),
        created_at TEXT NOT NULL,
        UNIQUE (listing_id, buyer_org_id)
      );

      CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders (buyer_org_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders (seller_org_id, created_at);

      CREATE TABLE IF NOT EXISTS ledger_entries (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        order_id TEXT REFERENCES orders (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('sale', 'commission', 'purchase')),
        amount_minor INTEGER NOT NULL,
        currency TEXT NOT NULL,
        description TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_ledger_org ON ledger_entries (org_id, created_at);
    `,
  },
  {
    id: '0007_automations',
    sql: `
      CREATE TABLE IF NOT EXISTS automations (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        goal TEXT NOT NULL,
        trigger TEXT NOT NULL,
        channel TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        doc_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_automations_org ON automations (org_id, created_at);
    `,
  },
  {
    id: '0008_billing',
    sql: `
      CREATE TABLE IF NOT EXISTS plan_change_requests (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
        requested_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        from_plan TEXT NOT NULL,
        to_plan TEXT NOT NULL,
        cycle TEXT NOT NULL CHECK (cycle IN ('month', 'year')),
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'approved', 'declined', 'canceled')),
        amount_minor INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'GBP',
        note TEXT,
        decided_by TEXT REFERENCES users (id) ON DELETE SET NULL,
        decided_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plan_changes_org
        ON plan_change_requests (org_id, created_at);
    `,
  },
];
