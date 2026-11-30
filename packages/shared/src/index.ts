import { z } from 'zod';

/* ────────────────────────────── Roles & permissions ────────────────────────── */

export const ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'org.read',
  'org.update',
  'org.delete',
  'member.invite',
  'member.remove',
  'member.role.update',
  'billing.read',
  'billing.manage',
  'content.read',
  'content.write',
  'ai.generate',
  'marketplace.sell',
  'analytics.read',
  'platform.admin',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: [
    'org.read',
    'org.update',
    'member.invite',
    'member.remove',
    'billing.read',
    'content.read',
    'content.write',
    'ai.generate',
    'marketplace.sell',
    'analytics.read',
  ],
  editor: ['org.read', 'content.read', 'content.write', 'ai.generate', 'marketplace.sell', 'analytics.read'],
  viewer: ['org.read', 'content.read', 'analytics.read'],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
};

/* ─────────────────────────────── Plans & quotas ────────────────────────────── */

export const FEATURE_KEYS = [
  'ai_generations',
  'websites',
  'digital_products',
  'automations',
  'marketplace_listings',
  'team_seats',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  ai_generations: 'AI generations / month',
  websites: 'Websites',
  digital_products: 'Digital products',
  automations: 'Automations',
  marketplace_listings: 'Marketplace listings',
  team_seats: 'Team seats',
};

export type PlanQuotas = Record<FeatureKey, number>;

export type Plan = {
  code: string;
  name: string;
  priceMonthMinor: number;
  priceYearMinor: number;
  currency: string;
  tagline: string;
  features: string[];
  quotas: PlanQuotas;
};

export const FREE_PLAN_CODE = 'free';

export const PLANS: readonly Plan[] = [
  {
    code: 'free',
    name: 'Free',
    priceMonthMinor: 0,
    priceYearMinor: 0,
    currency: 'GBP',
    tagline: 'Validate an idea and ship your first product at zero cost.',
    features: ['10 AI generations / month', '1 website', '3 digital products', '1 automation', 'Community support'],
    quotas: { ai_generations: 10, websites: 1, digital_products: 3, automations: 1, marketplace_listings: 1, team_seats: 1 },
  },
  {
    code: 'starter',
    name: 'Starter',
    priceMonthMinor: 900,
    priceYearMinor: 9000,
    currency: 'GBP',
    tagline: 'For solo founders turning a first idea into revenue.',
    features: ['200 AI generations / month', '5 websites', '25 digital products', '10 automations', '3 team seats'],
    quotas: { ai_generations: 200, websites: 5, digital_products: 25, automations: 10, marketplace_listings: 25, team_seats: 3 },
  },
  {
    code: 'pro',
    name: 'Pro',
    priceMonthMinor: 2900,
    priceYearMinor: 29000,
    currency: 'GBP',
    tagline: 'For creators and freelancers running a real business.',
    features: ['1,000 AI generations / month', '25 websites', '100 digital products', '50 automations', '10 team seats'],
    quotas: { ai_generations: 1000, websites: 25, digital_products: 100, automations: 50, marketplace_listings: 100, team_seats: 10 },
  },
  {
    code: 'business',
    name: 'Business',
    priceMonthMinor: 9900,
    priceYearMinor: 99000,
    currency: 'GBP',
    tagline: 'For established teams and agencies operating at scale.',
    features: ['5,000 AI generations / month', '100 websites', '500 digital products', '250 automations', '50 team seats'],
    quotas: { ai_generations: 5000, websites: 100, digital_products: 500, automations: 250, marketplace_listings: 500, team_seats: 50 },
  },
] as const;

export function getPlan(code: string): Plan | null {
  return PLANS.find((plan) => plan.code === code) ?? null;
}

/* ──────────────────────────────── Validation ──────────────────────────────── */

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(5, 'Enter your email address')
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, 'Enter a valid email address');

