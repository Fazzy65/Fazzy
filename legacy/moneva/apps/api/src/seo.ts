import type { FastifyRequest } from 'fastify';
import { config } from './config.js';

/**
 * Server-side SEO for the public marketing pages.
 *
 * The client is a single-page app, so a crawler that does not execute JavaScript
 * would otherwise see an empty <div id="root">. For public routes we serve the
 * real marketing copy inside #root (React replaces it on hydration, so visitors
 * see exactly the same page) plus per-route titles, descriptions, canonical URLs
 * and schema.org structured data. Private application routes are marked noindex.
 */

export type PublicSeo = {
  title: string;
  description: string;
  heading: string;
  paragraphs: string[];
  highlights?: string[];
  faq?: { question: string; answer: string }[];
};

const HOME: PublicSeo = {
  title: 'MONEVA AI — Build your business with AI',
  description:
    'MONEVA AI is an AI business ecosystem: discover income opportunities, build a business plan, create websites, content and digital products, automate work and track analytics in one free workspace.',
  heading: 'Build a real business with AI — even if you are starting from zero.',
  paragraphs: [
    'MONEVA AI brings opportunity discovery, business planning, websites, content, digital products, automation and analytics into one workspace. Free to start, built for phones, tablets and desktop.',
    'Create a free account and your workspace is ready in seconds — no card required.',
  ],
  highlights: [
    'AI Business Builder',
    'Income Opportunity Finder',
    'AI Website & App Builder',
    'AI Content Studio',
    'Digital Product Creator',
    'AI Automation Assistant',
    'Business Analytics',
    'Marketplace',
    'Accounts & Profiles',
    'Subscriptions',
    'Central AI Assistant',
  ],
  // Brand-query content: people search for the product by name, so the exact
  // name appears in question/answer form and earns FAQPage structured data.
  faq: [
    {
      question: 'What is Moneva AI?',
      answer:
        'Moneva AI is an AI-powered business ecosystem for people who want to earn online. It combines an income opportunity finder, AI business builder, website builder, content studio, digital product creator, automation assistant and analytics in one free-to-start workspace.',
    },
    {
      question: 'Is Moneva AI free?',
      answer:
        'Yes. Every Moneva AI workspace starts on the free plan: 10 AI generations a month, one website, three digital products and one automation, with no card required. Starter, Pro and Business plans raise those limits when your business needs more.',
    },
    {
      question: 'Who is Moneva AI for?',
      answer:
        'Moneva AI is built for beginners starting from zero, freelancers, creators and established businesses. If you have a skill or an idea and want a structured path to customers and income, the workspace guides you from first idea to paying customers.',
    },
    {
      question: 'Does Moneva AI work on iPhone, Android and desktop?',
      answer:
        'Moneva AI runs in any modern browser on iPhone, Android, tablets and desktop, and can be installed to your home screen as a progressive web app, so no app store download is required.',
    },
  ],
};

const PRICING: PublicSeo = {
  title: 'MONEVA AI Pricing — Free plan, Starter, Pro and Business',
  description:
    'Compare MONEVA AI plans: free forever with 10 AI generations a month, Starter at £9 per month, Pro at £29 per month and Business at £99 per month. No card required to start.',
  heading: 'MONEVA AI pricing — free forever, upgrade when the numbers make sense',
  paragraphs: [
    'Every MONEVA AI workspace starts on the Free plan: 10 AI generations a month, one website, three digital products and one automation at no cost and with no card details.',
    'Starter (£9 per month) is for solo founders turning a first idea into revenue, Pro (£29 per month) for creators and freelancers running a real business, and Business (£99 per month) for established teams and agencies.',
  ],
  highlights: ['Free — £0', 'Starter — £9 per month', 'Pro — £29 per month', 'Business — £99 per month'],
};

