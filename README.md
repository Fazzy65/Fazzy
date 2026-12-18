# FAZZY CLIPS AI

**One video in. Multiple viral clips out.**

A private, owner-only AI video clipping studio. Upload a long video (MP4, MOV, WEBM) or paste a supported direct
media link; the server analyses the video, selects the strongest self-contained moments, renders vertical 9:16 clips
with ffmpeg (smart reframing, animated captions with highlighted keywords, audio cleanup), generates titles, captions,
hashtags and platform suggestions, and lets the owner preview, rename, edit, delete and download clips individually or
as a ZIP. The UI is a premium dark, mobile-first installable PWA that works on iPhone, Android, tablets and desktop.

> The previous MONEVA AI project is preserved untouched under [`legacy/moneva`](legacy/moneva).

---

## Architecture

| Layer | Technology | Location |
| --- | --- | --- |
| Frontend | React 19 + TypeScript + Vite, React Router 7, PWA (manifest + service worker) | `apps/web` |
| API & worker | Fastify 5 (TypeScript), owner-only cookie sessions | `apps/api` |
| Media engine | `ffmpeg` / `ffprobe` + `libass` (ASS subtitles) | `apps/api/src/ffmpeg.ts`, `captions.ts` |
| Storage | SQLite (`sql.js`, persisted to disk), media files on local disk | `apps/api/src/db.ts`, `storage.ts` |
| Background jobs | In-process queue with persisted stage/progress events + crash recovery | `apps/api/src/queue.ts`, `pipeline.ts` |

The single Node process serves the built frontend (`apps/web/dist`), the REST API under `/api`, and the clip/source
media streams. Nothing is mocked: every status, progress percentage, event and clip comes from real processing.

### Processing pipeline (real stages, persisted as events)

