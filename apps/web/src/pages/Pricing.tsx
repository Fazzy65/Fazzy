import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BillingCycle, BillingState, Plan } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { useSession } from '../session';
import { Alert, Badge, Button, PageHeader, Spinner, formatMoney } from '../components/ui';

export default function Pricing() {
  const { session, loading: sessionLoading } = useSession();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [billing, setBilling] = useState<BillingState | null>(null);
  const [cycle, setCycle] = useState<BillingCycle>('month');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ plans: Plan[] }>('/plans')
      .then((result) => setPlans(result.plans))
      .catch(() => setError('Could not load the plan list. Please refresh.'));
  }, []);

  const inApp = Boolean(session);

  const loadBilling = useCallback(async () => {
    if (!inApp) return;
    try {
      const result = await apiRequest<{ billing: BillingState }>('/billing');
      setBilling(result.billing);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 403) return;
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your billing details.');
    }
  }, [inApp]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  async function requestUpgrade(planCode: string) {
    setBusy(planCode);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ request: { planCode: string } }>('/billing/requests', {
        method: 'POST',
        body: { planCode, cycle },
      });
      setNotice(
        `Upgrade to ${result.request.planCode} requested. Nothing has been charged — a MONEVA operator approves the request before your plan changes.`,
      );
      await loadBilling();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not submit that request.');
    } finally {
      setBusy(null);
    }
  }

  async function cancelRequest(id: string) {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/billing/requests/${id}`, { method: 'DELETE' });
      setNotice('Upgrade request cancelled.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not cancel that request.');
    } finally {
      setBusy(null);
    }
  }

  const currentCode = billing?.plan.code ?? session?.plan?.code ?? null;
  const pendingFor = (code: string) =>
    billing?.requests.find((row) => row.planCode === code && row.status === 'pending') ?? null;

  if (sessionLoading || (!plans && !error)) return <Spinner label="Loading plans" />;

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="Plans and pricing"
        subtitle="Free forever to validate an idea. Upgrade only when the numbers make sense."
      />

      <Alert tone="info">
        Upgrades are recorded as requests, not charges. No card details are collected and no payment provider is
        connected yet — a MONEVA operator approves a request before any plan changes, and nothing is charged today.
      </Alert>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      {billing?.subscription ? (
        <p className="small muted" style={{ margin: 0 }}>
          Subscription: <strong>{billing.subscription.planCode}</strong> · {billing.subscription.status} · provider{' '}
          {billing.subscription.provider}
          {billing.subscription.periodEnd
            ? ` · renews ${new Date(billing.subscription.periodEnd).toLocaleDateString()}`
            : ''}
        </p>
      ) : null}

      <div className="grid grid-2">
        {(plans ?? []).map((plan) => {
          const isCurrent = currentCode === plan.code;
          const free = plan.priceMonthMinor === 0;
          const pending = pendingFor(plan.code);
          return (
            <article
              key={plan.code}
              className="card stack"
              style={isCurrent ? { borderColor: 'rgba(124,156,255,0.6)' } : undefined}
            >
              <div className="spread">
                <h3 style={{ margin: 0 }}>{plan.name}</h3>
                {isCurrent ? (
                  <Badge tone="ok">Current plan</Badge>
                ) : free ? (
                  <Badge tone="info">Start here</Badge>
                ) : null}
              </div>
              <div>
                <span className="stat-value mono">{free ? 'Free' : formatMoney(plan.priceMonthMinor, plan.currency)}</span>
                {!free ? <span className="small muted"> / month</span> : null}
                {!free ? (
                  <div className="tiny muted">or {formatMoney(plan.priceYearMinor, plan.currency)} per year</div>
                ) : null}
              </div>
              <p className="small" style={{ margin: 0 }}>{plan.tagline}</p>
              <ul className="feature-list">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>

              {!inApp ? (
                <Link to="/signup" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}>
                  Create free account
                </Link>
              ) : isCurrent ? (
                <span className="tiny muted">You are on this plan.</span>
              ) : free ? (
                <span className="tiny muted">Downgrades are handled by support while billing is manual.</span>
              ) : pending ? (
                <div className="row" style={{ gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge tone="info">Awaiting approval</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void cancelRequest(pending.id)}
                    disabled={busy !== null}
                  >
                    {busy === pending.id ? 'Cancelling…' : 'Cancel request'}
                  </Button>
                </div>
              ) : (
                <div className="stack" style={{ gap: '0.55rem' }}>
                  <div className="row" style={{ gap: '0.4rem' }}>
                    <Button
                      type="button"
                      variant={cycle === 'month' ? 'primary' : 'ghost'}
                      onClick={() => setCycle('month')}
                    >
                      Monthly
                    </Button>
                    <Button
                      type="button"
                      variant={cycle === 'year' ? 'primary' : 'ghost'}
                      onClick={() => setCycle('year')}
                    >
                      Yearly
                    </Button>
                  </div>
                  <span className="tiny muted">
                    {cycle === 'year'
                      ? `${formatMoney(plan.priceYearMinor, plan.currency)} per year`
                      : `${formatMoney(plan.priceMonthMinor, plan.currency)} per month`}
                  </span>
                  <Button
                    type="button"
                    onClick={() => void requestUpgrade(plan.code)}
                    disabled={busy !== null}
                  >
                    {busy === plan.code ? 'Requesting…' : `Request ${cycle === 'year' ? 'yearly' : 'monthly'} upgrade`}
                  </Button>
                </div>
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

      {billing && billing.requests.length > 0 ? (
        <section className="card stack" style={{ gap: '0.6rem' }}>
          <h3 style={{ margin: 0 }}>Upgrade history</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Plan</th>
                  <th scope="col">Cycle</th>
                  <th scope="col">Status</th>
                  <th scope="col">Requested</th>
                </tr>
              </thead>
              <tbody>
                {billing.requests.map((row) => (
                  <tr key={row.id}>
                    <td>{row.planCode}</td>
                    <td>{row.cycle === 'year' ? 'Yearly' : 'Monthly'}</td>
                    <td>
                      <Badge tone={row.status === 'approved' ? 'ok' : row.status === 'pending' ? 'info' : 'warn'}>
                        {row.status}
                      </Badge>
                    </td>
                    <td className="tiny muted">{new Date(row.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {!inApp ? (
        <section style={{ textAlign: 'center' }}>
          <Link to="/signup" className="btn">Start free</Link>
        </section>
      ) : null}
    </div>
  );
}
