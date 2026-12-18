import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAss, buildCaptionCues, isImportantWord } from '../src/captions.js';
import { selectHighlights, similarity, tokenSet, type Candidate } from '../src/highlights.js';
import { isPublicAddress, validateSourceUrl } from '../src/ingest.js';
import { normalizeHashtags } from '../src/metadata.js';

function candidate(start: number, end: number, score: number, text: string): Candidate {
  return { start, end, score, text, reason: 'test', sentenceStart: -1, sentenceEnd: -1 };
}

test('selectHighlights: drops overlapping and duplicate candidates', () => {
  const candidates: Candidate[] = [
    candidate(0, 20, 0.9, 'the secret to making money online is consistency'),
    candidate(5, 18, 0.8, 'the secret to making money online is consistency'), // overlaps + duplicate
    candidate(30, 50, 0.75, 'a totally different moment about small business accounting'),
    candidate(31, 49, 0.7, 'a totally different moment about small business accounting'), // duplicate
    candidate(60, 85, 0.65, 'nothing special here just a filler sentence that nobody needs'),
  ];
  const picked = selectHighlights(candidates, { durationSec: 300, maxClips: 8 });
  // Three distinct moments remain after dropping both overlapping duplicates.
  assert.equal(picked.length, 3);
  assert.deepEqual(
    picked.map((c) => Math.round(c.start)),
    [0, 30, 60],
  );
  for (let i = 1; i < picked.length; i += 1) {
    assert.ok(picked[i]!.start >= picked[i - 1]!.end, 'selected clips never overlap');
  }
});

test('selectHighlights: clip count adapts to video length (never a forced fixed count)', () => {
  const candidates: Candidate[] = [];
  const texts = [
    'start with the problem everyone ignores in business',
    'here is the exact step that fixes your pricing',
    'the biggest mistake beginners make with customers',
    'watch how this small change doubled results',
    'now think about what happens after you scale',
    'finally compare the two options before choosing',
  ];
  for (let i = 0; i < texts.length; i += 1) {
    candidates.push(candidate(i * 40, i * 40 + 25, 0.9 - i * 0.02, texts[i]!));
  }
  const shortVideo = selectHighlights(candidates, { durationSec: 60, maxClips: 8 });
  const longVideo = selectHighlights(candidates, { durationSec: 600, maxClips: 8 });
  assert.equal(shortVideo.length, 2, '60s video is capped at ceil(60/45)=2 clips');
  assert.ok(longVideo.length > shortVideo.length, 'longer video allows more clips');
  assert.ok(longVideo.length <= 8);
});

test('selectHighlights: returns the single best candidate when quality is low', () => {
  const picked = selectHighlights([candidate(10, 25, 0.1, 'low scoring segment')], { durationSec: 120, maxClips: 5 });
  assert.equal(picked.length, 1);
  assert.equal(picked[0]!.start, 10);
});

test('similarity / tokenSet detect near-duplicate text', () => {
  const a = tokenSet('The secret to viral clips is a strong opening hook');
  const b = tokenSet('The secret to viral clips is a strong opening hook!');
  assert.ok(similarity(a, b) > 0.95);
  const c = tokenSet('Completely unrelated sentence about cooking pasta');
  assert.ok(similarity(a, c) < 0.2);
});

test('captions: keyword detection and ASS subtitle generation with highlights', () => {
  assert.equal(isImportantWord('secret'), true);
  assert.equal(isImportantWord('100'), true);
  assert.equal(isImportantWord('remarkable'), true);
  assert.equal(isImportantWord('the'), false);

  const words = [
    { word: 'The', start: 0.0, end: 0.3 },
    { word: 'secret', start: 0.3, end: 0.8 },
    { word: 'to', start: 0.8, end: 1.0 },
    { word: 'money', start: 1.0, end: 1.6 },
    { word: 'is', start: 1.6, end: 1.8 },
    { word: 'consistency', start: 1.8, end: 2.7 },
    { word: 'every', start: 2.8, end: 3.1 },
    { word: 'single', start: 3.1, end: 3.5 },
    { word: 'week', start: 3.5, end: 4.0 },
  ];
  const cues = buildCaptionCues(words.map((w) => ({ ...w })), 0, 5);
  assert.ok(cues.length >= 2, 'words grouped into caption cues');
  assert.ok(cues.some((cue) => cue.words.some((w) => w.important)), 'important words flagged');

  const ass = buildAss(cues, { width: 1080, height: 1920, fontName: 'DejaVu Sans', maxTimeSec: 5 });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  assert.match(ass, /\[Events\]/);
  assert.match(ass, /Dialogue:/);
  // Highlighted (important) words use a distinct accent colour in the dialogue line.
  const dialogueLines = ass.split('\n').filter((line) => line.startsWith('Dialogue:'));
  assert.ok(dialogueLines.length >= 2);
  assert.ok(
    dialogueLines.some((line) => /\\c&H/.test(line)),
    'ASS dialogue applies keyword colour overrides',
  );
});

test('metadata: hashtags are normalised to a clean deduplicated #tag list', () => {
  const tags = normalizeHashtags(['money', '#money', 'Viral Clips', 'short form!', 'tiktok', 'MONEY']);
  assert.ok(tags.includes('#money'));
  assert.ok(tags.includes('#viralclips'));
  assert.equal(tags.filter((t) => t.toLowerCase() === '#money').length, 1, 'no duplicates');
  for (const tag of tags) {
    assert.match(tag, /^#[a-z0-9_]+$/);
  }
});

test('ingest: URL validation blocks unsafe schemes, private hosts and platform pages', () => {
  assert.ok(validateSourceUrl('https://cdn.example.com/videos/lecture.mp4').hostname === 'cdn.example.com');
  assert.throws(() => validateSourceUrl('http://cdn.example.com/video.mp4'), /https/);
  assert.throws(() => validateSourceUrl('https://localhost/video.mp4'), /public internet/);
  assert.throws(() => validateSourceUrl('https://media.internal/video.mp4'), /public internet/);
  assert.throws(() => validateSourceUrl('https://www.youtube.com/watch?v=abc12345678'), /does not allow/);
  assert.throws(() => validateSourceUrl('https://www.tiktok.com/@user/video/123'), /does not allow/);
  assert.equal(validateSourceUrl('https://cdn.example.com/v.mp4?token=x').hostname, 'cdn.example.com');
});

test('ingest: valid https media URL is accepted, credentials are rejected', () => {
  const url = validateSourceUrl('https://cdn.example.com/videos/lecture.mp4');
  assert.equal(url.protocol, 'https:');
  assert.throws(() => validateSourceUrl('https://user:pass@cdn.example.com/video.mp4'), /credentials/);
});

test('ingest: isPublicAddress blocks SSRF targets and allows public IPs', () => {
  for (const blocked of ['127.0.0.1', '10.1.2.3', '172.16.0.5', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(blocked), false, `${blocked} must be blocked`);
  }
  for (const allowed of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']) {
    assert.equal(isPublicAddress(allowed), true, `${allowed} must be allowed`);
  }
});
