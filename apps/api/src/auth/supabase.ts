import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';

export type SupabaseUser = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
};

type SupabaseUserResponse = {
  id?: unknown;
  email?: unknown;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
};

/**
 * Verifies a Supabase access token by asking Supabase who it belongs to.
 * The token is never trusted locally, and no service-role key is required:
 * only the public anon key and the user's own token are used.
 */
export async function verifySupabaseToken(accessToken: string): Promise<SupabaseUser> {
  if (!config.supabaseConfigured) {
    throw ApiError.serviceUnavailable(
      'Supabase is not connected yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings → Environment variables.',
    );
  }

  let response: Response;
  try {
    response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw ApiError.serviceUnavailable('Could not reach Supabase to verify your session. Try again shortly.');
  }

  if (response.status === 401 || response.status === 403) {
    throw ApiError.unauthorized('That Supabase session is invalid or expired. Sign in again.');
  }
  if (!response.ok) {
    throw ApiError.serviceUnavailable('Supabase rejected the session check. Try again shortly.');
  }

  const body = (await response.json()) as SupabaseUserResponse;
  const id = typeof body.id === 'string' ? body.id : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!id || !email) {
    throw ApiError.unauthorized('Supabase returned an incomplete account. Sign in again.');
  }

  const metadata = body.user_metadata ?? {};
  const rawName = metadata['full_name'] ?? metadata['name'] ?? email.split('@')[0];
  const rawAvatar = metadata['avatar_url'];
  const name = typeof rawName === 'string' && rawName.trim().length >= 2 ? rawName.trim().slice(0, 80) : email.split('@')[0]!;

  return {
    id,
    email,
    name,
    avatarUrl: typeof rawAvatar === 'string' && rawAvatar.startsWith('http') ? rawAvatar : null,
  };
}
