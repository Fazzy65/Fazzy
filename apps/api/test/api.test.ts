import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

/* Configure a fully isolated, private instance BEFORE importing app modules. */
const scratch = mkdtempSync(join(tmpdir(), 'fazzy-e2e-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = scratch;
process.env.FAZZY_CLIPS_OWNER_PASSWORD = 'fazzy-e2e-owner-pass-123';
process.env.FAZZY_CLIPS_OWNER_EMAIL = 'owner@fazzy.test';
process.env.OPENAI_API_KEY = '';
process.env.CLIP_WIDTH = '360';
process.env.CLIP_HEIGHT = '640';
process.env.MAX_UPLOAD_MB = '50';
process.env.MAX_CLIPS_PER_VIDEO = '3';

const { openDatabase } = await import('../src/db.js');
const { ensureStorage } = await import('../src/storage.js');
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');

type App = Awaited<ReturnType<typeof createApp>>;
let db: Awaited<ReturnType<typeof openDatabase>>;
let app: App;
let cookie = '';
let samplePath = '';
let projectId = '';
let clipId = '';
let clipSize = 0;

function makeSampleVideo(): string {
  const out = join(scratch, 'sample-lecture.mp4');
  // 14s 640x360 video with bursts of audio so the local energy analysis finds highlights.
  execFileSync(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=14',
      '-f', 'lavfi', '-i', "sine=frequency=330:duration=14,volume='if(between(t,2,6)+between(t,9,13),1,0.03)':eval=frame",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-shortest', out,
    ],
    { stdio: 'pipe' },
  );
  return out;
}

function probe(file: string): { width: number; height: number; duration: number } {
  const json = execFileSync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', file],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(json) as {
    streams: Array<{ codec_type: string; width?: number; height?: number }>;
    format: { duration: string };
  };
  const v = parsed.streams.find((s) => s.codec_type === 'video');
  return { width: Number(v?.width ?? 0), height: Number(v?.height ?? 0), duration: Number(parsed.format.duration) };
}

function multipart(filePath: string, filename: string): { payload: Buffer; contentType: string } {
  const boundary = `----fazzytest${Date.now()}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: video/mp4\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { payload: Buffer.concat([head, readFileSync(filePath), tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function waitForProject(id: string, timeoutMs = 180_000): Promise<Record<string, unknown>> {
  const started = Date.now();
  let lastStage = '';
  while (Date.now() - started < timeoutMs) {
    const res = await app.inject({ method: 'GET', url: `/api/projects/${id}`, headers: { cookie } });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as { project: Record<string, unknown> };
    const project = body.project;
    if (String(project.stage) !== lastStage) {
      lastStage = String(project.stage);
    }
    if (project.status === 'done' || project.status === 'failed') return project;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for project (last stage: ${lastStage})`);
}

before(async () => {
  ensureStorage();
  db = await openDatabase(config.dbFile);
  app = await createApp({ db, logger: false });
  samplePath = makeSampleVideo();
});

after(async () => {
  await app?.close();
  await db?.close();
  rmSync(scratch, { recursive: true, force: true });
});

test('owner-only auth: private session, wrong password rejected, login sets cookie', async () => {
  const anon = await app.inject({ method: 'GET', url: '/api/auth/session' });
  assert.equal(anon.statusCode, 200);
  const session = anon.json() as { authenticated: boolean; setupRequired: boolean; aiConfigured: boolean; appName: string };
  assert.equal(session.authenticated, false);
  assert.equal(session.setupRequired, false);
  assert.equal(session.aiConfigured, false);
  assert.match(session.appName, /FAZZY CLIPS AI/);

  const blocked = await app.inject({ method: 'GET', url: '/api/dashboard' });
  assert.equal(blocked.statusCode, 401, 'dashboard requires owner login');

  const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { password: 'wrong-password' } });
  assert.equal(bad.statusCode, 401);
  const badBody = bad.json() as { error?: { code?: string; message?: string } };
  assert.equal(badBody.error?.code, 'invalid_credentials', 'errors use the app envelope inside /api');
  assert.match(badBody.error?.message ?? '', /Incorrect password/, 'owner sees the real reason');

  const good = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { password: 'fazzy-e2e-owner-pass-123' } });
  assert.equal(good.statusCode, 200);
  const setCookie = good.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie ?? '');
  assert.match(raw, /fazzy_session=/);
  assert.match(raw, /HttpOnly/i);
  cookie = raw.split(';')[0]!;

  const authed = await app.inject({ method: 'GET', url: '/api/auth/session', headers: { cookie } });
  assert.equal((authed.json() as { authenticated: boolean }).authenticated, true);
});

