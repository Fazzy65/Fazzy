import type {
  BuilderInput,
  BusinessPlan,
  BusinessPlanDoc,
  ContentChannel,
  ContentInput,
  ContentPiece,
  OpportunityInput,
  OpportunityMatch,
  OpportunityRun,
} from '@moneva/shared';
import type { Database } from '../db.js';
import { newId } from '../lib/security.js';

/** Formats a whole-unit amount in the workspace currency, degrading safely. */
export function money(currency: string, amount: number): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${code} ${Math.round(amount)}`;
  }
}

function roundPrice(value: number): number {
  if (value < 50) return Math.max(5, Math.round(value / 5) * 5);
  if (value < 500) return Math.round(value / 10) * 10;
  return Math.round(value / 50) * 50;
}

function sentence(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  return trimmed.replace(/[.!?]+$/, '');
}

/* ─────────────────────────────── Business builder ─────────────────────────── */

export function buildBusinessPlan(input: BuilderInput): BusinessPlanDoc {
  const audience = sentence(input.audience);
  const offer = sentence(input.offer);
  const name = input.name.trim();
  const price = (amount: number) => money(input.currency, roundPrice(amount));

  const senior = input.experience === 'advanced' || input.experience === 'expert';
  const multiplier = senior ? 3 : input.experience === 'intermediate' ? 2 : 1;
  const entry = 80 * multiplier;
  const core = entry * 4;
  const premium = core * 3;
  const speed =
    senior
      ? '7–10 days'
      : input.experience === 'intermediate'
        ? '2–3 weeks'
        : '3–5 weeks';

  return {
    positioning: `${name} helps ${audience} get ${offer} without the guesswork. The promise is a specific outcome delivered in ${speed}, priced so a first-time buyer can say yes without a committee.`,
    offerLadder: [
      {
        name: 'Paid diagnostic',
        price: price(entry),
        promise: `A short, fixed-scope piece of work that proves you can deliver: one clear win for ${audience}.`,
      },
      {
        name: 'Core package',
        price: price(core),
        promise: `The full version of "${offer}" — the offer most customers should buy, scoped to one outcome and one deadline.`,
      },
      {
        name: 'Ongoing retainer',
        price: `${price(premium)} / month`,
        promise: 'Repeatable delivery for clients who want the result maintained rather than rebuilt.',
      },
    ],
    pricing: {
      entry: price(entry),
      anchor: price(core),
      premium: `${price(premium)} / month`,
      rationale: `Price on the outcome, not the hours. With roughly ${input.hoursPerWeek} hours a week you can serve ${Math.max(2, Math.floor(input.hoursPerWeek / 6))} core clients at once, so the anchor price should cover a full week of delivery with margin left for admin, sales and revisions.`,
    },
    validationSteps: [
      `Write the offer as one sentence: "${offer} for ${audience}". If it needs two sentences, the audience is too broad.`,
      'Send it to 10 warm contacts with a specific, low-pressure ask — a reply is signal, silence is data too.',
      'Publish a single page that states the outcome, the price and how to start. No logo or branding needed yet.',
      `Sell 3 paid pilots at ${price(entry)} rather than discounting to zero; paying customers give honest feedback.`,
      'Ask two of those buyers for a testimonial, then raise the anchor price by 20% for the next enquiry.',
    ],
    ninetyDayPlan: [
      {
        window: 'Days 1–14',
        focus: 'Prove demand before building anything',
        actions: [
          'Talk to 10 people in the audience and record the exact words they use for the problem.',
          'Rewrite the offer using their language and publish the one-page description.',
          'Book two paid pilots at the entry price.',
        ],
      },
      {
        window: 'Days 15–45',
        focus: 'Deliver, document and repeat',
        actions: [
          'Deliver the pilots and turn each delivery into a reusable checklist.',
          'Ask every buyer what almost stopped them from saying yes.',
          'Move the price to the anchor level for new enquiries and keep the old price for referrals.',
        ],
      },
      {
        window: 'Days 46–90',
        focus: 'Make demand predictable',
        actions: [
          'Pick one channel that produced a paying customer and double the output there.',
          'Add the retainer tier for the two happiest clients.',
          'Review margin weekly: revenue minus tooling, fees and hours spent.',
        ],
      },
    ],
    risks: [
      {
        risk: 'The offer is too broad to describe in one sentence.',
        mitigation: 'Narrow the audience until the sentence fits. Broad offers need a sales team; narrow ones sell themselves.',
      },
      {
        risk: 'Undercharging on the first projects.',
        mitigation: `Hold the anchor at ${price(core)} and use a smaller scope, not a lower price, when a buyer hesitates.`,
      },
      {
        risk: 'Delivery eats all the hours that should go to selling.',
        mitigation: 'Cap concurrent clients and put revisions in writing before work starts.',
      },
    ],
    metrics: [
      { name: 'Conversations started per week', target: '5' },
      { name: 'Paid pilots delivered', target: '3 in the first 45 days' },
      { name: 'Average order value', target: price(core) },
    ],
  };
}

/* ─────────────────────────── Income opportunity finder ────────────────────── */

type OpportunityTemplate = {
  id: string;
  title: string;
  summary: string;
  base: number;
  minHours: number;
  timeToFirstSale: string;
  earnings: Record<OpportunityInput['goal'], [number, number]>;
  startupCost: number;
  effort: string;
  competition: string;
  skills: string[];
  steps: string[];
  risks: string[];
};

const OPPORTUNITIES: OpportunityTemplate[] = [
  {
    id: 'productised-service',
    title: 'Productised service',
    summary: 'Package one repeatable skill as a fixed-scope offer with a fixed price and deadline.',
    base: 74,
    minHours: 8,
    timeToFirstSale: '1–3 weeks',
    earnings: { side_income: [400, 1500], full_time: [2500, 6000], scale: [6000, 15000] },
    startupCost: 0,
    effort: 'High touch, low tooling',
    competition: 'Medium — wins on specificity, not price',
    skills: ['design', 'writing', 'marketing', 'coding', 'admin', 'video', 'sales'],
    steps: [
      'Choose the one deliverable you can produce reliably in under a week.',
      'Write the offer as outcome, price and turnaround in one sentence.',
      'Offer it to 10 warm contacts and 3 relevant communities.',
      'Deliver the first two at the entry price and collect testimonials.',
    ],
    risks: ['Scope creep on early projects', 'Revenue pauses when you stop working'],
  },
  {
    id: 'freelance-marketplace',
    title: 'Freelance marketplace work',
    summary: 'Win small, defined jobs on existing marketplaces to build reviews and cashflow.',
    base: 66,
    minHours: 6,
    timeToFirstSale: '3–14 days',
    earnings: { side_income: [200, 900], full_time: [1800, 4500], scale: [4000, 9000] },
    startupCost: 0,
    effort: 'Bid-heavy, fast feedback',
    competition: 'High — compete on niche and response speed',
    skills: ['design', 'writing', 'coding', 'video', 'admin', 'teaching'],
    steps: [
      'Pick two categories where your skill is above the median listing.',
      'Rewrite your profile around a single outcome, not a list of skills.',
      'Send 10 tailored proposals a week and track reply rates.',
      'Raise your rate once you have five reviews.',
    ],
    risks: ['Platform fees and policy changes', 'Race-to-the-bottom pricing'],
  },
  {
    id: 'digital-template',
    title: 'Digital template or toolkit',
    summary: 'Turn a repeatable piece of work into a file customers can buy and reuse.',
    base: 70,
    minHours: 5,
    timeToFirstSale: '2–6 weeks',
    earnings: { side_income: [150, 1200], full_time: [1200, 5000], scale: [5000, 20000] },
    startupCost: 0,
    effort: 'One build, then distribution',
    competition: 'Medium — differentiated by niche and clarity',
    skills: ['design', 'writing', 'coding', 'admin', 'teaching', 'marketing'],
    steps: [
      'Pick the file you rebuild most often for clients.',
      'Turn it into a documented template with instructions.',
      'Price between the entry and anchor tier and list it on two marketplaces.',
      'Bundle two related files into a higher-priced pack once the first sells.',
    ],
    risks: ['Low price per unit needs volume', 'Piracy on shared files'],
  },
  {
    id: 'local-service',
    title: 'Local service business',
    summary: 'Serve nearby customers with a service that needs trust more than software.',
    base: 62,
    minHours: 10,
    timeToFirstSale: '1–2 weeks',
    earnings: { side_income: [300, 1200], full_time: [2200, 5500], scale: [5000, 12000] },
    startupCost: 120,
    effort: 'Physical or in-person, high trust',
    competition: 'Low in most areas — reputation decides',
    skills: ['admin', 'sales', 'customer service', 'teaching', 'design'],
    steps: [
      'List the services neighbours already pay for and pick one you can do well.',
      'Create a simple booking page and a price list.',
      'Ask five local businesses or groups to share your offer.',
      'Collect reviews after every job and raise prices on repeat demand.',
    ],
    risks: ['Travel time limits capacity', 'Seasonality'],
  },
  {
    id: 'content-affiliate',
    title: 'Content-led affiliate income',
    summary: 'Publish useful content in a niche and earn commission on recommended tools.',
    base: 48,
    minHours: 6,
    timeToFirstSale: '2–4 months',
    earnings: { side_income: [50, 600], full_time: [800, 3500], scale: [3000, 12000] },
    startupCost: 0,
    effort: 'Consistent publishing, slow compounding',
    competition: 'High — requires a clear angle',
    skills: ['writing', 'video', 'marketing', 'teaching'],
    steps: [
      'Choose one niche you can write about for six months.',
      'Publish 20 pieces answering real search questions.',
      'Join two affiliate programmes you would recommend anyway.',
      'Track which pages convert and rewrite the best three.',
    ],
    risks: ['Slow start with no revenue', 'Algorithm dependence'],
  },
  {
    id: 'teaching-cohort',
    title: 'Paid teaching or cohort',
    summary: 'Teach the skill you already have in a live or recorded small group format.',
    base: 64,
    minHours: 8,
    timeToFirstSale: '2–4 weeks',
    earnings: { side_income: [300, 1500], full_time: [2000, 6000], scale: [6000, 18000] },
    startupCost: 40,
    effort: 'Preparation heavy, high margin',
    competition: 'Medium — credibility decides',
    skills: ['teaching', 'writing', 'video', 'marketing', 'design'],
    steps: [
      'Define one outcome a beginner can reach in two sessions.',
      'Run a free 45-minute session to test the material.',
      'Charge for a small paid cohort of 5–8 people.',
      'Record it and sell the recording as a second product.',
    ],
    risks: ['Low attendance without an audience', 'Refunds when outcomes are vague'],
  },
  {
    id: 'automation-setup',
    title: 'Automation and workflow setup',
    summary: 'Build small automations that remove repetitive work for small businesses.',
    base: 68,
    minHours: 7,
    timeToFirstSale: '2–4 weeks',
    earnings: { side_income: [400, 1800], full_time: [2500, 6500], scale: [6000, 16000] },
    startupCost: 0,
    effort: 'Technical, repeatable, high value',
    competition: 'Low in local niches',
    skills: ['coding', 'admin', 'marketing', 'finance'],
    steps: [
      'Map three repetitive tasks small businesses complain about.',
      'Build one reusable automation template for the most common.',
      'Offer a fixed-price setup plus a monthly maintenance option.',
      'Document each build so the next one takes half the time.',
    ],
    risks: ['Client systems change and break automations', 'Needs clear handover documentation'],
  },
  {
    id: 'reselling-curation',
    title: 'Curation and reselling',
    summary: 'Buy, improve and resell products where taste and research beat capital.',
    base: 52,
    minHours: 6,
    timeToFirstSale: '1–3 weeks',
    earnings: { side_income: [200, 1000], full_time: [1500, 4000], scale: [4000, 10000] },
    startupCost: 250,
    effort: 'Research and logistics',
    competition: 'Medium — margin comes from knowledge',
    skills: ['sales', 'admin', 'design', 'customer service'],
    steps: [
      'Pick one category you already understand well.',
      'Track sold prices for two weeks before buying anything.',
      'Start with three items and measure real margin after fees.',
      'Reinvest profit into the fastest-selling subcategory.',
    ],
    risks: ['Dead stock ties up cash', 'Platform and shipping fees erode margin'],
  },
];

function normaliseSkill(value: string): string {
  const text = value.toLowerCase();
  if (/design|brand|graphic|ux/.test(text)) return 'design';
  if (/writ|copy|blog|content|edit/.test(text)) return 'writing';
  if (/market|seo|ads|social/.test(text)) return 'marketing';
  if (/sales|sell|outreach|negotiat/.test(text)) return 'sales';
  if (/cod|develop|program|engineer|web/.test(text)) return 'coding';
  if (/admin|operat|assistant|organis|organiz/.test(text)) return 'admin';
  if (/teach|tutor|train|coach/.test(text)) return 'teaching';
  if (/video|photo|film|edit/.test(text)) return 'video';
  if (/customer|support|service/.test(text)) return 'customer service';
  if (/financ|account|bookkeep|tax/.test(text)) return 'finance';
  return text;
}

export function scoreOpportunities(input: OpportunityInput): OpportunityMatch[] {
  const userSkills = new Set(input.skills.map(normaliseSkill).filter(Boolean));

  const scored = OPPORTUNITIES.map((template) => {
    const skillsUsed = template.skills.filter((skill) => userSkills.has(skill));
    const overlap = skillsUsed.length;
    const hoursFit = input.hoursPerWeek >= template.minHours ? 6 : -8;
    const budgetFit = input.budget >= template.startupCost ? 4 : -6;
    const goalFit =
      input.goal === 'side_income'
        ? template.minHours <= 10
          ? 6
          : -4
        : input.goal === 'full_time'
          ? template.earnings.full_time[0] >= 1800
            ? 6
            : -3
          : template.earnings.scale[0] >= 5000
            ? 7
            : -3;

    const score = Math.max(35, Math.min(97, Math.round(template.base + overlap * 7 + hoursFit + budgetFit + goalFit)));
    const [low, high] = template.earnings[input.goal];

    return {
      id: template.id,
      title: template.title,
      summary: template.summary,
      score,
      timeToFirstSale: template.timeToFirstSale,
      earningsLow: low,
      earningsHigh: high,
      currency: input.currency.toUpperCase(),
      startupCost: template.startupCost,
      effort: template.effort,
      competition: template.competition,
      skillsUsed: skillsUsed.length ? skillsUsed : ['no overlap yet — learnable in 2–3 weeks'],
      steps: template.steps,
      risks: template.risks,
    } satisfies OpportunityMatch;
  });

  return scored.sort((a, b) => b.score - a.score);
}

/* ──────────────────────────────── Content studio ──────────────────────────── */

const ANGLES = ['myth', 'how-to', 'story', 'checklist', 'proof'] as const;

const TONE_LEAD: Record<ContentInput['tone'], string> = {
  friendly: 'Quick one about',
  professional: 'A practical note on',
  bold: 'Most advice about',
  playful: 'Real talk about',
};

const GOAL_CTA: Record<ContentInput['goal'], string> = {
  awareness: 'Save this for when you next need it.',
  leads: 'Want the checklist? Reply with "send it" and I will share the link.',
  sales: 'If you want this done for you, the booking link is in my bio.',
  authority: 'Follow for the next part — I break down one of these each week.',
};

function hashtagsFor(topic: string, channel: ContentChannel): string[] {
  const words = topic
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3)
    .slice(0, 3)
    .map((word) => `#${word}`);
  const channelTag: Partial<Record<ContentChannel, string[]>> = {
    instagram: ['#smallbusiness'],
    tiktok: ['#sidehustle'],
    linkedin: ['#freelance'],
    x: [],
    email: [],
    blog: [],
    youtube: ['#tutorial'],
  };
  return [...new Set([...words, ...(channelTag[channel] ?? [])])].slice(0, 5);
}

