import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply } from 'fastify';
import yazl from 'yazl';
import { z } from 'zod';
import { aiConfigured, config } from '../config.js';
import type { Database, SqlValue } from '../db.js';
import { probeMedia } from '../ffmpeg.js';
import { ApiError } from '../http.js';
import { resolvePublicHost, validateSourceUrl } from '../ingest.js';
import type { ProcessingQueue } from '../queue.js';
import { PROJECT_SELECT, toClip, toProject } from '../serialize.js';
import {
  projectDir,
  removeClipFile,
  removeProjectFiles,
  storageFreeBytes,
  storageUsageBytes,
} from '../storage.js';
import { sendFileRange } from '../stream.js';

interface ProjectRow {
  id: string;
  title: string;
  source_type: string;
  source_url: string | null;
  status: string;
  file_path: string | null;
}

const urlBodySchema = z.object({ url: z.string().trim().min(8).max(2048) });

function mimeForExt(path: string): string {
  const ext = extname(path).toLowerCase();
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/quicktime';
  return 'video/mp4';
}

function titleFromFilename(filename: string): string {
  const base = filename.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) return 'Untitled video';
  return base.slice(0, 80);
}

function asciiFilename(value: string, fallback: string): string {
  const cleaned = value
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

async function loadProject(db: Database, id: string): Promise<ProjectRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return db.get<ProjectRow>('SELECT * FROM projects WHERE id = ?', [id]);
}

