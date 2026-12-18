import type { TranscriptSegment, TranscriptWord } from './ai.js';

export interface EnergyProfile {
  windowSec: number;
  values: number[];
  durationSec: number;
}

export interface Sentence {
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
}

export interface EnergyBlock {
  start: number;
  end: number;
  text: string;
  meanEnergy: number;
  peakEnergy: number;
}

export interface Candidate {
  start: number;
  end: number;
  text: string;
  score: number;
  reason: string;
  sentenceStart: number;
  sentenceEnd: number;
}

export interface Unit {
  start: number;
  end: number;
  text: string;
}

const TERMINAL = /[.!?…。！？]$/;
const PUNCT_ONLY = /^[.,!?;:%)}\]"'…]+$/;

function joinWords(words: string[]): string {
  let out = '';
  for (const raw of words) {
    const w = raw.trim();
    if (!w) continue;
    if (out.length === 0) out = w;
    else if (PUNCT_ONLY.test(w)) out += w;
    else out += ` ${w}`;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function segmentWords(segment: TranscriptSegment): TranscriptWord[] {
  if (segment.words && segment.words.length > 0) {
    return segment.words
      .map((w) => ({ ...w, word: w.word.trim() }))
      .filter((w) => w.word.length > 0);
  }
  const tokens = segment.text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalChars = tokens.reduce((sum, t) => sum + t.length + 1, 0);
  const span = Math.max(0.1, segment.end - segment.start);
  const words: TranscriptWord[] = [];
  let cursor = segment.start;
  for (const token of tokens) {
    const share = ((token.length + 1) / totalChars) * span;
    words.push({ start: cursor, end: Math.min(segment.end, cursor + share), word: token });
    cursor += share;
  }
  return words;
}

/**
 * Groups a transcript into sentences using punctuation, pause gaps and a maximum
 * length. Every sentence boundary falls on a word boundary, so clips never cut
 * a word in half.
 */
export function buildSentences(segments: TranscriptSegment[], options: { maxSentenceSec?: number } = {}): Sentence[] {
  const maxSentenceSec = options.maxSentenceSec ?? 12;
  const words: TranscriptWord[] = [];
  for (const segment of [...segments].sort((a, b) => a.start - b.start)) {
    words.push(...segmentWords(segment));
  }
  if (words.length === 0) return [];

  const sentences: Sentence[] = [];
  let current: TranscriptWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    const first = current[0];
    const last = current[current.length - 1];
    if (!first || !last) {
      current = [];
      return;
    }
    const text = joinWords(current.map((w) => w.word));
    if (text.length > 0) {
      sentences.push({ start: first.start, end: last.end, text, words: current });
    }
    current = [];
  };

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word) continue;
    current.push(word);
    const first = current[0];
    const next = words[i + 1];
    const duration = word.end - (first?.start ?? word.start);
    const trimmed = word.word.trim();
    const gap = next ? next.start - word.end : Infinity;
    const endsSentence = TERMINAL.test(trimmed);
    const longPause = gap > 0.9 && duration >= 1.2;
    const tooLong = duration >= maxSentenceSec;
    if (endsSentence || longPause || tooLong || !next) {
      // Do not end a sentence on a dangling connector like "and" or "but" if a
      // pause follows; wait for the next word within a short window.
      const dangling = !endsSentence && !tooLong && next && /^(and|but|so|because|or|then|which|that)$/i.test(trimmed);
      if (!dangling) flush();
    }
  }
  flush();
  return sentences;
}

/**
 * Computes energetic audio blocks from a per-window energy profile. Blocks are
 * merged across short quiet gaps and capped in length.
 */
export function buildEnergyBlocks(
  profile: EnergyProfile,
  options: { activityThreshold?: number; minGapSec?: number; minBlockSec?: number; maxBlockSec?: number } = {},
): EnergyBlock[] {
  const threshold = options.activityThreshold ?? 0.12;
  const minGap = options.minGapSec ?? 1.0;
  const minBlock = options.minBlockSec ?? 1.5;
  const maxBlock = options.maxBlockSec ?? 45;
  const { windowSec, values, durationSec } = profile;
  if (values.length === 0) return [];

  const raw: Array<{ start: number; end: number; energies: number[] }> = [];
  let open: { start: number; end: number; energies: number[] } | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i] ?? 0;
    const start = i * windowSec;
    const end = Math.min(durationSec, start + windowSec);
    if (value >= threshold) {
      if (open && start - open.end <= minGap) {
        open.end = end;
        open.energies.push(value);
      } else {
        if (open) raw.push(open);
        open = { start, end, energies: [value] };
      }
    }
  }
  if (open) raw.push(open);

  const blocks: EnergyBlock[] = [];
  for (const item of raw) {
    const length = item.end - item.start;
    if (length < minBlock) continue;
    const splits = Math.max(1, Math.ceil(length / maxBlock));
    const partLen = length / splits;
    for (let s = 0; s < splits; s += 1) {
      const start = item.start + s * partLen;
      const end = Math.min(item.end, start + partLen);
      // Slice energies approximately for split blocks.
      const perPart = Math.max(1, Math.floor(item.energies.length / splits));
      const slice = item.energies.slice(s * perPart, s === splits - 1 ? undefined : (s + 1) * perPart);
      const mean = slice.length > 0 ? slice.reduce((a, b) => a + b, 0) / slice.length : 0;
      const peak = slice.length > 0 ? Math.max(...slice) : 0;
      blocks.push({ start, end, text: '', meanEnergy: mean, peakEnergy: peak });
    }
  }
  return blocks;
}

