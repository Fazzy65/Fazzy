import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ExperienceLevel, Role, SessionPayload, TeamMember } from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { useSession } from '../session';
import { Alert, Badge, Button, Field, PageHeader, Select, TextArea, TextInput, formatDate } from '../components/ui';

type Tab = 'profile' | 'workspace' | 'team' | 'account';

const GOAL_OPTIONS = [
  'Earn extra income',
  'Start a business',
  'Freelance my skills',
  'Sell digital products',
  'Grow an existing business',
  'Automate my admin',
];

const LEVELS: ExperienceLevel[] = ['beginner', 'intermediate', 'advanced', 'expert'];
const INVITE_ROLES: Role[] = ['admin', 'editor', 'viewer'];

export default function Settings() {
  const { session, setSession, refresh, signOut } = useSession();
  const [params, setParams] = useSearchParams();
  const initial = (params.get('tab') as Tab | null) ?? 'profile';
  const [tab, setTab] = useState<Tab>(initial);

  if (!session) return null;

  const changeTab = (next: Tab) => {
    setTab(next);
    setParams(next === 'profile' ? {} : { tab: next });
  };

  return (
    <div className="stack" style={{ gap: '1rem' }}>
      <PageHeader title="Settings" subtitle="Profile, workspace, team and account controls" />

      <div className="tabs" role="tablist" aria-label="Settings sections">
        {(['profile', 'workspace', 'team', 'account'] as Tab[]).map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === item}
            onClick={() => changeTab(item)}
            style={{ textTransform: 'capitalize' }}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === 'profile' ? <ProfileTab session={session} onSaved={setSession} /> : null}
      {tab === 'workspace' ? <WorkspaceTab session={session} onSaved={setSession} /> : null}
      {tab === 'team' ? <TeamTab session={session} onChanged={refresh} /> : null}
      {tab === 'account' ? <AccountTab session={session} onSignedOut={signOut} /> : null}
    </div>
  );
}

