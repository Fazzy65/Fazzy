import { useState, type FormEvent } from 'react';
import { ApiFailure, login } from '../api';
import Icon from '../components/Icon';
import type { SessionInfo } from '../types';

export default function Login({ session, onSuccess }: { session: SessionInfo; onSuccess: () => void }) {
  const [email, setEmail] = useState(session.ownerEmail);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!password) {
      setError('Enter your owner password to continue.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await login(password, email.trim());
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-glow login-glow-a" aria-hidden="true" />
      <div className="login-glow login-glow-b" aria-hidden="true" />
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-mark brand-mark-lg">
            <Icon name="spark" size={26} />
          </div>
          <h1>FAZZY CLIPS AI</h1>
          <p className="tagline">One video in. Multiple viral clips out.</p>
        </div>

        <div className="private-note">
          <Icon name="shield" size={16} />
          <span>Private owner access. No public registration, uploads and clips are never public.</span>
        </div>

        <form onSubmit={(e) => void submit(e)} className="login-form" noValidate>
          <label className="field">
            <span>Owner email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@example.com"
            />
          </label>
          <label className="field">
            <span>Owner password</span>
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your owner password"
            />
          </label>
          {error && (
            <div className="form-error" role="alert">
              <Icon name="alert" size={15} />
              <span>{error}</span>
            </div>
          )}
          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
            {submitting ? 'Unlocking studio…' : 'Unlock my studio'}
          </button>
        </form>

        <p className="login-foot">
          <span className={`dot ${session.aiConfigured ? 'dot-on' : 'dot-off'}`} />
          {session.aiConfigured
            ? 'AI transcription engine connected'
            : 'Local analysis mode — add an AI key for spoken-word transcription'}
        </p>
      </div>
    </div>
  );
}