export function registerProjectRoutes(api: FastifyInstance, db: Database, queue: ProcessingQueue): void {
  /* ── Dashboard summary ─────────────────────────────────────────────── */
  api.get('/dashboard', async () => {
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const totals = await db.get<Record<string, unknown>>(
      `SELECT
         (SELECT COUNT(*) FROM projects) AS total_projects,
         (SELECT COUNT(*) FROM projects WHERE status = 'done') AS videos_processed,
         (SELECT COUNT(*) FROM projects WHERE status = 'failed') AS failed_projects,
         (SELECT COUNT(*) FROM projects WHERE status IN ('queued', 'processing')) AS processing_projects,
         (SELECT COUNT(*) FROM clips WHERE status = 'done') AS clips_generated,
         (SELECT COUNT(*) FROM clips WHERE status = 'done' AND created_at >= ?) AS clips_last_7_days`,
      [weekAgo],
    );
    const recentProjects = await db.all(
      `${PROJECT_SELECT} ORDER BY p.created_at DESC LIMIT 6`,
    );
    const activeProjects = await db.all(
      `${PROJECT_SELECT} WHERE p.status IN ('queued', 'processing') ORDER BY p.created_at ASC`,
    );
    const num = (key: string): number => Number(totals?.[key] ?? 0);
    return {
      stats: {
        totalProjects: num('total_projects'),
        videosProcessed: num('videos_processed'),
        failedProjects: num('failed_projects'),
        processingProjects: num('processing_projects'),
        clipsGenerated: num('clips_generated'),
        clipsLast7Days: num('clips_last_7_days'),
        storageBytes: storageUsageBytes(),
        storageFreeBytes: storageFreeBytes(),
        aiConfigured: aiConfigured(),
      },
      recentProjects: recentProjects.map(toProject),
      activeProjects: activeProjects.map(toProject),
    };
  });

  /* ── Project list ──────────────────────────────────────────────────── */
  api.get('/projects', async (request) => {
    const query = (request.query ?? {}) as { status?: string; limit?: string; offset?: string };
    const filter = typeof query.status === 'string' ? query.status : 'all';
    const limitParsed = Number(query.limit ?? 50);
    const offsetParsed = Number(query.offset ?? 0);
    const limit = Number.isFinite(limitParsed) ? Math.max(1, Math.min(100, Math.trunc(limitParsed))) : 50;
    const offset = Number.isFinite(offsetParsed) ? Math.max(0, Math.trunc(offsetParsed)) : 0;
    let where = '';
    const params: SqlValue[] = [];
    if (filter === 'active') {
      where = "WHERE p.status IN ('queued', 'processing')";
    } else if (['done', 'failed', 'queued', 'processing'].includes(filter)) {
      where = 'WHERE p.status = ?';
      params.push(filter);
    }
    const rows = await db.all(
      `${PROJECT_SELECT} ${where} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    const countRow = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM projects p ${where}`, params);
    return { projects: rows.map(toProject), total: Number(countRow?.n ?? rows.length), limit, offset };
  });

  /* ── Upload a video file (multipart) ───────────────────────────────── */
  api.post('/projects/upload', async (request, reply) => {
    if (!request.isMultipart()) {
      throw new ApiError(415, 'unsupported_media_type', 'Upload the video as multipart/form-data.');
    }
    const maxBytes = config.maxUploadMb * 1024 * 1024;
    const declared = Number(request.headers['content-length'] ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes + 1024 * 1024) {
      throw new ApiError(413, 'file_too_large', `Video is larger than the ${config.maxUploadMb} MB limit.`);
    }
    let part;
    try {
      part = await request.file();
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new ApiError(413, 'file_too_large', `Video is larger than the ${config.maxUploadMb} MB limit.`);
      }
      throw new ApiError(400, 'upload_failed', 'The upload could not be read. Please try again.');
    }
    if (!part) throw new ApiError(422, 'missing_file', 'No video file was included in the upload.');

    const filename = (part.filename || 'video.mp4').trim().slice(0, 180) || 'video.mp4';
    const ext = extname(filename).toLowerCase();
    const mime = (part.mimetype || '').toLowerCase();
    const extOk = ['.mp4', '.mov', '.webm'].includes(ext) || (ext === '' && mime.startsWith('video/'));
    const mimeOk =
      mime === '' ||
      mime.startsWith('video/') ||
      mime === 'application/octet-stream' ||
      mime === 'binary/octet-stream';
    if (!extOk || !mimeOk) {
      part.file.resume();
      throw new ApiError(422, 'unsupported_format', 'Only MP4, MOV and WEBM video files are supported.');
    }

    const projectId = randomUUID();
    const sourceDir = projectDir(projectId, 'source');
    const tempPath = join(sourceDir, `upload-${randomUUID()}.part`);
    let bytes = 0;
    let overLimit = false;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          overLimit = true;
          callback(new ApiError(413, 'file_too_large', `Video is larger than the ${config.maxUploadMb} MB limit.`));
          return;
        }
        callback(null, chunk);
      },
    });
    try {
      await pipeline(part.file, limiter, createWriteStream(tempPath));
    } catch (error) {
      rmSync(sourceDir, { recursive: true, force: true });
      const code = (error as { code?: string }).code;
      if (overLimit || code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new ApiError(413, 'file_too_large', `Video is larger than the ${config.maxUploadMb} MB limit.`);
      }
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, 'upload_failed', 'The upload was interrupted. Please try again.');
    }
    if (overLimit || part.file.truncated) {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(413, 'file_too_large', `Video is larger than the ${config.maxUploadMb} MB limit.`);
    }
    if (bytes === 0) {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(422, 'empty_file', 'The uploaded file is empty.');
    }

    let probe;
    try {
      probe = await probeMedia(tempPath);
    } catch {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(422, 'invalid_video', 'That file could not be read as a video. Upload a valid MP4, MOV or WEBM file.');
    }
    if (!probe.hasVideo || probe.durationSec <= 0) {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(422, 'invalid_video', 'That file has no playable video track.');
    }
    if (probe.durationSec < 3) {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(422, 'video_too_short', 'The video is too short (under 3 seconds) to make clips from.');
    }
    if (probe.durationSec > config.maxDurationSec) {
      rmSync(sourceDir, { recursive: true, force: true });
      throw new ApiError(
        422,
        'video_too_long',
        `The video is longer than the ${Math.round(config.maxDurationSec / 60)} minute limit.`,
      );
    }

    const suffix = ext || (mime === 'video/webm' ? '.webm' : mime === 'video/quicktime' ? '.mov' : '.mp4');
    const finalPath = join(sourceDir, `source${suffix}`);
    const { moveToFinalPath } = await import('../ingest.js');
    await moveToFinalPath(tempPath, finalPath);
    const storedMime = mime.startsWith('video/') ? mime : mimeForExt(finalPath);
    const title = titleFromFilename(filename);
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO projects (id, title, source_type, source_url, original_name, mime, size_bytes, duration_sec, width, height, has_audio, file_path, status, stage, progress, error, generator, transcript_source, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'Queued', 0, NULL, NULL, NULL, ?, ?, NULL)`,
      [
        projectId,
        title,
        'upload',
        filename,
        storedMime,
        bytes,
        probe.durationSec,
        probe.width,
        probe.height,
        probe.hasAudio ? 1 : 0,
        finalPath,
        now,
        now,
      ],
    );
    await db.run('INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)', [
      projectId,
      now,
      'Queued',
      `Uploaded ${filename} (${(bytes / (1024 * 1024)).toFixed(1)} MB). Waiting in the processing queue.`,
      0,
    ]);
    queue.enqueue(projectId);
    const row = await db.get(`${PROJECT_SELECT} WHERE p.id = ?`, [projectId]);
    return reply.code(201).send({ project: toProject(row ?? {}) });
  });

  /* ── Create a project from a direct public media URL ───────────────── */
  api.post('/projects/url', async (request, reply) => {
    const parsed = urlBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(422, 'invalid_input', 'Paste a valid https:// link to a video file.');
    }
    const url = validateSourceUrl(parsed.data.url);
    await resolvePublicHost(url.hostname);
    const projectId = randomUUID();
    const lastSegment = url.pathname.split('/').filter(Boolean).pop() ?? url.hostname;
    let title = lastSegment;
    try {
      title = decodeURIComponent(lastSegment);
    } catch {
      /* keep raw segment */
    }
    title = titleFromFilename(title);
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO projects (id, title, source_type, source_url, original_name, mime, size_bytes, duration_sec, width, height, has_audio, file_path, status, stage, progress, error, generator, transcript_source, created_at, updated_at, completed_at)
       VALUES (?, ?, 'url', ?, '', '', 0, NULL, NULL, NULL, 1, NULL, 'queued', 'Queued', 0, NULL, NULL, NULL, ?, ?, NULL)`,
      [projectId, title, url.toString(), now, now],
    );
    await db.run('INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)', [
      projectId,
      now,
      'Queued',
      `Link accepted from ${url.hostname}. Waiting for the download to start.`,
      0,
    ]);
    queue.enqueue(projectId);
    const row = await db.get(`${PROJECT_SELECT} WHERE p.id = ?`, [projectId]);
    return reply.code(201).send({ project: toProject(row ?? {}) });
  });

  /* ── Project detail: project + clips + progress events ─────────────── */
  api.get('/projects/:id', async (request) => {
    const { id } = request.params as { id: string };
    const project = await loadProject(db, id);
    if (!project) throw new ApiError(404, 'not_found', 'That project does not exist.');
    const projectRow = await db.get(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
    const clips = await db.all('SELECT * FROM clips WHERE project_id = ? ORDER BY idx ASC', [id]);
    const eventsRaw = await db.all(
      'SELECT id, at, stage, message, progress FROM project_events WHERE project_id = ? ORDER BY id DESC LIMIT 80',
      [id],
    );
    return {
      project: toProject(projectRow ?? {}),
      clips: clips.map(toClip),
      events: eventsRaw.reverse().map((event) => ({
        id: Number(event.id),
        at: String(event.at ?? ''),
        stage: String(event.stage ?? ''),
        message: String(event.message ?? ''),
        progress: Number(event.progress ?? 0),
      })),
    };
  });

  /* ── Original source stream (for preview) ──────────────────────────── */
  api.get('/projects/:id/source', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = await loadProject(db, id);
    if (!project) throw new ApiError(404, 'not_found', 'That project does not exist.');
    if (!project.file_path) {
      throw new ApiError(409, 'source_not_ready', 'The original video has not been downloaded yet.');
    }
    const contentType = project.status ? mimeForExt(project.file_path) : 'video/mp4';
    await sendFileRange(request, reply, project.file_path, contentType);
    return reply;
  });

  /* ── Rename a project ──────────────────────────────────────────────── */
  api.patch('/projects/:id', async (request) => {
    const { id } = request.params as { id: string };
    const project = await loadProject(db, id);
    if (!project) throw new ApiError(404, 'not_found', 'That project does not exist.');
    const schema = z.object({ title: z.string().trim().min(1).max(120) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) throw new ApiError(422, 'invalid_input', 'Enter a title between 1 and 120 characters.');
    await db.run('UPDATE projects SET title = ?, updated_at = ? WHERE id = ?', [
      parsed.data.title,
      new Date().toISOString(),
      id,
    ]);
    const row = await db.get(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
    return { project: toProject(row ?? {}) };
  });

  /* ── Delete a project and every stored file ────────────────────────── */
  api.delete('/projects/:id', async (request) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, 'not_found', 'That project does not exist.');
    const project = await loadProject(db, id);
    if (!project) return { ok: true };
    await db.run('DELETE FROM projects WHERE id = ?', [id]);
    removeProjectFiles(id);
    return { ok: true };
  });

  /* ── Retry a failed / interrupted project ──────────────────────────── */
  api.post('/projects/:id/retry', async (request) => {
    const { id } = request.params as { id: string };
    const project = await loadProject(db, id);
    if (!project) throw new ApiError(404, 'not_found', 'That project does not exist.');
    if (project.status === 'queued' || project.status === 'processing') {
      throw new ApiError(409, 'already_running', 'This video is already queued or processing.');
    }
    const hasSource = Boolean(project.file_path && existsSync(project.file_path));
    const canRedownload = project.source_type === 'url' && Boolean(project.source_url);
    if (!hasSource && !canRedownload) {
      throw new ApiError(409, 'source_missing', 'The original video file is no longer available. Upload it again.');
    }
    const existingClips = await db.all<{ id: string; file_path: string | null }>(
      'SELECT id, file_path FROM clips WHERE project_id = ?',
      [id],
    );
    for (const clip of existingClips) removeClipFile(clip.file_path);
    await db.run('DELETE FROM clips WHERE project_id = ?', [id]);
    await db.run('DELETE FROM project_events WHERE project_id = ?', [id]);
    const now = new Date().toISOString();
    await db.run(
      "UPDATE projects SET status = 'queued', stage = 'Queued', progress = 0, error = NULL, generator = NULL, transcript_source = NULL, completed_at = NULL, updated_at = ? WHERE id = ?",
      [now, id],
    );
    await db.run('INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)', [
      id,
      now,
      'Queued',
      hasSource ? 'Retry requested. Waiting in the processing queue.' : 'Retry requested. The source will be downloaded again.',
      0,
    ]);
    queue.enqueue(id);
    const row = await db.get(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
    return { project: toProject(row ?? {}) };
  });

  /* ── Download all finished clips as a ZIP ──────────────────────────── */
  api.get('/projects/:id/clips.zip', async (request, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const project = await loadProject(db, id);
    if (!project) throw new ApiError(404, 'not_found', 'That project does not exist.');
    const clips = await db.all<{
      idx: number;
      title: string;
      file_path: string | null;
      status: string;
    }>("SELECT idx, title, file_path, status FROM clips WHERE project_id = ? AND status = 'done' ORDER BY idx ASC", [id]);
    const ready = clips.filter((clip) => clip.file_path && existsSync(clip.file_path));
    if (ready.length === 0) {
      throw new ApiError(404, 'no_clips', 'No finished clips are available to download yet.');
    }
    const zip = new yazl.ZipFile();
    const used = new Set<string>();
    for (const clip of ready) {
      let name = asciiFilename(clip.title || '', `clip-${clip.idx + 1}`).slice(0, 60);
      const base = name;
      let attempt = 1;
      while (used.has(name.toLowerCase())) {
        attempt += 1;
        name = `${base}-${attempt}`;
      }
      used.add(name.toLowerCase());
      zip.addFile(clip.file_path as string, `${name}.mp4`);
    }
    zip.end();
    const slug = asciiFilename(project.title, 'fazzy-clips');
    reply.header('content-type', 'application/zip');
    reply.header('content-disposition', `attachment; filename="${slug}-clips.zip"`);
    reply.header('cache-control', 'private, no-store');
    return reply.send(zip.outputStream);
  });
}

/** Removes empty clip folders left behind by failed uploads (best effort). */
export async function cleanupEmptyProjectDirs(projectId: string): Promise<void> {
  await rm(join(config.mediaDir, projectId), { recursive: true, force: true }).catch(() => undefined);
}