export function generateContent(input: ContentInput): ContentPiece[] {
  const topic = sentence(input.topic);
  const audience = sentence(input.audience);
  const lead = TONE_LEAD[input.tone];
  const cta = GOAL_CTA[input.goal];
  const now = new Date().toISOString();

  return Array.from({ length: input.count }, (_, index) => {
    const angle = ANGLES[index % ANGLES.length];
    const label = angle === 'how-to' ? 'How to' : angle === 'checklist' ? 'Checklist:' : angle;

    const hook =
      angle === 'myth'
        ? `The biggest myth about ${topic} is that you need permission to start.`
        : angle === 'how-to'
          ? `How to start with ${topic} in one afternoon.`
          : angle === 'story'
            ? `A ${audience} I spoke to last week almost quit ${topic} for the wrong reason.`
            : angle === 'checklist'
              ? `Five checks before you spend money on ${topic}.`
              : `What changed when a ${audience} stopped guessing at ${topic}.`;

    const bodyLines = [
      `${lead} ${topic}: the part most people skip.`,
      '',
      angle === 'myth'
        ? `You do not need a big audience, a perfect brand or a course. You need one specific person with one specific problem and a clear first step. ${audience} rarely buy the biggest offer first — they buy the smallest thing that proves you can help.`
        : angle === 'how-to'
          ? `1. Write the outcome in one sentence: what will be different after you help?\n2. Pick the smallest version you can deliver in a day.\n3. Name a price and a deadline, even if it feels uncomfortable.\n4. Offer it to ten people you can reach today.\n5. Record every reply — the objections are your roadmap.`
          : angle === 'story'
            ? `They had been told to "build an audience first". Instead we wrote one sentence about who they help and sent it to nine contacts. Three replied. One paid. The lesson is not that ${topic} is easy — it is that specificity beats reach.`
            : angle === 'checklist'
              ? `- Is the buyer obvious from the first line?\n- Is the promise measurable?\n- Is the price visible?\n- Is there one clear next step?\n- Can you deliver it this week without new tools?`
              : `The change was narrow: one offer, one price, one channel for 30 days. Before, effort went everywhere and nothing compounded. After, the same hours produced repeatable enquiries — because the message stopped changing every week.`,
      '',
      `Try it for seven days and keep what works for ${audience}.`,
      '',
      cta,
    ];

    const channelTitles: Record<ContentChannel, string> = {
      instagram: `${label} ${topic}`.slice(0, 90),
      linkedin: `${label} ${topic} — a short, practical breakdown`.slice(0, 120),
      x: `${label} ${topic}`.slice(0, 90),
      tiktok: `${label} ${topic} (30s script)`,
      email: `Subject: ${label} ${topic}`.slice(0, 120),
      blog: `${label} ${topic}: what actually moves the needle`.slice(0, 120),
      youtube: `${label} ${topic} — step by step`,
    };

    return {
      id: newId(),
      channel: input.channel,
      topic: input.topic.trim(),
      title: channelTitles[input.channel],
      hook,
      body: bodyLines.join('\n'),
      hashtags: hashtagsFor(topic, input.channel),
      cta,
      createdAt: now,
    } satisfies ContentPiece;
  });
}