1. **Ingest** — multipart upload (size/type checked, streamed to disk) or URL download with an SSRF guard (public
   addresses only; platform page links such as YouTube/TikTok/Instagram are refused — the app does not bypass those
   platforms' terms).
2. **Probe** — `ffprobe` reads duration, dimensions, audio presence. Auto title from the file name.
3. **Extract audio** — 16 kHz mono WAV + energy map (`astats` per 0.5 s window).
4. **Transcribe** *(when `OPENAI_API_KEY` is set)* — word-level timestamps via an OpenAI-compatible `/audio/transcriptions`
   endpoint. Without a key this stage is skipped and logged as local mode.
5. **Find highlights** — sentence/energy-block candidates, scored for hook, emotion, completeness, length and energy;
   greedy selection with similarity de-duplication. Clip count adapts to video length and highlight quality (never a
   forced fixed number).
6. **Metadata** — per-clip title, caption, hashtags, posting description and platform; AI-generated when configured,
   otherwise built-in heuristics.
7. **Render** — 1080×1920 (configurable) H.264/AAC mp4 per clip: center-crop/reframe with gentle zoom motion,
   `loudnorm` + `afftdn` + `acompressor` voice cleanup, ASS captions (3-word animated chunks, keyword highlighting,
   keyword colour accents) when a transcript exists.
8. **Complete** — clips listed, downloadable individually or as a ZIP; original source streamable for reference.

---

## Privacy & security

- **Owner only**: no public sign-up. Login requires `FAZZY_CLIPS_OWNER_PASSWORD` (≥ 8 chars); password checked with
  `scrypt` + timing-safe comparison, login rate-limited per IP. Sessions are `httpOnly`, `SameSite=Lax` cookies with
  hashed tokens in SQLite, 30-day expiry, revocable on logout.
- **All project, clip and dashboard endpoints require a valid owner session** (401 otherwise). The session endpoint
  only exposes non-sensitive configuration flags.
- **Hardened responses**: CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, COOP, permissions policy,
  `noindex`. Unsafe cross-site state-changing requests are rejected (Origin checks + double-submit CSRF token header).
- **SSRF protection**: URL ingest resolves DNS and refuses private/loopback/link-local/metadata addresses (including
  redirects), and blocks known video-platform page hosts.
- **Upload safety**: extension/MIME allow-list, streaming size cap, generated filenames (no path traversal), original
  file name sanitized for display.
- **Errors** never expose stack traces or secrets to clients.

---

## Requirements

- Node.js ≥ 20 (container uses the latest supported LTS Alpine image)
- `ffmpeg` and `ffprobe` on `PATH` with `libx264`, `libass`, `loudnorm`, `afftdn`, `astats` (the Docker image
  installs `ffmpeg` and fonts)
- Optional: an OpenAI-compatible API key for transcription + AI highlight scoring

---

## Run locally

```bash
npm install
npm run build            # builds API + frontend
FAZZY_CLIPS_OWNER_PASSWORD='choose-a-long-password' npm start
# open http://localhost:3000
```

Development (two processes):

```bash
npm run dev              # API on :3000 with tsx watch, Vite on :5173 with proxy to /api
```

Checks:

```bash
npm run typecheck
npm test                 # node:test via tsx — unit + real ffmpeg end-to-end API test
```

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `FAZZY_CLIPS_OWNER_PASSWORD` | **Yes** (login disabled without it) | Owner login password, min 8 chars |
| `FAZZY_CLIPS_OWNER_EMAIL` | No | Owner email / login username (default `owner@fazzyclips.local`) |
| `OPENAI_API_KEY` | No | Enables transcription + AI highlight/metadata scoring. Without it the app runs in local mode. |
| `OPENAI_BASE_URL` | No | OpenAI-compatible base URL (default `https://api.openai.com/v1`) |
| `OPENAI_TRANSCRIBE_MODEL` | No | Default `whisper-1` |
| `OPENAI_CHAT_MODEL` | No | Default `gpt-4o-mini` |
| `PORT` | No | Server port (default `3000`; hosting sets it) |
| `DATA_DIR` | No | Root for SQLite DB + media/work files (default `./data`) |
| `MAX_UPLOAD_MB` / `MAX_DURATION_SEC` | No | Ingest limits (defaults 1024 MB / 3600 s) |
| `MAX_CLIPS_PER_VIDEO` | No | Upper bound for clips per video (default 8) |
| `CLIP_WIDTH` / `CLIP_HEIGHT` | No | Output resolution (default 1080×1920) |
| `FFMPEG_PATH` / `FFPROBE_PATH` | No | Override binary paths |

Add secrets only through **Settings → Environment variables** for deployments; never commit them.

---

## API overview

All routes are under `/api` and (except `/auth/*`) require the owner session cookie.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/auth/session` | Session + setup status + `aiConfigured` flag (no secrets) |
| POST | `/auth/login` / `/auth/logout` | Owner sign-in / sign-out |
| GET | `/dashboard` | Totals, storage usage, active jobs, recent projects |
| POST | `/projects/upload` | Multipart video upload (field `file`) → queues processing |
| POST | `/projects/url` | `{ "url": "https://…/video.mp4" }` direct media link → queues processing |
| GET | `/projects?status=&limit=` | List projects with real status/progress |
| GET | `/projects/:id` | Project + clips + persisted processing events |
| PATCH | `/projects/:id` | Rename project |
| DELETE | `/projects/:id` | Delete project, files and clips |
| POST | `/projects/:id/retry` | Re-queue failed (or regenerate) processing |
| GET | `/projects/:id/source` | Stream original video (HTTP Range supported) |
| GET | `/projects/:id/clips.zip` | Download all finished clips as a ZIP |
| GET | `/clips` | All finished/rendered clips across projects |
| PATCH | `/clips/:id` | Edit title, caption, hashtags, description, platform |
| DELETE | `/clips/:id` | Delete one clip |
| GET | `/clips/:id/file` | Stream / download (`?download=1`) clip mp4 |

---

## AI provider integration (honest status)

- The integration layer is implemented against the OpenAI-compatible API: `/audio/transcriptions`
  (verbose JSON word timestamps) and `/chat/completions` (highlight scoring, clip metadata). Model names are configurable.
- **Without `OPENAI_API_KEY`** the app remains fully functional in local mode: it finds highlights from audio energy and
  speech-pattern structure, renders vertical clips with audio cleanup, and generates heuristic titles/captions/hashtags.
  In this mode there is no speech-to-text, so **spoken-word animated captions are not added** and the UI/README say so
  explicitly instead of faking them. Each project records which engine produced its results (`generator`,
  `transcriptSource`).
- **With `OPENAI_API_KEY`** set in the deployment environment, transcription, AI highlight selection and AI metadata
  run automatically; if a provider call fails, the pipeline logs the reason as a project event and falls back to the
  local path so clips still render.

## Storage & hosting notes

- All state lives under `DATA_DIR` (SQLite + uploaded sources + rendered clips). In the AppJet container this is the
  container's temporary writable layer, so **projects and clips do not survive a redeploy/recreation**. Persistent disks
  are a Starter/Pro feature; for long-term retention on the Free plan, download clips after processing (or deploy on a
  host with a persistent volume / swap `storage.ts` for object storage).
- Long videos are processed by an in-process worker (one job at a time) suited to a single-owner studio; very large
  batches queue up rather than running concurrently to respect the 1 vCPU/1 GB hosting entitlement.

## PWA

`manifest.webmanifest`, a service worker (app shell + offline fallback, API/media requests always network-only) and
maskable/apple icons are included. The install button appears in the UI where `beforeinstallprompt` is supported.

## Known limitations

- Without an AI key there are no spoken-word captions (see above) — this is a real capability trade-off, not mocked.
- Smart subject tracking is implemented as motion-aware/centre-weighted vertical reframing, not a dedicated
  person-tracking model.
- Very long videos are capped by `MAX_DURATION_SEC` (default 60 min) and the clip count by `MAX_CLIPS_PER_VIDEO`.
- Background processing runs inside the web process; a server restart mid-job marks interrupted jobs as failed with a
  clear reason and a **Retry** button (the job can be resumed by re-queueing).
