import { useEffect, useState } from 'react';
import type { Site, SiteKind, SiteTone, SiteWithHtml } from '@moneva/shared';
import { SITE_KINDS, SITE_KIND_LABELS, SITE_TONES } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Alert, Badge, Button, Field, PageHeader, Select, Spinner, TextArea, TextInput } from '../components/ui';
import '../growth.css';

type FormState = {
  name: string;
  kind: SiteKind;
  offer: string;
  audience: string;
  tone: SiteTone;
  currency: string;
  price: string;
  contactEmail: string;
};

const EMPTY: FormState = {
  name: '',
  kind: 'landing',
  offer: '',
  audience: '',
  tone: 'warm',
  currency: 'GBP',
  price: '0',
  contactEmail: '',
};

const CURRENCIES = ['GBP', 'USD', 'EUR', 'INR', 'NGN', 'ZAR'] as const;

const TONE_LABELS: Record<SiteTone, string> = {
  warm: 'Warm & human',
  professional: 'Professional',
  bold: 'Bold & direct',
  minimal: 'Minimal',
};

export default function SiteBuilder() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [site, setSite] = useState<SiteWithHtml | null>(null);
  const [history, setHistory] = useState<Site[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiRequest<{ sites: Site[] }>('/sites');
        if (cancelled) return;
        setHistory(data.sites);
        const newest = data.sites[0];
        if (newest) {
          const first = await apiRequest<{ site: SiteWithHtml }>(`/sites/${newest.id}`);
          if (!cancelled) setSite(first.site);
        }
      } catch {
        // A brand new workspace simply has nothing saved yet.
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function open(id: string) {
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ site: SiteWithHtml }>(`/sites/${id}`);
      setSite(data.site);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'We could not open that site.');
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ site: SiteWithHtml }>('/sites', {
        method: 'POST',
        body: { ...form, price: Number(form.price || 0) },
      });
      setSite(data.site);
      setHistory((prev) => [data.site, ...prev.filter((item) => item.id !== data.site.id)]);
      setNotice(`Generated ${data.site.doc.pages.length} pages for ${data.site.name}.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'We could not generate that site.');
    } finally {
      setLoading(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/sites/${id}`, { method: 'DELETE' });
      setHistory((prev) => prev.filter((item) => item.id !== id));
      setSite((current) => (current?.id === id ? null : current));
      setNotice('Site deleted.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'We could not delete that site.');
    }
  }

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="AI Website & App Builder"
        subtitle="Describe the business once and get a complete, mobile-ready site you can preview and download."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <div className="grid grid-2">
        <form className="card stack" onSubmit={submit}>
          <Field label="Site name" htmlFor="site-name" hint="The business or product this site is for.">
            <TextInput
              id="site-name"
              required
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              placeholder="Reed Studio"
            />
          </Field>

          <div className="grid grid-2">
            <Field label="Site type" htmlFor="site-kind">
              <Select
                id="site-kind"
                value={form.kind}
                onChange={(event) => set('kind', event.target.value as SiteKind)}
              >
                {SITE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {SITE_KIND_LABELS[kind]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Visual tone" htmlFor="site-tone">
              <Select
                id="site-tone"
                value={form.tone}
                onChange={(event) => set('tone', event.target.value as SiteTone)}
              >
                {SITE_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {TONE_LABELS[tone]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="What do you sell?" htmlFor="site-offer" hint="One clear outcome, not a list of services.">
            <TextArea
              id="site-offer"
              required
              rows={3}
              value={form.offer}
              onChange={(event) => set('offer', event.target.value)}
              placeholder="Brand identity packs for independent coffee shops"
            />
          </Field>

          <Field label="Who is it for?" htmlFor="site-audience">
            <TextInput
              id="site-audience"
              required
              value={form.audience}
              onChange={(event) => set('audience', event.target.value)}
              placeholder="independent coffee shops"
            />
          </Field>

          <div className="grid grid-2">
            <Field label="Starting price" htmlFor="site-price" hint="Leave 0 to hide pricing.">
              <TextInput
                id="site-price"
                type="number"
                min={0}
                step={1}
                value={form.price}
                onChange={(event) => set('price', event.target.value)}
              />
            </Field>
            <Field label="Currency" htmlFor="site-currency">
              <Select
                id="site-currency"
                value={form.currency}
                onChange={(event) => set('currency', event.target.value)}
              >
                {CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Contact email" htmlFor="site-contact" hint="Optional. Shown on the contact section.">
            <TextInput
              id="site-contact"
              type="email"
              value={form.contactEmail}
              onChange={(event) => set('contactEmail', event.target.value)}
              placeholder="hello@yourbusiness.com"
            />
          </Field>

          <Button type="submit" block disabled={loading}>
            {loading ? 'Generating…' : 'Generate site'}
          </Button>
          <p className="tiny muted" style={{ margin: 0 }}>
            Each generated site uses one AI generation from your monthly allowance.
          </p>
        </form>

        <section className="card stack">
          {site ? (
            <>
              <div className="spread" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0 }}>{site.name}</h3>
                  <div className="tiny muted">
                    {site.doc.pages.length} pages · {SITE_KIND_LABELS[site.kind]} · {TONE_LABELS[site.tone]}
                  </div>
                </div>
                <a
                  className="btn btn-ghost btn-sm"
                  href={`/api/v1/sites/${site.id}/export`}
                  download={`${site.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.html`}
                >
                  Download HTML
                </a>
              </div>

              <div className="site-pages">
                {site.doc.pages.map((page) => (
                  <Badge key={page.slug} tone="muted">
                    /{page.slug}
                  </Badge>
                ))}
              </div>

              <iframe
                className="site-preview"
                title={`Preview of ${site.name}`}
                srcDoc={site.html}
                // Scripts, forms and navigation stay blocked; keeping the origin avoids
                // opaque-context failures in browsers that probe navigator.serviceWorker.
                sandbox="allow-same-origin"
              />
              <p className="tiny muted" style={{ margin: 0 }}>
                The preview is sandboxed — scripts and external requests are blocked, so the downloaded file stays
                fully yours and nothing runs inside your workspace.
              </p>
            </>
          ) : loadingHistory ? (
            <Spinner />
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Generate your first site to see a live preview here. The download is a single HTML file you can host
              anywhere for free.
            </p>
          )}
        </section>
      </div>

      <section className="card stack">
        <h3 style={{ margin: 0 }}>Your sites</h3>
        {history.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>
            No sites yet.
          </p>
        ) : (
          <div className="stack" style={{ gap: '0.4rem' }}>
            {history.map((item) => (
              <div key={item.id} className="spread" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
                <button type="button" className="link-button" onClick={() => open(item.id)}>
                  {item.name}
                </button>
                <div className="row" style={{ gap: '0.4rem' }}>
                  <span className="tiny muted">{SITE_KIND_LABELS[item.kind]}</span>
                  <Button variant="danger" size="sm" onClick={() => remove(item.id)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
