import { useEffect, useState } from 'react';
import type { AnalyticsSnapshot } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Alert, PageHeader, Progress, Spinner, formatMoney, timeAgo } from '../components/ui';
import '../growth.css';

const COUNT_LABELS: { key: keyof AnalyticsSnapshot['counts']; label: string; hint: string }[] = [
  { key: 'businessPlans', label: 'Business plans', hint: 'From the AI Business Builder' },
  { key: 'opportunityRuns', label: 'Opportunity scans', hint: 'Income ideas scored' },
  { key: 'contentPieces', label: 'Content pieces', hint: 'Generated copy and captions' },
  { key: 'sites', label: 'Websites', hint: 'Built and exported' },
  { key: 'products', label: 'Digital products', hint: 'Created in this workspace' },
  { key: 'listings', label: 'Marketplace listings', hint: 'Published for sale' },
  { key: 'orders', label: 'Orders', hint: 'Bought or sold' },
  { key: 'automations', label: 'Automations', hint: 'Workflows designed' },
];

export default function Analytics() {
  const [data, setData] = useState<AnalyticsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ analytics: AnalyticsSnapshot }>('/analytics')
      .then((result) => setData(result.analytics))
      .catch((err) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load your analytics.'),
      );
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner label="Loading analytics" />;

  const { counts, money, usage, timeline } = data;

  return (
    <div className="stack" style={{ gap: '1.25rem' }}>
      <PageHeader
        title="Business Analytics"
        subtitle="What you have built, what the money side looks like and how much of your plan is left."
      />

      <section className="card stack" style={{ gap: '0.75rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Money</h2>
        <div className="grid grid-3" style={{ gap: '0.75rem' }}>
          <div className="stack" style={{ gap: '0.2rem' }}>
            <span className="small muted">Earned</span>
            <strong style={{ fontSize: '1.3rem' }}>{formatMoney(money.earnedMinor, money.currency)}</strong>
          </div>
          <div className="stack" style={{ gap: '0.2rem' }}>
            <span className="small muted">Spent</span>
            <strong style={{ fontSize: '1.3rem' }}>{formatMoney(money.spentMinor, money.currency)}</strong>
          </div>
          <div className="stack" style={{ gap: '0.2rem' }}>
            <span className="small muted">Net</span>
            <strong style={{ fontSize: '1.3rem' }}>{formatMoney(money.netMinor, money.currency)}</strong>
          </div>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Every marketplace sale, commission and purchase is recorded in your ledger, so these figures come from real
          orders rather than estimates.
        </p>
      </section>

      <section className="card stack" style={{ gap: '0.75rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>What you have built</h2>
        <div className="grid grid-2" style={{ gap: '0.6rem' }}>
          {COUNT_LABELS.map((item) => (
            <div
              key={item.key}
              className="row"
              style={{ justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}
            >
              <span className="stack" style={{ gap: '0.1rem' }}>
                <span>{item.label}</span>
                <span className="small muted">{item.hint}</span>
              </span>
              <strong style={{ fontSize: '1.1rem' }}>{counts[item.key]}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="card stack" style={{ gap: '0.9rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Plan usage</h2>
        {usage.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No metered features on this plan yet.
          </p>
        ) : (
          usage.map((row) =>
            row.limit === null ? (
              <div key={row.featureKey} className="row" style={{ justifyContent: 'space-between', gap: '0.5rem' }}>
                <span>{row.label}</span>
                <span className="small muted">Unlimited</span>
              </div>
            ) : (
              <Progress
                key={row.featureKey}
                value={Math.min(row.used, row.limit)}
                max={Math.max(row.limit, 1)}
                label={`${row.label} — ${row.used} of ${row.limit} used`}
              />
            ),
          )
        )}
      </section>

      <section className="card stack" style={{ gap: '0.6rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Recent activity</h2>
        {timeline.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Nothing yet. Build a plan, a website or a product and it will appear here.
          </p>
        ) : (
          <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.35rem' }}>
            {timeline.map((event) => (
              <li key={`${event.action}-${event.at}`}>
                {event.label} <span className="muted">· {timeAgo(event.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
