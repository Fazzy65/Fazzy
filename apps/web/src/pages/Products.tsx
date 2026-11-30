import { useEffect, useState } from 'react';
import type { ProductWithListing } from '@moneva/shared';
import { PRODUCT_KINDS, PRODUCT_KIND_LABELS, PRODUCT_TONES, PRODUCT_TONE_LABELS } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Alert, Badge, Button, Field, PageHeader, Select, Spinner, TextArea, TextInput } from '../components/ui';
import '../growth.css';

const CURRENCIES = ['GBP', 'USD', 'EUR'] as const;

function formatMinor(minor: number, currency: string): string {
  return `${currency} ${(minor / 100).toFixed(2)}`;
}

function ProductDetail({
  product,
  busy,
  onPublish,
  onDelete,
}: {
  product: ProductWithListing;
  busy: boolean;
  onPublish: (productId: string, priceMinor: number) => Promise<void>;
  onDelete: (productId: string) => Promise<void>;
}) {
  const [priceInput, setPriceInput] = useState(String(product.price || product.doc.pricing.suggested));

  useEffect(() => {
    setPriceInput(String(product.price || product.doc.pricing.suggested));
  }, [product.id, product.price, product.doc.pricing.suggested]);

  const parsed = Number(priceInput);
  const priceMinor = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : 0;

  return (
    <section className="card stack" style={{ gap: '1rem' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
        <div>
          <h3 style={{ margin: 0 }}>{product.title}</h3>
          <p className="small muted" style={{ margin: '0.25rem 0 0' }}>
            {PRODUCT_KIND_LABELS[product.kind]} · for {product.audience}
          </p>
        </div>
        <Badge tone={product.listing ? 'ok' : 'muted'}>
          {product.listing ? `Listed at ${formatMinor(product.listing.priceMinor, product.listing.currency)}` : 'Not listed'}
        </Badge>
      </div>

      <p style={{ margin: 0 }}>{product.doc.promise}</p>

      <div className="stack" style={{ gap: '0.75rem' }}>
        {product.doc.sections.map((section) => (
          <div key={section.heading} className="plan-block">
            <strong className="small">{section.heading}</strong>
            <p className="small" style={{ margin: '0.35rem 0 0' }}>{section.body}</p>
            <ul className="small" style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
              {section.bullets.map((bullet) => (
                <li key={bullet}>{bullet}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="plan-window">
        <strong className="small">Launch steps</strong>
        <ol className="small" style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
          {product.doc.launchSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>

      <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="small" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <span className="muted">Listing price ({product.currency})</span>
          <input
            className="input"
            type="number"
            min={0}
            step="1"
            value={priceInput}
            onChange={(event) => setPriceInput(event.target.value)}
            style={{ maxWidth: 130 }}
            aria-label="Listing price"
          />
        </label>
        <Button variant="primary" disabled={busy} onClick={() => void onPublish(product.id, priceMinor)}>
          {product.listing ? 'Update listing' : 'Publish to marketplace'}
        </Button>
        <a className="link-button" href={`/api/v1/products/${product.id}/export`}>
          Download markdown
        </a>
        <button className="link-button" type="button" disabled={busy} onClick={() => void onDelete(product.id)}>
          Delete
        </button>
      </div>

      <p className="tiny muted" style={{ margin: 0 }}>
        {product.doc.pricing.note}
      </p>
    </section>
  );
}

export default function Products() {
  const [products, setProducts] = useState<ProductWithListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [kind, setKind] = useState<string>('ebook');
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [tone, setTone] = useState<string>('practical');
  const [currency, setCurrency] = useState<string>('GBP');
  const [price, setPrice] = useState('19');

  async function load() {
    try {
      const result = await apiRequest<{ products: ProductWithListing[] }>('/products');
      setProducts(result.products);
      setSelectedId((current) => current ?? result.products[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your products.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ product: ProductWithListing }>('/products', {
        method: 'POST',
        body: {
          kind,
          title,
          topic,
          audience,
          tone,
          currency,
          price: Number(price) || 0,
        },
      });
      setProducts((current) => [result.product, ...current]);
      setSelectedId(result.product.id);
      setTitle('');
      setTopic('');
      setAudience('');
      setNotice(`Built "${result.product.title}" with ${result.product.doc.sections.length} sections.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not create that product.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish(productId: string, priceMinor: number) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ listing: { priceMinor: number; currency: string } }>(
        `/products/${productId}/publish`,
        { method: 'POST', body: { priceMinor } },
      );
      setProducts((current) =>
        current.map((item) =>
          item.id === productId && item.listing
            ? { ...item, listing: { ...item.listing, priceMinor: result.listing.priceMinor } }
            : item,
        ),
      );
      setNotice(`Listed at ${formatMinor(result.listing.priceMinor, result.listing.currency)} on the marketplace.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not publish that product.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(productId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest<void>(`/products/${productId}`, { method: 'DELETE' });
      setProducts((current) => current.filter((item) => item.id !== productId));
      setSelectedId(null);
      setNotice('Product deleted, along with its marketplace listing.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete that product.');
    } finally {
      setBusy(false);
    }
  }

  const selected = products.find((item) => item.id === selectedId) ?? products[0] ?? null;

  return (
    <div className="stack" style={{ gap: '1.25rem' }}>
      <PageHeader
        title="Digital Product Creator"
        subtitle="Turn what you know into a sellable product: outline, deliverables, launch plan and a marketplace listing."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form className="card stack" onSubmit={handleSubmit} style={{ gap: '0.85rem' }}>
          <h3 style={{ margin: 0 }}>New product</h3>

          <Field label="Product type" htmlFor="product-kind">
            <Select id="product-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
              {PRODUCT_KINDS.map((value) => (
                <option key={value} value={value}>
                  {PRODUCT_KIND_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Working title" htmlFor="product-title" hint="You can rename it after generating.">
            <TextInput
              id="product-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Freelance Starter Kit"
              required
              minLength={3}
              maxLength={120}
            />
          </Field>

          <Field label="What does it help people do?" htmlFor="product-topic">
            <TextArea
              id="product-topic"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="start a freelance design business"
              rows={3}
              required
              minLength={5}
              maxLength={300}
            />
          </Field>

          <Field label="Who is it for?" htmlFor="product-audience">
            <TextInput
              id="product-audience"
              value={audience}
              onChange={(event) => setAudience(event.target.value)}
              placeholder="new designers leaving their first job"
              required
              minLength={3}
              maxLength={160}
            />
          </Field>

          <div className="grid grid-2" style={{ gap: '0.75rem' }}>
            <Field label="Tone" htmlFor="product-tone">
              <Select id="product-tone" value={tone} onChange={(event) => setTone(event.target.value)}>
                {PRODUCT_TONES.map((value) => (
                  <option key={value} value={value}>
                    {PRODUCT_TONE_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Price" htmlFor="product-price">
              <div className="row" style={{ gap: '0.4rem' }}>
                <Select
                  aria-label="Currency"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value)}
                  style={{ maxWidth: 92 }}
                >
                  {CURRENCIES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
                <TextInput
                  id="product-price"
                  type="number"
                  min={0}
                  step="1"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                />
              </div>
            </Field>
          </div>

          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Building…' : 'Generate product'}
          </Button>
        </form>

        <div className="stack" style={{ gap: '1rem' }}>
          {loading ? (
            <Spinner label="Loading products" />
          ) : selected ? (
            <ProductDetail
              product={selected}
              busy={busy}
              onPublish={handlePublish}
              onDelete={handleDelete}
            />
          ) : (
            <section className="card">
              <p className="small muted" style={{ margin: 0 }}>
                No products yet. Describe one on the left and MONEVA will draft the outline, the deliverables and the
                launch plan.
              </p>
            </section>
          )}

          {products.length > 1 ? (
            <section className="card stack" style={{ gap: '0.5rem' }}>
              <strong className="small">Your products</strong>
              <div className="chip-row">
                {products.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="chip"
                    aria-pressed={item.id === selected?.id}
                    onClick={() => setSelectedId(item.id)}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