function ProfileTab({ session, onSaved }: { session: SessionPayload; onSaved: (session: SessionPayload) => void }) {
  const [name, setName] = useState(session.user.name);
  const [headline, setHeadline] = useState(session.profile.headline ?? '');
  const [bio, setBio] = useState(session.profile.bio ?? '');
  const [country, setCountry] = useState(session.profile.country ?? '');
  const [level, setLevel] = useState<ExperienceLevel>(session.profile.experienceLevel ?? 'beginner');
  const [goals, setGoals] = useState<string[]>(session.profile.goals);
  const [skills, setSkills] = useState(session.profile.skills.join(', '));
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleGoal = (goal: string) => {
    setGoals((current) => (current.includes(goal) ? current.filter((item) => item !== goal) : [...current, goal]));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const body = {
        name,
        headline,
        bio,
        country: country.trim() ? country.trim().toUpperCase() : undefined,
        experienceLevel: level,
        goals,
        skills: skills
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 20),
      };
      const result = await apiRequest<{ session: SessionPayload }>('/me/profile', { method: 'PATCH', body });
      onSaved(result.session);
      setStatus({ tone: 'ok', message: 'Profile saved.' });
    } catch (err) {
      setStatus({ tone: 'error', message: err instanceof ApiRequestError ? err.message : 'Could not save your profile.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={(event) => void submit(event)}>
      <div>
        <h3 style={{ marginBottom: '0.2rem' }}>Your profile</h3>
        <p className="small" style={{ margin: 0 }}>Used to personalise opportunities, content and recommendations.</p>
      </div>
      {status ? <Alert tone={status.tone}>{status.message}</Alert> : null}

      <div className="grid grid-2">
        <Field label="Name" htmlFor="profile-name">
          <TextInput id="profile-name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
        </Field>
        <Field label="Country code" htmlFor="profile-country" hint="Two letters, e.g. GB or US.">
          <TextInput
            id="profile-country"
            value={country}
            maxLength={2}
            onChange={(event) => setCountry(event.target.value.toUpperCase())}
            placeholder="GB"
          />
        </Field>
      </div>

      <Field label="Headline" htmlFor="profile-headline" hint="One line that describes what you do.">
        <TextInput id="profile-headline" value={headline} maxLength={120} onChange={(event) => setHeadline(event.target.value)} />
      </Field>

      <Field label="About you" htmlFor="profile-bio">
        <TextArea id="profile-bio" value={bio} maxLength={600} onChange={(event) => setBio(event.target.value)} />
      </Field>

      <Field label="Experience level" htmlFor="profile-level">
        <Select id="profile-level" value={level} onChange={(event) => setLevel(event.target.value as ExperienceLevel)}>
          {LEVELS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
      </Field>

      <div className="field">
        <span className="small" style={{ fontWeight: 650, color: '#c3cde4' }}>Goals</span>
        <div className="row" style={{ gap: '0.4rem' }}>
          {GOAL_OPTIONS.map((goal) => (
            <button key={goal} type="button" className="chip" aria-pressed={goals.includes(goal)} onClick={() => toggleGoal(goal)}>
              {goal}
            </button>
          ))}
        </div>
      </div>

      <Field label="Skills" htmlFor="profile-skills" hint="Comma separated, up to 20.">
        <TextInput id="profile-skills" value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="Writing, Design, Sales" />
      </Field>

      <div className="row">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button>
        <span className="tiny muted">Profile {session.profile.completion}% complete</span>
      </div>
    </form>
  );
}

function WorkspaceTab({ session, onSaved }: { session: SessionPayload; onSaved: (session: SessionPayload) => void }) {
  const org = session.orgs.find((item) => item.id === session.activeOrgId) ?? null;
  const [name, setName] = useState(org?.name ?? '');
  const [currency, setCurrency] = useState<'GBP' | 'USD' | 'EUR'>((org?.currency as 'GBP' | 'USD' | 'EUR') ?? 'GBP');
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const canUpdate = session.permissions.includes('org.update');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!org) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await apiRequest<{ session: SessionPayload }>(`/orgs/${org.id}`, {
        method: 'PATCH',
        body: { name, currency },
      });
      onSaved(result.session);
      setStatus({ tone: 'ok', message: 'Workspace updated.' });
    } catch (err) {
      setStatus({ tone: 'error', message: err instanceof ApiRequestError ? err.message : 'Could not update the workspace.' });
    } finally {
      setBusy(false);
    }
  };

  if (!org) return <Alert tone="info">You are not a member of a workspace yet.</Alert>;

  return (
    <form className="card stack" onSubmit={(event) => void submit(event)}>
      <div>
        <h3 style={{ marginBottom: '0.2rem' }}>Workspace</h3>
        <p className="small" style={{ margin: 0 }}>
          {org.name} · {org.planCode} plan · your role is {org.role}
        </p>
      </div>
      {status ? <Alert tone={status.tone}>{status.message}</Alert> : null}
      {!canUpdate ? <Alert tone="info">Your role can view this workspace but not change its settings.</Alert> : null}

      <Field label="Workspace name" htmlFor="ws-name">
        <TextInput id="ws-name" value={name} onChange={(event) => setName(event.target.value)} disabled={!canUpdate} required minLength={2} maxLength={80} />
      </Field>
      <Field label="Reporting currency" htmlFor="ws-currency">
        <Select
          id="ws-currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value as 'GBP' | 'USD' | 'EUR')}
          disabled={!canUpdate}
        >
          <option value="GBP">GBP — Pound sterling</option>
          <option value="USD">USD — US dollar</option>
          <option value="EUR">EUR — Euro</option>
        </Select>
      </Field>

      <div className="row">
        <Button type="submit" disabled={!canUpdate || busy}>{busy ? 'Saving…' : 'Save workspace'}</Button>
      </div>
    </form>
  );
}

