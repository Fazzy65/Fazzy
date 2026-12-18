import type { TranscriptWord } from './ai.js';

export interface CaptionCueWord {
  text: string;
  start: number;
  end: number;
  important: boolean;
}

export interface CaptionCue {
  start: number;
  end: number;
  words: CaptionCueWord[];
}

const IMPORTANT_WORDS = new Set([
  'secret','truth','never','always','money','free','mistake','biggest','fastest','easiest','hack','warning',
  'stop','instantly','actually','listen','imagine','everyone','nobody','everything','nothing','why','how','now',
  'today','million','billion','thousand','percent','best','worst','crazy','insane','unbelievable','revealed',
]);

export function isImportantWord(raw: string): boolean {
  const word = raw.replace(/^[^\w]+|[^\w]+$/g, '');
  if (word.length === 0) return false;
  if (/\d/.test(word)) return true;
  if (word.length >= 7) return true;
  if (word.length >= 3 && word === word.toUpperCase() && /[A-Z]/.test(word)) return true;
  return IMPORTANT_WORDS.has(word.toLowerCase());
}

function cleanWord(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function charCount(words: TranscriptWord[]): number {
  return words.reduce((sum, w) => sum + cleanWord(w.word).length + 1, 0);
}

/** Groups word timestamps into short caption lines inside [clipStart, clipEnd]. */
export function buildCaptionCues(
  words: TranscriptWord[],
  clipStart: number,
  clipEnd: number,
  options: { maxWordsPerLine?: number; maxCharsPerLine?: number } = {},
): CaptionCue[] {
  const maxWords = options.maxWordsPerLine ?? 4;
  const maxChars = options.maxCharsPerLine ?? 20;
  const clipDur = clipEnd - clipStart;
  const inClip = words
    .map((w) => ({ ...w, word: cleanWord(w.word) }))
    .filter((w) => w.word.length > 0 && w.end > clipStart && w.start < clipEnd)
    .sort((a, b) => a.start - b.start)
    .map((w) => ({
      ...w,
      start: Math.max(0, w.start - clipStart),
      end: Math.min(clipDur, w.end - clipStart),
    }))
    .filter((w) => w.end > w.start);

  const cues: CaptionCue[] = [];
  let line: TranscriptWord[] = [];
  const flush = () => {
    if (line.length === 0) return;
    const first = line[0];
    const last = line[line.length - 1];
    if (!first || !last) {
      line = [];
      return;
    }
    const start = first.start;
    const nextWord = inClip[inClip.indexOf(last) + 1];
    const hold = Math.min(0.18, nextWord ? Math.max(0, nextWord.start - last.end) : 0.18);
    const end = Math.min(clipDur, Math.max(last.end + hold, start + 0.12));
    cues.push({
      start,
      end,
      words: line.map((w) => ({
        text: w.word,
        start: w.start,
        end: w.end,
        important: isImportantWord(w.word),
      })),
    });
    line = [];
  };

  for (const word of inClip) {
    if (line.length > 0) {
      const projectedChars = charCount(line) + word.word.length + 1;
      const lastWord = line[line.length - 1];
      // Start a new line when the width is reached, or at a sentence pause.
      if (line.length >= maxWords || projectedChars > maxChars + 1 || (lastWord && word.start - lastWord.end > 1.1)) {
        flush();
      }
    }
    line.push(word);
  }
  flush();
  return cues;
}

/** Builds caption cues from plain text segments (used when no word timestamps exist). */
export function buildCuesFromTextSegments(
  segments: Array<{ start: number; end: number; text: string }>,
  clipStart: number,
  clipEnd: number,
  options: { maxWordsPerLine?: number } = {},
): CaptionCue[] {
  const maxWords = options.maxWordsPerLine ?? 5;
  const clipDur = clipEnd - clipStart;
  const cues: CaptionCue[] = [];
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const s = Math.max(0, seg.start - clipStart);
    const e = Math.min(clipDur, seg.end - clipStart);
    if (e - s < 0.15) continue;
    const tokens = seg.text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const totalChars = tokens.reduce((sum, t) => sum + t.length + 1, 0);
    const lines: string[][] = [];
    let line: string[] = [];
    for (const token of tokens) {
      if (line.length >= maxWords) {
        lines.push(line);
        line = [];
      }
      line.push(token);
    }
    if (line.length > 0) lines.push(line);
    const span = e - s;
    let cursor = s;
    for (const words of lines) {
      const chars = words.reduce((sum, w) => sum + w.length + 1, 0);
      const dur = (chars / totalChars) * span;
      const lineStart = cursor;
      const lineEnd = Math.min(e, cursor + dur);
      cursor = lineEnd;
      if (lineEnd - lineStart < 0.05) continue;
      const lineChars = words.reduce((sum, w) => sum + w.length + 1, 0);
      let wCursor = lineStart;
      cues.push({
        start: lineStart,
        end: lineEnd,
        words: words.map((w) => {
          const wDur = ((w.length + 1) / lineChars) * (lineEnd - lineStart);
          const start = wCursor;
          const end = Math.min(lineEnd, wCursor + wDur);
          wCursor = end;
          return { text: w, start, end, important: isImportantWord(w) };
        }),
      });
    }
  }
  return cues;
}

function assTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.floor((clamped - Math.floor(clamped)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '/')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/** ASS colours are &HAABBGGRR. White text, purple important words, cyan active word. */
const COLOR_WHITE = '&H00FFFFFF';
const COLOR_IMPORTANT = '&H00F755A8'; // #A855F7
const COLOR_ACTIVE = '&H00BDF838'; // #38BDF8

export interface AssOptions {
  width: number;
  height: number;
  fontName?: string;
  /** Hard cap for dialogue times (clip duration). */
  maxTimeSec?: number;
}

/**
 * Renders modern short-form captions: bold uppercase-friendly lines with a
 * thick outline, important words highlighted purple and the spoken word
 * popping in cyan. Each word state is a separate Dialogue line.
 */
export function buildAss(cues: CaptionCue[], options: AssOptions): string {
  const { width, height } = options;
  const fontName = options.fontName ?? 'DejaVu Sans';
  const fontSize = Math.round(height * 0.043);
  const outline = Math.max(3, Math.round(fontSize * 0.085));
  const shadow = Math.max(1, Math.round(fontSize * 0.03));
  const marginV = Math.round(height * 0.17);
  const marginH = Math.round(width * 0.075);
  const borderStyle = 1;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Base,${fontName},${fontSize},${COLOR_WHITE},${COLOR_WHITE},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},2,${marginH},${marginH},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const lines: string[] = [];
  for (const cue of cues) {
    if (cue.words.length === 0) continue;
    for (let active = 0; active < cue.words.length; active += 1) {
      const activeWord = cue.words[active];
      if (!activeWord) continue;
      const start = Math.max(cue.start, activeWord.start);
      const minEnd = start + 0.08;
      const end = Math.min(
        options.maxTimeSec ?? Number.POSITIVE_INFINITY,
        Math.max(minEnd, Math.min(cue.end, activeWord.end || cue.end)),
        cue.end,
      );
      if (end - start < 0.04) continue;

      const parts: string[] = [];
      for (let i = 0; i < cue.words.length; i += 1) {
        const w = cue.words[i];
        if (!w) continue;
        const text = escapeAssText(w.text);
        if (i === active) {
          parts.push(`{\\c${COLOR_ACTIVE}\\fscx112\\fscy112}${text}{\\rBase}`);
        } else if (w.important) {
          parts.push(`{\\c${COLOR_IMPORTANT}}${text}{\\c${COLOR_WHITE}}`);
        } else {
          parts.push(text);
        }
      }
      const line = parts.join(' ');
      lines.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Base,,0,0,0,,${line}`);
    }
  }

  return `${header.join('\n')}\n${lines.join('\n')}\n`;
}
