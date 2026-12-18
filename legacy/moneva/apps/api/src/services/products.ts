import type {
  LedgerEntry,
  LedgerKind,
  LedgerSummary,
  Listing,
  ListingStatus,
  Order,
  Product,
  ProductDoc,
  ProductInput,
  ProductKind,
  ProductTone,
  ProductWithListing,
  PublishInput,
} from '@moneva/shared';
import { COMMISSION_BPS, PRODUCT_KIND_LABELS } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { newId } from '../lib/security.js';

/* ─────────────────────────────── Content angles ───────────────────────────── */

type Angle = {
  format: string;
  unit: string;
  method: string;
  practice: string;
  close: string;
  deliverables: string[];
};

const ANGLES: Record<ProductKind, Angle> = {
  ebook: {
    format: 'short, skimmable eBook',
    unit: 'chapters',
    method: 'Each chapter ends with one action, so a reader can work through the book in a week of short sessions.',
    practice: 'Readers stall when the book explains theory but never shows the first concrete step. Every chapter here opens with the step.',
    close: 'Finish the last action, then use the launch steps to turn the book into a product people can buy.',
    deliverables: [
      'A promise statement that fits on one line',
      'Five chapters built around a single method',
      'A worked example with real numbers',
      'A closing action plan for the reader',
    ],
  },
  template: {
    format: 'ready-to-fill template pack',
    unit: 'templates',
    method: 'Open the template, replace the highlighted placeholders, and keep the structure that already works.',
    practice: 'Templates fail when they are too generic to use. Each one here is tied to a specific decision the buyer has to make.',
    close: 'Fill one template yourself first so you can show a finished example in your listing.',
    deliverables: [
      'A one-page planning template',
      'A fill-in worksheet for the core offer',
      'A pricing calculator layout',
      'A worked example showing every field completed',
    ],
  },
  course: {
    format: 'five-lesson mini course',
    unit: 'lessons',
    method: 'One lesson per day, each under fifteen minutes, each ending with a task that produces something visible.',
    practice: 'Learners drop out when lessons are long and abstract. Short lessons with a finished artefact keep completion high.',
    close: 'Record the first lesson on your phone before you build the rest — the outline is already here.',
    deliverables: [
      'Five lesson outlines with learning goals',
      'A task for each lesson that produces an artefact',
      'A progress tracker for students',
      'A wrap-up lesson that points to the next step',
    ],
  },
  checklist: {
    format: 'printable checklist',
    unit: 'checkpoints',
    method: 'Work top to bottom, tick each checkpoint, and stop at the first item you cannot answer.',
    practice: 'Checklists get ignored when they are too long. This one stays short enough to finish in one sitting.',
    close: 'Use the checklist on your own project first, then sell it as the shortcut you wish you had.',
    deliverables: [
      'A pre-flight checklist for the first hour',
      'A quality bar describing what "done" looks like',
      'A short list of the mistakes that cost the most time',
      'A one-page printable summary',
    ],
  },
  prompt_pack: {
    format: 'prompt pack with fill-in slots',
    unit: 'prompts',
    method: 'Copy a prompt, replace the bracketed slots with your details, and iterate on the output rather than accepting the first pass.',
    practice: 'Prompt packs disappoint when prompts are vague. Each prompt here names its inputs, its output shape and a quality check.',
    close: 'Run every prompt once on your own business before publishing, and note the output you got.',
    deliverables: [
      'A set of core prompts with named inputs',
      'Variations for different tones and audiences',
      'A quality checklist for judging output',
      'A short guide to iterating on weak results',
    ],
  },
};

const DEFAULT_PRICE: Record<ProductKind, number> = {
  ebook: 19,
  template: 29,
  course: 49,
  checklist: 9,
  prompt_pack: 12,
};

const TONE_NOTES: Record<ProductTone, string> = {
  practical: 'Lead with the step, not the theory.',
  friendly: 'Write like you are helping a friend over coffee.',
  authoritative: 'Back each claim with a specific example or number.',
  playful: 'Keep it light, but never vague.',
};

/* ──────────────────────────────── Small helpers ───────────────────────────── */

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function productSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'moneva-product';
}

/* ──────────────────────────────── Generation ──────────────────────────────── */

