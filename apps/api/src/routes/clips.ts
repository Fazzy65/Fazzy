import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db.js';
import { ApiError } from '../http.js';
import { normalizeHashtags } from '../metadata.js';
import { toClip } from '../serialize.js';
import { removeClipFile } from '../storage.js';
import { sendFileRange } from '../stream.js';

interface ClipRow {
  id: string;
  project_id: string;
  idx: number;
  title: string;
  caption: string;
  hashtags: string;
  platform: string;
  description: string;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  score: number;
  reason: string;
  quote: string;
  file_path: string | null;
  size_bytes: number;
  width: number | null;
  height: number | null;
  status: string;
  error: string | null;
  warnings: string;
  created_at: string;
  updated_at: string;
  project_title?: string;
}

const CLIP_SELECT = `
  SELECT c.*, p.title AS project_title
  FROM clips c JOIN projects p ON p.id = c.project_id
`;

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  caption: z.string().trim().max(300).optional(),
  description: z.string().trim().max(600).optional(),
  hashtags: z.union([z.array(z.string().max(40)).max(15), z.string().max(300)]).optional(),
  platform: z.enum(['tiktok', 'youtube_shorts', 'instagram_reels']).optional(),
});

async function loadClip(db: Database, id: string): Promise<ClipRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return db.get<ClipRow>(`${CLIP_SELECT} WHERE c.id = ?`, [id]);
}

function asciiDownloadName(title: string, fallback: string): string {
  const cleaned = title
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${cleaned || fallback}.mp4`;
}

export function registerClipRoutes(api: FastifyInstance, db: Database): void {
  /* ── Clip library ──────────────────────────────────────────────────── */
  api.get('/clips', async (request) => {
    const query = (request.query ?? {}) as { projectId?: string; limit?: string; offset?: string };
    const limitParsed = Number(query.limit ?? 100);
    const limit = Number.isFinite(limitParsed) ? Math.max(1, Math.min(200, Math.trunc(limitParsed))) : 100;
    const offsetParsed = Number(query.offset ?? 0);
    const offset = Number.isFinite(offsetParsed) ? Math.max(0, Math.trunc(offsetParsed)) : 0;
    const params: Array<string | number> = [];
    let where = "WHERE c.status = 'done'";
    if (typeof query.projectId === 'string' && /^[0-9a-f-]{36}$/i.test(query.projectId)) {
      where += ' AND c.project_id = ?';
      params.push(query.projectId);
    }
    const rows = await db.all(`${CLIP_SELECT} ${where} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`, [
      ...params,
      limit,
      offset,
    ]);
    const countRow = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM clips c ${where.replaceAll('c.', '')}`,
      params,
    );
    return { clips: rows.map(toClip), total: Number(countRow?.n ?? rows.length), limit, offset };
  });

  /* ── Clip detail ───────────────────────────────────────────────────── */
  api.get('/clips/:id', async (request) => {
    const { id } = request.params as { id: string };
    const clip = await loadClip(db, id);
    if (!clip) throw new ApiError(404, 'not_found', 'That clip does not exist.');
    return { clip: toClip({ ...clip }) };
  });

  /* ── Rename / edit metadata ────────────────────────────────────────── */
  api.patch('/clips/:id', async (request) => {
    const { id } = request.params as { id: string };
    const clip = await loadClip(db, id);
    if (!clip) throw new ApiError(404, 'not_found', 'That clip does not exist.');
    const parsed = patchSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(422, 'invalid_input', 'Check the clip fields and try again.');
    }
    const updates: string[] = [];
    const params: Array<string | number> = [];
    if (parsed.data.title !== undefined) {
      updates.push('title = ?');
      params.push(parsed.data.title);
    }
    if (parsed.data.caption !== undefined) {
      updates.push('caption = ?');
      params.push(parsed.data.caption);
    }
    if (parsed.data.description !== undefined) {
      updates.push('description = ?');
      params.push(parsed.data.description);
    }
    if (parsed.data.platform !== undefined) {
      updates.push('platform = ?');
      params.push(parsed.data.platform);
    }
    if (parsed.data.hashtags !== undefined) {
      const raw = Array.isArray(parsed.data.hashtags)
        ? parsed.data.hashtags
        : parsed.data.hashtags.split(/[\s,]+/).filter(Boolean);
      const hashtags = normalizeHashtags(raw);
      updates.push('hashtags = ?');
      params.push(JSON.stringify(hashtags));
    }
    if (updates.length === 0) {
      throw new ApiError(422, 'invalid_input', 'Nothing to update.');
    }
    updates.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id);
    await db.run(`UPDATE clips SET ${updates.join(', ')} WHERE id = ?`, params);
    const updated = await loadClip(db, id);
    return { clip: toClip({ ...(updated ?? {}) }) };
  });

  /* ── Delete a clip and its rendered file ───────────────────────────── */
  api.delete('/clips/:id', async (request) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, 'not_found', 'That clip does not exist.');
    const clip = await loadClip(db, id);
    if (!clip) return { ok: true };
    removeClipFile(clip.file_path);
    await db.run('DELETE FROM clips WHERE id = ?', [id]);
    return { ok: true };
  });

  /* ── Stream / download a finished clip ─────────────────────────────── */
  api.get('/clips/:id/file', async (request, reply) => {
    const { id } = request.params as { id: string };
    const clip = await loadClip(db, id);
    if (!clip) throw new ApiError(404, 'not_found', 'That clip does not exist.');
    if (clip.status !== 'done') {
      throw new ApiError(409, 'clip_not_ready', 'This clip is not finished rendering yet.');
    }
    if (!clip.file_path || !existsSync(clip.file_path)) {
      throw new ApiError(404, 'file_missing', 'The rendered clip file is no longer available.');
    }
    const query = (request.query ?? {}) as { download?: string };
    const download = query.download === '1' || query.download === 'true';
    await sendFileRange(
      request,
      reply,
      clip.file_path,
      'video/mp4',
      download ? { downloadName: asciiDownloadName(clip.title, 'fazzy-clip') } : {},
    );
    return reply;
  });
}
