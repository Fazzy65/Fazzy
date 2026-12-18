import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';
import type { Database } from './db.js';
import { aiEnabled, chatJson, transcribeAudio, type TranscriptResult, type TranscriptWord } from './ai.js';
import { buildAss, buildCaptionCues, buildCuesFromTextSegments, type CaptionCue } from './captions.js';
import {
  analyzeAudio,
  extractAudio,
  fileSize,
  probeMedia,
  renderClip,
  type MediaProbe,
} from './ffmpeg.js';
import {
  buildCandidates,
  buildEnergyBlocks,
  buildSentences,
  formatTimestamp,
  scoreCandidateLocally,
  scoreEnergyCandidate,
  selectHighlights,
  type Candidate,
  type EnergyBlock,
  type EnergyProfile,
  type Sentence,
  type Unit,
} from './highlights.js';
import { downloadSource, moveToFinalPath } from './ingest.js';
import { localMetadata, normalizeAiMetadata, type ClipMetadata } from './metadata.js';
import { projectDir, projectWorkDir } from './storage.js';

interface ProjectRow {
  id: string;
  title: string;
  source_type: string;
  source_url: string | null;
  original_name: string;
  mime: string;
  size_bytes: number;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  has_audio: number;
  file_path: string | null;
  status: string;
  stage: string;
  progress: number;
  error: string | null;
  generator: string | null;
  transcript_source: string | null;
}

class JobError extends Error {}

export interface ProcessOptions {
  db: Database;
  projectId: string;
  log?: (message: string, error?: unknown) => void;
}

function mimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'video/mp4';
  }
}

const HIGHLIGHT_SYSTEM = [
  'You are a senior short-form video editor working on TikTok, YouTube Shorts and Instagram Reels.',
  'You receive a video transcript split into indexed, time-stamped sentences.',
  'Select the strongest self-contained moments. Each clip MUST start and end on sentence indexes,',
  'must make sense with no knowledge of the rest of the video, must open with a hook, must not overlap',
  'another selected clip and must not duplicate the same idea. Prefer 15-45 second windows.',
  'Return JSON only: {"highlights":[{"start_sentence":<int>,"end_sentence":<int>,"score":<0-100>,"hook":"<short reason>"}]}',
  'Pick at most 12 candidates. If the transcript has no worthwhile moments, return fewer or none.',
].join(' ');

const METADATA_SYSTEM = [
  'You write punchy short-form video metadata. For each clip you receive its transcript excerpt.',
  'Return JSON only: {"clips":[{"index":<int>,"title":"<short title, max 70 chars>","caption":"<engaging caption, max 200 chars>","hashtags":["#tag"],"suggested_platform":"tiktok|youtube_shorts|instagram_reels","description":"<posting description, max 300 chars>"}]}',
  'Titles and captions must be truthful to the excerpt: never invent facts, numbers, names or claims that are not in the transcript. 3 to 6 relevant hashtags per clip.',
].join(' ');

type AiSpan = { start_sentence?: unknown; end_sentence?: unknown; score?: unknown; hook?: unknown };

async function aiSelectHighlights(
  sentences: Sentence[],
  title: string,
  durationSec: number,
): Promise<{ ok: true; candidates: Candidate[] } | { ok: false; error: string }> {
  const lines = sentences.map((s, i) => `[${i}] ${formatTimestamp(s.start)}-${formatTimestamp(s.end)} ${s.text}`).join('\n');
  const user = `Video title: ${title}\nDuration: ${formatTimestamp(durationSec)}\nSentences:\n${lines}`;
  const res = await chatJson<{ highlights?: AiSpan[] } | AiSpan[]>(HIGHLIGHT_SYSTEM, user, {
    maxTokens: 1600,
    temperature: 0.3,
  });
  if (!res.ok) return { ok: false, error: res.error };
  const list: AiSpan[] = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { highlights?: AiSpan[] })?.highlights)
      ? (res.data as { highlights: AiSpan[] }).highlights
      : [];
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rawA = Number(item.start_sentence);
    const rawB = Number(item.end_sentence);
    if (!Number.isFinite(rawA) || !Number.isFinite(rawB)) continue;
    const i = Math.max(0, Math.min(sentences.length - 1, Math.min(Math.trunc(rawA), Math.trunc(rawB))));
    const j = Math.max(i, Math.min(sentences.length - 1, Math.max(Math.trunc(rawA), Math.trunc(rawB))));
    const key = `${i}:${j}`;
    if (seen.has(key)) continue;
    const first = sentences[i];
    const last = sentences[j];
    if (!first || !last) continue;
    const dur = last.end - first.start;
    if (dur < 3 || dur > 62) continue;
    const rawScore = Number(item.score);
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(1, rawScore / 100)) : 0.65;
    seen.add(key);
    out.push({
      start: first.start,
      end: last.end,
      text: sentences.slice(i, j + 1).map((s) => s.text).join(' '),
      score: score > 0 ? score : 0.5,
      reason: typeof item.hook === 'string' && item.hook.trim() ? item.hook.trim().slice(0, 160) : 'Selected by AI analysis',
      sentenceStart: i,
      sentenceEnd: j,
    });
  }
  if (out.length === 0) return { ok: false, error: 'AI response contained no valid highlight spans' };
  return { ok: true, candidates: out };
}