test('security: cross-origin writes are rejected and note-taking on unknown routes is 404 JSON', async () => {
  const crossOrigin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: 'https://evil.example' },
    payload: { password: 'fazzy-e2e-owner-pass-123' },
  });
  assert.equal(crossOrigin.statusCode, 403);

  const unknown = await app.inject({ method: 'GET', url: '/api/does-not-exist', headers: { cookie } });
  assert.equal(unknown.statusCode, 404);
  assert.equal((unknown.json() as { error: { code: string } }).error.code, 'not_found');
});

test('upload: rejects non-video files, invalid URLs and SSRF targets without touching the network', async () => {
  const textFile = multipart(samplePath, 'notes.txt');
  const badFile = await app.inject({
    method: 'POST',
    url: '/api/projects/upload',
    headers: { cookie, 'content-type': textFile.contentType },
    payload: textFile.payload,
  });
  assert.equal(badFile.statusCode, 422);

  const httpUrl = await app.inject({ method: 'POST', url: '/api/projects/url', headers: { cookie }, payload: { url: 'http://example.com/video.mp4' } });
  assert.equal(httpUrl.statusCode, 422);

  const platform = await app.inject({
    method: 'POST',
    url: '/api/projects/url',
    headers: { cookie },
    payload: { url: 'https://www.youtube.com/watch?v=abcdefghijk' },
  });
  assert.equal(platform.statusCode, 422);
  assert.match(platform.body, /unsupported_platform/);

  const ssrf = await app.inject({ method: 'POST', url: '/api/projects/url', headers: { cookie }, payload: { url: 'https://169.254.169.254/latest/meta-data' } });
  assert.equal(ssrf.statusCode, 422);
  assert.match(ssrf.body, /blocked_host/);
});

