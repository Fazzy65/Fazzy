import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const explicitSecret = optional('SESSION_SECRET');
const databaseFile = optional('DATABASE_FILE') || resolve(repoRoot, 'data/moneva.db');

/**
 * Production needs a strong signing secret. Instead of refusing to boot when an
 * operator has not configured one, generate a random secret once and persist it
 * next to the database so restarts keep existing sessions valid. An explicitly
 * provided secret is always used as-is.
 */
function resolveSessionSecret(): string {
  if (explicitSecret) return explicitSecret;
  const secretFile = resolve(dirname(databaseFile), '.session-secret');
  try {
    if (existsSync(secretFile)) {
      const saved = readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 24) return saved;
    }
    const generated = randomBytes(48).toString('base64url');
    mkdirSync(dirname(secretFile), { recursive: true });
    writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return randomBytes(48).toString('base64url');
  }
}

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(optional('PORT') || 8787),
  host: optional('HOST') || '0.0.0.0',
  databaseFile,
  sessionSecret: resolveSessionSecret(),
  sessionSecretSource: explicitSecret ? 'environment' : 'generated',
  sessionTtlDays: 30,
  authMode: resolveAuthMode(),
  supabaseConfigured,
  supabaseUrl,
  supabaseAnonKey,
  aiProviderConfigured: Boolean(optional('AI_API_KEY')),
  publicBaseUrl: optional('PUBLIC_BASE_URL'),
  googleSiteVerification: optional('GOOGLE_SITE_VERIFICATION'),
  webDist: resolve(repoRoot, 'apps/web/dist'),
  repoRoot,
  appName: 'MONEVA AI',
  version: '0.1.0',
  phase: 'Phase 1 — Foundation',
};

export const hasWebBuild = (): boolean => existsSync(config.webDist);

/**
 * A generated secret keeps production bootable with zero configuration; a secret
 * supplied by the operator must still be long enough to be meaningful.
 */
export function assertRuntimeConfig(): void {
  if (explicitSecret.length > 0 && explicitSecret.length < 24) {
    throw new Error(
      'SESSION_SECRET must be at least 24 characters. Update it in Settings → Environment variables, or remove it to let the app generate one.',
    );
  }
}