export function meanEnergyInWindow(profile: EnergyProfile | null, start: number, end: number): number {
  if (!profile || profile.values.length === 0) return 0;
  const first = Math.max(0, Math.floor(start / profile.windowSec));
  const last = Math.min(profile.values.length - 1, Math.ceil(end / profile.windowSec) - 1);
  if (last < first) return 0;
  let sum = 0;
  let count = 0;
  for (let i = first; i <= last; i += 1) {
    sum += profile.values[i] ?? 0;
    count += 1;
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Generates sentence-aligned candidate windows that fit within [minDur, maxDur]
 * and aim for targetDur. The last sentence is never cut mid-sentence.
 */
export function buildCandidates(
  units: Unit[],
  options: { minDur: number; maxDur: number; targetDur: number; maxStarts?: number },
): Candidate[] {
  const { minDur, maxDur, targetDur } = options;
  const maxStarts = options.maxStarts ?? 90;
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  const push = (i: number, j: number) => {
    const a = units[i];
    const b = units[j];
    if (!a || !b) return;
    const start = a.start;
    const end = b.end;
    const duration = end - start;
    if (duration < minDur || duration > maxDur) return;
    const key = `${i}:${j}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({
      start,
      end,
      text: units
        .slice(i, j + 1)
        .map((u) => u.text)
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
      score: 0,
      reason: '',
      sentenceStart: i,
      sentenceEnd: j,
    });
  };

  for (let i = 0; i < units.length && i < maxStarts; i += 1) {
    let j = i;
    while (j + 1 < units.length) {
      const next = units[j + 1];
      const startUnit = units[i];
      if (!next || !startUnit) break;
      if (next.end - startUnit.start > maxDur) break;
      j += 1;
    }
    const startUnit = units[i];
    const endUnit = units[j];
    if (!startUnit || !endUnit) continue;
    const duration = endUnit.end - startUnit.start;
    if (duration >= minDur) {
      push(i, j);
      // Also offer a tighter window that lands nearer the target when the max
      // window runs much longer than the target feel.
      if (duration > targetDur * 1.45 && j > i) {
        let k = j - 1;
        while (k > i) {
          const ku = units[k];
          if (!ku) break;
          if (ku.end - startUnit.start <= targetDur * 1.25) break;
          k -= 1;
        }
        push(i, k);
      }
    } else if (j === i && endUnit.end - startUnit.start >= 2) {
      // Very short single unit: keep when the caller lowered minDur via fallback.
    }
  }
  return candidates;
}

const HOOK_STRONG = new RegExp(
  '\\b(secret|mistake|never|always|truth|how|why|what|hack|free|money|easiest|fastest|biggest|warning|stop|revealed|insane|crazy|unbelievable|actually|listen|imagine|nobody|everyone|instantly|turns out|here\'?s why|the reason|you need|don\'?t)\\b',
  'gi',
);

export interface LocalScoreInfo {
  score: number;
  reason: string;
}

export function scoreCandidateLocally(
  candidate: Pick<Candidate, 'text' | 'start' | 'end'>,
  profile: EnergyProfile | null,
): LocalScoreInfo {
  const text = candidate.text;
  const lower = text.toLowerCase();
  const duration = candidate.end - candidate.start;
  const reasons: string[] = [];
  let score = 0;

  const hookMatches = lower.match(HOOK_STRONG)?.length ?? 0;
  const hookPart = Math.min(0.32, hookMatches * 0.09);
  if (hookPart > 0) {
    score += hookPart;
    reasons.push('strong hook language');
  }
  if (/\?/.test(text)) {
    score += 0.08;
    reasons.push('question');
  }
  if (/!/.test(text)) {
    score += 0.05;
  }
  if (/\d/.test(text)) {
    score += 0.05;
    reasons.push('specific numbers');
  }
  if (/\b(you|your|we|i)\b/i.test(lower)) {
    score += 0.05;
    reasons.push('direct address');
  }
  if (hookMatches === 0 && /\?/.test(text) === false && /\d/.test(text) === false && /\b(you|your|we|i)\b/i.test(lower) === false) {
    reasons.push('complete, self-contained thought');
  }
  if (duration >= 15 && duration <= 45) {
    score += 0.15;
    reasons.push('ideal short-clip length');
  } else {
    score += 0.06;
  }

  const energy = meanEnergyInWindow(profile, candidate.start, candidate.end);
  score += energy * 0.25;
  if (energy > 0.5) reasons.push('high audio energy');

  // Keyword density bonus (content words, excluding stopwords).
  const tokens = tokenSet(text);
  score += Math.min(0.1, (tokens.size / 40) * 0.1);

  score = Math.max(0, Math.min(1, Number(score.toFixed(4))));
  return { score, reason: reasons.slice(0, 3).join(', ') || 'complete moment' };
}

export function scoreEnergyCandidate(candidate: Pick<Candidate, 'start' | 'end'>, blocks: EnergyBlock[]): LocalScoreInfo {
  const overlapping = blocks.filter((b) => Math.min(b.end, candidate.end) - Math.max(b.start, candidate.start) > 0);
  const mean = overlapping.length > 0 ? overlapping.reduce((s, b) => s + b.meanEnergy, 0) / overlapping.length : 0;
  const peak = overlapping.reduce((s, b) => Math.max(s, b.peakEnergy), 0);
  const duration = candidate.end - candidate.start;
  const fit = duration >= 15 && duration <= 45 ? 0.25 : 0.12;
  const score = Math.max(0, Math.min(1, Number((0.25 + mean * 0.45 + peak * 0.15 + fit).toFixed(4))));
  const reasons: string[] = [];
  if (peak > 0.8 || mean > 0.5) reasons.push('sustained loud speech/energy');
  reasons.push(duration >= 15 && duration <= 45 ? 'ideal short-clip length' : 'energetic moment');
  return { score, reason: reasons.join(', ') };
}

const STOPWORDS = new Set([
  'the','and','for','that','this','with','you','your','are','was','were','have','has','had','not','but','they','them','their','there','here','what','when','where','which','who','how','why','will','would','can','could','should','about','from','into','just','like','more','than','then','them','these','those','been','being','because','really','very','much','some','any','all','also','out','off','over','under','again','only','other','such','than','too','very','one','two','get','got','make','made','say','said','says','going','gonna','want','wanna','know','think','right','yeah','okay','well','now','im','ive','dont','doesnt','didnt','isnt','arent','wasnt','werent','wont','cant','couldnt','shouldnt','wouldnt','thats','theres','whats','lets','its','it\'s','i\'m','you\'re','we\'re','they\'re','he\'s','she\'s','a','an','to','of','in','on','at','by','as','is','it','be','or','if','so','do','does','did','me','my','we','us','our','he','she','his','her','him','up','down','no','yes','oh','um','uh','ah',
]);

export function tokenSet(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z0-9']+/g) ?? []) {
    const token = raw.replace(/^'+|'+$/g, '');
    if (token.length > 2 && !STOPWORDS.has(token) && !/^\d+$/.test(token)) out.add(token);
  }
  return out;
}

export function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const token of a) if (b.has(token)) common += 1;
  return common / (a.size + b.size - common);
}

export interface SelectOptions {
  durationSec: number;
  maxClips: number;
  minQuality?: number;
  relativeQuality?: number;
  similarityThreshold?: number;
  /** Optional cap override (e.g. tests). */
  maxClipsCap?: number;
}

/**
 * Greedily selects non-overlapping, non-duplicate highlights ordered by score.
 * Clip count adapts to video length and highlight quality instead of a fixed count.
 */
export function selectHighlights(candidates: Candidate[], options: SelectOptions): Candidate[] {
  if (candidates.length === 0) return [];
  const minQuality = options.minQuality ?? 0.3;
  const relativeQuality = options.relativeQuality ?? 0.55;
  const similarityThreshold = options.similarityThreshold ?? 0.42;
  const maxClips = Math.max(1, Math.min(options.maxClips, options.maxClipsCap ?? 12));

  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const bestScore = sorted[0]?.score ?? 0;
  const threshold = Math.max(minQuality, bestScore * relativeQuality);
  const lengthCap = Math.max(1, Math.min(maxClips, Math.ceil(options.durationSec / 45)));

  const selected: Candidate[] = [];
  const tokenCache = new Map<Candidate, Set<string>>();
  const tokensOf = (c: Candidate): Set<string> => {
    let t = tokenCache.get(c);
    if (!t) {
      t = tokenSet(c.text);
      tokenCache.set(c, t);
    }
    return t;
  };

  for (const candidate of sorted) {
    if (selected.length >= lengthCap) break;
    if (candidate.score < threshold) break;
    let skip = false;
    for (const picked of selected) {
      const overlap = Math.min(candidate.end, picked.end) - Math.max(candidate.start, picked.start);
      const shortest = Math.min(candidate.end - candidate.start, picked.end - picked.start);
      if (overlap > Math.min(3, shortest * 0.5) || overlap > shortest * 0.5) {
        skip = true;
        break;
      }
      if (candidate.text && picked.text) {
        const sim = similarity(tokensOf(candidate), tokensOf(picked));
        if (sim > similarityThreshold) {
          skip = true;
          break;
        }
      }
    }
    if (!skip) selected.push(candidate);
  }

  if (selected.length === 0) {
    const best = sorted[0];
    if (best) selected.push(best);
  }
  return selected.sort((a, b) => a.start - b.start);
}

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export { STOPWORDS };
