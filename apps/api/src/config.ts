import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Works for both src/config.ts (tsx) and dist/config.js (node). */
export const repoRoot = resolve(here, '../../..');

function optional(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : '';
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = optional(name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const nodeEnv = optional('NODE_ENV') || 'development';
const dataDir = optional('DATA_DIR') || resolve(repoRoot, 'data');

const ownerPassword = optional('FAZZY_CLIPS_OWNER_PASSWORD') || optional('OWNER_PASSWORD');

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: numberFromEnv('PORT', 3000),
  host: optional('HOST') || '0.0.0.0',
  dataDir,
  dbFile: optional('DATABASE_FILE') || resolve(dataDir, 'fazzy.db'),
  mediaDir: optional('MEDIA_DIR') || resolve(dataDir, 'media'),
  workDir: optional('WORK_DIR') || resolve(dataDir, 'work'),
  fontsDir: resolve(repoRoot, 'apps/api/assets/fonts'),
  webDist: resolve(repoRoot, 'apps/web/dist'),
  appName: 'FAZZY CLIPS AI',
  version: '1.0.0',
  sessionTtlDays: 30,
  cookieName: 'fazzy_session',
  ownerEmail: (optional('FAZZY_CLIPS_OWNER_EMAIL') || optional('OWNER_EMAIL') || 'owner@fazzyclips.local').toLowerCase(),
  ownerPassword,
  /** AI provider (OpenAI-compatible). Optional: without it the local analysis pipeline still produces real clips. */
  openaiApiKey: optional('OPENAI_API_KEY'),
  openaiBaseUrl: (optional('OPENAI_BASE_URL') || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  transcribeModel: optional('OPENAI_TRANSCRIBE_MODEL') || 'whisper-1',
  chatModel: optional('OPENAI_CHAT_MODEL') || 'gpt-4o-mini',
  ffmpegPath: optional('FFMPEG_PATH') || 'ffmpeg',
  ffprobePath: optional('FFPROBE_PATH') || 'ffprobe',
  maxUploadMb: numberFromEnv('MAX_UPLOAD_MB', 1024),
  maxDurationSec: numberFromEnv('MAX_DURATION_SEC', 3600),
  clipWidth: numberFromEnv('CLIP_WIDTH', 1080),
  clipHeight: numberFromEnv('CLIP_HEIGHT', 1920),
  maxClipsPerVideo: numberFromEnv('MAX_CLIPS_PER_VIDEO', 8),
  maxClipsCap: 12,
} as const;

export type AppConfig = typeof config;

export function hasWebBuild(): boolean {
  return existsSync(resolve(config.webDist, 'index.html'));
}

export function aiConfigured(): boolean {
  return config.openaiApiKey.length > 0;
}

/** The owner login is active once a password of at least 8 characters is configured. */
export function ownerSetupState(): { configured: boolean; reason: string | null } {
  if (!config.ownerPassword) {
    return {
      configured: false,
      reason:
        'Owner password not configured. Add FAZZY_CLIPS_OWNER_PASSWORD (at least 8 characters) in Settings → Environment variables, then restart the app.',
    };
  }
  if (config.ownerPassword.length < 8) {
    return {
      configured: false,
      reason: 'FAZZY_CLIPS_OWNER_PASSWORD must be at least 8 characters long.',
    };
  }
  return { configured: true, reason: null };
}
