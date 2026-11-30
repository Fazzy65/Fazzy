import { Link } from 'react-router-dom';
import { useSession } from '../session';
import { Badge, PageHeader } from '../components/ui';

type ModuleCard = {
  key: string;
  title: string;
  icon: string;
  copy: string;
  phase: string;
  status: 'live' | 'next' | 'later';
};

const MODULES: ModuleCard[] = [
  {
    key: 'accounts',
    title: 'Accounts & Profiles',
    icon: '☰',
    copy: 'Sign-up, secure sessions, onboarding, workspaces and role-based access.',
    phase: 'Phase 1',
    status: 'live',
  },
  {
    key: 'analytics',
    title: 'Business Analytics (foundation)',
    icon: '▤',
    copy: 'Workspace dashboard with plan usage, activity feed and team overview.',
    phase: 'Phase 1',
    status: 'live',
  },
  {
    key: 'subscriptions',
    title: 'Subscriptions & quotas',
    icon: '◆',
    copy: 'Free tier with enforced monthly limits and audited entitlement records.',
    phase: 'Phase 1',
    status: 'live',
  },
  {
    key: 'assistant',
    title: 'Central AI Assistant',
    icon: '✷',
    copy: 'One assistant that understands your workspace and routes work to the right module.',
    phase: 'Phase 2',
    status: 'live',
  },
  {
    key: 'business',
    title: 'AI Business Builder',
    icon: '✦',
    copy: 'Offer design, pricing, positioning and a 90-day execution plan.',
    phase: 'Phase 3',
    status: 'next',
  },
  {
    key: 'opportunities',
    title: 'Income Opportunity Finder',
    icon: '◎',
    copy: 'Scored opportunities with realistic earnings ranges and first steps.',
    phase: 'Phase 3',
    status: 'next',
  },
  {
    key: 'content',
    title: 'AI Content Studio',
    icon: '✎',
    copy: 'Captions, emails, product descriptions and landing copy in your brand voice.',
    phase: 'Phase 3',
    status: 'next',
  },
  {
    key: 'website',
    title: 'AI Website & App Builder',
    icon: '◧',
    copy: 'Generate, preview, edit and export mobile-ready sites and app shells.',
    phase: 'Phase 4',
    status: 'later',
  },
  {
    key: 'products',
    title: 'Digital Product Creator',
    icon: '◈',
    copy: 'Turn expertise into guides, templates and mini-courses.',
    phase: 'Phase 5',
    status: 'later',
  },
  {
    key: 'marketplace',
    title: 'Marketplace',
    icon: '◇',
    copy: 'List products, take orders and track commission with transparent fees.',
    phase: 'Phase 5',
    status: 'later',
  },
  {
    key: 'automation',
    title: 'AI Automation Assistant',
    icon: '⚙',
    copy: 'Plain-English automations for follow-ups, onboarding and routine admin.',
    phase: 'Phase 6',
    status: 'later',
  },
];

const TONE: Record<ModuleCard['status'], 'ok' | 'info' | 'muted'> = {
  live: 'ok',
  next: 'info',
  later: 'muted',
};

const LABEL: Record<ModuleCard['status'], string> = {
  live: 'Live',
  next: 'Building next',
  later: 'Planned',
};

export default function Modules() {
  const { session } = useSession();
  const live = MODULES.filter((item) => item.status === 'live').length;

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="Modules"
        subtitle={`${live} of ${MODULES.length} modules live · the rest arrive phase by phase`}
      />

      <div className="grid grid-2">
        {MODULES.map((module) => (
          <article key={module.key} className="card">
            <div className="spread" style={{ alignItems: 'flex-start' }}>
              <div className="row" style={{ gap: '0.5rem' }}>
                <span aria-hidden="true" style={{ fontSize: '1.15rem', color: 'var(--accent)' }}>{module.icon}</span>
                <h3 style={{ margin: 0 }}>{module.title}</h3>
              </div>
              <Badge tone={TONE[module.status]}>{LABEL[module.status]}</Badge>
            </div>
            <p className="small" style={{ margin: '0.4rem 0 0.5rem' }}>{module.copy}</p>
            <div className="tiny muted">{module.phase}</div>
          </article>
        ))}
      </div>

      <section className="card">
        <div className="spread">
          <div>
            <h3 style={{ marginBottom: '0.2rem' }}>How the phases fit together</h3>
            <p className="small" style={{ margin: 0 }}>
              Every module shares the same workspace, permissions and usage limits, so your business context carries
              across from idea to launch.
            </p>
          </div>
          <Link to="/app/pricing" className="btn btn-ghost btn-sm">
            Your plan: {session?.plan?.name ?? 'Free'}
          </Link>
        </div>
      </section>
    </div>
  );
}
