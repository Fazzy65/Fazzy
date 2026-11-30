import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuthMode } from '@moneva/shared';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

function optional(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : '';
}

const supabaseUrl = optional('SUPABASE_URL');
const supabaseAnonKey = optional('SUPABASE_ANON_KEY');
const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

function resolveAuthMode(): AuthMode {
  const raw = optional('AUTH_MODE').toLowerCase();
  if (raw === 'local' || raw === 'supabase' || raw === 'both') {
    if (raw !== 'local' && !supabaseConfigured) return 'local';
    return raw;
  }
  return supabaseConfigured ? 'both' : 'local';
}

const nodeEnv = optional('NODE_ENV') || 'development';

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(optional('PORT') || 8787),
  host: optional('HOST') || '0.0.0.0',
  databaseFile: optional('DATABASE_FILE') || resolve(repoRoot, 'data/moneva.db'),
  sessionSecret: optional('SESSION_SECRET'),
  sessionTtlDays: 30,
  authMode: resolveAuthMode(),
  supabaseConfigured,
  supabaseUrl,
  supabaseAnonKey,
  aiProviderConfigured: Boolean(optional('AI_API_KEY')),
  webDist: resolve(repoRoot, 'apps/web/dist'),
  repoRoot,
  appName: 'MONEVA AI',
  version: '0.1.0',
  phase: 'Phase 1 — Foundation',
};

export const hasWebBuild = (): boolean => existsSync(config.webDist);

/**
 * In production a real secret is mandatory; in development a stable per-process
 * fallback keeps local runs frictionless without pretending to be secure.
 */
export function assertRuntimeConfig(): void {
  if (config.isProduction && config.sessionSecret.length < 24) {
    throw new Error(
      'SESSION_SECRET must be set to at least 24 characters in production. Add it in Settings → Environment variables.',
    );
  }
}