const passwordField = z.string().min(10, 'Use at least 10 characters').max(200, 'That password is too long');
const nameField = z.string().trim().min(2, 'Enter at least 2 characters').max(80, 'Keep this under 80 characters');
const currencyField = z.enum(['GBP', 'USD', 'EUR']);
const uuidField = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F-]{16,64}$/, 'Invalid identifier');

export const signUpSchema = z.object({
  name: nameField,
  email: emailField,
  password: passwordField,
  workspaceName: z.string().trim().min(2).max(80).optional(),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Enter your password').max(200),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const supabaseExchangeSchema = z.object({
  accessToken: z.string().min(20, 'Missing Supabase access token').max(8000),
});

export const experienceLevels = ['beginner', 'intermediate', 'advanced', 'expert'] as const;
export type ExperienceLevel = (typeof experienceLevels)[number];

export const updateProfileSchema = z.object({
  name: nameField.optional(),
  headline: z.string().trim().max(120).optional(),
  bio: z.string().trim().max(600).optional(),
  country: z.string().trim().length(2, 'Use a 2-letter country code').toUpperCase().optional(),
  experienceLevel: z.enum(experienceLevels).optional(),
  goals: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const onboardingSchema = z.object({
  headline: z.string().trim().max(120).optional(),
  experienceLevel: z.enum(experienceLevels).optional(),
  goals: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  workspaceName: z.string().trim().min(2).max(80).optional(),
  currency: currencyField.optional(),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const createOrgSchema = z.object({
  name: nameField,
  currency: currencyField.default('GBP'),
});
export type CreateOrgInput = z.infer<typeof createOrgSchema>;

export const updateOrgSchema = z.object({
  name: nameField.optional(),
  currency: currencyField.optional(),
});
export type UpdateOrgInput = z.infer<typeof updateOrgSchema>;

export const inviteMemberSchema = z.object({
  email: emailField,
  role: z.enum(['admin', 'editor', 'viewer']).default('editor'),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMemberRoleSchema = z.object({
  role: z.enum(ROLES),
});

export const setActiveOrgSchema = z.object({ orgId: uuidField });

export const deleteAccountSchema = z.object({
  confirm: z.literal('DELETE'),
});

/* ────────────────────────────── API payload types ─────────────────────────── */

export type AuthMode = 'local' | 'supabase' | 'both';

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  platformRole: string;
  createdAt: string;
};

export type ProfileSummary = {
  headline: string | null;
  bio: string | null;
  country: string | null;
  experienceLevel: ExperienceLevel | null;
  goals: string[];
  skills: string[];
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  completion: number;
};

export type OrgSummary = {
  id: string;
  name: string;
  slug: string;
  role: Role;
  planCode: string;
  currency: string;
};

export type Entitlement = {
  featureKey: FeatureKey;
  limit: number;
  used: number;
  periodStart: string;
  periodEnd: string;
};

export type SessionPayload = {
  user: PublicUser;
  profile: ProfileSummary;
  orgs: OrgSummary[];
  activeOrgId: string | null;
  activeRole: Role | null;
  permissions: Permission[];
  plan: Plan | null;
  entitlements: Entitlement[];
};

export type SessionEnvelope = {
  authenticated: boolean;
  authMode: AuthMode;
  session: SessionPayload | null;
};

export type ActivityItem = {
  id: string;
  action: string;
  entityType: string | null;
  actorName: string | null;
  createdAt: string;
};

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  status: string;
  joinedAt: string;
};

export type DashboardPayload = {
  org: OrgSummary;
  plan: Plan | null;
  usage: Array<Entitlement & { label: string }>;
  profileCompletion: number;
  activity: ActivityItem[];
  team: { total: number; members: TeamMember[] };
  stats: { websites: number; products: number; automations: number; listings: number; generationsUsed: number };
  nextSteps: Array<{ id: string; title: string; description: string; phase: string }>;
};

export type MetaPayload = {
  name: string;
  version: string;
  phase: string;
  authMode: AuthMode;
  supabaseConfigured: boolean;
  aiProviderConfigured: boolean;
  plans: readonly Plan[];
  modules: Array<{ key: string; name: string; phase: string; status: 'shipped' | 'planned' }>;
};

export type ApiErrorPayload = {
  error: { code: string; message: string; details?: unknown };
};

/* ────────────────────────────── Central assistant ─────────────────────────── */

export const ASSISTANT_INTENTS = [
  'business',
  'income',
  'content',
  'website',
  'product',
  'automation',
  'marketplace',
  'pricing',
  'growth',
  'general',
] as const;
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

export const ASSISTANT_INTENT_LABELS: Record<AssistantIntent, string> = {
  business: 'Business Builder',
  income: 'Income Opportunity Finder',
  content: 'Content Studio',
  website: 'Website & App Builder',
  product: 'Digital Product Creator',
  automation: 'Automation Assistant',
  marketplace: 'Marketplace',
  pricing: 'Monetisation',
  growth: 'Business Analytics',
  general: 'General guidance',
};

export const assistantMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(2, 'Tell the assistant what you want to build')
    .max(1200, 'Keep your message under 1200 characters'),
});
export type AssistantMessageInput = z.infer<typeof assistantMessageSchema>;

export type AssistantSection = {
  heading: string;
  body?: string;
  bullets?: string[];
};

export type AssistantAction = {
  label: string;
  prompt: string;
  intent: AssistantIntent;
};

export type AssistantMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent: AssistantIntent | null;
  sections: AssistantSection[];
  actions: AssistantAction[];
  provider: string;
  createdAt: string;
};

export type AssistantThread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type AssistantQuota = {
  featureKey: 'ai_generations';
  limit: number;
  used: number;
  remaining: number;
  periodEnd: string;
};

export type AssistantProviderInfo = {
  id: string;
  label: string;
  external: boolean;
};

export type AssistantBootstrap = {
  thread: AssistantThread | null;
  messages: AssistantMessage[];
  suggestions: string[];
  quota: AssistantQuota;
  provider: AssistantProviderInfo;
  planName: string;
};

export type AssistantReplyPayload = {
  thread: AssistantThread;
  userMessage: AssistantMessage;
  reply: AssistantMessage;
  quota: AssistantQuota;
};

/* ───────────────── Phase 3: business builder, opportunities, content ───────── */

export const EXPERIENCE_LEVELS = experienceLevels;

export const builderInputSchema = z.object({
  name: z.string().trim().min(2, 'Give your business a name.').max(80),
  offer: z.string().trim().min(10, 'Describe what you will sell in a sentence.').max(600),
  audience: z.string().trim().min(5, 'Describe who you help.').max(300),
  skills: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  hoursPerWeek: z.coerce.number().int().min(1).max(80).default(10),
  budget: z.coerce.number().int().min(0).max(100000).default(0),
  currency: z.string().trim().min(3).max(3).default('GBP'),
  experience: z.enum(EXPERIENCE_LEVELS).default('beginner'),
});
export type BuilderInput = z.infer<typeof builderInputSchema>;

export type OfferTier = { name: string; price: string; promise: string };
export type PlanWindow = { window: string; focus: string; actions: string[] };

export type BusinessPlanDoc = {
  positioning: string;
  offerLadder: OfferTier[];
  pricing: { entry: string; anchor: string; premium: string; rationale: string };
  validationSteps: string[];
  ninetyDayPlan: PlanWindow[];
  risks: Array<{ risk: string; mitigation: string }>;
  metrics: Array<{ name: string; target: string }>;
};

export type BusinessPlan = {
  id: string;
  name: string;
  offer: string;
  audience: string;
  currency: string;
  hoursPerWeek: number;
  budget: number;
  experience: string;
  doc: BusinessPlanDoc;
  createdAt: string;
};

export const opportunityInputSchema = z.object({
  skills: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  hoursPerWeek: z.coerce.number().int().min(1).max(80).default(10),
  budget: z.coerce.number().int().min(0).max(100000).default(0),
  goal: z.enum(['side_income', 'full_time', 'scale']).default('side_income'),
  currency: z.string().trim().min(3).max(3).default('GBP'),
});
export type OpportunityInput = z.infer<typeof opportunityInputSchema>;

export type OpportunityMatch = {
  id: string;
  title: string;
  summary: string;
  score: number;
  timeToFirstSale: string;
  earningsLow: number;
  earningsHigh: number;
  currency: string;
  startupCost: number;
  effort: string;
  competition: string;
  skillsUsed: string[];
  steps: string[];
  risks: string[];
};

export type OpportunityRun = {
  id: string;
  input: OpportunityInput;
  matches: OpportunityMatch[];
  createdAt: string;
};

export const CONTENT_CHANNELS = ['instagram', 'linkedin', 'x', 'tiktok', 'email', 'blog', 'youtube'] as const;
export type ContentChannel = (typeof CONTENT_CHANNELS)[number];

export const CONTENT_CHANNEL_LABELS: Record<ContentChannel, string> = {
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  tiktok: 'TikTok',
  email: 'Email',
  blog: 'Blog',
  youtube: 'YouTube',
};

export const contentInputSchema = z.object({
  channel: z.enum(CONTENT_CHANNELS),
  topic: z.string().trim().min(3, 'What should the content be about?').max(160),
  audience: z.string().trim().min(3, 'Who is it for?').max(160),
  tone: z.enum(['friendly', 'professional', 'bold', 'playful']).default('friendly'),
  goal: z.enum(['awareness', 'leads', 'sales', 'authority']).default('leads'),
  count: z.coerce.number().int().min(1).max(5).default(3),
});
export type ContentInput = z.infer<typeof contentInputSchema>;

export type ContentPiece = {
  id: string;
  channel: ContentChannel;
  topic: string;
  title: string;
  hook: string;
  body: string;
  hashtags: string[];
  cta: string;
  createdAt: string;
};

/* ─────────────────────────── Website & app builder ────────────────────────── */

export const SITE_KINDS = ['landing', 'business', 'store', 'portfolio', 'app'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export const SITE_KIND_LABELS: Record<SiteKind, string> = {
  landing: 'Landing page',
  business: 'Business website',
  store: 'Online store',
  portfolio: 'Portfolio',
  app: 'Web app shell',
};

export const SITE_TONES = ['warm', 'professional', 'bold', 'minimal'] as const;
export type SiteTone = (typeof SITE_TONES)[number];

export const siteInputSchema = z.object({
  name: z.string().trim().min(2, 'Give the site a name.').max(80),
  kind: z.enum(SITE_KINDS).default('landing'),
  offer: z.string().trim().min(3, 'What does the site promote?').max(300),
  audience: z.string().trim().min(3, 'Who is the site for?').max(160),
  tone: z.enum(SITE_TONES).default('warm'),
  currency: z.string().trim().length(3).default('GBP'),
  price: z.coerce.number().min(0).max(1_000_000).default(0),
  contactEmail: z
    .union([z.literal(''), z.string().trim().email('Enter a valid email address.').max(160)])
    .optional(),
});
export type SiteInput = z.infer<typeof siteInputSchema>;

export type SiteSectionKind = 'hero' | 'features' | 'offer' | 'proof' | 'faq' | 'contact';

export type SiteSection = {
  id: string;
  kind: SiteSectionKind;
  heading: string;
  body: string;
  bullets: string[];
  cta: string | null;
};

export type SitePage = {
  slug: string;
  title: string;
  description: string;
  sections: SiteSection[];
};

export type SiteTheme = {
  primary: string;
  accent: string;
  surface: string;
  text: string;
  font: string;
};

export type SiteDoc = {
  kind: SiteKind;
  theme: SiteTheme;
  meta: { title: string; description: string };
  nav: { label: string; href: string }[];
  pages: SitePage[];
};

export type Site = {
  id: string;
  name: string;
  kind: SiteKind;
  offer: string;
  audience: string;
  tone: SiteTone;
  currency: string;
  price: number;
  doc: SiteDoc;
  createdAt: string;
  updatedAt: string;
};

export type SiteWithHtml = Site & { html: string };

/* ───────────────────── Phase 5: digital products & marketplace ────────────── */

export const PRODUCT_KINDS = ['ebook', 'template', 'course', 'checklist', 'prompt_pack'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = {
  ebook: 'eBook or guide',
  template: 'Template pack',
  course: 'Mini course',
  checklist: 'Checklist or swipe file',
  prompt_pack: 'Prompt pack',
};

export const PRODUCT_TONES = ['practical', 'friendly', 'authoritative', 'playful'] as const;
export type ProductTone = (typeof PRODUCT_TONES)[number];

export const PRODUCT_TONE_LABELS: Record<ProductTone, string> = {
  practical: 'Practical',
  friendly: 'Friendly',
  authoritative: 'Authoritative',
  playful: 'Playful',
};

export const productInputSchema = z.object({
  kind: z.enum(PRODUCT_KINDS).default('ebook'),
  title: z.string().trim().min(3, 'Give the product a working title.').max(120),
  topic: z.string().trim().min(5, 'Describe what the product helps people do.').max(300),
  audience: z.string().trim().min(3, 'Who is the product for?').max(160),
  tone: z.enum(PRODUCT_TONES).default('practical'),
  currency: z.string().trim().length(3).default('GBP'),
  price: z.coerce.number().min(0).max(1_000_000).default(0),
});
export type ProductInput = z.infer<typeof productInputSchema>;

export type ProductSection = { heading: string; body: string; bullets: string[] };

export type ProductDoc = {
  kind: ProductKind;
  promise: string;
  summary: string;
  sections: ProductSection[];
  deliverables: string[];
  launchSteps: string[];
  pricing: { suggested: number; currency: string; note: string };
};

export type Product = {
  id: string;
  kind: ProductKind;
  title: string;
  topic: string;
  audience: string;
  tone: ProductTone;
  price: number;
  currency: string;
  doc: ProductDoc;
  createdAt: string;
};

export const LISTING_STATUSES = ['active', 'paused'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export type Listing = {
  id: string;
  productId: string;
  sellerOrgId: string;
  sellerName: string;
  title: string;
  summary: string;
  kind: ProductKind;
  priceMinor: number;
  currency: string;
  commissionBps: number;
  status: ListingStatus;
  createdAt: string;
};

export type ProductWithListing = Product & { listing: Listing | null };

export const publishInputSchema = z.object({
  priceMinor: z.coerce.number().int().min(0).max(100_000_00).optional(),
  status: z.enum(LISTING_STATUSES).default('active'),
});
export type PublishInput = z.infer<typeof publishInputSchema>;

export type OrderStatus = 'paid' | 'refunded';

export type Order = {
  id: string;
  listingId: string;
  buyerOrgId: string;
  sellerOrgId: string;
  amountMinor: number;
  commissionMinor: number;
  sellerNetMinor: number;
  currency: string;
  status: OrderStatus;
  createdAt: string;
};

export const LEDGER_KINDS = ['sale', 'commission', 'purchase'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export type LedgerEntry = {
  id: string;
  kind: LedgerKind;
  orderId: string | null;
  amountMinor: number;
  currency: string;
  description: string;
  createdAt: string;
};

export type LedgerSummary = {
  currency: string;
  netMinor: number;
  earnedMinor: number;
  spentMinor: number;
  entries: LedgerEntry[];
};

/** Marketplace commission kept by the platform, in basis points (15%). */
export const COMMISSION_BPS = 1500;

/* ─────────────────────── Subscriptions and monetisation ──────────────────── */

export const BILLING_CYCLES = ['month', 'year'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const PLAN_CHANGE_STATUSES = ['pending', 'approved', 'declined', 'canceled'] as const;
export type PlanChangeStatus = (typeof PLAN_CHANGE_STATUSES)[number];

/** Plans that require a paid subscription; the free tier never needs a request. */
export const PAID_PLAN_CODES = ['starter', 'pro', 'business'] as const;

export const planChangeRequestSchema = z.object({
  planCode: z.enum(['starter', 'pro', 'business']),
  cycle: z.enum(['month', 'year']).default('month'),
  note: z.string().trim().max(500, 'Keep the note under 500 characters').optional(),
});

export type PlanChangeRequest = {
  id: string;
  orgId: string;
  fromPlan: string;
  planCode: string;
  cycle: BillingCycle;
  status: PlanChangeStatus;
  amountMinor: number;
  currency: string;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type SubscriptionSummary = {
  planCode: string;
  status: string;
  provider: string;
  periodStart: string | null;
  periodEnd: string | null;
};

export type BillingState = {
  plan: Plan;
  subscription: SubscriptionSummary | null;
  requests: PlanChangeRequest[];
  plans: Plan[];
};

/* ─────────────────────────── AI Automation Assistant ─────────────────────── */

export const AUTOMATION_TRIGGERS = ['new_order', 'new_lead', 'new_signup', 'schedule', 'manual'] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  new_order: 'A new order comes in',
  new_lead: 'A new enquiry or lead arrives',
  new_signup: 'Someone signs up',
  schedule: 'On a schedule',
  manual: 'Only when I trigger it',
};

export const AUTOMATION_CHANNELS = ['email', 'whatsapp', 'slack', 'sheets', 'notion', 'webhook'] as const;
export type AutomationChannel = (typeof AUTOMATION_CHANNELS)[number];

export const AUTOMATION_CHANNEL_LABELS: Record<AutomationChannel, string> = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  slack: 'Slack',
  sheets: 'Google Sheets',
  notion: 'Notion',
  webhook: 'A webhook / custom tool',
};

export const automationInputSchema = z.object({
  goal: z
    .string()
    .trim()
    .min(8, 'Describe the job you want to automate in a few more words.')
    .max(200, 'Keep the goal under 200 characters.'),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  channel: z.enum(AUTOMATION_CHANNELS),
});

export type AutomationInput = z.infer<typeof automationInputSchema>;

export type AutomationStep = {
  title: string;
  detail: string;
  minutes: number;
};

export type AutomationDoc = {
  summary: string;
  triggerLabel: string;
  channelLabel: string;
  steps: AutomationStep[];
  safeguards: string[];
  setupChecklist: string[];
  weeklyMinutesSaved: number;
};

export type Automation = {
  id: string;
  goal: string;
  trigger: AutomationTrigger;
  channel: AutomationChannel;
  active: boolean;
  doc: AutomationDoc;
  createdAt: string;
};

/* ──────────────────────────── Business Analytics ─────────────────────────── */

export type AnalyticsCounts = {
  sites: number;
  products: number;
  listings: number;
  orders: number;
  automations: number;
  businessPlans: number;
  contentPieces: number;
  opportunityRuns: number;
};

export type AnalyticsUsageRow = {
  featureKey: FeatureKey;
  label: string;
  used: number;
  limit: number | null;
};

export type AnalyticsEvent = {
  action: string;
  label: string;
  at: string;
};

export type AnalyticsSnapshot = {
  counts: AnalyticsCounts;
  money: {
    currency: string;
    earnedMinor: number;
    spentMinor: number;
    netMinor: number;
  };
  usage: AnalyticsUsageRow[];
  timeline: AnalyticsEvent[];
};
