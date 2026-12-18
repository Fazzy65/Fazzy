import { useEffect, useState } from 'react';
import type { BusinessPlan, BusinessPlanDoc, ExperienceLevel } from '@moneva/shared';
import { EXPERIENCE_LEVELS } from '@moneva/shared';
import { ApiRequestError, apiRequest, fieldErrors } from '../api';
import { Alert, Badge, Button, Field, PageHeader, Select, Spinner, TextArea, TextInput } from '../components/ui';
import '../growth.css';

type Form = {
  name: string;
  offer: string;
  audience: string;
  hoursPerWeek: string;
  budget: string;
  currency: string;
  experience: ExperienceLevel;
};

const EMPTY: Form = {
  name: '',
  offer: '',
  audience: '',
  hoursPerWeek: '10',
  budget: '0',
  currency: 'GBP',
  experience: 'beginner',
};

function DocBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="plan-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export default function Builder() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [plan, setPlan] = useState<BusinessPlan | null>(null);
  const [history, setHistory] = useState<BusinessPlan[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ plans: BusinessPlan[] }>('/builder/plans')
      .then((data) => {
        setHistory(data.plans);
        if (data.plans[0]) setPlan(data.plans[0]);
      })
      .catch(() => setHistory([]));
  }, []);

  function update<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const data = await apiRequest<{ plan: BusinessPlan }>('/builder/plans', {
        method: 'POST',
        body: {
          name: form.name,
          offer: form.offer,
          audience: form.audience,
          hoursPerWeek: Number(form.hoursPerWeek) || 10,
          budget: Number(form.budget) || 0,
          currency: form.currency.toUpperCase(),
          experience: form.experience,
        },
      });
      setPlan(data.plan);
      setHistory((current) => [data.plan, ...current].slice(0, 20));
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        setError(caught.message);
        setErrors(fieldErrors(caught));
      } else {
        setError('Could not build the plan. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  const doc: BusinessPlanDoc | null = plan?.doc ?? null;

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="AI Business Builder"
        subtitle="Turn one skill into a positioned offer, a price ladder and a 90-day plan."
        actions={<Badge tone="info">1 generation</Badge>}
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form className="card stack" onSubmit={submit}>
          <h2>Describe the business</h2>

          <Field label="Business name" htmlFor="builder-name" error={errors.name}>
            <TextInput
              id="builder-name"
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="Reed Studio"
              invalid={Boolean(errors.name)}
            />
          </Field>

          <Field
            label="What will you sell?"
            htmlFor="builder-offer"
            error={errors.offer}
            hint="One specific outcome, not a list of skills."
          >
            <TextArea
              id="builder-offer"
              rows={3}
              value={form.offer}
              onChange={(event) => update('offer', event.target.value)}
              placeholder="A brand identity pack with logo, colours and a one-page style guide"
              invalid={Boolean(errors.offer)}
            />
          </Field>

          <Field label="Who do you help?" htmlFor="builder-audience" error={errors.audience}>
            <TextInput
              id="builder-audience"
              value={form.audience}
              onChange={(event) => update('audience', event.target.value)}
              placeholder="new independent coffee shops"
              invalid={Boolean(errors.audience)}
            />
          </Field>

          <div className="grid grid-2">
            <Field label="Hours per week" htmlFor="builder-hours" error={errors.hoursPerWeek}>
              <TextInput
                id="builder-hours"
                type="number"
                min={1}
                max={80}
                value={form.hoursPerWeek}
                onChange={(event) => update('hoursPerWeek', event.target.value)}
              />
            </Field>
            <Field label="Starting budget" htmlFor="builder-budget" error={errors.budget}>
              <TextInput
                id="builder-budget"
                type="number"
                min={0}
                value={form.budget}
                onChange={(event) => update('budget', event.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-2">
            <Field label="Currency" htmlFor="builder-currency">
              <Select
                id="builder-currency"
                value={form.currency}
                onChange={(event) => update('currency', event.target.value)}
              >
                <option value="GBP">GBP</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="INR">INR</option>
                <option value="NGN">NGN</option>
                <option value="ZAR">ZAR</option>
              </Select>
            </Field>
            <Field label="Experience" htmlFor="builder-experience">
              <Select
                id="builder-experience"
                value={form.experience}
                onChange={(event) => update('experience', event.target.value as ExperienceLevel)}
              >
                {EXPERIENCE_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Button type="submit" disabled={busy}>
            {busy ? 'Building…' : 'Build my business plan'}
          </Button>
        </form>

        <div className="stack">
          {!doc ? (
            <div className="card">
              <p className="muted">
                Your plan appears here. Everything is editable text — no paid AI call is made.
              </p>
            </div>
          ) : (
            <article className="card stack">
              <div className="spread">
                <h2 style={{ margin: 0 }}>{plan?.name}</h2>
                <Badge tone="ok">Positioned</Badge>
              </div>

              <DocBlock title="Positioning">
                <p>{doc.positioning}</p>
              </DocBlock>

              <DocBlock title="Offer ladder">
                <ul className="plan-list">
                  {doc.offerLadder.map((tier) => (
                    <li key={tier.name}>
                      <strong>
                        {tier.name} — {tier.price}
                      </strong>
                      <span className="muted">{tier.promise}</span>
                    </li>
                  ))}
                </ul>
              </DocBlock>

              <DocBlock title="Pricing">
                <div className="price-row">
                  <div>
                    <span className="muted">Entry</span>
                    <strong>{doc.pricing.entry}</strong>
                  </div>
                  <div>
                    <span className="muted">Anchor</span>
                    <strong>{doc.pricing.anchor}</strong>
                  </div>
                  <div>
                    <span className="muted">Premium</span>
                    <strong>{doc.pricing.premium}</strong>
                  </div>
                </div>
                <p className="muted">{doc.pricing.rationale}</p>
              </DocBlock>

              <DocBlock title="Validate before you build">
                <ol className="plan-list">
                  {doc.validationSteps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </DocBlock>

              <DocBlock title="90-day plan">
                <div className="stack">
                  {doc.ninetyDayPlan.map((window) => (
                    <div key={window.window} className="plan-window">
                      <div className="spread">
                        <strong>{window.window}</strong>
                        <span className="muted">{window.focus}</span>
                      </div>
                      <ul className="plan-list">
                        {window.actions.map((action) => (
                          <li key={action}>{action}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </DocBlock>

              <DocBlock title="Risks and how to hold them">
                <ul className="plan-list">
                  {doc.risks.map((risk) => (
                    <li key={risk.risk}>
                      <strong>{risk.risk}</strong>
                      <span className="muted">{risk.mitigation}</span>
                    </li>
                  ))}
                </ul>
              </DocBlock>

              <DocBlock title="Metrics to watch">
                <div className="price-row">
                  {doc.metrics.map((metric) => (
                    <div key={metric.name}>
                      <span className="muted">{metric.name}</span>
                      <strong>{metric.target}</strong>
                    </div>
                  ))}
                </div>
              </DocBlock>
            </article>
          )}

          {history.length > 1 ? (
            <div className="card">
              <h3>Earlier plans</h3>
              <ul className="plan-list">
                {history.slice(1).map((item) => (
                  <li key={item.id}>
                    <button type="button" className="link-button" onClick={() => setPlan(item)}>
                      {item.name}
                    </button>
                    <span className="muted">{new Date(item.createdAt).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {busy ? <Spinner label="Building your plan" /> : null}
    </div>
  );
}
