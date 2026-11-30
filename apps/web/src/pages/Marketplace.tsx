import { useEffect, useState } from 'react';
import type { LedgerSummary, Listing } from '@moneva/shared';
import { PRODUCT_KIND_LABELS } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Alert, Badge, Button, PageHeader, Spinner } from '../components/ui';
import '../growth.css';

function formatMinor(minor: number, currency: string): string {
  const sign = minor < 0 ? '-' : '';
  return `${sign}${currency} ${(Math.abs(minor) / 100).toFixed(2)}`;
}

export default function Marketplace() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [ledger, setLedger] = useState<LedgerSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const [market, money] = await Promise.all([
        apiRequest<{ listings: Listing[] }>('/marketplace'),
        apiRequest<{ ledger: LedgerSummary }>('/ledger'),
      ]);
      setListings(market.listings);
      setLedger(money.ledger);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the marketplace.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function buy(listing: Listing) {
    setBusyId(listing.id);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ order: { amountMinor: number; commissionMinor: number } }>(
        `/marketplace/${listing.id}/purchase`,
        { method: 'POST', body: {} },
      );
      setNotice(
        `Bought ${listing.title} for ${formatMinor(result.order.amountMinor, listing.currency)}. ` +
          `${formatMinor(result.order.commissionMinor, listing.currency)} of that is marketplace commission.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not complete that purchase.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack" style={{ gap: '1.25rem' }}>
      <PageHeader
        title="Marketplace"
        subtitle="Buy products other MONEVA businesses have published, and watch the money side of your own listings."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      {ledger ? (
        <section className="card stack" style={{ gap: '0.75rem' }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Money</h3>
            <Badge tone={ledger.netMinor >= 0 ? 'ok' : 'warn'}>
              Net {formatMinor(ledger.netMinor, ledger.currency)}
            </Badge>
          </div>
          <div className="price-row">
            <div>
              <p className="tiny muted" style={{ margin: 0 }}>Earned</p>
              <strong>{formatMinor(ledger.earnedMinor, ledger.currency)}</strong>
            </div>
            <div>
              <p className="tiny muted" style={{ margin: 0 }}>Spent</p>
              <strong>{formatMinor(ledger.spentMinor, ledger.currency)}</strong>
            </div>
            <div>
              <p className="tiny muted" style={{ margin: 0 }}>Net</p>
              <strong>{formatMinor(ledger.netMinor, ledger.currency)}</strong>
            </div>
          </div>

          {ledger.entries.length > 0 ? (
            <ul className="stack" style={{ gap: '0.4rem', margin: 0, padding: 0, listStyle: 'none' }}>
              {ledger.entries.map((entry) => (
                <li key={entry.id} className="row" style={{ justifyContent: 'space-between', gap: '0.75rem' }}>
                  <span className="small">
                    {entry.description} <span className="tiny muted">· {entry.kind}</span>
                  </span>
                  <span className="small mono">{formatMinor(entry.amountMinor, entry.currency)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              No sales or purchases yet. Publish a product and your first sale will show up here.
            </p>
          )}
        </section>
      ) : null}

      {loading ? (
        <Spinner label="Loading marketplace" />
      ) : listings.length === 0 ? (
        <section className="card">
          <p className="small muted" style={{ margin: 0 }}>
            No listings from other businesses yet. Publish your own product from the Digital Product Creator and it will
            appear here for other workspaces.
          </p>
        </section>
      ) : (
        <section className="grid grid-2" aria-label="Marketplace listings">
          {listings.map((listing) => (
            <article key={listing.id} className="card stack" style={{ gap: '0.6rem' }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0 }}>{listing.title}</h3>
                  <p className="tiny muted" style={{ margin: '0.2rem 0 0' }}>
                    {PRODUCT_KIND_LABELS[listing.kind]} · by {listing.sellerName}
                  </p>
                </div>
                <strong className="small">{formatMinor(listing.priceMinor, listing.currency)}</strong>
              </div>
              <p className="small" style={{ margin: 0 }}>{listing.summary}</p>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <span className="tiny muted">
                  Platform commission {Math.round(listing.commissionBps / 100)}%
                </span>
                <Button
                  variant="primary"
                  disabled={busyId !== null}
                  onClick={() => void buy(listing)}
                  aria-label={`Buy ${listing.title}`}
                >
                  {busyId === listing.id ? 'Buying…' : 'Buy'}
                </Button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
