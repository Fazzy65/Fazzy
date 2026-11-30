import { Link } from 'react-router-dom';
import { useSession } from '../session';

const MODULES = [
  {
    icon: '✦',
    title: 'AI Business Builder',
    copy: 'Turn a skill or an idea into a structured business: offer, pricing, positioning and a 90-day plan.',
  },
  {
    icon: '◎',
    title: 'Income Opportunity Finder',
    copy: 'Scored opportunities matched to your skills, hours and budget — with realistic earnings ranges.',
  },
  {
    icon: '◧',
    title: 'AI Website & App Builder',
    copy: 'Describe your business and get a mobile-ready site you can preview, edit and export.',
  },
  {
    icon: '✎',
    title: 'AI Content Studio',
    copy: 'Captions, emails, product descriptions and landing copy that stay on-brand.',
  },
  {
    icon: '◈',
    title: 'Digital Product Creator',
    copy: 'Shape guides, templates and mini-courses from what you already know.',
  },
  {
    icon: '⚙',
    title: 'AI Automation Assistant',
    copy: 'Plain-English automations for follow-ups, onboarding and routine admin.',
  },
  {
    icon: '▤',
    title: 'Business Analytics',
    copy: 'Revenue, customers and channel performance in one calm dashboard.',
  },
  {
    icon: '◇',
    title: 'Marketplace',
    copy: 'List and sell digital products with transparent fees and payouts.',
  },
  {
    icon: '☰',
    title: 'Accounts & Profiles',
    copy: 'Secure accounts, workspaces, team roles and granular permissions.',
  },
  {
    icon: '◆',
    title: 'Subscriptions',
    copy: 'Free forever tier, then premium plans when you are ready to grow.',
  },
  {
    icon: '✷',
    title: 'Central AI Assistant',
    copy: 'One assistant that understands your workspace and routes work to the right module.',
  },
];

const STEPS = [
  { n: '01', title: 'Create your free account', copy: 'No card required. Your workspace is ready in seconds.' },
  { n: '02', title: 'Tell us about you', copy: 'Skills, goals and available time shape every recommendation.' },
  { n: '03', title: 'Pick your path', copy: 'Choose an opportunity, product or business idea to pursue.' },
  { n: '04', title: 'Build and grow', copy: 'Use the modules to launch, sell and track progress in one place.' },
];

const FAQ = [
  {
    q: 'What is Moneva AI?',
    a: 'Moneva AI is an AI-powered business ecosystem for people who want to earn online. It combines an income opportunity finder, AI business builder, website builder, content studio, digital product creator, automation assistant and analytics in one free-to-start workspace.',
  },
  {
    q: 'Is Moneva AI free?',
    a: 'Yes. Every Moneva AI workspace starts on the free plan: 10 AI generations a month, one website, three digital products and one automation, with no card required. Starter, Pro and Business plans raise those limits when your business needs more.',
  },
  {
    q: 'Who is Moneva AI for?',
    a: 'Beginners starting from zero, freelancers, creators and established businesses. If you have a skill or an idea and want a structured path to customers and income, the workspace guides you from first idea to paying customers.',
  },
  {
    q: 'Does Moneva AI work on iPhone, Android and desktop?',
    a: 'Moneva AI runs in any modern browser on iPhone, Android, tablets and desktop, and can be installed to your home screen as a progressive web app, so no app store download is required.',
  },
];