export function buildProduct(input: ProductInput): ProductDoc {
  const topic = clean(input.topic);
  const audience = clean(input.audience);
  const angle = ANGLES[input.kind];
  const suggested = input.price > 0 ? Math.round(input.price) : DEFAULT_PRICE[input.kind];

  const promise = `A ${angle.format} that helps ${audience} ${lowerFirst(topic)}.`;
  const summary = `${PRODUCT_KIND_LABELS[input.kind]} for ${audience}. ${capitalise(topic)} is broken into steps you can follow this week, with ${angle.unit} you can reuse as you go.`;

  return {
    kind: input.kind,
    promise,
    summary,
    sections: [
      {
        heading: 'Who this is for',
        body: `Written for ${audience} who want ${lowerFirst(topic)} without paying for a consultant first.`,
        bullets: [
          `You are starting from scratch and need a clear order of work`,
          `You have tried scattered advice and want one method to follow`,
          `You want something you can finish this week, not a year-long programme`,
        ],
      },
      {
        heading: `What is inside`,
        body: `Everything ships as ${angle.format}, so the buyer gets something usable on day one.`,
        bullets: angle.deliverables,
      },
      {
        heading: 'How to use it',
        body: angle.method,
        bullets: [
          `Start at the first section and do not skip ahead`,
          `Complete one action before opening the next section`,
          `Keep a note of what worked — it becomes your own case study`,
        ],
      },
      {
        heading: 'Where people get stuck',
        body: angle.practice,
        bullets: [
          `Waiting for a perfect version instead of shipping the first one`,
          `Copying a competitor instead of solving one specific problem`,
          `Pricing by guesswork rather than by the outcome delivered`,
        ],
      },
      {
        heading: 'What to do next',
        body: angle.close,
        bullets: [
          `Set a launch price of ${input.currency} ${suggested} and publish the listing`,
          `Send it to five people in your audience and ask for one piece of feedback`,
          `Add the improvements your buyers ask for most`,
        ],
      },
    ],
    deliverables: angle.deliverables,
    launchSteps: [
      `Write the one-line promise: ${promise}`,
      `Set a launch price of ${input.currency} ${suggested} and raise it after the first ten sales`,
      `Publish to the MONEVA marketplace so buyers can check out in one step`,
      `Share the listing in the two communities your ${audience} already use`,
      `Collect feedback after each sale and fold it back into the next version`,
    ],
    pricing: {
      suggested,
      currency: input.currency,
      note: `${TONE_NOTES[input.tone]} Launch at ${input.currency} ${suggested}; a lower first price is fine, a free giveaway is not — it trains buyers to expect free.`,
    },
  };
}

export function renderProductMarkdown(product: Product): string {
  const doc = product.doc;
  const lines: string[] = [];
  lines.push(`# ${product.title}`, '');
  lines.push(`_${PRODUCT_KIND_LABELS[product.kind]} for ${product.audience}_`, '');
  lines.push(doc.summary, '');
  lines.push(`**Promise:** ${doc.promise}`, '');

  for (const section of doc.sections) {
    lines.push(`## ${section.heading}`, '', section.body, '');
    for (const bullet of section.bullets) lines.push(`- ${bullet}`);
    lines.push('');
  }

  lines.push('## Launch steps', '');
  doc.launchSteps.forEach((step, index) => lines.push(`${index + 1}. ${step}`));
  lines.push('');

  lines.push('## Pricing', '');
  lines.push(`Suggested price: ${doc.pricing.currency} ${doc.pricing.suggested}`);
  lines.push(doc.pricing.note, '');

  lines.push('---');
  lines.push(`Generated with MONEVA AI. Edit freely — this file is yours.`);
  return lines.join('\n');
}

/* ──────────────────────────────── Persistence ─────────────────────────────── */

type ProductRow = {
  id: string;
  kind: string;
  title: string;
  topic: string;
  audience: string;
  tone: string;
  currency: string;
  price: number;
  doc_json: string;
  created_at: string;
};

const PRODUCT_COLUMNS = `id, kind, title, topic, audience, tone, currency, price, doc_json, created_at`;

type ListingRow = {
  id: string;
  product_id: string;
  seller_org_id: string;
  seller_name: string;
  title: string;
  kind: string;
  doc_json: string;
  price_minor: number;
  currency: string;
  commission_bps: number;
  status: string;
  created_at: string;
};

const LISTING_SELECT = `
  SELECT l.id, l.product_id, l.seller_org_id, o.name AS seller_name, p.title, p.kind, p.doc_json,
         l.price_minor, l.currency, l.commission_bps, l.status, l.created_at
  FROM marketplace_listings l
  JOIN orgs o ON o.id = l.seller_org_id
  JOIN products p ON p.id = l.product_id
`;

