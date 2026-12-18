import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ApiFailure, getSession, logout } from './api';
import { ToastProvider } from './components/Toast';
import Icon from './components/Icon';
import Shell from './components/Shell';
import Dashboard from './pages/Dashboard';
import Library from './pages/Library';
import Login from './pages/Login';
import ProjectDetail from './pages/ProjectDetail';
import Projects from './pages/Projects';
import Upload from './pages/Upload';
import type { SessionInfo } from './types';

export default function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const info = await getSession();
      setSession(info);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiFailure ? err.message : 'Unable to reach the server.');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Any 401 from a private endpoint sends the owner back to the login screen.
  useEffect(() => {
    const onUnauthorized = () => {
      void refresh();
    };
    window.addEventListener('fazzy:unauthorized', onUnauthorized);
    return () => window.removeEventListener('fazzy:unauthorized', onUnauthorized);
  }, [refresh]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } catch {
      /* session may already be gone */
    }
    await refresh();
  }, [refresh]);

  return (
    <ToastProvider>
      {loadError && !session ? (
        <div className="center-screen">
          <div className="panel message-panel">
            <div className="message-icon">
              <Icon name="alert" size={26} />
            </div>
            <h1>Cannot reach FAZZY CLIPS AI</h1>
            <p className="muted">{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void refresh()}>
              <Icon name="retry" size={17} />
              Try again
            </button>
          </div>
        </div>
      ) : !session ? (
        <div className="center-screen">
          <div className="boot-loader">
            <div className="brand-mark brand-mark-lg">
              <Icon name="spark" size={26} />
            </div>
            <div className="muted">Loading your private studio…</div>
          </div>
        </div>
      ) : session.setupRequired ? (
        <div className="center-screen">
          <div className="panel message-panel">
            <div className="message-icon">
              <Icon name="shield" size={26} />
            </div>
            <h1>Owner setup required</h1>
            <p className="muted">
              This studio is private and has no public sign-up. To finish setup, add a strong owner password to the
              deployment environment as <code>FAZZY_CLIPS_OWNER_PASSWORD</code> (optionally{' '}
              <code>FAZZY_CLIPS_OWNER_EMAIL</code>), then reopen the app.
            </p>
            {session.setupMessage && <p className="small-note">{session.setupMessage}</p>}
            <button type="button" className="btn btn-primary" onClick={() => void refresh()}>
              <Icon name="retry" size={17} />
              I have added it — reload
            </button>
          </div>
        </div>
      ) : !session.authenticated ? (
        <Login session={session} onSuccess={() => void refresh()} />
      ) : (
        <Routes>
          <Route element={<Shell session={session} onLogout={() => void handleLogout()} />}>
            <Route index element={<Dashboard />} />
            <Route path="projects" element={<Projects />} />
            <Route path="projects/:id" element={<ProjectDetail />} />
            <Route path="library" element={<Library />} />
            <Route path="upload" element={<Upload session={session} />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </ToastProvider>
  );
}