/**
 * Processes one project end-to-end. Every stage and every degradation is
 * persisted as a project event; failures mark the project (and its incomplete
 * clips) as failed with an honest message. No clip is ever marked done unless
 * ffmpeg actually produced the file.
 */
export async function processProject(options: ProcessOptions): Promise<void> {
  const { db, projectId } = options;
  const workDir = projectWorkDir(projectId);
  const event = async (stage: string, progress: number, message: string): Promise<void> => {
    const pct = Math.max(0, Math.min(100, Math.round(progress)));
    const now = new Date().toISOString();
    await db.run('UPDATE projects SET stage = ?, progress = ?, updated_at = ? WHERE id = ?', [stage, pct, now, projectId]);
    await db.run('INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)', [
      projectId,
      now,
      stage,
      message.slice(0, 500),
      pct,
    ]);
  };
  const sanitize = (error: unknown): string => {
    let msg = error instanceof Error ? error.message : String(error);
    msg = msg.split(workDir).join('').split(config.dataDir).join('');
    msg = msg.replace(/\s+/g, ' ').trim();
    return msg.slice(0, 420) || 'Unknown processing error';
  };

  let lastProgressWrite = 0;
  let lastProgressPct = -1;
  const setProgress = async (pct: number, force = false): Promise<void> => {
    const rounded = Math.max(0, Math.min(100, Math.round(pct)));
    const now = Date.now();
    if (!force && (rounded === lastProgressPct || now - lastProgressWrite < 350)) return;
    lastProgressPct = rounded;
    lastProgressWrite = now;
    await db.run('UPDATE projects SET progress = ?, updated_at = ? WHERE id = ?', [
      rounded,
      new Date().toISOString(),
      projectId,
    ]);
  };

  try {
    const project = await db.get<ProjectRow>('SELECT * FROM projects WHERE id = ?', [projectId]);
    if (!project) {
      options.log?.(`Processing job for missing project ${projectId}`);
      return;
    }
    await db.run("UPDATE projects SET status = 'processing', error = NULL, updated_at = ? WHERE id = ?", [
      new Date().toISOString(),
      projectId,
    ]);

    /* ── 1. Ingest / probe ─────────────────────────────────────────────── */
    let sourcePath: string | null = project.file_path;
    let durationSec = Number(project.duration_sec ?? 0);
    let hasAudio = Boolean(project.has_audio);
    let originalName = project.original_name;
    let storedMime = project.mime;
    let sizeBytes = Number(project.size_bytes ?? 0);

    if (project.source_type === 'url' && (!sourcePath || !existsSync(sourcePath))) {
      if (!project.source_url) throw new JobError('No source URL was recorded for this project.');
      const host = new URL(project.source_url).hostname;
      await event('Downloading video', 2, `Fetching the video from ${host}`);
      const tempPath = join(workDir, 'source.download');
      let lastEmit = 0;
      const result = await downloadSource(project.source_url, tempPath, {
        maxBytes: config.maxUploadMb * 1024 * 1024,
        onProgress: (bytes, total) => {
          const now = Date.now();
          if (now - lastEmit < 1200) return;
          lastEmit = now;
          const frac = total ? Math.min(1, bytes / total) : 0;
          const note = total
            ? `Downloading ${host}: ${Math.round(frac * 100)}% (${(bytes / (1024 * 1024)).toFixed(1)} MB)`
            : `Downloading ${host}: ${(bytes / (1024 * 1024)).toFixed(1)} MB`;
          void event('Downloading video', 2 + frac * 8, note);
        },
      });
      const sourceDir = projectDir(projectId, 'source');
      const finalPath = join(sourceDir, `source${result.extension}`);
      await moveToFinalPath(tempPath, finalPath);
      let probe: MediaProbe;
      try {
        probe = await probeMedia(finalPath);
      } catch {
        throw new JobError('The link did not return a readable video file. Paste a direct link to an MP4, MOV or WEBM file.');
      }
      if (!probe.hasVideo || probe.durationSec <= 0) {
        throw new JobError('The downloaded file does not contain a playable video track.');
      }
      if (probe.durationSec < 3) throw new JobError('The video is too short (under 3 seconds) to make clips from.');
      if (probe.durationSec > config.maxDurationSec) {
        throw new JobError(`The video is longer than the ${Math.round(config.maxDurationSec / 60)} minute limit.`);
      }
      sourcePath = finalPath;
      durationSec = probe.durationSec;
      hasAudio = probe.hasAudio;
      originalName = result.suggestedName;
      storedMime = mimeForExtension(result.extension);
      sizeBytes = result.bytes;
      await db.run(
        'UPDATE projects SET file_path = ?, original_name = ?, mime = ?, size_bytes = ?, duration_sec = ?, width = ?, height = ?, has_audio = ?, updated_at = ? WHERE id = ?',
        [finalPath, originalName, storedMime, sizeBytes, durationSec, probe.width, probe.height, hasAudio ? 1 : 0, new Date().toISOString(), projectId],
      );
      await event('Downloading video', 10, `Downloaded ${(result.bytes / (1024 * 1024)).toFixed(1)} MB (${formatTimestamp(durationSec)})`);
    }

    if (!sourcePath || !existsSync(sourcePath)) {
      throw new JobError('The original video file is no longer available. Upload it again.');
    }
    if (!durationSec || durationSec <= 0) {
      const probe = await probeMedia(sourcePath);
      durationSec = probe.durationSec;
      hasAudio = probe.hasAudio;
      if (durationSec <= 0 || !probe.hasVideo) throw new JobError('The original video file could not be read as a playable video.');
      await db.run('UPDATE projects SET duration_sec = ?, width = ?, height = ?, has_audio = ?, updated_at = ? WHERE id = ?', [
        durationSec,
        probe.width,
        probe.height,
        hasAudio ? 1 : 0,
        new Date().toISOString(),
        projectId,
      ]);
    }
    const source = sourcePath;
    const title = project.title;

    /* ── 2. Audio extraction + energy profile ──────────────────────────── */
    let profile: EnergyProfile | null = null;
    let wavPath: string | null = null;
    let usableAudio = hasAudio;
    if (hasAudio) {
      await event('Analyzing audio', 12, 'Extracting the audio track for analysis');
      const wav = join(workDir, 'audio.wav');
      try {
        await extractAudio(source, wav);
        wavPath = wav;
        profile = await analyzeAudio(wav);
        const active = profile.values.filter((v) => v >= 0.12).length;
        const ratio = profile.values.length > 0 ? Math.round((active / profile.values.length) * 100) : 0;
        await event('Analyzing audio', 17, `Audio map ready: ${ratio}% of the timeline has active sound`);
      } catch (error) {
        usableAudio = false;
        wavPath = null;
        await event('Analyzing audio', 17, `Audio could not be decoded for analysis (${sanitize(error)}). Continuing with the video only.`);
      }
    } else {
      await event('Analyzing audio', 15, 'No audio track detected in this video');
    }

    /* ── 3. Transcription (optional, AI provider) ──────────────────────── */
    let transcript: TranscriptResult | null = null;
    let transcriptSource: 'ai' | 'no-key' | 'failed' | 'no-audio' | 'no-speech' = usableAudio ? 'no-key' : 'no-audio';
    if (usableAudio && wavPath && aiEnabled()) {
      await event('Transcribing', 19, `Transcribing speech with ${config.transcribeModel}`);
      try {
        transcript = await transcribeAudio(wavPath, durationSec, workDir, (fraction) => {
          void setProgress(19 + fraction * 26);
        });
        transcriptSource = transcript.segments.length > 0 ? 'ai' : 'no-speech';
        await event(
          'Transcribing',
          45,
          transcript.segments.length > 0
            ? `Transcript ready: ${transcript.segments.length} spoken segment${transcript.segments.length === 1 ? '' : 's'}`
            : 'Transcription finished but no speech was detected',
        );
      } catch (error) {
        transcriptSource = 'failed';
        transcript = null;
        await event(
          'Transcribing',
          45,
          `Transcription failed (${sanitize(error)}). Continuing with local audio-energy highlight detection; no speech captions will be burned in.`,
        );
      }
    } else if (usableAudio && !aiEnabled()) {
      await event(
        'Transcribing',
        45,
        'No transcription provider is configured (set OPENAI_API_KEY in Settings). Using local audio-energy highlight detection; speech captions need a transcript.',
      );
    }

    /* ── 4. Highlight detection + adaptive selection ───────────────────── */
    await event('Finding highlights', 48, 'Looking for the strongest self-contained moments');
    const sentences: Sentence[] = transcript ? buildSentences(transcript.segments) : [];
    const allWords: TranscriptWord[] = transcript?.words ?? [];
    const blocks: EnergyBlock[] = profile ? buildEnergyBlocks(profile) : [];
    let highlightGenerator: 'ai' | 'local' = 'local';
    let selected: Candidate[] = [];
    let highlightNote = '';

    if (sentences.length > 0) {
      const units: Unit[] = sentences.map((s) => ({ start: s.start, end: s.end, text: s.text }));
      const localCandidates = buildCandidates(units, { minDur: 12, maxDur: 55, targetDur: 30 });
      for (const c of localCandidates) {
        const info = scoreCandidateLocally(c, profile);
        c.score = info.score;
        c.reason = info.reason;
      }
      let candidates: Candidate[] = localCandidates;
      if (aiEnabled()) {
        const ai = await aiSelectHighlights(sentences, title, durationSec);
        if (ai.ok) {
          highlightGenerator = 'ai';
          candidates = ai.candidates;
          highlightNote = `AI analysed ${sentences.length} sentences and proposed ${candidates.length} highlight candidate${candidates.length === 1 ? '' : 's'}`;
        } else {
          highlightNote = `AI highlight analysis unavailable (${ai.error}). Used local sentence + audio-energy scoring.`;
        }
      } else {
        highlightNote = `Local analysis: ${localCandidates.length} self-contained sentence window(s) scored by hook language, length and audio energy`;
      }
      selected = selectHighlights(candidates, {
        durationSec,
        maxClips: config.maxClipsPerVideo,
        maxClipsCap: config.maxClipsCap,
      });
      if (selected.length === 0) selected = selectHighlights(localCandidates, { durationSec, maxClips: 1, minQuality: 0, relativeQuality: 0 });
      await event('Finding highlights', 50, highlightNote);
    } else if (blocks.length > 0) {
      const units: Unit[] = blocks.map((b) => ({ start: b.start, end: b.end, text: '' }));
      const candidates = buildCandidates(units, { minDur: 8, maxDur: 55, targetDur: 30, maxStarts: 60 });
      for (const c of candidates) {
        const info = scoreEnergyCandidate(c, blocks);
        c.score = info.score;
        c.reason = info.reason;
      }
      selected = selectHighlights(candidates, {
        durationSec,
        maxClips: config.maxClipsPerVideo,
        maxClipsCap: config.maxClipsCap,
        similarityThreshold: 0.65,
      });
      highlightNote = `No usable speech transcript. ${blocks.length} active audio block(s) detected; highlights chosen from loud/energetic moments.`;
      await event('Finding highlights', 50, highlightNote);
    } else {
      const count = Math.max(1, Math.min(config.maxClipsPerVideo, Math.ceil(durationSec / 45)));
      const span = durationSec / count;
      for (let i = 0; i < count; i += 1) {
        const start = i * span;
        const end = Math.min(durationSec, start + Math.min(span, 55));
        if (end - start < 2) continue;
        selected.push({
          start,
          end,
          text: '',
          score: 0.25,
          reason: 'No speech or audio-energy signal was available — evenly spaced segment',
          sentenceStart: -1,
          sentenceEnd: -1,
        });
      }
      if (selected.length === 0) {
        selected = [
          {
            start: 0,
            end: Math.min(durationSec, 55),
            text: '',
            score: 0.2,
            reason: 'No highlight signal detected — using the start of the video',
            sentenceStart: -1,
            sentenceEnd: -1,
          },
        ];
      }
      await event(
        'Finding highlights',
        50,
        'No speech transcript or audio energy blocks were available. Segments were spaced evenly across the video.',
      );
    }

    /* ── 5. Metadata (AI when configured, otherwise deterministic local) ── */
    const excerptFor = (start: number, end: number, text: string): string => {
      if (text) return text.slice(0, 900);
      if (sentences.length === 0) return '';
      return sentences
        .filter((s) => s.end > start && s.start < end)
        .map((s) => s.text)
        .join(' ')
        .slice(0, 900);
    };
    const transcriptBased = sentences.length > 0;
    const rows: Array<{ id: string; idx: number; cand: Candidate; start: number; end: number; meta: ClipMetadata }> = [];
    for (let k = 0; k < selected.length; k += 1) {
      const cand = selected[k]!;
      const start = Math.max(0, Math.min(durationSec - 0.5, cand.start));
      const end = Math.max(start + Math.min(2, durationSec), Math.min(durationSec, cand.end));
      const excerpt = excerptFor(start, end, cand.text);
      const base = localMetadata({ projectTitle: title, index: k, startSec: start, endSec: end, excerpt, transcriptBased });
      rows.push({ id: randomUUID(), idx: k, cand, start, end, meta: base });
    }

    let metadataAi = false;
    if (aiEnabled() && transcriptBased) {
      const items = rows.map((r) => ({
        index: r.idx,
        start: formatTimestamp(r.start),
        duration_sec: Math.round(r.end - r.start),
        transcript: excerptFor(r.start, r.end, r.cand.text).slice(0, 900),
      }));
      const res = await chatJson<{ clips?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
        METADATA_SYSTEM,
        `Video title: ${title}\nClips: ${JSON.stringify(items)}`,
        { maxTokens: 1600, temperature: 0.55 },
      );
      if (res.ok) {
        const list: Array<Record<string, unknown>> = Array.isArray(res.data)
          ? res.data
          : Array.isArray((res.data as { clips?: Array<Record<string, unknown>> })?.clips)
            ? (res.data as { clips: Array<Record<string, unknown>> }).clips
            : [];
        for (const row of rows) {
          const found = list.find((item) => Number(item.index) === row.idx) ?? list[row.idx];
          const { metadata, valid } = normalizeAiMetadata(found, row.meta);
          if (valid) {
            row.meta = metadata;
            metadataAi = true;
          }
        }
        if (!metadataAi) {
          await event('Writing clip metadata', 53, 'AI metadata response was empty or invalid. Using built-in titles, captions and hashtags.');
        }
      } else {
        await event('Writing clip metadata', 53, `AI metadata unavailable (${res.error}). Using built-in titles, captions and hashtags.`);
      }
    } else if (!aiEnabled()) {
      await event(
        'Writing clip metadata',
        53,
        'Local metadata generated from the source text (titles, captions, hashtags). Configure OPENAI_API_KEY for AI-written metadata.',
      );
    }
    const usedAi = highlightGenerator === 'ai' || metadataAi;

    /* ── 6. Persist clip rows ──────────────────────────────────────────── */
    const clipsDir = projectDir(projectId, 'clips');
    try {
      for (const existing of await readdir(clipsDir)) await rm(join(clipsDir, existing), { force: true });
    } catch {
      /* directory starts empty */
    }
    for (const row of rows) {
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO clips (id, project_id, idx, title, caption, hashtags, platform, description, start_sec, end_sec, duration_sec, score, reason, quote, file_path, size_bytes, width, height, status, error, warnings, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, NULL, 'pending', NULL, '[]', ?, ?)`,
        [
          row.id,
          projectId,
          row.idx,
          row.meta.title,
          row.meta.caption,
          JSON.stringify(row.meta.hashtags),
          row.meta.platform,
          row.meta.description,
          row.start,
          row.end,
          row.end - row.start,
          row.cand.score,
          row.cand.reason,
          excerptFor(row.start, row.end, row.cand.text),
          now,
          now,
        ],
      );
    }
    await db.run('UPDATE projects SET generator = ?, transcript_source = ?, updated_at = ? WHERE id = ?', [
      usedAi ? 'ai' : 'local',
      transcriptSource,
      new Date().toISOString(),
      projectId,
    ]);

    /* ── 7. Render each clip ───────────────────────────────────────────── */
    const total = rows.length;
    await event('Rendering clips', 56, `Rendering ${total} vertical 9:16 clip${total === 1 ? '' : 's'}`);
    for (let k = 0; k < rows.length; k += 1) {
      const row = rows[k]!;
      const clipDur = row.end - row.start;
      await db.run("UPDATE clips SET status = 'rendering', updated_at = ? WHERE id = ?", [new Date().toISOString(), row.id]);
      try {
        let cues: CaptionCue[] = [];
        if (allWords.length > 0) cues = buildCaptionCues(allWords, row.start, row.end);
        if (cues.length === 0 && transcript && transcript.segments.length > 0) {
          cues = buildCuesFromTextSegments(transcript.segments, row.start, row.end);
        }
        let subtitlesName: string | null = null;
        if (cues.length > 0) {
          const ass = buildAss(cues, {
            width: config.clipWidth,
            height: config.clipHeight,
            fontName: 'DejaVu Sans',
            maxTimeSec: clipDur,
          });
          subtitlesName = `captions-${row.idx}.ass`;
          await writeFile(join(workDir, subtitlesName), ass, 'utf8');
        }
        const outputName = `clip-${row.idx}-${row.id}.mp4`;
        const rendered = await renderClip({
          sourcePath: source,
          startSec: row.start,
          durationSec: clipDur,
          outputName,
          workDir,
          subtitlesName,
          width: config.clipWidth,
          height: config.clipHeight,
          hasAudio: usableAudio,
          onProgress: (fraction) => {
            void setProgress(56 + ((k + fraction) / total) * 42);
          },
        });
        const size = await fileSize(rendered.outputPath);
        if (size < 2048) throw new Error('The rendered clip file was empty');
        const finalClipPath = join(clipsDir, `${row.id}.mp4`);
        await rename(rendered.outputPath, finalClipPath);
        await db.run(
          "UPDATE clips SET status = 'done', file_path = ?, size_bytes = ?, width = ?, height = ?, warnings = ?, error = NULL, updated_at = ? WHERE id = ?",
          [finalClipPath, size, config.clipWidth, config.clipHeight, JSON.stringify(rendered.warnings), new Date().toISOString(), row.id],
        );
        await event(
          'Rendering clips',
          56 + ((k + 1) / total) * 42,
          `Clip ${k + 1}/${total} ready (${formatTimestamp(row.start)} → ${formatTimestamp(row.end)})`,
        );
      } catch (error) {
        const message = sanitize(error);
        await db.run("UPDATE clips SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", [
          message,
          new Date().toISOString(),
          row.id,
        ]);
        await event('Rendering clips', 56 + ((k + 1) / total) * 42, `Clip ${k + 1}/${total} failed: ${message}`);
      }
    }

    /* ── 8. Finalize ───────────────────────────────────────────────────── */
    const doneRow = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM clips WHERE project_id = ? AND status = 'done'", [projectId]);
    const doneCount = Number(doneRow?.n ?? 0);
    if (doneCount === 0) {
      throw new JobError('No clips could be rendered. Check the individual clip errors for details.');
    }
    const now = new Date().toISOString();
    await db.run(
      "UPDATE projects SET status = 'done', stage = 'Complete', progress = 100, error = NULL, generator = ?, completed_at = ?, updated_at = ? WHERE id = ?",
      [usedAi ? 'ai' : 'local', now, now, projectId],
    );
    await event('Complete', 100, `${doneCount} clip${doneCount === 1 ? '' : 's'} ready to preview and download`);
  } catch (error) {
    const message = sanitize(error);
    const now = new Date().toISOString();
    try {
      await db.run("UPDATE projects SET status = 'failed', stage = 'Failed', error = ?, updated_at = ? WHERE id = ?", [
        message,
        now,
        projectId,
      ]);
      await db.run(
        "UPDATE clips SET status = 'failed', error = COALESCE(error, 'Processing stopped before this clip was finished'), updated_at = ? WHERE project_id = ? AND status IN ('pending', 'rendering')",
        [now, projectId],
      );
      await db.run('INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)', [
        projectId,
        now,
        'Failed',
        `Failed: ${message}`,
        0,
      ]);
    } catch (inner) {
      options.log?.(`Could not persist failure state for ${projectId}`, inner);
    }
    options.log?.(`Project ${projectId} failed: ${message}`, error);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    try {
      await db.run(
        'DELETE FROM project_events WHERE project_id = ? AND id NOT IN (SELECT id FROM project_events WHERE project_id = ? ORDER BY id DESC LIMIT 150)',
        [projectId, projectId],
      );
    } catch {
      /* pruning is best effort */
    }
  }
}