test(
  'end-to-end: upload real video, process locally with ffmpeg, render vertical clip, download, rename, ZIP, delete',
  { timeout: 240_000 },
  async () => {
    const upload = multipart(samplePath, 'sample lecture.mp4');
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/upload',
      headers: { cookie, 'content-type': upload.contentType },
      payload: upload.payload,
    });
    assert.equal(res.statusCode, 201, res.body);
    const created = (res.json() as { project: Record<string, unknown> }).project;
    projectId = String(created.id);
    assert.equal(created.sourceType, 'upload');
    assert.ok(Number(created.durationSec) > 10, 'ffprobe recorded the real duration');

    const project = await waitForProject(projectId);
    assert.equal(project.status, 'done', `project failed: ${String(project.error)}`);
    assert.equal(project.generator, 'local', 'no AI key configured: local pipeline must be honest');
    assert.equal(project.transcriptSource, 'no-key');
    assert.ok(Number(project.clipCountDone) >= 1, 'at least one clip rendered');

    const detail = await app.inject({ method: 'GET', url: `/api/projects/${projectId}`, headers: { cookie } });
    const body = detail.json() as {
      clips: Array<Record<string, unknown>>;
      events: Array<{ stage: string; message: string }>;
    };
    assert.ok(body.events.length >= 4, 'real processing stages persisted');
    assert.ok(body.events.some((e) => /No transcription provider is configured/.test(e.message)), 'honest note about missing AI key');

    const done = body.clips.filter((c) => c.status === 'done');
    assert.ok(done.length >= 1);
    for (const clip of done) {
      assert.ok(String(clip.title).length > 0);
      assert.ok(String(clip.caption).length > 0);
      assert.ok(Array.isArray(clip.hashtags) && (clip.hashtags as string[]).length > 0);
      assert.ok(Number(clip.durationSec) >= 2);
      assert.equal(clip.width, 360);
      assert.equal(clip.height, 640);
      assert.equal(clip.fileUrl, `/api/clips/${String(clip.id)}/file`);
    }

    const first = done[0]!;
    clipId = String(first.id);

    /* Stream the rendered clip and verify it is a real vertical MP4. */
    const file = await app.inject({ method: 'GET', url: `/api/clips/${clipId}/file`, headers: { cookie } });
    assert.equal(file.statusCode, 200);
    assert.match(String(file.headers['content-type']), /video\/mp4/);
    const buf = file.rawPayload;
    clipSize = buf.length;
    assert.ok(
      clipSize > 4096,
      `rendered clip has real content (bytes=${clipSize}, bodyLen=${String(file.body).length}, content-length=${String(file.headers['content-length'])}, status=${file.statusCode})`,
    );
    assert.equal(buf.subarray(4, 8).toString('ascii'), 'ftyp', 'MP4 container signature');

    const probePath = join(scratch, 'downloaded-clip.mp4');
    await import('node:fs/promises').then((fs) => fs.writeFile(probePath, buf));
    const meta = probe(probePath);
    assert.equal(meta.width, 360, 'vertical 9:16 width');
    assert.equal(meta.height, 640, 'vertical 9:16 height');
    assert.ok(meta.duration >= 2, 'clip has real duration');
    rmSync(probePath, { force: true });

    /* Download disposition */
    const download = await app.inject({ method: 'GET', url: `/api/clips/${clipId}/file?download=1`, headers: { cookie } });
    assert.equal(download.statusCode, 200);
    assert.match(String(download.headers['content-disposition']), /attachment/);
    assert.match(String(download.headers['content-disposition']), /\.mp4/);

    /* Rename + edit metadata */
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/clips/${clipId}`,
      headers: { cookie },
      payload: { title: 'Strong Hook — Renamed', caption: 'Watch this before you post', hashtags: 'viral clips, business', platform: 'instagram_reels' },
    });
    assert.equal(patch.statusCode, 200, patch.body);
    const edited = (patch.json() as { clip: Record<string, unknown> }).clip;
    assert.equal(edited.title, 'Strong Hook — Renamed');
    assert.equal(edited.platform, 'instagram_reels');
    assert.deepEqual(edited.hashtags, ['#viral', '#clips', '#business']);

    /* ZIP of all clips */
    const zip = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/clips.zip`, headers: { cookie } });
    assert.equal(zip.statusCode, 200);
    assert.equal(zip.headers['content-type'], 'application/zip');
    const zipBuf = zip.rawPayload;
    assert.equal(zipBuf.subarray(0, 2).toString('ascii'), 'PK', 'ZIP signature');
    // Deflate compresses entries, so verify the archive structure instead of raw bytes:
    // End-of-central-directory -> central directory header -> uncompressed entry size.
    const eocd = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    assert.ok(eocd > 0, 'ZIP has an end-of-central-directory record');
    assert.equal(zipBuf.readUInt16LE(eocd + 10), 1, 'ZIP holds exactly one clip entry');
    const centralOffset = zipBuf.readUInt32LE(eocd + 16);
    assert.equal(zipBuf.readUInt32LE(centralOffset + 24), clipSize, 'ZIP entry stores the full rendered clip');

    /* Library + dashboard reflect real data */
    const library = await app.inject({ method: 'GET', url: '/api/clips', headers: { cookie } });
    assert.equal(library.statusCode, 200);
    assert.ok((library.json() as { total: number }).total >= 1);

    const dash = await app.inject({ method: 'GET', url: '/api/dashboard', headers: { cookie } });
    assert.equal(dash.statusCode, 200);
    const stats = (dash.json() as { stats: Record<string, number> }).stats;
    assert.equal(stats.videosProcessed, 1);
    assert.ok(stats.clipsGenerated >= 1);
    assert.ok(stats.storageBytes > clipSize);
  },
);

test('delete: removing a project removes clips and files; logout ends the session', async () => {
  assert.ok(projectId && clipId);
  const clipFile = await app.inject({ method: 'GET', url: `/api/clips/${clipId}/file`, headers: { cookie } });
  assert.equal(clipFile.statusCode, 200);

  const del = await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}`, headers: { cookie } });
  assert.equal(del.statusCode, 200);

  const gone = await app.inject({ method: 'GET', url: `/api/projects/${projectId}`, headers: { cookie } });
  assert.equal(gone.statusCode, 404);

  const clipGone = await app.inject({ method: 'GET', url: `/api/clips/${clipId}/file`, headers: { cookie } });
  assert.equal(clipGone.statusCode, 404);

  const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
  assert.equal(out.statusCode, 200);
  const afterLogout = await app.inject({ method: 'GET', url: '/api/dashboard', headers: { cookie } });
  assert.equal(afterLogout.statusCode, 401, 'session cookie no longer accepted after logout');
  assert.ok(statSync(scratch).isDirectory());
});
