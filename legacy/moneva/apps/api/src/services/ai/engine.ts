import type { AssistantAction, AssistantIntent, AssistantSection } from '@moneva/shared';

/**
 * The deterministic MONEVA reasoning engine.
 *
 * It never calls a paid API: it classifies the request, applies the workspace
 * context and composes a structured, editable plan. A provider adapter
 * (`provider.ts`) may later replace the prose with a user-supplied model while
 * keeping this structure, quota accounting and routing intact.
 */

export type AssistantContext = {
  name: string;
  workspaceName: string;
  planName: string;
  currency: string;
  goals: string[];
  skills: string[];
  experienceLevel: string | null;
};

export type AssistantDraft = {
  intent: AssistantIntent;
  title: string;
  content: string;
  sections: AssistantSection[];
  actions: AssistantAction[];
};

const PRIORITY: AssistantIntent[] = [
  'product',
  'website',
  'content',
  'automation',
  'marketplace',
  'income',
  'pricing',
  'business',
  'growth',
  'general',
];

const KEYWORDS: Record<AssistantIntent, string[]> = {
  product: [
    'digital product',
    'course',
    'ebook',
    'e-book',
    'template',
    'workbook',
    'checklist',
    'download',
    'pdf',
    'guide',
  ],
  website: ['website', 'web site', 'landing page', 'portfolio', 'web app', 'site', 'homepage'],
  content: [
    'content',
    'caption',
    'instagram',
    'tiktok',
    'linkedin',
    'newsletter',
    'email',
    'blog',
    'copy',
    'post',
    'social',
    'script',
  ],
  automation: [
    'automate',
    'automation',
    'workflow',
    'follow up',
    'follow-up',
    'crm',
    'repetitive',
    'save time',
    'reminder',
    'manual',
  ],
  marketplace: ['marketplace', 'listing', 'commission', 'store', 'shop', 'orders', 'checkout'],
  income: [
    'income',
    'earn',
    'money',
    'side hustle',
    'side-hustle',
    'freelance',
    'job',
    'salary',
    'client',
    'opportunit',
    'cash',
  ],
  pricing: ['price', 'pricing', 'charge', 'rate', 'revenue', 'monetise', 'monetize', 'subscription', 'how much'],
  business: ['business', 'startup', 'start-up', 'idea', 'launch', 'brand', 'offer', 'niche', 'company', 'venture'],
  growth: ['grow', 'growth', 'analytics', 'traffic', 'sales', 'customer', 'marketing', 'scale', 'conversion', 'retention'],
  general: [],
};

const CURRENCY_SYMBOL: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };

function money(ctx: AssistantContext, amount: number): string {
  const symbol = CURRENCY_SYMBOL[ctx.currency] ?? `${ctx.currency} `;
  return `${symbol}${amount.toLocaleString('en-GB')}`;
}

function skill(ctx: AssistantContext, fallback = 'your strongest skill'): string {
  return ctx.skills[0]?.trim() || fallback;
}

function goal(ctx: AssistantContext, fallback = 'a first reliable income stream'): string {
  return ctx.goals[0]?.trim() || fallback;
}

/** Weighted keyword match; multi-word phrases count for more than single words. */
export function detectIntent(message: string): AssistantIntent {
  const text = ` ${message.toLowerCase()} `;
  let best: AssistantIntent = 'general';
  let bestScore = 0;

  for (const intent of PRIORITY) {
    const score = KEYWORDS[intent].reduce((total, keyword) => {
      if (!text.includes(keyword)) return total;
      return total + (keyword.includes(' ') ? 3 : 1);
    }, 0);
    if (score > bestScore) {
      best = intent;
      bestScore = score;
    }
  }

  return best;
}

function businessDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'A lean business you can launch this month',
    content: `Here is a focused starting point for ${ctx.workspaceName}, built around ${skill(ctx)} and your goal of ${goal(
      ctx,
    )}.`,
    sections: [
      {
        heading: 'Your offer',
        body: 'Sell one outcome to one type of customer before you widen the scope. A narrow offer is easier to price, explain and deliver alone.',
        bullets: [
          `Customer: beginners who want ${goal(ctx).toLowerCase()}`,
          `Outcome: a concrete result in 2–4 weeks using ${skill(ctx).toLowerCase()}`,
          `Format: a productised package (fixed scope, fixed price, fixed timeline)`,
        ],
      },
      {
        heading: 'Positioning line',
        body: `"I help ${ctx.experienceLevel === 'beginner' ? 'first-time founders' : 'small businesses'} get ${goal(
          ctx,
        ).toLowerCase()} with ${skill(ctx).toLowerCase()} — without the agency price tag." Use it in your bio, your first message and your landing page.`,
      },
      {
        heading: 'Pricing ladder',
        body: 'Three rungs make the buying decision obvious and let you upsell without new products.',
        bullets: [
          `Entry: ${money(ctx, 49)} — a paid audit or starter template that proves value`,
          `Core: ${money(ctx, 249)} — the done-with-you package most customers choose`,
          `Premium: ${money(ctx, 749)} — done-for-you delivery with a 30-day follow-up`,
        ],
      },
      {
        heading: 'First three moves',
        bullets: [
          'Write the one-page offer (customer, outcome, price, timeline) and keep it visible.',
          'List 20 people who already have this problem and send 5 personal messages today.',
          'Deliver the first paid version manually, then productise the steps you repeated.',
        ],
      },
    ],
    actions: [
      { label: 'Find matching income opportunities', prompt: 'Find income opportunities that fit my skills and goals', intent: 'income' },
      { label: 'Draft launch content', prompt: 'Write launch content for my new business', intent: 'content' },
      { label: 'Plan my website', prompt: 'Plan a simple website for my business', intent: 'website' },
    ],
  };
}

function incomeDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  const primary = skill(ctx);
  return {
    title: 'Three income paths scored against your profile',
    content: `Scored using your skills (${ctx.skills.join(', ') || 'not set yet'}), your goal of ${goal(ctx)} and the time a solo founder can realistically protect each week.`,
    sections: [
      {
        heading: '1. Productised service — strongest match',
        body: `Sell ${primary.toLowerCase()} as a fixed-scope package. Fastest path to first revenue because you already have the skill and no audience is required.`,
        bullets: ['Time to first sale: 1–3 weeks', `Realistic range: ${money(ctx, 250)}–${money(ctx, 1500)} per project`, 'Effort: high touch, low tooling'],
      },
      {
        heading: '2. Digital product — best leverage',
        body: `Package the repeatable part of ${primary.toLowerCase()} into a template or short guide. Lower price, unlimited copies, and it can run while you sleep.`,
        bullets: ['Time to first sale: 2–6 weeks', `Realistic range: ${money(ctx, 15)}–${money(ctx, 79)} per sale`, 'Effort: one build, then distribution'],
      },
      {
        heading: '3. Content-led affiliate or sponsorship — slowest, most passive',
        body: 'Only worth starting once you have a small audience. Treat it as a second stream, not the first.',
        bullets: ['Time to first sale: 2–4 months', 'Realistic range: highly variable', 'Effort: consistent publishing'],
      },
      {
        heading: 'Start this week',
        bullets: [
          'Pick path 1 and write the offer in one sentence.',
          'Message 10 warm contacts with a specific, low-pressure ask.',
          'Log every reply so the assistant can refine the next recommendation.',
        ],
      },
    ],
    actions: [
      { label: 'Turn this into a business plan', prompt: 'Build a business plan for the productised service', intent: 'business' },
      { label: 'Create the first digital product', prompt: 'Outline a small digital product I can sell', intent: 'product' },
      { label: 'Set my pricing', prompt: 'Help me price my services', intent: 'pricing' },
    ],
  };
}

function contentDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'A week of content in your brand voice',
    content: `Written for ${ctx.workspaceName}. Voice: plain, specific, no hype — the same tone a customer would hear from you on a call.`,
    sections: [
      {
        heading: 'Post 1 — the problem',
        body: `"Most people trying to ${goal(ctx).toLowerCase()} start with a logo. Start with one paying customer instead. Here is the exact message I sent to my first one…"`,
        bullets: ['Hook in the first 8 words', 'One idea per post', 'End with a question, not a link'],
      },
      {
        heading: 'Post 2 — the proof',
        body: 'Show the work: a before/after, a screenshot, a number, or a lesson from a mistake. Proof beats opinion on every platform.',
      },
      {
        heading: 'Email — the 5-line follow-up',
        body: `Subject: quick question about ${skill(ctx).toLowerCase()}\n\nHi [name] — saw you are working on [thing]. I help people get [outcome] with ${skill(
          ctx,
        ).toLowerCase()}. Worth a 10-minute look at what you have so far? If not, no problem at all.`,
      },
      {
        heading: 'Distribution checklist',
        bullets: [
          'Post the same idea natively on two platforms, not four.',
          'Reply to every comment within the first hour.',
          'Reuse the best-performing post as an email and a product page section.',
        ],
      },
    ],
    actions: [
      { label: 'Write a product description', prompt: 'Write a product description for my digital product', intent: 'product' },
      { label: 'Plan my landing page', prompt: 'Plan a landing page for my offer', intent: 'website' },
      { label: 'Review my growth plan', prompt: 'Review how I should grow my audience', intent: 'growth' },
    ],
  };
}

function websiteDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'A five-section site that can launch today',
    content: `For ${ctx.workspaceName}. Mobile-first, one page, one goal: get a qualified visitor to start a conversation or buy.`,
    sections: [
      {
        heading: 'Page structure',
        bullets: [
          'Hero: outcome headline + one-line proof + primary button',
          'Problem: three symptoms your customer recognises',
          'Offer: what they get, how long it takes, what it costs',
          'Proof: results, testimonials or a short case study',
          'FAQ + final call to action',
        ],
      },
      {
        heading: 'Hero copy',
        body: `${goal(ctx)} without the guesswork.\n\n${ctx.workspaceName} helps ${ctx.experienceLevel === 'beginner' ? 'first-time founders' : 'small teams'} ship with ${skill(
          ctx,
        ).toLowerCase()} — clearly, affordably and fast.\n\n[Start now] [See how it works]`,
      },
      {
        heading: 'Build order',
        bullets: [
          'Write the copy before choosing colours or fonts.',
          'Ship the single page, then add sections only when a customer asks.',
          'Add one analytics event per button so you can see what converts.',
        ],
      },
    ],
    actions: [
      { label: 'Write the full page copy', prompt: 'Write the copy for my landing page', intent: 'content' },
      { label: 'Create a lead magnet', prompt: 'Create a small digital product to attract leads', intent: 'product' },
      { label: 'Set up tracking', prompt: 'Tell me which analytics I should track', intent: 'growth' },
    ],
  };
}

function productDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'A digital product you can finish in a weekend',
    content: `Scoped for a first release: small enough to finish, useful enough to charge for. Built from ${skill(ctx)}.`,
    sections: [
      {
        heading: 'Product outline',
        bullets: [
          `Title: The ${skill(ctx)} Starter Kit`,
          'Format: a 12–20 page PDF plus 2 editable templates',
          `Promise: ${goal(ctx)} in 30 days or less`,
          'Scope limit: one problem, one method, no theory chapters',
        ],
      },
      {
        heading: 'Price and delivery',
        body: `Launch at ${money(ctx, 19)} for the first 20 buyers, then ${money(ctx, 39)}. Deliver instantly by download; add a paid ${money(
          ctx,
          99,
        )} review call later once buyers ask for help.`,
      },
      {
        heading: 'Launch checklist',
        bullets: [
          'Write the outcome page first, then the contents.',
          'Create one free sample section to use as marketing.',
          'List it on the marketplace with a clear refund policy.',
          'Ask the first five buyers for one sentence of feedback.',
        ],
      },
    ],
    actions: [
      { label: 'Write the sales page', prompt: 'Write a sales page for my digital product', intent: 'content' },
      { label: 'List it on the marketplace', prompt: 'How do I list a product on the marketplace?', intent: 'marketplace' },
      { label: 'Price it properly', prompt: 'Help me choose a price for my digital product', intent: 'pricing' },
    ],
  };
}

function automationDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'Automate the admin, keep the human touch',
    content: 'Three automations that remove repetitive work without making your business feel robotic.',
    sections: [
      {
        heading: '1. New enquiry follow-up',
        body: 'Trigger: someone submits your form. Action: send a short confirmation with one useful resource, then a reminder after 48 hours if there is no reply.',
        bullets: ['Saves 20–30 minutes per enquiry', 'Keep the message under 80 words', 'Always offer a human reply path'],
      },
      {
        heading: '2. Onboarding checklist',
        body: 'Trigger: payment succeeds. Action: send the welcome email, create the task list and schedule the kick-off reminder.',
      },
      {
        heading: '3. Weekly numbers digest',
        body: 'Trigger: every Monday 08:00. Action: summarise new customers, revenue and open tasks into one message so you review data once, not daily.',
      },
      {
        heading: 'Rules that keep it safe',
        bullets: [
          'Automate notifications and reminders first; automate money last.',
          'Every automation needs an owner and a manual fallback.',
          'Review runs monthly and delete anything nobody reads.',
        ],
      },
    ],
    actions: [
      { label: 'Design my follow-up sequence', prompt: 'Write a follow-up sequence for new enquiries', intent: 'content' },
      { label: 'Review my metrics', prompt: 'Which metrics should I review each week?', intent: 'growth' },
      { label: 'Plan my onboarding', prompt: 'Plan a simple onboarding process for clients', intent: 'business' },
    ],
  };
}

function marketplaceDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'List once, sell repeatedly',
    content: `A marketplace listing works when the outcome, the format and the refund rules are unmistakable. Draft for ${ctx.workspaceName}:`,
    sections: [
      {
        heading: 'Listing essentials',
        bullets: [
          'Outcome-led title (what the buyer gets, not what it is)',
          'Three bullets covering format, length and who it is for',
          'Price with a launch tier and a standard tier',
          'Clear delivery time and refund policy',
        ],
      },
      {
        heading: 'Commission planning',
        body: `MONEVA keeps a transparent marketplace commission on each sale and the remainder is yours. At ${money(
          ctx,
          39,
        )} with a 10% commission you keep ${money(ctx, 35.1)} per sale — factor this into your price rather than absorbing it.`,
      },
      {
        heading: 'Before you publish',
        bullets: [
          'Check you own every asset in the product.',
          'Add a support email buyers can actually reach.',
          'Publish one product first; add bundles after the first five sales.',
        ],
      },
    ],
    actions: [
      { label: 'Finish my product', prompt: 'Outline a digital product I can sell', intent: 'product' },
      { label: 'Write the listing copy', prompt: 'Write a marketplace listing for my product', intent: 'content' },
      { label: 'Set a launch price', prompt: 'Help me price my product for launch', intent: 'pricing' },
    ],
  };
}

function pricingDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'Price for the value, not for the hours',
    content: `A pricing approach that fits a solo operator in ${ctx.currency} and leaves room to discount without resentment.`,
    sections: [
      {
        heading: 'Anchor on the outcome',
        body: `If your work helps a customer earn or save ${money(ctx, 1000)}, a ${money(
          ctx,
          250,
        )} price is easy to justify. State the outcome next to the price on every page.`,
      },
      {
        heading: 'Three-rung ladder',
        bullets: [
          `Starter ${money(ctx, 49)}: self-serve, no calls, proves the method`,
          `Core ${money(ctx, 249)}: your main offer, most customers pick this`,
          `Premium ${money(ctx, 749)}: hands-on delivery with follow-up`,
        ],
      },
      {
        heading: 'Rules',
        bullets: [
          'Never quote before you understand the outcome the buyer wants.',
          'Raise the price after every five sales until conversion drops.',
          'Offer a payment plan instead of a discount.',
        ],
      },
    ],
    actions: [
      { label: 'Build the offer', prompt: 'Build a business plan around my main offer', intent: 'business' },
      { label: 'Create a productised version', prompt: 'Create a small digital product from my service', intent: 'product' },
      { label: 'Write the pricing page', prompt: 'Write pricing page copy for my offer', intent: 'content' },
    ],
  };
}