function parseDoc(raw: string): ProductDoc {
  return JSON.parse(raw) as ProductDoc;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    kind: row.kind as ProductKind,
    title: row.title,
    topic: row.topic,
    audience: row.audience,
    tone: row.tone as ProductTone,
    currency: row.currency,
    price: Number(row.price),
    doc: parseDoc(row.doc_json),
    createdAt: row.created_at,
  };
}

function mapListing(row: ListingRow): Listing {
  return {
    id: row.id,
    productId: row.product_id,
    sellerOrgId: row.seller_org_id,
    sellerName: row.seller_name,
    title: row.title,
    summary: parseDoc(row.doc_json).promise,
    kind: row.kind as ProductKind,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    commissionBps: Number(row.commission_bps),
    status: row.status as ListingStatus,
    createdAt: row.created_at,
  };
}

export async function saveProduct(
  db: Database,
  input: ProductInput,
  userId: string,
  orgId: string,
): Promise<Product> {
  const doc = buildProduct(input);
  const id = newId();
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO products (id, org_id, user_id, kind, title, topic, audience, tone, currency, price, doc_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      orgId,
      userId,
      input.kind,
      clean(input.title),
      clean(input.topic),
      clean(input.audience),
      input.tone,
      input.currency.toUpperCase(),
      Math.round(input.price),
      JSON.stringify(doc),
      now,
    ],
  );

  return {
    id,
    kind: input.kind,
    title: clean(input.title),
    topic: clean(input.topic),
    audience: clean(input.audience),
    tone: input.tone,
    currency: input.currency.toUpperCase(),
    price: Math.round(input.price),
    doc,
    createdAt: now,
  };
}

export async function listProducts(db: Database, orgId: string): Promise<ProductWithListing[]> {
  const rows = await db.all<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE org_id = ? ORDER BY created_at DESC LIMIT 25`,
    [orgId],
  );
  const listings = await db.all<ListingRow>(
    `${LISTING_SELECT} WHERE l.seller_org_id = ? ORDER BY l.created_at DESC`,
    [orgId],
  );
  const byProduct = new Map(listings.map((row) => [row.product_id, mapListing(row)]));

  return rows.map((row) => {
    const product = mapProduct(row);
    return { ...product, listing: byProduct.get(product.id) ?? null };
  });
}

export async function getProduct(
  db: Database,
  orgId: string,
  productId: string,
): Promise<ProductWithListing | null> {
  const row = await db.get<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ? AND org_id = ?`,
    [productId, orgId],
  );
  if (!row) return null;

  const listingRow = await db.get<ListingRow>(`${LISTING_SELECT} WHERE l.product_id = ?`, [productId]);
  const product = mapProduct(row);
  return { ...product, listing: listingRow ? mapListing(listingRow) : null };
}

export async function deleteProduct(db: Database, orgId: string, productId: string): Promise<boolean> {
  const result = await db.run(`DELETE FROM products WHERE id = ? AND org_id = ?`, [productId, orgId]);
  return result.changes > 0;
}

/* ──────────────────────────────── Marketplace ─────────────────────────────── */