function TeamTab({ session, onChanged }: { session: SessionPayload; onChanged: () => Promise<void> }) {
  const orgId = session.activeOrgId;
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canInvite = session.permissions.includes('member.invite');
  const canChangeRole = session.permissions.includes('member.role.update');
  const canRemove = session.permissions.includes('member.remove');

  const load = async () => {
    if (!orgId) return;
    try {
      const result = await apiRequest<{ members: TeamMember[] }>(`/orgs/${orgId}/members`);
      setMembers(result.members);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the team.');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    if (!orgId) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const result = await apiRequest<{ members: TeamMember[] }>(`/orgs/${orgId}/members`, {
        method: 'POST',
        body: { email, role },
      });
      setMembers(result.members);
      setEmail('');
      setOk('Member added to the workspace.');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not add that member.');
    } finally {
      setBusy(false);
    }
  };

  const updateRole = async (userId: string, nextRole: Role) => {
    if (!orgId) return;
    setError(null);
    try {
      const result = await apiRequest<{ members: TeamMember[] }>(`/orgs/${orgId}/members/${userId}`, {
        method: 'PATCH',
        body: { role: nextRole },
      });
      setMembers(result.members);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change that role.');
    }
  };

  const remove = async (userId: string) => {
    if (!orgId) return;
    setError(null);
    try {
      const result = await apiRequest<{ members: TeamMember[] }>(`/orgs/${orgId}/members/${userId}`, { method: 'DELETE' });
      setMembers(result.members);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not remove that member.');
    }
  };

  const seats = session.entitlements.find((item) => item.featureKey === 'team_seats');

  return (
    <div className="stack">
      <section className="card stack">
        <div className="spread">
          <h3 style={{ margin: 0 }}>Team members</h3>
          <span className="tiny muted">
            {members.length} of {seats?.limit ?? 1} seats used
          </span>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {ok ? <Alert tone="ok">{ok}</Alert> : null}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Joined</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.userId}>
                  <td>{member.name}</td>
                  <td className="muted">{member.email}</td>
                  <td>
                    {canChangeRole && member.role !== 'owner' ? (
                      <Select
                        aria-label={`Role for ${member.name}`}
                        value={member.role}
                        onChange={(event) => void updateRole(member.userId, event.target.value as Role)}
                        style={{ minHeight: 34, padding: '0.2rem 0.4rem' }}
                      >
                        {INVITE_ROLES.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                        <option value="owner">owner</option>
                      </Select>
                    ) : (
                      <Badge tone={member.role === 'owner' ? 'info' : 'muted'}>{member.role}</Badge>
                    )}
                  </td>
                  <td className="muted">{formatDate(member.joinedAt)}</td>
                  <td>
                    {canRemove && member.role !== 'owner' && member.userId !== session.user.id ? (
                      <Button variant="danger" size="sm" onClick={() => void remove(member.userId)}>
                        Remove
                      </Button>
                    ) : (
                      <span className="tiny muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {members.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted small">No members loaded.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card stack">
        <div>
          <h3 style={{ marginBottom: '0.2rem' }}>Add a member</h3>
          <p className="small" style={{ margin: 0 }}>
            The person must already have a MONEVA account. Email invitations arrive in a later phase.
          </p>
        </div>
        {!canInvite ? <Alert tone="info">Your role cannot add members.</Alert> : null}
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(event) => void invite(event)}>
          <div style={{ flex: '1 1 220px' }}>
            <Field label="Email" htmlFor="team-email">
              <TextInput
                id="team-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="teammate@example.com"
                required
                disabled={!canInvite}
              />
            </Field>
          </div>
          <div style={{ flex: '0 0 140px' }}>
            <Field label="Role" htmlFor="team-role">
              <Select id="team-role" value={role} onChange={(event) => setRole(event.target.value as Role)} disabled={!canInvite}>
                {INVITE_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button type="submit" disabled={!canInvite || busy}>{busy ? 'Adding…' : 'Add member'}</Button>
        </form>
      </section>
    </div>
  );
}

function AccountTab({ session, onSignedOut }: { session: SessionPayload; onSignedOut: () => Promise<void> }) {
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const exportData = async () => {
    setError(null);
    try {
      const payload = await apiRequest<Record<string, unknown>>('/me/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'moneva-account-export.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not export your data.');
    }
  };

  const signOutAll = async () => {
    setBusy(true);
    try {
      await apiRequest('/auth/signout-all', { method: 'POST', body: {} });
      await onSignedOut();
      window.location.assign('/signin');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not sign out all sessions.');
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/me', { method: 'DELETE', body: { confirm } });
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete your account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="card stack">
        <div>
          <h3 style={{ marginBottom: '0.2rem' }}>Account</h3>
          <p className="small" style={{ margin: 0 }}>
            Signed in as {session.user.email} · member since {formatDate(session.user.createdAt)}
          </p>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="row">
          <Button variant="ghost" onClick={() => void exportData()}>Export my data (JSON)</Button>
          <Button variant="ghost" onClick={() => void signOutAll()} disabled={busy}>Sign out everywhere</Button>
        </div>
      </section>

      <section className="card stack">
        <div>
          <h3 style={{ marginBottom: '0.2rem' }}>Delete account</h3>
          <p className="small" style={{ margin: 0 }}>
            This anonymises your profile, revokes all sessions and removes you from every workspace. You must transfer
            ownership of workspaces you own first. This cannot be undone.
          </p>
        </div>
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(event) => void deleteAccount(event)}>
          <div style={{ flex: '1 1 220px' }}>
            <Field label="Type DELETE to confirm" htmlFor="delete-confirm">
              <TextInput id="delete-confirm" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="DELETE" />
            </Field>
          </div>
          <Button type="submit" variant="danger" disabled={confirm !== 'DELETE' || busy}>
            {busy ? 'Working…' : 'Delete my account'}
          </Button>
        </form>
      </section>
    </div>
  );
}
