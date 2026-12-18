import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { config } from './config.js';
import type { EnergyProfile } from './highlights.js';

export class FfmpegError extends Error {
  constructor(
    message: string,
    public readonly stderrTail: string,
    public readonly code: number | null,
  ) {
    super(message);
    this.name = 'FfmpegError';
  }
}

export interface RunOptions {
  timeoutMs?: number;
  cwd?: string;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
  maxTail?: number;
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

/** Runs ffmpeg/ffprobe without a shell, capturing bounded output. */
export function runTool(bin: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const maxTail = options.maxTail ?? 50_000;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let stdoutCarry = '';
    let stderrCarry = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
      reject(new FfmpegError(`${bin} timed out after ${Math.round(timeoutMs / 1000)}s`, stderr.slice(-maxTail), null));
    }, timeoutMs);

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };

    child.on('error', (err) => {
      const missing = (err as NodeJS.ErrnoException).code === 'ENOENT';
      fail(new FfmpegError(missing ? `${bin} is not installed or not on PATH` : `${bin} failed to start: ${err.message}`, '', null));
    });

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stdout.length < 500_000) stdout += text;
      if (options.onStdoutLine) {
        stdoutCarry += text;
        const lines = stdoutCarry.split(/\r?\n/);
        stdoutCarry = lines.pop() ?? '';
        for (const line of lines) options.onStdoutLine(line);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr = (stderr + text).slice(-maxTail * 2);
      if (options.onStderrLine) {
        stderrCarry += text;
        const lines = stderrCarry.split(/\r?\n/);
        stderrCarry = lines.pop() ?? '';
        for (const line of lines) options.onStderrLine(line);
      }
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.onStdoutLine && stdoutCarry.trim()) options.onStdoutLine(stdoutCarry);
      if (options.onStderrLine && stderrCarry.trim()) options.onStderrLine(stderrCarry);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const tail = stderr.slice(-maxTail).trim();
        const lastLine = tail.split('\n').filter(Boolean).pop() ?? '';
        reject(
          new FfmpegError(
            `${bin} exited ${signal ? `with signal ${signal}` : `with code ${code}`}${lastLine ? `: ${lastLine.slice(0, 200)}` : ''}`,
            tail,
            code,
          ),
        );
      }
    });
  });
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function parseRational(rate: unknown): number {
  const raw = typeof rate === 'string' ? rate : '';
  const [a, b] = raw.split('/').map(Number);
  if (a && b && b !== 0) return a / b;
  return num(raw, 0);
}

export interface MediaProbe {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string;
  format: string;
}

export async function probeMedia(filePath: string): Promise<MediaProbe> {
  const args = [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ];
  const { stdout } = await runTool(config.ffprobePath, args, { timeoutMs: 60_000 });
  let parsed: {
    streams?: Array<Record<string, unknown>>;
    format?: Record<string, unknown>;
  };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new FfmpegError('ffprobe returned unreadable metadata', stdout.slice(0, 500), 1);
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video' && s.disposition && (s.disposition as Record<string, unknown>).attached_pic !== 1)
    ?? streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const format = parsed.format ?? {};
  const durationCandidates = [format.duration, video?.duration, audio?.duration].map((v) => num(v, 0));
  const durationSec = Math.max(...durationCandidates, 0);
  if (!video || durationSec <= 0) {
    return {
      durationSec: 0,
      width: 0,
      height: 0,
      fps: 0,
      hasVideo: false,
      hasAudio: Boolean(audio),
      videoCodec: '',
      audioCodec: audio ? String(audio.codec_name ?? '') : '',
      format: String(format.format_name ?? ''),
    };
  }
  return {
    durationSec,
    width: Math.round(num(video.width, 0)),
    height: Math.round(num(video.height, 0)),
    fps: parseRational(video.avg_frame_rate) || parseRational(video.r_frame_rate) || 30,
    hasVideo: true,
    hasAudio: Boolean(audio),
    videoCodec: String(video.codec_name ?? ''),
    audioCodec: audio ? String(audio.codec_name ?? '') : '',
    format: String(format.format_name ?? ''),
  };
}

/** Extracts mono 16 kHz PCM for transcription and audio energy analysis. */
export async function extractAudio(inputPath: string, wavPath: string): Promise<void> {
  await runTool(
    config.ffmpegPath,
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath],
    { timeoutMs: 300_000 },
  );
}

