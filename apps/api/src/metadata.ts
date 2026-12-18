import { formatTimestamp, STOPWORDS } from './highlights.js';

export type Platform = 'tiktok' | 'youtube_shorts' | 'instagram_reels';

export const PLATFORM_LABELS: Record<Platform, string> = {
  tiktok: 'TikTok',
  youtube_shorts: 'YouTube Shorts',
  instagram_reels: 'Instagram Reels',
};

export interface ClipMetadata {
  title: string;
  caption: string;
  hashtags: string[];
  platform: Platform;
  description: string;
}

export function normalizePlatform(value: unknown, fallback: Platform): Platform {
  const raw = String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw.includes('tiktok')) return 'tiktok';
  if (raw.includes('instagram') || raw.includes('reel')) return 'instagram_reels';
  if (raw.includes('youtube') || raw.includes('shorts') || raw.includes('short')) return 'youtube_shorts';
  return fallback;
}

export function normalizeHashtags(values: unknown): string[] {
  const list = Array.isArray(values) ? values : typeof values === 'string' ? values.split(/[\s,]+/) : [];
  const out: string[] = [];
  for (const raw of list) {
    const tag = String(raw).replace(/^#+/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    if (tag.length < 2 || tag.length > 30) continue;
    const withHash = `#${tag}`;
    if (!out.includes(withHash)) out.push(withHash);
    if (out.length >= 8) break;
  }
  return out;
}

export function extractKeywords(text: string, limit = 5): string[] {
  const counts = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z0-9']*/g) ?? []) {
    const token = raw.replace(/^'+|'+$/g, '');
    if (token.length < 4 || STOPWORDS.has(token) || /^\d+$/.test(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word]) => word);
}

function trimAtWord(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

function titleCaseFirst(text: string): string {
  const clean = text.trim();
  if (!clean) return clean;
  return clean[0]!.toUpperCase() + clean.slice(1);
}

function picksPlatformFor(index: number, durationSec: number): Platform {
  const rotation: Platform[] = ['tiktok', 'youtube_shorts', 'instagram_reels'];
  if (durationSec > 45) return 'youtube_shorts';
  return rotation[index % rotation.length] ?? 'tiktok';
}

const PLATFORM_TAGS: Record<Platform, string[]> = {
  tiktok: ['#fyp', '#tiktok', '#viral'],
  youtube_shorts: ['#shorts', '#youtubeshorts', '#viral'],
  instagram_reels: ['#reels', '#explore', '#viral'],
};

export interface LocalMetadataInput {
  projectTitle: string;
  index: number;
  startSec: number;
  endSec: number;
  excerpt: string;
  transcriptBased: boolean;
}

/** Deterministic metadata from the clip text when no AI provider is configured. */
export function localMetadata(input: LocalMetadataInput): ClipMetadata {
  const { projectTitle, index, startSec, endSec, excerpt, transcriptBased } = input;
  const durationSec = Math.max(0.1, endSec - startSec);
  const platform = picksPlatformFor(index, durationSec);
  const cleanExcerpt = excerpt.replace(/\s+/g, ' ').trim();

  let title: string;
  if (cleanExcerpt) {
    const firstSentence = cleanExcerpt.split(/(?<=[.!?])\s+/)[0] ?? cleanExcerpt;
    title = titleCaseFirst(trimAtWord(firstSentence, 62));
  } else {
    title = `Clip ${index + 1} · ${formatTimestamp(startSec)}–${formatTimestamp(endSec)}`;
  }

  let caption: string;
  if (cleanExcerpt) {
    caption = trimAtWord(cleanExcerpt, 140);
  } else if (transcriptBased) {
    caption = trimAtWord(`Moment from ${projectTitle}`, 140);
  } else {
    caption = trimAtWord(`Highlight from ${projectTitle} at ${formatTimestamp(startSec)}`, 140);
  }

  const keywords = extractKeywords(cleanExcerpt, 5);
  const platformTags = PLATFORM_TAGS[platform];
  const baseTags = keywords.length > 0 ? keywords : ['highlight', 'clips', 'video'];
  const hashtags = normalizeHashtags([...baseTags, ...platformTags]).slice(0, 8);
  if (hashtags.length === 0) {
    hashtags.push('#viral', '#clips', '#shorts');
  }

  const description = `${caption}\n\n${hashtags.join(' ')}${cleanExcerpt ? '\n\nWatch the full video for the complete story.' : ''}`;
  return { title, caption, hashtags, platform, description };
}

/** Wraps an AI-generated metadata object into a validated ClipMetadata. */
export function normalizeAiMetadata(
  raw: unknown,
  fallback: ClipMetadata,
): { metadata: ClipMetadata; valid: boolean } {
  if (!raw || typeof raw !== 'object') return { metadata: fallback, valid: false };
  const obj = raw as Record<string, unknown>;
  const titleRaw = typeof obj.title === 'string' ? obj.title.trim() : '';
  const captionRaw = typeof obj.caption === 'string' ? obj.caption.trim() : '';
  const descriptionRaw = typeof obj.description === 'string' ? obj.description.trim() : '';
  const hashtags = normalizeHashtags(obj.hashtags);
  if (!titleRaw && !captionRaw && hashtags.length === 0) return { metadata: fallback, valid: false };
  const metadata: ClipMetadata = {
    title: titleRaw ? trimAtWord(titleRaw, 80) : fallback.title,
    caption: captionRaw ? trimAtWord(captionRaw, 220) : fallback.caption,
    hashtags: hashtags.length > 0 ? hashtags.slice(0, 8) : fallback.hashtags,
    platform: normalizePlatform(obj.suggested_platform ?? obj.platform, fallback.platform),
    description: descriptionRaw
      ? trimAtWord(descriptionRaw, 360)
      : `${captionRaw || fallback.caption}\n\n${(hashtags.length > 0 ? hashtags : fallback.hashtags).join(' ')}`,
  };
  return { metadata, valid: true };
}
