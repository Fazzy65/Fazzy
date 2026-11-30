import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiRequestError, fieldErrors } from '../api';
import { useSession } from '../session';
import { Alert, Button, Field, TextInput } from '../components/ui';

function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="MONEVA AI home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>MONEVA<span className="muted"> AI</span></span>
        </Link>
        <Link to="/" className="small muted">Back to home</Link>
      </header>
      <main className="center-screen">
        <div className="card auth-card">
          <span className="eyebrow">MONEVA AI</span>
          <h1 style={{ fontSize: '1.55rem' }}>{title}</h1>
          <p className="small">{subtitle}</p>
          {children}
          <hr className="divider" />
          <div className="small muted">{footer}</div>
        </div>
      </main>
    </div>
  );
}

export function SignIn() {
  const { session, signIn, loading, authMode } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/app';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (!loading && session) return <Navigate to={next} replace />;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const payload = await signIn(email, password);
      navigate(payload.profile.onboardingCompletedAt ? next : '/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not sign in. Please try again.');
      setFields(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your workspace, opportunities and products."
      footer={
        <>
          New to MONEVA? <Link to="/signup">Create a free account</Link>
        </>
      }
    >
      {authMode === 'supabase' ? (
        <Alert tone="info">
          This deployment is configured for Supabase authentication. Email sign-in is handled by Supabase in the next phase.
        </Alert>
      ) : null}
      <form className="stack" onSubmit={(event) => void onSubmit(event)} noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Email" htmlFor="signin-email" error={fields.email}>
          <TextInput
            id="signin-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            invalid={Boolean(fields.email)}
          />
        </Field>
        <Field label="Password" htmlFor="signin-password" error={fields.password}>
          <TextInput
            id="signin-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Your password"
            invalid={Boolean(fields.password)}
          />
        </Field>
        <Button type="submit" block disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  );
}

export function SignUp() {
  const { session, signUp, loading } = useSession();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (!loading && session) return <Navigate to="/app" replace />;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await signUp({ name, email, password, workspaceName: workspaceName.trim() || undefined });
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not create your account. Please try again.');
      setFields(fieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Create your free account"
      subtitle="No card required. One workspace, all modules, free forever tier."
      footer={
        <>
          Already have an account? <Link to="/signin">Sign in</Link>
        </>
      }
    >
      <form className="stack" onSubmit={(event) => void onSubmit(event)} noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Your name" htmlFor="signup-name" error={fields.name}>
          <TextInput
            id="signup-name"
            autoComplete="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Alex Morgan"
            invalid={Boolean(fields.name)}
          />
        </Field>
        <Field label="Email" htmlFor="signup-email" error={fields.email}>
          <TextInput
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            invalid={Boolean(fields.email)}
          />
        </Field>
        <Field
          label="Password"
          htmlFor="signup-password"
          error={fields.password}
          hint="At least 10 characters. Stored as a salted scrypt hash."
        >
          <TextInput
            id="signup-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Choose a strong password"
            invalid={Boolean(fields.password)}
          />
        </Field>
        <Field label="Workspace name (optional)" htmlFor="signup-workspace" error={fields.workspaceName} hint="You can rename this later in Settings.">
          <TextInput
            id="signup-workspace"
            value={workspaceName}
            onChange={(event) => setWorkspaceName(event.target.value)}
            placeholder="Morgan Studio"
            invalid={Boolean(fields.workspaceName)}
          />
        </Field>
        <Button type="submit" block disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
        <p className="tiny muted" style={{ margin: 0 }}>
          By creating an account you agree to use MONEVA AI lawfully and to keep your login details secure. You can
          export or delete your data at any time from Settings.
        </p>
      </form>
    </AuthLayout>
  );
}