function growthDraft(ctx: AssistantContext): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'A weekly growth review you will actually keep',
    content: `Four numbers and one decision, once a week. Everything else is noise for a business at your stage.`,
    sections: [
      {
        heading: 'Track four numbers',
        bullets: [
          'New conversations started (not impressions)',
          'Offers or products sold',
          'Revenue collected, in your reporting currency',
          'Hours spent on delivery vs. marketing',
        ],
      },
      {
        heading: 'One decision per week',
        body: 'Pick the single constraint: not enough people, not enough conversion, or not enough capacity. Fix only that, then re-measure next week.',
      },
      {
        heading: 'Thirty-day focus',
        body: `Given ${goal(ctx)}, prioritise the channel where you already have an audience or a warm network. Add a second channel only after the first produces three sales.`,
      },
    ],
    actions: [
      { label: 'Find a faster income path', prompt: 'Find income opportunities that fit my skills', intent: 'income' },
      { label: 'Draft content for this week', prompt: 'Write content for this week', intent: 'content' },
      { label: 'Automate my reporting', prompt: 'Automate my weekly reporting', intent: 'automation' },
    ],
  };
}

function generalDraft(ctx: AssistantContext, message: string): Omit<AssistantDraft, 'intent'> {
  return {
    title: 'Let us turn that into a next step',
    content: `I can plan this with you. You are working in ${ctx.workspaceName} on ${goal(ctx)}, with ${skill(
      ctx,
    )} as your main skill.`,
    sections: [
      {
        heading: 'What I understood',
        body: message.length > 160 ? `${message.slice(0, 157)}…` : message,
      },
      {
        heading: 'Pick a direction',
        bullets: [
          'Business Builder — shape the offer, customer and price',
          'Income Opportunity Finder — compare realistic earning paths',
          'Content Studio — captions, emails and landing copy',
          'Digital Product Creator — package what you know and sell it',
        ],
      },
      {
        heading: 'A good next message',
        body: `Try: "Find an income opportunity for someone with ${skill(ctx).toLowerCase()} experience" or "Plan a one-page website for ${ctx.workspaceName}".`,
      },
    ],
    actions: [
      { label: 'Find income opportunities', prompt: 'Find income opportunities that fit my skills and goals', intent: 'income' },
      { label: 'Build my business plan', prompt: 'Build a business plan for my idea', intent: 'business' },
      { label: 'Create a digital product', prompt: 'Outline a digital product I can sell', intent: 'product' },
    ],
  };
}

export function buildDraft(message: string, ctx: AssistantContext): AssistantDraft {
  const intent = detectIntent(message);
  let draft: Omit<AssistantDraft, 'intent'>;

  switch (intent) {
    case 'business':
      draft = businessDraft(ctx);
      break;
    case 'income':
      draft = incomeDraft(ctx);
      break;
    case 'content':
      draft = contentDraft(ctx);
      break;
    case 'website':
      draft = websiteDraft(ctx);
      break;
    case 'product':
      draft = productDraft(ctx);
      break;
    case 'automation':
      draft = automationDraft(ctx);
      break;
    case 'marketplace':
      draft = marketplaceDraft(ctx);
      break;
    case 'pricing':
      draft = pricingDraft(ctx);
      break;
    case 'growth':
      draft = growthDraft(ctx);
      break;
    default:
      draft = generalDraft(ctx, message);
  }

  return { intent, ...draft };
}

export function starterSuggestions(ctx: AssistantContext): string[] {
  const primary = skill(ctx);
  return [
    `Find an income opportunity for someone with ${primary.toLowerCase()} experience`,
    'Build a business plan for my idea',
    'Write a week of social content for my offer',
    'Plan a one-page website I can launch this week',
  ];
}

export function contextSummary(ctx: AssistantContext): string {
  return [
    `Name: ${ctx.name}`,
    `Workspace: ${ctx.workspaceName}`,
    `Plan: ${ctx.planName}`,
    `Currency: ${ctx.currency}`,
    `Goals: ${ctx.goals.join('; ') || 'not set'}`,
    `Skills: ${ctx.skills.join('; ') || 'not set'}`,
    `Experience: ${ctx.experienceLevel ?? 'not set'}`,
  ].join('\n');
}
