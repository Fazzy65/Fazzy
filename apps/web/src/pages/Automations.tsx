import { useEffect, useState, type FormEvent } from 'react';
import type { Automation, AutomationChannel, AutomationTrigger } from '@moneva/shared';
import {
  AUTOMATION_CHANNELS,
  AUTOMATION_CHANNEL_LABELS,
  AUTOMATION_TRIGGERS,
  AUTOMATION_TRIGGER_LABELS,
} from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Alert, Badge, Button, PageHeader, Select, Spinner, TextArea } from '../components/ui';
import '../growth.css';

export default function Automations() {
  const [items, setItems] = useState<Automation[] | null>(null);
  const [goal, setGoal] = useState('');
  const [trigger, setTrigger] = useState<AutomationTrigger>('new_order');
  const [channel, setChannel] = useState<AutomationChannel>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const result = await apiRequest<{ automations: Automation[] }>('/automations');
      setItems(result.automations);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your automations.');
      setItems([]);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ automation: Automation }>('/automations', {
        method: 'POST',
        body: { goal, trigger, channel },
      });
      setItems((current) => [result.automation, ...(current ?? [])]);
      setGoal('');
      setNotice(
        `Built a ${result.automation.doc.steps.length}-step automation — roughly ${result.automation.doc.weeklyMinutesSaved} minutes saved each week.`,
      );
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not build that automation.');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(item: Automation) {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest<{ automation: Automation }>(`/automations/${item.id}`, {
        method: 'PATCH',
        body: { active: !item.active },
      });
      setItems((current) => (current ?? []).map((row) => (row.id === item.id ? result.automation : row)));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change that automation.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Automation) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest<void>(`/automations/${item.id}`, { method: 'DELETE' });
      setItems((current) => (current ?? []).filter((row) => row.id !== item.id));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete that automation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: '1.25rem' }}>
      <PageHeader
        title="AI Automation Assistant"
        subtitle="Describe a job you repeat, and MONEVA turns it into a step-by-step automation you can set up with free tools."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form className="card stack" onSubmit={handleSubmit} style={{ gap: '0.85rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>What should be automated?</h2>

          <label className="stack" style={{ gap: '0.3rem' }}>
            <span className="small muted">The job you repeat</span>
            <TextArea
              id="automation-goal"
              rows={3}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              placeholder="Send a welcome email and a first task when a new lead fills in the contact form"
              required
            />
          </label>

          <div className="grid grid-2" style={{ gap: '0.75rem' }}>
            <label className="stack" style={{ gap: '0.3rem' }}>
              <span className="small muted">Starts when</span>
              <Select
                id="automation-trigger"
                value={trigger}
                onChange={(event) => setTrigger(event.target.value as AutomationTrigger)}
              >
                {AUTOMATION_TRIGGERS.map((value) => (
                  <option key={value} value={value}>
                    {AUTOMATION_TRIGGER_LABELS[value]}
                  </option>
                ))}
              </Select>
            </label>

            <label className="stack" style={{ gap: '0.3rem' }}>
              <span className="small muted">Delivered through</span>
              <Select
                id="automation-channel"
                value={channel}
                onChange={(event) => setChannel(event.target.value as AutomationChannel)}
              >
                {AUTOMATION_CHANNELS.map((value) => (
                  <option key={value} value={value}>
                    {AUTOMATION_CHANNEL_LABELS[value]}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          <Button type="submit" variant="primary" disabled={busy || goal.trim().length < 8}>
            {busy ? 'Building…' : 'Generate automation'}
          </Button>
          <p className="small muted" style={{ margin: 0 }}>
            Generates the logic, the message copy and the safety checks. Connecting a real inbox or channel is a
            manual step you control — nothing is sent automatically by MONEVA.
          </p>
        </form>

        <section className="card stack" style={{ gap: '0.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Your automations</h2>
          {items === null ? (
            <Spinner label="Loading automations" />
          ) : items.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No automations yet. Describe one repetitive job on the left to get the first plan.
            </p>
          ) : (
            items.map((item) => (
              <article key={item.id} className="card stack" style={{ gap: '0.6rem' }}>
                <div className="row" style={{ justifyContent: 'space-between', gap: '0.5rem', alignItems: 'flex-start' }}>
                  <h3 style={{ margin: 0, fontSize: '0.98rem' }}>{item.goal}</h3>
                  <Badge tone={item.active ? 'ok' : 'muted'}>{item.active ? 'Active' : 'Paused'}</Badge>
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {item.doc.triggerLabel} → {item.doc.channelLabel} · saves about {item.doc.weeklyMinutesSaved}{' '}
                  min/week
                </p>
                <ol className="small" style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.3rem' }}>
                  {item.doc.steps.map((step) => (
                    <li key={step.title}>
                      <strong>{step.title}</strong> — {step.detail}
                    </li>
                  ))}
                </ol>
                <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Button type="button" onClick={() => void toggle(item)} disabled={busy}>
                    {item.active ? 'Pause' : 'Resume'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => void remove(item)} disabled={busy}>
                    Delete
                  </Button>
                </div>
              </article>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
