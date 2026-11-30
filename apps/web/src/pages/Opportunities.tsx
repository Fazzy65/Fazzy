import { useEffect, useState } from 'react';
import type { OpportunityMatch, OpportunityRun } from '@moneva/shared';
import { ApiRequestError, apiRequest, fieldErrors } from '../api';
import { Alert, Badge, Button, Field, PageHeader, Select, TextInput } from '../components/ui';
import '../growth.css';

const GOALS = [
  { value: 'side_income', label: 'Extra side income' },
  { value: 'full_time', label: 'Replace a full-time income' },
  { value: 'scale', label: 'Build something that scales' },
] as const;

function scoreTone(score: number): 'ok' | 'info' | 'warn' | 'muted' {
  if (score >= 80) return 'ok';
  if (score >= 65) return 'info';
  if (score >= 50) return 'warn';
  return 'muted';
}

function MatchCard({ match, currency }: { match: OpportunityMatch; currency: string }) {
  const [open, setOpen] = useState(false);
  const money = (value: number) =>
    new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);

  return (
    <article className="card stack">
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3 style={{ margin: 0 }}>{match.title}</h3>
          <p className="muted" style={{ margin: '0.2rem 0 0' }}>
            {match.summary}
          </p>
        </div>
        <Badge tone={scoreTone(match.score)}>{match.score} / 100</Badge>
      </div>

      <div className="match-stats">
        <div>
          <span className="muted">Earnings range</span>
          <strong>
            {money(match.earningsLow)} – {money(match.earningsHigh)}
          </strong>
        </div>
        <div>
          <span className="muted">First sale</span>
          <strong>{match.timeToFirstSale}</strong>
        </div>
        <div>
          <span className="muted">Startup cost</span>
          <strong>{match.startupCost === 0 ? 'None' : money(match.startupCost)}</strong>
        </div>
      </div>

      <div className="chip-row">
        {match.skillsUsed.map((skill) => (
          <span key={skill} className="chip">
            {skill}
          </span>
        ))}
      </div>

      <p className="muted" style={{ margin: 0 }}>
        {match.effort} · {match.competition}
      </p>

      <Button type="button" variant="ghost" onClick={() => setOpen((value) => !value)}>
        {open ? 'Hide first steps' : 'Show first steps'}
      </Button>

      {open ? (
        <div className="stack" style={{ gap: '0.6rem' }}>
          <div>
            <strong>First four steps</strong>
            <ol className="plan-list">
              {match.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
          <div>
            <strong>Watch out for</strong>
            <ul className="plan-list">
              {match.risks.map((risk) => (
                <li key={risk}>{risk}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export default function Opportunities() {
  const [skills, setSkills] = useState('');
  const [hours, setHours] = useState('10');
  const [budget, setBudget] = useState('0');
  const [goal, setGoal] = useState<(typeof GOALS)[number]['value']>('side_income');
  const [currency, setCurrency] = useState('GBP');
  const [run, setRun] = useState<OpportunityRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ runs: OpportunityRun[] }>('/opportunities')
      .then((data) => {
        if (data.runs[0]) {
          setRun(data.runs[0]);
          const last = data.runs[0].input;
          setSkills(last.skills.join(', '));
          setHours(String(last.hoursPerWeek));
          setBudget(String(last.budget));
          setGoal(last.goal);
          setCurrency(last.currency);
        }
      })
      .catch(() => undefined);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const data = await apiRequest<{ run: OpportunityRun }>('/opportunities', {
        method: 'POST',
        body: {
          skills: skills
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          hoursPerWeek: Number(hours) || 10,
          budget: Number(budget) || 0,
          goal,
          currency,
        },
      });
      setRun(data.run);
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        setError(caught.message);
        setErrors(fieldErrors(caught));
      } else {
        setError('Could not score opportunities. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="Income Opportunity Finder"
        subtitle="Scored paths matched to your skills, time and budget — with the first steps and the risks."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <form className="card stack" onSubmit={submit}>
        <div className="grid grid-2">
          <Field
            label="Skills you already have"
            htmlFor="opp-skills"
            error={errors.skills}
            hint="Comma separated: design, writing, sales…"
          >
            <TextInput
              id="opp-skills"
              value={skills}
              onChange={(event) => setSkills(event.target.value)}
              placeholder="design, marketing, admin"
            />
          </Field>
          <Field label="Goal" htmlFor="opp-goal">
            <Select id="opp-goal" value={goal} onChange={(event) => setGoal(event.target.value as typeof goal)}>
              {GOALS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-3">
          <Field label="Hours per week" htmlFor="opp-hours" error={errors.hoursPerWeek}>
            <TextInput
              id="opp-hours"
              type="number"
              min={1}
              max={80}
              value={hours}
              onChange={(event) => setHours(event.target.value)}
            />
          </Field>
          <Field label="Money to invest" htmlFor="opp-budget" error={errors.budget}>
            <TextInput
              id="opp-budget"
              type="number"
              min={0}
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
            />
          </Field>
          <Field label="Currency" htmlFor="opp-currency">
            <Select id="opp-currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="GBP">GBP</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="INR">INR</option>
              <option value="NGN">NGN</option>
              <option value="ZAR">ZAR</option>
            </Select>
          </Field>
        </div>

        <Button type="submit" disabled={busy}>
          {busy ? 'Scoring…' : 'Find my opportunities'}
        </Button>
      </form>

      {run ? (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          {run.matches.map((match) => (
            <MatchCard key={match.id} match={match} currency={run.input.currency} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
