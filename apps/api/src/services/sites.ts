import type {
  Site,
  SiteDoc,
  SiteInput,
  SiteKind,
  SitePage,
  SiteSection,
  SiteTheme,
  SiteTone,
  SiteWithHtml,
} from '@moneva/shared';
import type { Database } from '../db.js';
import { newId } from '../lib/security.js';
import { money } from './growth.js';

/* ─────────────────────────────── Theme presets ────────────────────────────── */

const THEMES: Record<SiteTone, SiteTheme> = {
  warm: {
    primary: '#1f6f5c',
    accent: '#c2703b',
    surface: '#fdf8f2',
    text: '#1b1a17',
    font: "Georgia, 'Times New Roman', serif",
  },
  professional: {
    primary: '#1d4ed8',
    accent: '#0f766e',
    surface: '#f8fafc',
    text: '#0f172a',
    font: "'Inter', system-ui, -apple-system, sans-serif",
  },
  bold: {
    primary: '#111827',
    accent: '#e11d48',
    surface: '#fff7ed',
    text: '#111827',
    font: "'Inter', system-ui, -apple-system, sans-serif",
  },
  minimal: {
    primary: '#111111',
    accent: '#6b7280',
    surface: '#ffffff',
    text: '#111111',
    font: 'system-ui, -apple-system, sans-serif',
  },
};

/* ─────────────────────────────── Copy helpers ─────────────────────────────── */

function clean(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function capitalise(value: string): string {
  const text = clean(value);
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Escapes text before it is embedded in the exported HTML document. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function siteSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'moneva-site';
}

/* ────────────────────────────── Site generation ───────────────────────────── */

type SecondPage = { slug: string; title: string; heading: string; body: string; bullets: string[] };

function secondPageFor(kind: SiteKind, offer: string, audience: string): SecondPage {
  switch (kind) {
    case 'business':
      return {
        slug: 'services',
        title: 'Services',
        heading: 'How we help',
        body: `Practical support for ${audience}, centred on ${offer}.`,
        bullets: [
          'A discovery call to scope the work properly',
          'A fixed proposal with price and timeline',
          'Delivery, handover and a follow-up review',
        ],
      };
    case 'store':
      return {
        slug: 'products',
        title: 'Products',
        heading: 'What you can buy',
        body: `A focused range built for ${audience}: ${offer}.`,
        bullets: ['Secure checkout', 'Instant delivery for digital items', 'A simple, fair returns policy'],
      };
    case 'portfolio':
      return {
        slug: 'work',
        title: 'Selected work',
        heading: 'Recent projects',
        body: `A selection of work showing ${offer} for ${audience}.`,
        bullets: [
          'A brand identity for a local studio',
          'A booking site for a service business',
          'A content system for a small team',
        ],
      };
    case 'app':
      return {
        slug: 'features',
        title: 'Features',
        heading: 'What the app does',
        body: `${capitalise(offer)} — packaged as a simple tool for ${audience}.`,
        bullets: [
          'One dashboard for the daily work',
          'Guided setup in under five minutes',
          'Export your data whenever you want',
        ],
      };
    default:
      return {
        slug: 'offer',
        title: 'The offer',
        heading: 'One clear outcome',
        body: `Everything is built around ${offer} for ${audience}.`,
        bullets: [
          'Fixed scope agreed before work starts',
          'A named price and a delivery date',
          'One point of contact throughout',
        ],
      };
  }
}

export function buildSite(input: SiteInput): SiteDoc {
  const name = clean(input.name);
  const offer = clean(input.offer).replace(/[.!?]+$/, '');
  const audience = clean(input.audience);
  const theme = THEMES[input.tone];
  const priceLabel = input.price > 0 ? money(input.currency, input.price) : null;
  const second = secondPageFor(input.kind, offer, audience);

  const hero: SiteSection = {
    id: 'hero',
    kind: 'hero',
    heading: name,
    body: `${capitalise(offer)} for ${audience}.`,
    bullets: [],
    cta: 'Get started',
  };

  const why: SiteSection = {
    id: 'why',
    kind: 'features',
    heading: 'Why it works',
    body: `Built to make the next step obvious for ${audience}.`,
    bullets: [
      'The outcome is clear from the first line',
      'The price is visible before anyone asks',
      'One next step, not a maze of options',
    ],
    cta: null,
  };

  const proof: SiteSection = {
    id: 'proof',
    kind: 'proof',
    heading: 'Built for real work',
    body: `${capitalise(audience)} get a clear promise, a visible price and a next step that takes minutes, not meetings.`,
    bullets: [],
    cta: null,
  };

  const secondSections: SiteSection[] = [
    {
      id: second.slug,
      kind: 'offer',
      heading: second.heading,
      body: second.body,
      bullets: second.bullets,
      cta: null,
    },
  ];

  if (priceLabel) {
    secondSections.push({
      id: 'pricing',
      kind: 'offer',
      heading: 'Pricing',
      body: `${priceLabel} — agreed in writing before any work starts.`,
      bullets: [],
      cta: null,
    });
  }

  const faq: SiteSection = {
    id: 'faq',
    kind: 'faq',
    heading: 'Common questions',
    body: 'The answers people ask for before they start.',
    bullets: [
      `What do I get? ${capitalise(offer)}.`,
      'How long does it take? Most first projects take one to three weeks.',
      `What does it cost? ${priceLabel ?? 'Pricing is agreed before work begins.'}`,
    ],
    cta: null,
  };

  const home: SitePage = {
    slug: 'home',
    title: 'Home',
    description: `${name} — ${offer} for ${audience}.`,
    sections: [hero, why, proof],
  };

  const offerPage: SitePage = {
    slug: second.slug,
    title: second.title,
    description: second.body,
    sections: [...secondSections, faq],
  };

  const about: SitePage = {
    slug: 'about',
    title: 'About',
    description: `Who ${name} helps and how it works.`,
    sections: [
      {
        id: 'about',
        kind: 'proof',
        heading: `About ${name}`,
        body: `${name} exists to help ${audience} with ${offer}. The work is deliberately narrow: fewer promises, delivered properly.`,
        bullets: [],
        cta: null,
      },
    ],
  };

  const contactEmail = input.contactEmail?.trim();
  const contact: SitePage = {
    slug: 'contact',
    title: 'Contact',
    description: `How to reach ${name}.`,
    sections: [
      {
        id: 'contact',
        kind: 'contact',
        heading: 'Start a conversation',
        body: contactEmail
          ? `Email ${contactEmail} and you will get a reply within two working days.`
          : 'Send a short message with what you need and when you need it — that is enough to start.',
        bullets: [],
        cta: contactEmail ? 'Email us' : 'Get started',
      },
    ],
  };

  return {
    kind: input.kind,
    theme,
    meta: {
      title: `${name} — ${capitalise(offer)}`.slice(0, 120),
      description: `${name} helps ${audience} with ${offer}.`.slice(0, 180),
    },
    nav: [
      { label: 'Home', href: '#home' },
      { label: second.title, href: `#${second.slug}` },
      { label: 'About', href: '#about' },
      { label: 'Contact', href: '#contact' },
    ],
    pages: [home, offerPage, about, contact],
  };
}

/* ─────────────────────────────── HTML rendering ───────────────────────────── */

function renderSection(section: SiteSection, contactEmail: string | undefined): string {
  const headingTag = section.kind === 'hero' ? 'h1' : 'h2';
  const bullets = section.bullets.length
    ? `<ul>${section.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
  const cta = section.cta
    ? `<p class="cta"><a href="${
        contactEmail && section.kind === 'contact'
          ? `mailto:${escapeHtml(contactEmail)}`
          : '#contact'
      }">${escapeHtml(section.cta)}</a></p>`
    : '';

  return `      <section class="block block-${section.kind}">
        <${headingTag}>${escapeHtml(section.heading)}</${headingTag}>
        <p>${escapeHtml(section.body)}</p>
        ${bullets}
        ${cta}
      </section>`;
}

