import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { openDatabase, type Database } from '../src/db.js';
import { injectSeo, isPrivatePath, robotsTxt, sitemapXml } from '../src/seo.js';

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <title>MONEVA AI — Build your business with AI</title>
    <meta name="description" content="Default description." />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta property="og:title" content="MONEVA AI — Build your business with AI" />
    <meta property="og:description" content="Default description." />
    <meta name="twitter:title" content="MONEVA AI — Build your business with AI" />
    <meta name="twitter:description" content="Default description." />
    <meta property="og:image" content="/og-image.png" />
    <meta name="twitter:image" content="/og-image.png" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const BASE = 'https://moneva.example';

let app: FastifyInstance;
let db: Database;

before(async () => {
  db = await openDatabase(':memory:');
  app = await createApp({ db });
});

after(async () => {
  await app.close();
  await db.close();
});

test('home page HTML carries the brand, canonical URL and structured data', () => {
  const html = injectSeo(SHELL, '/', BASE);

  assert.match(html, /<title>MONEVA AI — Build your business with AI<\/title>/);
  assert.match(html, new RegExp(`<link rel="canonical" href="${BASE}/"`));
  assert.match(html, /<meta property="og:url" content="https:\/\/moneva\.example\/"/);
  assert.match(html, /"@type":"Organization"/);
  assert.match(html, /"name":"MONEVA AI"/);
  assert.match(html, /"@type":"SoftwareApplication"/);
  // Crawlable copy is served inside #root for crawlers that do not run JavaScript.
  assert.match(html, /<div id="root"><div id="moneva-prerender"/);
  assert.match(html, /Build a real business with AI/);
  assert.match(html, /AI Business Builder/);
  assert.match(html, /<a href="\/signup">Create a free account<\/a>/);
  assert.match(html, /<noscript>/);
  assert.match(html, /index, follow/);
  // Brand queries need the product name in Q&A form plus FAQ rich-result markup.
  assert.match(html, /What is Moneva AI\?/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"Question"/);
  // Share image must be absolute for social scrapers.
  assert.match(html, /<meta property="og:image" content="https:\/\/moneva\.example\/og-image\.png" \/>/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/moneva\.example\/og-image\.png" \/>/);
});

test('pricing page gets its own title, description and canonical path', () => {
  const html = injectSeo(SHELL, '/pricing', BASE);

  assert.match(html, /<title>MONEVA AI Pricing — Free plan, Starter, Pro and Business<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/moneva\.example\/pricing"/);
  assert.match(html, /Starter at £9 per month/);
  assert.doesNotMatch(html, /Default description\./);
});

test('private workspace routes are marked noindex and get no marketing copy', () => {
  assert.equal(isPrivatePath('/app'), true);
  assert.equal(isPrivatePath('/app/dashboard'), true);
  assert.equal(isPrivatePath('/onboarding'), true);
  assert.equal(isPrivatePath('/pricing'), false);

  const html = injectSeo(SHELL, '/app/dashboard', BASE);

  assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.doesNotMatch(html, /id="moneva-prerender"/);
});

test('robots.txt allows public pages and points at the sitemap', () => {
  const body = robotsTxt(BASE);

  assert.match(body, /User-agent: \*/);
  assert.match(body, /Allow: \//);
  assert.match(body, /Disallow: \/app\//);
  assert.match(body, new RegExp(`Sitemap: ${BASE}/sitemap\\.xml`));
});

test('sitemap lists every public page with absolute URLs', () => {
  const xml = sitemapXml(BASE, '2026-01-01');

  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<loc>https:\/\/moneva\.example\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/moneva\.example\/pricing<\/loc>/);
  assert.match(xml, /<loc>https:\/\/moneva\.example\/signup<\/loc>/);
  assert.match(xml, /<lastmod>2026-01-01<\/lastmod>/);
});

test('served endpoints respond with the crawler-facing files', async () => {
  const robots = await app.inject({
    method: 'GET',
    url: '/robots.txt',
    headers: { host: 'moneva.example', 'x-forwarded-proto': 'https' },
  });
  assert.equal(robots.statusCode, 200);
  assert.match(String(robots.headers['content-type']), /text\/plain/);
  assert.match(robots.body, /Sitemap: https:\/\/moneva\.example\/sitemap\.xml/);

  const sitemap = await app.inject({
    method: 'GET',
    url: '/sitemap.xml',
    headers: { host: 'moneva.example', 'x-forwarded-proto': 'https' },
  });
  assert.equal(sitemap.statusCode, 200);
  assert.match(String(sitemap.headers['content-type']), /application\/xml/);
  assert.match(sitemap.body, /<loc>https:\/\/moneva\.example\/pricing<\/loc>/);
});
