import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DashboardPayload, Entitlement } from '@moneva/shared';
import { getPlan } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { useSession } from '../session';
import { Alert, Badge, PageHeader, Progress, Spinner, timeAgo } from '../components/ui';

const ACTION_LABELS: Record<string, string> = {
  'auth.signup': 'Account created',
  'auth.signin': 'Signed in',
  'auth.signout': 'Signed out',
  'profile.updated': 'Profile updated',
  'onboarding.completed': 'Onboarding completed',
  'org.updated': 'Workspace updated',
  'member.added': 'Team member added',
  'member.role_changed': 'Member role changed',
  'member.removed': 'Team member removed',
};

export default function Dashboard() {
  const { session, refresh } = useSession();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const orgId = session?.activeOrgId ?? null;

  useEffect(() => {
    if (!orgId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    apiRequest<DashboardPayload>('/dashboard')
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiRequestError ? err.message : 'Could not load your dashboard.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (loading) return <Spinner label="Loading your workspace" />;
  if (!session) return null;

  if (!orgId || error) {
    return (
      <div className="stack">
        <PageHeader title="Dashboard" subtitle="Your workspace overview" />
        {error ? <Alert tone="error">{error}</Alert> : <Alert tone="info">Create a workspace to unlock the dashboard.</Alert>}
        <div>
          <Link to="/app/settings" className="btn btn-sm">Open settings</Link>
        </div>
      </div>
    );
  }

  const org = data?.org ?? session.orgs.find((item) => item.id === orgId) ?? null;
  const plan = data?.plan ?? session.plan ?? getPlan('free')!;
  const usage: Array<Entitlement & { label?: string }> = data?.usage ?? session.entitlements;
  const completion = data?.profileCompletion ?? session.profile.completion;
  const team = data?.team.members ?? [];
  const activity = data?.activity ?? [];
  const nextSteps = data?.nextSteps ?? [];

  const handleRefresh = async () => {
    await refresh();
    setLoading(true);
    try {
      setData(await apiRequest<DashboardPayload>('/dashboard'));
    } catch {
      /* keep previous data */
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title={`Welcome back, ${session.user.name.split(' ')[0]}`}
        subtitle={`${org?.name ?? 'Your workspace'} · ${plan.name} plan`}
        actions={
          <>
            <Badge tone={plan.code === 'free' ? 'muted' : 'ok'}>{plan.name}</Badge>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleRefresh()}>
              Refresh
            </button>
          </>
        }
      />

      <section className="card">
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 220, flex: 1 }}>
            <h3 style={{ marginBottom: '0.2rem' }}>Profile strength</h3>
            <p className="small" style={{ margin: 0 }}>
              {completion >= 100
                ? 'Your profile is complete — recommendations are fully personalised.'
                : 'Add a few more details so MONEVA can tailor opportunities and content to you.'}
            </p>
          </div>
          <Link to="/app/settings" className="btn btn-sm btn-ghost">Edit profile</Link>
        </div>
        <div style={{ marginTop: '0.7rem' }}>
          <Progress value={completion} max={100} label="Profile completion" />
        </div>
      </section>

      <section className="grid grid-4" aria-label="Workspace activity summary">
        {[
          { label: 'AI credits used', value: `${usage.find((item) => item.featureKey === 'ai_generations')?.used ?? 0}` },
          { label: 'Websites', value: `${data?.stats.websites ?? 0}` },
          { label: 'Digital products', value: `${data?.stats.products ?? 0}` },
          { label: 'Team members', value: `${data?.team.total ?? team.length}` },
        ].map((stat) => (
          <div key={stat.label} className="card-flat">
            <div className="stat-value mono">{stat.value}</div>
            <div className="stat-label">{stat.label}</div>
          </div>
        ))}
      </section>

      <div className="grid grid-2">
        <section className="card">
          <div className="spread">
            <h3 style={{ margin: 0 }}>Plan usage</h3>
            <Link to="/app/pricing" className="small">View plans</Link>
          </div>
          <p className="tiny muted" style={{ marginTop: '0.2rem' }}>Resets each calendar month.</p>
          <div className="stack" style={{ marginTop: '0.5rem' }}>
            {usage.map((item) => (
              <Progress key={item.featureKey} value={item.used} max={item.limit} label={item.label ?? item.featureKey} />
            ))}
          </div>
        </section>

        <section className="card">
          <div className="spread">
            <h3 style={{ margin: 0 }}>Team</h3>
            <Link to="/app/settings?tab=team" className="small">Manage</Link>
          </div>
          <p className="tiny muted" style={{ marginTop: '0.2rem' }}>
            {data?.team.total ?? team.length} of {usage.find((item) => item.featureKey === 'team_seats')?.limit ?? 1} seats used
          </p>
          <ul className="list-reset stack" style={{ gap: '0.5rem', marginTop: '0.4rem' }}>
            {team.slice(0, 5).map((member) => (
              <li key={member.userId} className="spread">
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{member.name}</div>
                  <div className="tiny muted">{member.email}</div>
                </div>
                <Badge tone={member.role === 'owner' ? 'info' : 'muted'}>{member.role}</Badge>
              </li>
            ))}
            {team.length === 0 ? <li className="small muted">Just you so far.</li> : null}
          </ul>
        </section>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <h3>Recent activity</h3>
          <ul className="list-reset stack" style={{ gap: '0.55rem' }}>
            {activity.map((item) => (
              <li key={item.id} className="spread">
                <span className="small">{ACTION_LABELS[item.action] ?? item.action}</span>
                <span className="tiny muted">{timeAgo(item.createdAt)}</span>
              </li>
            ))}
            {activity.length === 0 ? <li className="small muted">Nothing recorded yet.</li> : null}
          </ul>
        </section>

        <section className="card">
          <h3>Your roadmap</h3>
          <ul className="list-reset stack" style={{ gap: '0.6rem' }}>
            {nextSteps.map((step) => (
              <li key={step.id}>
                <div className="spread">
                  <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{step.title}</span>
                  <Badge tone={step.phase === 'Available now' ? 'ok' : 'muted'}>{step.phase}</Badge>
                </div>
                <div className="tiny muted">{step.description}</div>
              </li>
            ))}
          </ul>
          <Link to="/app/modules" className="small" style={{ display: 'inline-block', marginTop: '0.6rem' }}>
            See all modules →
          </Link>
        </section>
      </div>

      <section className="card">
        <div className="spread">
          <div>
            <h3 style={{ marginBottom: '0.2rem' }}>Next up</h3>
            <p className="small" style={{ margin: 0 }}>
              Phase 1 gives you accounts, workspaces, roles and quota tracking. The assistant and builders arrive in the
              next phases of this build.
            </p>
          </div>
          <Link to="/app/settings" className="btn btn-ghost btn-sm">Finish your profile</Link>
        </div>
      </section>
    </div>
  );
}
