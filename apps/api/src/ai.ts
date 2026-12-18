import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { config } from './config.js';
import { runTool } from './ffmpeg.js';

/** Word-level timestamp as returned by transcription providers. */
export interface WordStamp {
  start: number;
  end: number;
  word: string;
}

export interface TranscriptionSegment {
  start: number;
  end: number;
  text: string;
  words?: WordStamp[];
}

export interface TranscriptResult {
  segments: TranscriptionSegment[];
  words: WordStamp[];
  model: string;
}

export function aiEnabled(): boolean {
  return config.openaiApiKey.length > 0;
}

function aiErrorText(status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string };
    detail = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || '';
  } catch {
    detail = body.slice(0, 200);
  }
  const hint = status === 401 ? 'API key rejected' : status === 429 ? 'rate limited or out of credits' : `HTTP ${status}`;
  return detail ? `${hint}: ${detail.slice(0, 160)}` : hint;
}

const CHUNK_SEC = 480; // 8 minutes ≈ 15 MB of 16 kHz mono 16-bit WAV

async function postTranscriptionChunk(
  chunkPath: string,
  includeWordGranularity: boolean,
): Promise<TranscriptionSegment[]> {
  const bytes = await readFile(chunkPath);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'audio/wav' }), basename(chunkPath));
  form.append('model', config.transcribeModel);
  form.append('response_format', 'verbose_json');
  if (includeWordGranularity) form.append('timestamp_granularities[]', 'word');

  const response = await fetch(`${config.openaiBaseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.openaiApiKey}` },
    body: form,
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) {
    const body = await response.text();
    if (includeWordGranularity && response.status === 400) {
      // Some OpenAI-compatible providers reject timestamp_granularities; retry without it.
      return postTranscriptionChunk(chunkPath, false);
    }
    throw new Error(aiErrorText(response.status, body));
  }
  const data = (await response.json()) as {
    segments?: Array<{ start?: number; end?: number; text?: string }>;
    words?: Array<{ start?: number; end?: number; word?: string; text?: string }>;
  };
  const words: WordStamp[] = (data.words || [])
    .filter((w) => typeof w.start === 'number' && typeof w.end === 'number')
    .map((w) => ({ start: Number(w.start), end: Number(w.end), word: String(w.word ?? w.text ?? '').trim() }))
    .filter((w) => w.word.length > 0);
  const segments: TranscriptionSegment[] = (data.segments || [])
    .filter((s) => typeof s.start === 'number' && typeof s.end === 'number')
    .map((s) => ({ start: Number(s.start), end: Number(s.end), text: String(s.text ?? '').trim() }))
    .filter((s) => s.text.length > 0);
  // Attach words to segments they overlap, so sentence building keeps word timing.
  if (words.length > 0) {
    for (const seg of segments) {
      const segWords = words.filter((w) => w.end > seg.start && w.start < seg.end);
      if (segWords.length > 0) seg.words = segWords;
    }
  }
  return segments;
}

/**
 * Transcribes a 16 kHz mono WAV with an OpenAI-compatible audio endpoint.
 * Long audio is split into 8-minute chunks with offsets applied.
 */
export async function transcribeAudio(
  wavPath: string,
  durationSec: number,
  workDir: string,
  onProgress: (fraction: number) => void,
): Promise<TranscriptResult> {
  const chunks: Array<{ path: string; offset: number }> = [];
  if (durationSec <= CHUNK_SEC + 5) {
    chunks.push({ path: wavPath, offset: 0 });
  } else {
    const pattern = `${workDir}/audio-chunk-%03d.wav`;
    await runTool(
      config.ffmpegPath,
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, '-f', 'segment', '-segment_time', String(CHUNK_SEC), '-c:a', 'pcm_s16le', pattern],
      { timeoutMs: 300_000 },
    );
    const count = Math.ceil(durationSec / CHUNK_SEC);
    for (let i = 0; i < count; i += 1) {
      chunks.push({ path: pattern.replace('%03d', String(i).padStart(3, '0')), offset: i * CHUNK_SEC });
    }
  }

  const allSegments: TranscriptionSegment[] = [];
  const allWords: WordStamp[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk) continue;
    const segments = await postTranscriptionChunk(chunk.path, true);
    for (const seg of segments) {
      const offsetWords = seg.words?.map((w) => ({ ...w, start: w.start + chunk.offset, end: w.end + chunk.offset }));
      allSegments.push({
        start: seg.start + chunk.offset,
        end: seg.end + chunk.offset,
        text: seg.text,
        ...(offsetWords ? { words: offsetWords } : {}),
      });
      if (offsetWords) allWords.push(...offsetWords);
    }
    onProgress((i + 1) / chunks.length);
  }
  allSegments.sort((a, b) => a.start - b.start);
  allWords.sort((a, b) => a.start - b.start);
  return { segments: allSegments, words: allWords, model: config.transcribeModel };
}

function extractJson(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const starts = [cleaned.indexOf('{'), cleaned.indexOf('[')].filter((n) => n >= 0);
    const first = starts.length > 0 ? Math.min(...starts) : -1;
    if (first < 0) throw new Error('No JSON found in model response');
    const opening = cleaned[first];
    const closing = opening === '{' ? '}' : ']';
    const last = cleaned.lastIndexOf(closing);
    if (last <= first) throw new Error('Incomplete JSON in model response');
    return JSON.parse(cleaned.slice(first, last + 1));
  }
}

export type ChatResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Calls an OpenAI-compatible chat endpoint and parses a JSON object/array reply. */
export async function chatJson<T>(
  system: string,
  user: string,
  options: { maxTokens?: number; temperature?: number } = {},
): Promise<ChatResult<T>> {
  if (!aiEnabled()) return { ok: false, error: 'OPENAI_API_KEY is not configured' };
  const baseBody = {
    model: config.chatModel,
    temperature: options.temperature ?? 0.4,
    max_tokens: options.maxTokens ?? 1200,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  const call = async (withJsonMode: boolean): Promise<Response> =>
    fetch(`${config.openaiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.openaiApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(withJsonMode ? { ...baseBody, response_format: { type: 'json_object' } } : baseBody),
      signal: AbortSignal.timeout(60_000),
    });

  try {
    let response = await call(true);
    if ((response.status === 400 || response.status === 422) && !response.ok) {
      response = await call(false);
    }
    if (!response.ok) {
      return { ok: false, error: aiErrorText(response.status, await response.text()) };
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content || !content.trim()) return { ok: false, error: 'Model returned an empty response' };
    return { ok: true, data: extractJson(content) as T };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message.slice(0, 200) };
  }
}