const SIGNUP: PublicSeo = {
  title: 'Create your free MONEVA AI account',
  description:
    'Start a free MONEVA AI workspace in seconds. Discover income opportunities, build a business, create digital products and grow with AI — no card required.',
  heading: 'Create your free MONEVA AI account',
  paragraphs: [
    'Enter your name, email and a password to open a workspace. You can invite a team later and your data stays exportable.',
  ],
};

const SIGNIN: PublicSeo = {
  title: 'Sign in to MONEVA AI',
  description: 'Sign in to your MONEVA AI workspace to continue building your business with AI.',
  heading: 'Sign in to MONEVA AI',
  paragraphs: ['Access your workspace, assistant, content studio, products and analytics.'],
};

export const PUBLIC_ROUTES: Record<string, PublicSeo> = {
  '/': HOME,
  '/pricing': PRICING,
  '/signup': SIGNUP,
  '/signin': SIGNIN,
};

/** Routes that must never be indexed: private workspace and onboarding screens. */
export function isPrivatePath(pathname: string): boolean {
  return pathname === '/app' || pathname.startsWith('/app/') || pathname === '/onboarding';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Absolute base URL for canonical links: PUBLIC_BASE_URL, else the request host. */
export function baseUrlFromRequest(request: FastifyRequest): string {
  const configured = config.publicBaseUrl.replace(/\/+$/, '');
  if (configured) return configured;
  const host = request.headers.host ?? '';
  if (!host) return '';
  // Behind a TLS-terminating proxy the forwarded scheme can read as http even
  // though visitors and crawlers reach the site over https. Canonicals and
  // sitemap entries must always use the public https origin.
  const forwarded = request.headers['x-forwarded-proto'];
  const raw = typeof forwarded === 'string' && forwarded.trim() ? (forwarded.split(',')[0] ?? '').trim() : '';
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const protocol = isLocal ? (raw === 'https' ? 'https' : 'http') : 'https';
  return `${protocol}://${host}`;
}

export function robotsTxt(base: string): string {
  const lines = ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /app/', 'Disallow: /onboarding', ''];
  if (base) lines.push(`Sitemap: ${base}/sitemap.xml`, '');
  return lines.join('\n');
}

export function sitemapXml(base: string, lastmod = new Date().toISOString().slice(0, 10)): string {
  const entries = [
    { path: '/', priority: '1.0', changefreq: 'weekly' },
    { path: '/pricing', priority: '0.8', changefreq: 'monthly' },
    { path: '/signup', priority: '0.7', changefreq: 'monthly' },
    { path: '/signin', priority: '0.3', changefreq: 'yearly' },
  ];
  const urls = entries
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeHtml(base + entry.path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n` +
        `    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function structuredData(base: string, seo: PublicSeo): string {
  const origin = base || '';
  const graph: unknown[] = [
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: 'MONEVA AI',
      alternateName: ['Moneva AI', 'Moneva'],
      url: `${origin}/`,
      logo: `${origin}/icon.svg`,
      description:
        'MONEVA AI is an AI-powered business ecosystem that helps people discover income opportunities, start businesses, create digital products and grow with AI.',
    },
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: 'MONEVA AI',
      alternateName: 'Moneva AI',
      url: `${origin}/`,
      publisher: { '@id': `${origin}/#organization` },
    },
    {
      '@type': 'SoftwareApplication',
      name: 'MONEVA AI',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, iOS, Android',
      url: `${origin}/`,
      description: seo.description,
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'GBP' },
        { '@type': 'Offer', name: 'Starter', price: '9', priceCurrency: 'GBP' },
        { '@type': 'Offer', name: 'Pro', price: '29', priceCurrency: 'GBP' },
        { '@type': 'Offer', name: 'Business', price: '99', priceCurrency: 'GBP' },
      ],
      publisher: { '@id': `${origin}/#organization` },
    },
    ...(seo.faq?.length
      ? [
          {
            '@type': 'FAQPage',
            mainEntity: seo.faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          },
        ]
      : []),
  ];
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/<\//g, '<\\/');
  return `<script type="application/ld+json">${json}</script>`;
}