/* ─────────────────────────────────── Storage ──────────────────────────────── */

type PlanRow = {
  id: string;
  name: string;
  offer: string;
  audience: string;
  currency: string;
  hours_per_week: number;
  budget: number;
  experience: string;
  doc_json: string;
  created_at: string;
};

type RunRow = { id: string; input_json: string; matches_json: string; created_at: string };

type PieceRow = {
  id: string;
  channel: string;
  topic: string;
  title: string;
  hook: string;
  body: string;
  hashtags_json: string;
  cta: string;
  created_at: string;
};

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapBusinessPlan(row: PlanRow): BusinessPlan {
  return {
    id: row.id,
    name: row.name,
    offer: row.offer,
    audience: row.audience,
    currency: row.currency,
    hoursPerWeek: Number(row.hours_per_week),
    budget: Number(row.budget),
    experience: row.experience,
    doc: safeParse<BusinessPlanDoc>(row.doc_json, buildBusinessPlan({
      name: row.name,
      offer: row.offer,
      audience: row.audience,
      skills: [],
      hoursPerWeek: Number(row.hours_per_week),
      budget: Number(row.budget),
      currency: row.currency,
      experience: 'beginner',
    })),
    createdAt: row.created_at,
  };
}

export async function saveBusinessPlan(
  db: Database,
  input: BuilderInput,
  userId: string,
  orgId: string,
): Promise<BusinessPlan> {
  const doc = buildBusinessPlan(input);
  const id = newId();
  const createdAt = new Date().toISOString();
  await db.run(
    `INSERT INTO business_plans (id, org_id, user_id, name, offer, audience, currency, hours_per_week, budget, experience, doc_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      orgId,
      userId,
      input.name.trim(),
      input.offer.trim(),
      input.audience.trim(),
      input.currency.toUpperCase(),
      input.hoursPerWeek,
      input.budget,
      input.experience,
      JSON.stringify(doc),
      createdAt,
    ],
  );
  return {
    id,
    name: input.name.trim(),
    offer: input.offer.trim(),
    audience: input.audience.trim(),
    currency: input.currency.toUpperCase(),
    hoursPerWeek: input.hoursPerWeek,
    budget: input.budget,
    experience: input.experience,
    doc,
    createdAt,
  };
}

export async function listBusinessPlans(db: Database, orgId: string, limit = 20): Promise<BusinessPlan[]> {
  const rows = await db.all<PlanRow>(
    `SELECT id, name, offer, audience, currency, hours_per_week, budget, experience, doc_json, created_at
       FROM business_plans WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`,
    [orgId, limit],
  );
  return rows.map(mapBusinessPlan);
}

export async function saveOpportunityRun(
  db: Database,
  input: OpportunityInput,
  matches: OpportunityMatch[],
  userId: string,
  orgId: string,
): Promise<OpportunityRun> {
  const id = newId();
  const createdAt = new Date().toISOString();
  await db.run(
    `INSERT INTO opportunity_runs (id, org_id, user_id, input_json, matches_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, orgId, userId, JSON.stringify(input), JSON.stringify(matches), createdAt],
  );
  return { id, input, matches, createdAt };
}