/**
 * Computes short-time RMS energy from a 16 kHz mono 16-bit WAV. Values are
 * normalised 0..1 against the 95th percentile so quiet recordings still yield
 * useful relative energy.
 */
export async function analyzeAudio(wavPath: string, windowSec = 0.5): Promise<EnergyProfile> {
  const buf = await readFile(wavPath);
  if (buf.length < 64 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new FfmpegError('Audio analysis failed: WAV header not recognised', '', 1);
  }
  let offset = 12;
  let dataOffset = -1;
  let dataSize = 0;
  let sampleRate = 16000;
  let channels = 1;
  let bits = 16;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(body + 2) || 1;
      sampleRate = buf.readUInt32LE(body + 4) || 16000;
      bits = buf.readUInt16LE(body + 14) || 16;
    } else if (id === 'data') {
      dataOffset = body;
      dataSize = Math.min(size, buf.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (dataOffset < 0 || bits !== 16) {
    throw new FfmpegError('Audio analysis failed: unsupported WAV layout', '', 1);
  }
  const bytesPerSample = 2 * Math.max(1, channels);
  const totalSamples = Math.floor(dataSize / bytesPerSample);
  const samplesPerWindow = Math.max(1, Math.round(sampleRate * windowSec));
  const windowCount = Math.floor(totalSamples / samplesPerWindow);
  if (windowCount === 0) {
    return { windowSec, values: [], durationSec: totalSamples / sampleRate };
  }
  const rmsValues: number[] = new Array(windowCount);
  for (let w = 0; w < windowCount; w += 1) {
    let sumSquares = 0;
    const sampleStart = w * samplesPerWindow;
    for (let i = 0; i < samplesPerWindow; i += 1) {
      const pos = dataOffset + (sampleStart + i) * bytesPerSample;
      const sample = buf.readInt16LE(pos) / 32768;
      sumSquares += sample * sample;
    }
    rmsValues[w] = Math.sqrt(sumSquares / samplesPerWindow);
  }
  const sorted = [...rmsValues].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  const reference = p95 > 1e-4 ? p95 : max > 1e-4 ? max : 1;
  const values = rmsValues.map((v) => Math.max(0, Math.min(1, Number((v / (reference * 1.08)).toFixed(4)))));
  return { windowSec, values, durationSec: totalSamples / sampleRate };
}

export interface RenderClipOptions {
  sourcePath: string;
  startSec: number;
  durationSec: number;
  /** Output path relative to workDir (we render with cwd = workDir). */
  outputName: string;
  /** Working directory where captions.ass and the output file live. */
  workDir: string;
  /** Relative ASS filename inside workDir, or null for no burned captions. */
  subtitlesName?: string | null;
  width: number;
  height: number;
  hasAudio: boolean;
  onProgress?: (fraction: number) => void;
}

export interface RenderClipResult {
  outputPath: string;
  encoder: string;
  warnings: string[];
}

function quoteFilterPath(value: string): string {
  return `'${value.replace(/\\/g, '/').replace(/'/g, "\\'")}'`;
}

function buildVideoFilter(options: RenderClipOptions, withSubtitles: boolean): string {
  const { width, height } = options;
  const parts = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=bicubic`,
    `crop=${width}:${height}`,
    'setsar=1',
    'fps=30',
  ];
  if (withSubtitles && options.subtitlesName) {
    parts.push(`subtitles=${quoteFilterPath(options.subtitlesName)}:fontsdir=${quoteFilterPath(config.fontsDir)}`);
  }
  const fade = Math.min(0.35, Math.max(0.1, options.durationSec / 6));
  parts.push(`fade=t=in:st=0:d=${fade.toFixed(2)}`);
  parts.push(`fade=t=out:st=${Math.max(0, options.durationSec - fade).toFixed(2)}:d=${fade.toFixed(2)}`);
  return parts.join(',');
}

const AUDIO_FILTERS = {
  full: 'highpass=f=85,afftdn=nf=-25,loudnorm=I=-14:TP=-1.5:LRA=11',
  light: 'highpass=f=85,loudnorm=I=-14:TP=-1.5:LRA=11',
  none: null,
} as const;

type AudioLevel = keyof typeof AUDIO_FILTERS;

interface Attempt {
  audio: AudioLevel;
  subtitles: boolean;
  encoder: 'libx264' | 'mpeg4';
}

/**
 * Renders one vertical 9:16 clip: center reframe, burned ASS captions, subtle
 * fades, audio cleanup + loudness normalization. Falls back step by step if the
 * audio enhancer, subtitle filter or H.264 encoder is unavailable, recording a
 * warning for every degradation instead of failing silently.
 */
export async function renderClip(options: RenderClipOptions): Promise<RenderClipResult> {
  const attempts: Attempt[] = [];
  const withSubs = Boolean(options.subtitlesName);
  const encoders: Array<Attempt['encoder']> = ['libx264', 'mpeg4'];
  // Primary path first, then progressively simpler fallbacks.
  for (const encoder of encoders) {
    if (options.hasAudio) {
      attempts.push({ audio: 'full', subtitles: withSubs, encoder });
      attempts.push({ audio: 'light', subtitles: withSubs, encoder });
      attempts.push({ audio: 'none', subtitles: withSubs, encoder });
      attempts.push({ audio: 'full', subtitles: false, encoder });
      attempts.push({ audio: 'none', subtitles: false, encoder });
    } else {
      attempts.push({ audio: 'none', subtitles: withSubs, encoder });
      attempts.push({ audio: 'none', subtitles: false, encoder });
    }
  }

  const warnings: string[] = [];
  const seenFailures = new Set<string>();
  let lastError: FfmpegError | null = null;

  const outputPath = `${options.workDir}/${options.outputName}`;
  const start = Math.max(0, options.startSec);
  const duration = Math.max(0.2, options.durationSec);

  for (const attempt of attempts) {
    const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1'];
    args.push('-ss', start.toFixed(3), '-i', options.sourcePath, '-t', duration.toFixed(3));
    args.push('-vf', buildVideoFilter(options, attempt.subtitles));
    const audioFilter = AUDIO_FILTERS[attempt.audio];
    if (options.hasAudio) {
      if (audioFilter) args.push('-af', audioFilter);
      args.push('-map', '0:v:0', '-map', '0:a:0?');
    } else {
      args.push('-map', '0:v:0', '-an');
    }
    if (attempt.encoder === 'libx264') {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
    } else {
      args.push('-c:v', 'mpeg4', '-q:v', '4', '-pix_fmt', 'yuv420p');
    }
    if (options.hasAudio) args.push('-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2');
    args.push('-movflags', '+faststart', '-t', duration.toFixed(3), '-f', 'mp4', outputPath);

    try {
      await runTool(config.ffmpegPath, args, {
        cwd: options.workDir,
        timeoutMs: 15 * 60_000,
        onStdoutLine: (line) => {
          if (!options.onProgress) return;
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim());
          if (!m) return;
          const micros = Number(m[1]);
          if (!Number.isFinite(micros) || micros <= 0) return;
          options.onProgress(Math.min(1, micros / 1e6 / duration));
        },
      });
      return { outputPath, encoder: attempt.encoder, warnings };
    } catch (error) {
      const ffErr = error instanceof FfmpegError ? error : new FfmpegError(error instanceof Error ? error.message : String(error), '', null);
      lastError = ffErr;
      const key = `${attempt.encoder}|${attempt.audio}|${attempt.subtitles}`;
      if (!seenFailures.has(key)) {
        seenFailures.add(key);
        if (attempt.encoder === 'mpeg4' && ffErr.message.includes('not installed')) break; // ffmpeg missing entirely
        // Record the reason this exact configuration was discarded, deduplicated by message.
        const msgKey = ffErr.stderrTail.split('\n').filter(Boolean).slice(-1)[0] || ffErr.message;
        if (!seenFailures.has(`msg:${msgKey}`)) {
          seenFailures.add(`msg:${msgKey}`);
          if (attempt !== attempts[0]) {
            const label = attempt.subtitles
              ? attempt.audio === 'full'
                ? 'Full render'
                : attempt.audio === 'light'
                  ? 'Light audio cleanup'
                  : 'Basic render'
              : 'Render without burned captions';
            warnings.push(`${label} fallback used (${msgKey.slice(0, 160)})`);
          }
        }
      }
      if (ffErr.message.includes('is not installed')) break;
    }
  }

  throw lastError ?? new FfmpegError('ffmpeg render failed', '', null);
}

export async function fileSize(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}
