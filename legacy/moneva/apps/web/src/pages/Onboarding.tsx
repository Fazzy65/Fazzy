import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ExperienceLevel, OnboardingInput, SessionPayload } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { useSession } from '../session';
import { Alert, Button, Field, Progress, Select, TextInput } from '../components/ui';

const GOAL_OPTIONS = [
  'Earn extra income',
  'Start a business',
  'Freelance my skills',
  'Sell digital products',
  'Grow an existing business',
  'Automate my admin',
];

const SKILL_OPTIONS = [
  'Writing',
  'Design',
  'Marketing',
  'Sales',
  'Coding',
  'Admin & operations',
  'Teaching',
  'Video & photo',
  'Customer service',
  'Finance',
];

const LEVELS: { value: ExperienceLevel; label: string }[] = [
  { value: 'beginner', label: 'Beginner — I am just starting' },
  { value: 'intermediate', label: 'Intermediate — I have tried a few things' },
  { value: 'advanced', label: 'Advanced — I run this already' },
  { value: 'expert', label: 'Expert — I do this professionally' },
];

export default function Onboarding() {
  const { session, setSession } = useSession();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [goals, setGoals] = useState<string[]>(session?.profile.goals ?? []);
  const [skills, setSkills] = useState<string[]>(session?.profile.skills ?? []);
  const [headline, setHeadline] = useState(session?.profile.headline ?? '');
  const [level, setLevel] = useState<ExperienceLevel>(session?.profile.experienceLevel ?? 'beginner');
  const [workspaceName, setWorkspaceName] = useState(session?.orgs.find((org) => org.id === session.activeOrgId)?.name ?? '');
  const [currency, setCurrency] = useState<'GBP' | 'USD' | 'EUR'>('GBP');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const steps = useMemo(
    () => [
      { title: 'What are you aiming for?', hint: 'Pick everything that applies. This shapes your recommendations.' },
      { title: 'What can you do today?', hint: 'Skills you already have — no qualifications needed.' },
      { title: 'Finish your setup', hint: 'A one-line summary and your workspace preferences.' },
    ],
    [],
  );

  const toggle = (value: string, list: string[], setList: (next: string[]) => void) => {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: OnboardingInput = {
        goals,
        skills,
        experienceLevel: level,
        headline: headline.trim() || undefined,
        workspaceName: workspaceName.trim() || undefined,
        currency,
      };
      const result = await apiRequest<{ session: SessionPayload }>('/me/onboarding', { method: 'POST', body });
      setSession(result.session);
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save your answers. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const current = steps[step] ?? steps[0]!;

  return (
    <div className="app-shell">
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>MONEVA<span className="muted"> AI</span></span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => void submit()} disabled={busy}>
          Skip for now
        </Button>
      </header>

      <main className="content" style={{ maxWidth: 640 }}>
        <div className="card">
          <div className="spread" style={{ marginBottom: '0.6rem' }}>
            <span className="eyebrow">Step {step + 1} of 3</span>
            <span className="tiny muted">{session?.user.email}</span>
          </div>
          <Progress value={step + 1} max={3} label="Onboarding progress" />

          <h2 style={{ marginTop: '1rem' }}>{current.title}</h2>
          <p className="small">{current.hint}</p>

          {error ? <Alert tone="error">{error}</Alert> : null}

          {step === 0 ? (
            <div className="row" style={{ gap: '0.45rem' }}>
              {GOAL_OPTIONS.map((goal) => (
                <button
                  key={goal}
                  type="button"
                  className="chip"
                  aria-pressed={goals.includes(goal)}
                  onClick={() => toggle(goal, goals, setGoals)}
                >
                  {goal}
                </button>
              ))}
            </div>
          ) : null}

          {step === 1 ? (
            <div className="row" style={{ gap: '0.45rem' }}>
              {SKILL_OPTIONS.map((skill) => (
                <button
                  key={skill}
                  type="button"
                  className="chip"
                  aria-pressed={skills.includes(skill)}
                  onClick={() => toggle(skill, skills, setSkills)}
                >
                  {skill}
                </button>
              ))}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="stack">
              <Field label="One-line summary" htmlFor="onboarding-headline" hint="Example: Baker turning recipes into a subscription box.">
                <TextInput
                  id="onboarding-headline"
                  value={headline}
                  maxLength={120}
                  onChange={(event) => setHeadline(event.target.value)}
                  placeholder="What you do, in one line"
                />
              </Field>
              <Field label="Experience level" htmlFor="onboarding-level">
                <Select id="onboarding-level" value={level} onChange={(event) => setLevel(event.target.value as ExperienceLevel)}>
                  {LEVELS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-2">
                <Field label="Workspace name" htmlFor="onboarding-workspace">
                  <TextInput
                    id="onboarding-workspace"
                    value={workspaceName}
                    maxLength={80}
                    onChange={(event) => setWorkspaceName(event.target.value)}
                  />
                </Field>
                <Field label="Reporting currency" htmlFor="onboarding-currency">
                  <Select id="onboarding-currency" value={currency} onChange={(event) => setCurrency(event.target.value as 'GBP' | 'USD' | 'EUR')}>
                    <option value="GBP">GBP — Pound sterling</option>
                    <option value="USD">USD — US dollar</option>
                    <option value="EUR">EUR — Euro</option>
                  </Select>
                </Field>
              </div>
            </div>
          ) : null}

          <div className="row" style={{ marginTop: '1.2rem', justifyContent: 'space-between' }}>
            <Button variant="ghost" onClick={() => setStep((value) => Math.max(0, value - 1))} disabled={step === 0 || busy}>
              Back
            </Button>
            {step < 2 ? (
              <Button onClick={() => setStep((value) => value + 1)}>Continue</Button>
            ) : (
              <Button onClick={() => void submit()} disabled={busy}>
                {busy ? 'Saving…' : 'Finish setup'}
              </Button>
            )}
          </div>
        </div>

        <p className="footer-note">
          Your answers are stored in your own workspace and can be edited or deleted from Settings at any time.
        </p>
      </main>
    </div>
  );
}