export async function listOpportunityRuns(db: Database, orgId: string, limit = 10): Promise<OpportunityRun[]> {
  const rows = await db.all<RunRow>(
    `SELECT id, input_json, matches_json, created_at FROM opportunity_runs
      WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`,
    [orgId, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    input: safeParse<OpportunityInput>(row.input_json, {
      skills: [],
      hoursPerWeek: 10,
      budget: 0,
      goal: 'side_income',
      currency: 'GBP',
    }),
    matches: safeParse<OpportunityMatch[]>(row.matches_json, []),
    createdAt: row.created_at,
  }));
}

export async function saveContentPieces(
  db: Database,
  input: ContentInput,
  pieces: ContentPiece[],
  userId: string,
  orgId: string,
): Promise<void> {
  for (const piece of pieces) {
    await db.run(
      `INSERT INTO content_pieces (id, org_id, user_id, channel, topic, tone, goal, title, hook, body, hashtags_json, cta, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        piece.id,
        orgId,
        userId,
        input.channel,
        input.topic.trim(),
        input.tone,
        input.goal,
        piece.title,
        piece.hook,
        piece.body,
        JSON.stringify(piece.hashtags),
        piece.cta,
        piece.createdAt,
      ],
    );
  }
}

export function mapContentPiece(row: PieceRow): ContentPiece {
  return {
    id: row.id,
    channel: row.channel as ContentChannel,
    topic: row.topic,
    title: row.title,
    hook: row.hook,
    body: row.body,
    hashtags: safeParse<string[]>(row.hashtags_json, []),
    cta: row.cta,
    createdAt: row.created_at,
  };
}

export async function listContentPieces(db: Database, orgId: string, limit = 30): Promise<ContentPiece[]> {
  const rows = await db.all<PieceRow>(
    `SELECT id, channel, topic, title, hook, body, hashtags_json, cta, created_at
       FROM content_pieces WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`,
    [orgId, limit],
  );
  return rows.map(mapContentPiece);
}
