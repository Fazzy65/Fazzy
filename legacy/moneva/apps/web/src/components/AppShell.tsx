import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import type { SessionPayload } from '@moneva/shared';
import { apiRequest } from '../api';
import { useSession } from '../session';
import { Button } from './ui';

const NAV_ITEMS = [
  { to: '/app', label: 'Dashboard', icon: '◧', end: true, primary: true },
  { to: '/app/assistant', label: 'Assistant', icon: '✷', end: false, primary: true },
  { to: '/app/builder', label: 'Builder', icon: '✦', end: false, primary: true },
  { to: '/app/opportunities', label: 'Opportunities', icon: '◎', end: false, primary: false },
  { to: '/app/content', label: 'Content', icon: '✎', end: false, primary: true },
  { to: '/app/sites', label: 'Websites', icon: '⬡', end: false, primary: true },
  { to: '/app/products', label: 'Products', icon: '⬢', end: false, primary: true },
  { to: '/app/marketplace', label: 'Marketplace', icon: '⇄', end: false, primary: true },
  { to: '/app/automations', label: 'Automations', icon: '⟳', end: false, primary: true },
  { to: '/app/analytics', label: 'Analytics', icon: '▤', end: false, primary: true },
  { to: '/app/modules', label: 'Modules', icon: '◈', end: false, primary: true },
  { to: '/app/pricing', label: 'Plan', icon: '◆', end: false, primary: false },
  { to: '/app/settings', label: 'Settings', icon: '⚙', end: false, primary: false },
];

export default function AppShell() {
  const { session, setSession, signOut } = useSession();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);

  const orgs = session?.orgs ?? [];
  const activeOrg = orgs.find((org) => org.id === session?.activeOrgId) ?? null;

  const handleSwitch = async (orgId: string) => {
    if (orgId === session?.activeOrgId) return;
    setSwitching(true);
    try {
      const result = await apiRequest<{ session: SessionPayload }>(`/orgs/${orgId}/active`, {
        method: 'POST',
        body: {},
      });
      setSession(result.session);
      navigate('/app');
    } finally {
      setSwitching(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/app" className="brand" aria-label="MONEVA AI home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>MONEVA<span className="muted"> AI</span></span>
        </Link>

        <div className="row" style={{ gap: '0.5rem' }}>
          {orgs.length > 0 ? (
            <label className="small muted" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span className="visually-hidden" style={{ position: 'absolute', left: '-9999px' }}>Workspace</span>
              <select
                className="select"
                style={{ minHeight: 38, maxWidth: 190, fontSize: '0.82rem' }}
                value={activeOrg?.id ?? ''}
                onChange={(event) => void handleSwitch(event.target.value)}
                disabled={switching}
                aria-label="Switch workspace"
              >
                {orgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => void handleSignOut()}>
            Sign out
          </Button>
        </div>
      </header>

      <div className="shell-body">
        <nav className="sidenav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="side-link">
              <span aria-hidden="true">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
          <div style={{ marginTop: 'auto' }} className="card-flat">
            <div className="tiny muted">Plan</div>
            <div style={{ fontWeight: 700 }}>{session?.plan?.name ?? 'Free'}</div>
            <div className="tiny muted" style={{ marginTop: '0.3rem' }}>
              {session?.activeRole ? `Your role: ${session.activeRole}` : 'No workspace yet'}
            </div>
          </div>
        </nav>

        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Primary">
        {NAV_ITEMS.filter((item) => item.primary).map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="nav-item">
            <span className="nav-icon" aria-hidden="true">{item.icon}</span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