function prerenderedContent(seo: PublicSeo, base: string): string {
  const highlights = seo.highlights?.length
    ? `<ul>${seo.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
  const faq = seo.faq?.length
    ? '<h2 style="font-size:1.25rem;margin:1.6rem 0 0.5rem">Moneva AI — frequently asked questions</h2>' +
      seo.faq
        .map(
          (item) =>
            `<h3 style="font-size:1rem;margin:0.9rem 0 0.25rem">${escapeHtml(item.question)}</h3>` +
            `<p style="margin:0">${escapeHtml(item.answer)}</p>`,
        )
        .join('')
    : '';
  const canonical = base ? `<link rel="canonical" href="${escapeHtml(base + '/')}" />` : '';
  return [
    '<div id="moneva-prerender" style="max-width:52rem;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;line-height:1.55;color:#0f172a">',
    canonical,
    '<p style="font-weight:700;letter-spacing:0.04em;margin:0">MONEVA AI</p>',
    `<h1 style="font-size:1.9rem;line-height:1.2;margin:0.5rem 0 1rem">${escapeHtml(seo.heading)}</h1>`,
    ...seo.paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`),
    highlights,
    faq,
    '<p><a href="/signup">Create a free account</a> · <a href="/pricing">See pricing</a> · <a href="/signin">Sign in</a></p>',
    '</div>',
  ].join('');
}

function replaceTag(html: string, pattern: RegExp, replacement: string): string {
  return pattern.test(html) ? html.replace(pattern, replacement) : html;
}

/**
 * Rewrites a served HTML document with route-aware SEO tags, structured data and
 * (for public pages) the crawlable marketing copy.
 */
export function injectSeo(html: string, pathname: string, base: string): string {
  const seo = PUBLIC_ROUTES[pathname];
  const privateRoute = isPrivatePath(pathname);
  let out = html;

  if (seo) {
    out = replaceTag(out, /<title>[^<]*<\/title>/i, `<title>${escapeHtml(seo.title)}</title>`);
    out = replaceTag(
      out,
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    );
    out = replaceTag(
      out,
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    );
    out = replaceTag(
      out,
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    );
    out = replaceTag(
      out,
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    );
    out = replaceTag(
      out,
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    );
    if (base) {
      // Social scrapers require an absolute image URL, so rewrite the shell's
      // relative default with the canonical origin.
      const shareImage = escapeHtml(`${base}/og-image.png`);
      out = replaceTag(
        out,
        /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:image" content="${shareImage}" />`,
      );
      out = replaceTag(
        out,
        /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:image" content="${shareImage}" />`,
      );
    }
  }

  out = replaceTag(
    out,
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${privateRoute ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}" />`,
  );

  const head: string[] = [];
  const canonicalUrl = seo && base ? `${base}${pathname === '/' ? '/' : pathname}` : '';
  if (canonicalUrl) head.push(`<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`);
  if (seo && base) {
    head.push(`<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`);
    head.push(`<meta property="og:type" content="website" />`);
    head.push(`<meta property="og:site_name" content="MONEVA AI" />`);
    head.push(`<meta property="og:locale" content="en_GB" />`);
    head.push(`<meta name="twitter:card" content="summary" />`);
  }
  if (config.googleSiteVerification) {
    head.push(
      `<meta name="google-site-verification" content="${escapeHtml(config.googleSiteVerification)}" />`,
    );
  }
  if (seo) head.push(structuredData(base, seo));

  if (head.length > 0) out = out.replace('</head>', `${head.join('\n    ')}\n  </head>`);

  if (seo) {
    out = out.replace(
      '<div id="root"></div>',
      `<div id="root">${prerenderedContent(seo, base)}</div>`,
    );
    out = out.replace(
      '<body>',
      '<body>\n    <noscript><p style="padding:1rem;font-family:system-ui,sans-serif">MONEVA AI is an AI business ecosystem for discovering income opportunities, building a business, creating websites, content and digital products, and growing with AI. Please enable JavaScript to use the workspace.</p></noscript>',
    );
  }

  return out;
}