function renderPage(page: SitePage, contactEmail: string | undefined): string {
  const intro =
    page.slug === 'home'
      ? ''
      : `      <header class="page-head">\n        <h2>${escapeHtml(page.title)}</h2>\n        <p>${escapeHtml(page.description)}</p>\n      </header>`;
  const sections = page.sections.map((section) => renderSection(section, contactEmail)).join('\n');

  return `    <section class="page" id="${escapeHtml(page.slug)}">
${intro}
${sections}
    </section>`;
}

export function renderSiteHtml(doc: SiteDoc, input: SiteInput): string {
  const { theme } = doc;
  const contactEmail = input.contactEmail?.trim() || undefined;
  const nav = doc.nav
    .map((item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`)
    .join('\n          ');
  const pages = doc.pages.map((page) => renderPage(page, contactEmail)).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(doc.meta.title)}</title>
  <meta name="description" content="${escapeHtml(doc.meta.description)}" />
  <meta property="og:title" content="${escapeHtml(doc.meta.title)}" />
  <meta property="og:description" content="${escapeHtml(doc.meta.description)}" />
  <style>
    :root {
      --primary: ${theme.primary};
      --accent: ${theme.accent};
      --surface: ${theme.surface};
      --text: ${theme.text};
      --font: ${theme.font};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--font);
      color: var(--text);
      background: var(--surface);
      line-height: 1.6;
    }
    .site-header {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      align-items: center;
      justify-content: space-between;
      padding: 1.1rem clamp(1rem, 4vw, 3rem);
      border-bottom: 1px solid color-mix(in srgb, var(--text) 12%, transparent);
    }
    .site-header strong { font-size: 1.05rem; letter-spacing: 0.01em; }
    .site-header nav { display: flex; flex-wrap: wrap; gap: 1rem; }
    .site-header a { color: var(--text); text-decoration: none; font-size: 0.92rem; opacity: 0.8; }
    .site-header a:hover { opacity: 1; color: var(--primary); }
    main { max-width: 62rem; margin: 0 auto; padding: clamp(1.5rem, 5vw, 4rem) clamp(1rem, 4vw, 3rem); }
    .page { padding-bottom: clamp(1.5rem, 5vw, 3.5rem); }
    .page-head { margin-bottom: 1.5rem; }
    .page-head h2 { margin: 0 0 0.35rem; font-size: clamp(1.4rem, 3vw, 1.9rem); }
    .page-head p { margin: 0; opacity: 0.75; }
    .block { margin: 0 0 2.25rem; }
    .block h1 { font-size: clamp(2rem, 6vw, 3.2rem); line-height: 1.15; margin: 0 0 0.75rem; }
    .block h2 { font-size: clamp(1.15rem, 2.4vw, 1.5rem); margin: 0 0 0.5rem; }
    .block p { margin: 0 0 0.85rem; max-width: 46rem; opacity: 0.85; }
    .block ul { margin: 0; padding-left: 1.15rem; max-width: 46rem; }
    .block li { margin-bottom: 0.4rem; }
    .block-hero { padding: clamp(1rem, 3vw, 2rem) 0; border-bottom: 1px solid color-mix(in srgb, var(--text) 10%, transparent); }
    .cta { margin-top: 1.25rem; }
    .cta a {
      display: inline-block;
      padding: 0.75rem 1.35rem;
      border-radius: 999px;
      background: var(--primary);
      color: #fff;
      text-decoration: none;
      font-weight: 600;
      font-size: 0.95rem;
    }
    .cta a:hover { background: var(--accent); }
    footer {
      padding: 1.5rem clamp(1rem, 4vw, 3rem);
      border-top: 1px solid color-mix(in srgb, var(--text) 12%, transparent);
      font-size: 0.85rem;
      opacity: 0.7;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: space-between;
    }
    @media (max-width: 640px) {
      .site-header { flex-direction: column; align-items: flex-start; }
      .site-header nav { gap: 0.75rem; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <strong>${escapeHtml(input.name)}</strong>
    <nav>
          ${nav}
    </nav>
  </header>
  <main>
${pages}
  </main>
  <footer>
    <span>© ${new Date().getFullYear()} ${escapeHtml(input.name)}</span>
    <span>Built with MONEVA AI</span>
  </footer>
</body>
</html>
`;
}

/* ─────────────────────────────────── Storage ──────────────────────────────── */

type SiteRow = {
  id: string;
  name: string;
  kind: string;
  offer: string;
  audience: string;
  tone: string;
  currency: string;
  price: number;
  doc_json: string;
  html: string;
  created_at: string;
  updated_at: string;
};

const SITE_COLUMNS = `id, name, kind, offer, audience, tone, currency, price, doc_json, html, created_at, updated_at`;

function fallbackDoc(row: SiteRow): SiteDoc {
  return buildSite({
    name: row.name,
    kind: row.kind as SiteKind,
    offer: row.offer,
    audience: row.audience,
    tone: row.tone as SiteTone,
    currency: row.currency,
    price: Number(row.price),
    contactEmail: '',
  });
}

function mapSite(row: SiteRow): Site {
  let doc: SiteDoc;
  try {
    doc = JSON.parse(row.doc_json) as SiteDoc;
  } catch {
    doc = fallbackDoc(row);
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SiteKind,
    offer: row.offer,
    audience: row.audience,
    tone: row.tone as SiteTone,
    currency: row.currency,
    price: Number(row.price),
    doc,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function saveSite(
  db: Database,
  input: SiteInput,
  userId: string,
  orgId: string,
): Promise<SiteWithHtml> {
  const doc = buildSite(input);
  const html = renderSiteHtml(doc, input);
  const id = newId();
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO sites (id, org_id, user_id, name, kind, offer, audience, tone, currency, price, doc_json, html, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      orgId,
      userId,
      clean(input.name),
      input.kind,
      clean(input.offer),
      clean(input.audience),
      input.tone,
      input.currency.toUpperCase(),
      Math.round(input.price),
      JSON.stringify(doc),
      html,
      now,
      now,
    ],
  );

  return {
    id,
    name: clean(input.name),
    kind: input.kind,
    offer: clean(input.offer),
    audience: clean(input.audience),
    tone: input.tone,
    currency: input.currency.toUpperCase(),
    price: Math.round(input.price),
    doc,
    html,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listSites(db: Database, orgId: string, limit = 20): Promise<Site[]> {
  const rows = await db.all<SiteRow>(
    `SELECT ${SITE_COLUMNS} FROM sites WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`,
    [orgId, limit],
  );
  return rows.map(mapSite);
}

export async function getSite(db: Database, orgId: string, id: string): Promise<SiteWithHtml | null> {
  const row = await db.get<SiteRow>(`SELECT ${SITE_COLUMNS} FROM sites WHERE org_id = ? AND id = ?`, [
    orgId,
    id,
  ]);
  if (!row) return null;
  return { ...mapSite(row), html: row.html };
}

export async function deleteSite(db: Database, orgId: string, id: string): Promise<boolean> {
  const result = await db.run('DELETE FROM sites WHERE org_id = ? AND id = ?', [orgId, id]);
  return result.changes > 0;
}
