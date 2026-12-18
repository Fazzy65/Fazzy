import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import type { SessionInfo } from '../types';
import Icon from './Icon';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'home', end: true },
  { to: '/projects', label: 'Projects', icon: 'folder', end: false },
  { to: '/library', label: 'Clip Library', icon: 'film', end: false },
  { to: '/upload', label: 'New Video', icon: 'upload', end: false },
];

export default function Shell({ session, onLogout }: { session: SessionInfo; onLogout: () => void }) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const deferred = useRef<BeforeInstallPromptEvent | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      deferred.current = event as BeforeInstallPromptEvent;
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      deferred.current = null;
      setInstallEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    const event = deferred.current;
    if (!event) return;
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      deferred.current = null;
      setInstallEvent(null);
    }
  };

  const handleLogout = () => {
    setLoggingOut(true);
    onLogout();
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="spark" size={22} />
          </div>
          <div>
            <div className="brand-name">FAZZY CLIPS</div>
            <div className="brand-sub">AI Video Clipping Studio</div>
          </div>
        </div>
        <nav className="side-nav" aria-label="Primary">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          {installEvent && (
            <button type="button" className="btn btn-ghost btn-block" onClick={() => void install()}>
              <Icon name="install" size={17} />
              Install app
            </button>
          )}
          <div className="owner-chip" title={session.ownerEmail}>
            <span className="owner-dot" />
            <div className="owner-text">
              <span className="owner-label">Private owner session</span>
              <span className="owner-email">{session.ownerEmail}</span>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-block" onClick={handleLogout} disabled={loggingOut}>
            <Icon name="logout" size={17} />
            {loggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="mobile-top">
          <div className="brand brand-compact">
            <div className="brand-mark">
              <Icon name="spark" size={18} />
            </div>
            <div className="brand-name">FAZZY CLIPS</div>
          </div>
          <div className="mobile-top-actions">
            {installEvent && (
              <button type="button" className="icon-btn" onClick={() => void install()} aria-label="Install app">
                <Icon name="install" size={18} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Sign out" disabled={loggingOut}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Primary mobile">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `bottom-link${isActive ? ' bottom-link-active' : ''}`}
          >
            <Icon name={item.icon} size={21} />
            <span>{item.label === 'New Video' ? 'Upload' : item.label === 'Clip Library' ? 'Library' : item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