export default function Landing() {
  const { session } = useSession();

  return (
    <div>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="MONEVA AI home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>MONEVA<span className="muted"> AI</span></span>
        </Link>
        <nav className="row" aria-label="Site">
          <Link to="/pricing" className="small muted" style={{ padding: '0 0.4rem' }}>Pricing</Link>
          {session ? (
            <Link to="/app" className="btn btn-sm">Open dashboard</Link>
          ) : (
            <>
              <Link to="/signin" className="btn btn-ghost btn-sm">Sign in</Link>
              <Link to="/signup" className="btn btn-sm">Get started free</Link>
            </>
          )}
        </nav>
      </header>

      <main className="content" style={{ paddingBottom: '2rem' }}>
        <section className="hero">
          <span className="eyebrow">AI business ecosystem</span>
          <h1>
            Build a real business with AI — even if you are starting from zero.
          </h1>
          <p className="lede">
            MONEVA AI brings opportunity discovery, business planning, websites, content, digital products,
            automation and analytics into one workspace. Free to start, built for phones, tablets and desktop.
          </p>
          <div className="hero-actions">
            <Link to={session ? '/app' : '/signup'} className="btn">
              {session ? 'Go to your workspace' : 'Start free — no card needed'}
            </Link>
            <Link to="/pricing" className="btn btn-ghost">See what is included</Link>
          </div>
          <ul className="feature-list" style={{ marginTop: '1.1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
            <li>Free basic access, forever</li>
            <li>Works offline-ready as a PWA</li>
            <li>Your data, exportable anytime</li>
          </ul>
        </section>

        <section style={{ marginTop: '2rem' }} aria-labelledby="modules-heading">
          <span className="eyebrow">Eleven connected modules</span>
          <h2 id="modules-heading">One ecosystem instead of eleven subscriptions</h2>
          <p className="lede">
            Each module does one job well, and they share the same workspace, brand voice and business context.
          </p>
          <div className="grid grid-3" style={{ marginTop: '1rem' }}>
            {MODULES.map((module) => (
              <article key={module.title} className="card">
                <div className="row" style={{ gap: '0.5rem', marginBottom: '0.35rem' }}>
                  <span aria-hidden="true" style={{ fontSize: '1.15rem', color: 'var(--accent)' }}>{module.icon}</span>
                  <h3 style={{ margin: 0 }}>{module.title}</h3>
                </div>
                <p className="small" style={{ margin: 0 }}>{module.copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section style={{ marginTop: '2.4rem' }} aria-labelledby="how-heading">
          <span className="eyebrow">How it works</span>
          <h2 id="how-heading">From “I have an idea” to “I have customers”</h2>
          <div className="grid grid-4" style={{ marginTop: '1rem' }}>
            {STEPS.map((step) => (
              <article key={step.n} className="card-flat">
                <div className="tiny mono muted">{step.n}</div>
                <h3 style={{ margin: '0.2rem 0 0.3rem' }}>{step.title}</h3>
                <p className="small" style={{ margin: 0 }}>{step.copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section style={{ marginTop: '2.4rem' }} aria-labelledby="faq-heading">
          <span className="eyebrow">FAQ</span>
          <h2 id="faq-heading">Moneva AI — frequently asked questions</h2>
          <div className="grid" style={{ marginTop: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            {FAQ.map((item) => (
              <article key={item.q} className="card-flat">
                <h3 style={{ margin: '0 0 0.35rem' }}>{item.q}</h3>
                <p className="small" style={{ margin: 0 }}>{item.a}</p>
              </article>
            ))}
          </div>
        </section>

        <section style={{ marginTop: '2.4rem' }} aria-labelledby="pricing-heading">
          <div className="card">
            <div className="spread">
              <div>
                <span className="eyebrow">Pricing</span>
                <h2 id="pricing-heading" style={{ marginBottom: '0.3rem' }}>Start on Free. Upgrade only when it pays for itself.</h2>
                <p className="small" style={{ margin: 0 }}>
                  Free includes a workspace, your profile, one team seat and starter AI credits. Premium tiers unlock
                  higher limits, more seats and marketplace selling tools.
                </p>
              </div>
              <Link to="/pricing" className="btn btn-ghost">Compare plans</Link>
            </div>
          </div>
        </section>

        <section style={{ marginTop: '2.4rem', textAlign: 'center' }}>
          <h2>Ready to find your next income stream?</h2>
          <p className="lede" style={{ margin: '0 auto 1rem' }}>
            Create a free MONEVA AI account and get your workspace in under a minute.
          </p>
          <Link to={session ? '/app' : '/signup'} className="btn">
            {session ? 'Open dashboard' : 'Create free account'}
          </Link>
        </section>
      </main>

      <footer className="footer-note">
        <div>MONEVA AI · Phase 1 foundation · Built with React, TypeScript and Vite.</div>
        <div style={{ marginTop: '0.3rem' }}>
          <Link to="/signin">Sign in</Link> · <Link to="/pricing">Pricing</Link>
        </div>
      </footer>
    </div>
  );
}
