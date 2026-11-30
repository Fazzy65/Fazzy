import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Plan } from '@moneva/shared';
import { apiRequest } from '../api';
import { useSession } from '../session';
import { Alert, Badge, PageHeader, Spinner, formatMoney } from '../components/ui';

export default function Pricing() {
  const { session, loading: sessionLoading } = useSession();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ plans: Plan[] }>('/plans')
      .then((result) => setPlans(result.plans))
      .catch(() => setError('Could not load the plan list. Please refresh.'));
  }, []);

  const currentCode = session?.plan?.code ?? null;
  const inApp = Boolean(session);

  if (sessionLoading || (!plans && !error)) return <Spinner label="Loading plans" />;

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="Plans and pricing"
        subtitle="Free forever to validate an idea. Upgrade only when the numbers make sense."
      />

      <Alert tone="info">
        Phase 1 ships the free tier with live quota tracking. Paid checkout and subscription billing are wired up in a
        later phase — nothing is charged today, and no payment details are collected.
      </Alert>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="grid grid-2">
        {(plans ?? []).map((plan) => {
          const isCurrent = currentCode === plan.code;
          const free = plan.priceMonthMinor === 0;
          return (
            <article key={plan.code} className="card stack" style={isCurrent ? { borderColor: 'rgba(124,156,255,0.6)' } : undefined}>
              <div className="spread">
                <h3 style={{ margin: 0 }}>{plan.name}</h3>
                {isCurrent ? <Badge tone="ok">Current plan</Badge> : free ? <Badge tone="info">Start here</Badge> : null}
              </div>
              <div>
                <span className="stat-value mono">{free ? 'Free' : formatMoney(plan.priceMonthMinor, plan.currency)}</span>
                {!free ? <span className="small muted"> / month</span> : null}
                {!free ? (
                  <div className="tiny muted">
                    or {formatMoney(plan.priceYearMinor, plan.currency)} per year
                  </div>
                ) : null}
              </div>
              <p className="small" style={{ margin: 0 }}>{plan.tagline}</p>
              <ul className="feature-list">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              {inApp ? (
                isCurrent ? (
                  <span className="tiny muted">You are on this plan.</span>
                ) : (
                  <span className="tiny muted">Plan changes arrive with billing in a later phase.</span>
                )
              ) : (
                <Link to="/signup" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}>
                  Create free account
                </Link>
              )}
            </article>
          );
        })}
      </div>

      <section className="card">
        <h3>What the limits mean</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                {(plans ?? []).map((plan) => (
                  <th key={plan.code} scope="col">{plan.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ['AI generations / month', 'ai_generations'],
                ['Websites', 'websites'],
                ['Digital products', 'digital_products'],
                ['Automations', 'automations'],
                ['Marketplace listings', 'marketplace_listings'],
                ['Team seats', 'team_seats'],
              ].map(([label, key]) => (
                <tr key={key}>
                  <td>{label}</td>
                  {(plans ?? []).map((plan) => (
                    <td key={plan.code} className="mono">
                      {(plan.quotas as unknown as Record<string, number>)[key as string] ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {!inApp ? (
        <section style={{ textAlign: 'center' }}>
          <Link to="/signup" className="btn">Start free</Link>
        </section>
      ) : null}
    </div>
  );
}