export async function publishProduct(
  db: Database,
  orgId: string,
  productId: string,
  input: PublishInput,
): Promise<Listing> {
  const product = await getProduct(db, orgId, productId);
  if (!product) throw ApiError.notFound('That product could not be found in this workspace.');

  const priceMinor = input.priceMinor ?? Math.round(product.price * 100);
  const now = new Date().toISOString();
  const existing = product.listing;

  if (existing) {
    await db.run(
      `UPDATE marketplace_listings SET price_minor = ?, status = ?, updated_at = ? WHERE id = ?`,
      [priceMinor, input.status, now, existing.id],
    );
    const updated = await getListing(db, existing.id);
    if (!updated) throw ApiError.notFound('That listing could not be found.');
    return updated;
  }

  const id = newId();
  await db.run(
    `INSERT INTO marketplace_listings
       (id, product_id, seller_org_id, price_minor, currency, commission_bps, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, productId, orgId, priceMinor, product.currency, COMMISSION_BPS, input.status, now, now],
  );

  const created = await getListing(db, id);
  if (!created) throw ApiError.notFound('That listing could not be found.');
  return created;
}

export async function listMarketplace(db: Database, viewerOrgId: string): Promise<Listing[]> {
  const rows = await db.all<ListingRow>(
    `${LISTING_SELECT}
     WHERE l.status = 'active' AND l.seller_org_id <> ?
     ORDER BY l.created_at DESC LIMIT 50`,
    [viewerOrgId],
  );
  return rows.map(mapListing);
}

export async function getListing(db: Database, listingId: string): Promise<Listing | null> {
  const row = await db.get<ListingRow>(`${LISTING_SELECT} WHERE l.id = ?`, [listingId]);
  return row ? mapListing(row) : null;
}

export async function purchaseListing(
  db: Database,
  buyerOrgId: string,
  listingId: string,
): Promise<{ order: Order; listing: Listing }> {
  const listing = await getListing(db, listingId);
  if (!listing) throw ApiError.notFound('That listing could not be found.');
  if (listing.sellerOrgId === buyerOrgId) {
    throw ApiError.badRequest('You cannot buy your own listing.');
  }
  if (listing.status !== 'active') {
    throw ApiError.badRequest('This listing is not available right now.');
  }

  const already = await db.get<{ id: string }>(
    `SELECT id FROM orders WHERE listing_id = ? AND buyer_org_id = ?`,
    [listingId, buyerOrgId],
  );
  if (already) throw ApiError.conflict('You already own this product.');

  const commissionMinor = Math.round((listing.priceMinor * listing.commissionBps) / 10_000);
  const sellerNetMinor = listing.priceMinor - commissionMinor;
  const now = new Date().toISOString();
  const orderId = newId();

  await db.run(
    `INSERT INTO orders
       (id, listing_id, buyer_org_id, seller_org_id, amount_minor, commission_minor, seller_net_minor,
        currency, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?)`,
    [
      orderId,
      listingId,
      buyerOrgId,
      listing.sellerOrgId,
      listing.priceMinor,
      commissionMinor,
      sellerNetMinor,
      listing.currency,
      now,
    ],
  );

  await db.run(
    `INSERT INTO ledger_entries (id, org_id, order_id, kind, amount_minor, currency, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      listing.sellerOrgId,
      orderId,
      'sale' satisfies LedgerKind,
      listing.priceMinor,
      listing.currency,
      `${listing.title} sold`,
      now,
    ],
  );

  if (commissionMinor > 0) {
    await db.run(
      `INSERT INTO ledger_entries (id, org_id, order_id, kind, amount_minor, currency, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        listing.sellerOrgId,
        orderId,
        'commission' satisfies LedgerKind,
        -commissionMinor,
        listing.currency,
        `Marketplace commission on ${listing.title}`,
        now,
      ],
    );
  }

  await db.run(
    `INSERT INTO ledger_entries (id, org_id, order_id, kind, amount_minor, currency, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      buyerOrgId,
      orderId,
      'purchase' satisfies LedgerKind,
      -listing.priceMinor,
      listing.currency,
      `Purchased ${listing.title} from ${listing.sellerName}`,
      now,
    ],
  );

  return {
    listing,
    order: {
      id: orderId,
      listingId,
      buyerOrgId,
      sellerOrgId: listing.sellerOrgId,
      amountMinor: listing.priceMinor,
      commissionMinor,
      sellerNetMinor,
      currency: listing.currency,
      status: 'paid',
      createdAt: now,
    },
  };
}

/* ──────────────────────────────── Money ledger ────────────────────────────── */

type LedgerRow = {
  id: string;
  kind: string;
  order_id: string | null;
  amount_minor: number;
  currency: string;
  description: string;
  created_at: string;
};

export async function getLedger(db: Database, orgId: string): Promise<LedgerSummary> {
  const rows = await db.all<LedgerRow>(
    `SELECT id, kind, order_id, amount_minor, currency, description, created_at
     FROM ledger_entries WHERE org_id = ? ORDER BY created_at DESC LIMIT 40`,
    [orgId],
  );

  const totals = await db.get<{ net: number | null; earned: number | null; spent: number | null; currency: string | null }>(
    `SELECT SUM(amount_minor) AS net,
            SUM(CASE WHEN amount_minor > 0 THEN amount_minor ELSE 0 END) AS earned,
            SUM(CASE WHEN amount_minor < 0 THEN -amount_minor ELSE 0 END) AS spent,
            MAX(currency) AS currency
     FROM ledger_entries WHERE org_id = ?`,
    [orgId],
  );

  const entries: LedgerEntry[] = rows.map((row) => ({
    id: row.id,
    kind: row.kind as LedgerKind,
    orderId: row.order_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    description: row.description,
    createdAt: row.created_at,
  }));

  return {
    currency: totals?.currency ?? 'GBP',
    netMinor: Number(totals?.net ?? 0),
    earnedMinor: Number(totals?.earned ?? 0),
    spentMinor: Number(totals?.spent ?? 0),
    entries,
  };
}
