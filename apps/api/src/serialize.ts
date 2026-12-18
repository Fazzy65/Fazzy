import { PLATFORM_LABELS, normalizePlatform, type Platform } from './metadata.js';

export interface ProjectDto {
  id: string;
  title: string;
  sourceType: string;
  sourceUrl: string | null;
  originalName: string;
  mime: string;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  status: string;
  stage: string;
  progress: number;
  error: string | null;
  generator: string | null;
  transcriptSource: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  clipCount: number;
  clipCountDone: number;
  clipCountFailed: number;
}

export interface ClipDto {
  id: string;
  projectId: string;
  projectTitle?: string;
  idx: number;
  title: string;
  caption: string;
  hashtags: string[];
  platform: Platform;
  platformLabel: string;
  description: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  score: number;
  reason: string;
  quote: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  status: string;
  error: string | null;
  warnings: string[];
  fileUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_SELECT = `
  SELECT p.*,
    (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
    (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'done') AS clip_count_done,
    (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'failed') AS clip_count_failed
  FROM projects p
`;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseJsonArray(value: unknown): unknown[] {
  if (typeof value !== 'string' || value.length === 0) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function toProject(row: Record<string, unknown>): ProjectDto {
  return {
    id: str(row.id),
    title: str(row.title, 'Untitled video'),
    sourceType: str(row.source_type, 'upload'),
    sourceUrl: typeof row.source_url === 'string' ? row.source_url : null,
    originalName: str(row.original_name),
    mime: str(row.mime),
    sizeBytes: num(row.size_bytes),
    durationSec: row.duration_sec === null || row.duration_sec === undefined ? null : num(row.duration_sec),
    width: row.width === null || row.width === undefined ? null : num(row.width),
    height: row.height === null || row.height === undefined ? null : num(row.height),
    hasAudio: Boolean(Number(row.has_audio ?? 1)),
    status: str(row.status, 'queued'),
    stage: str(row.stage, 'Queued'),
    progress: Math.round(num(row.progress)),
    error: typeof row.error === 'string' && row.error.length > 0 ? row.error : null,
    generator: typeof row.generator === 'string' ? row.generator : null,
    transcriptSource: typeof row.transcript_source === 'string' ? row.transcript_source : null,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    completedAt: typeof row.completed_at === 'string' ? row.completed_at : null,
    clipCount: num(row.clip_count),
    clipCountDone: num(row.clip_count_done),
    clipCountFailed: num(row.clip_count_failed),
  };
}

export function toClip(row: Record<string, unknown>): ClipDto {
  const platform = normalizePlatform(row.platform, 'tiktok');
  const status = str(row.status, 'pending');
  const hasFile = status === 'done' && typeof row.file_path === 'string' && row.file_path.length > 0;
  return {
    id: str(row.id),
    projectId: str(row.project_id),
    ...(typeof row.project_title === 'string' ? { projectTitle: row.project_title } : {}),
    idx: num(row.idx),
    title: str(row.title, 'Clip'),
    caption: str(row.caption),
    hashtags: parseJsonArray(row.hashtags).map(String),
    platform,
    platformLabel: PLATFORM_LABELS[platform],
    description: str(row.description),
    startSec: num(row.start_sec),
    endSec: num(row.end_sec),
    durationSec: num(row.duration_sec),
    score: num(row.score),
    reason: str(row.reason),
    quote: str(row.quote),
    sizeBytes: num(row.size_bytes),
    width: row.width === null || row.width === undefined ? null : num(row.width),
    height: row.height === null || row.height === undefined ? null : num(row.height),
    status,
    error: typeof row.error === 'string' && row.error.length > 0 ? row.error : null,
    warnings: parseJsonArray(row.warnings).map(String),
    fileUrl: hasFile ? `/api/clips/${str(row.id)}/file` : null,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}
