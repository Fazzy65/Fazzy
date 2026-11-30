import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MetaPayload, SessionEnvelope, SessionPayload } from '@moneva/shared';
import { apiRequest } from './api';

type SessionContextValue = {
  loading: boolean;
  meta: MetaPayload | null;
  session: SessionPayload | null;
  authMode: SessionEnvelope['authMode'];
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<SessionPayload>;
  signUp: (input: { name: string; email: string; password: string; workspaceName?: string }) => Promise<SessionPayload>;
  signOut: () => Promise<void>;
  setSession: (session: SessionPayload) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState<MetaPayload | null>(null);
  const [envelope, setEnvelope] = useState<SessionEnvelope | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [metaPayload, sessionEnvelope] = await Promise.all([
        apiRequest<MetaPayload>('/meta'),
        apiRequest<SessionEnvelope>('/auth/session'),
      ]);
      setMeta(metaPayload);
      setEnvelope(sessionEnvelope);
    } catch {
      setEnvelope(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await apiRequest<SessionEnvelope>('/auth/signin', {
      method: 'POST',
      body: { email, password },
    });
    setEnvelope(result);
    if (!result.session) throw new Error('Sign in did not return a session.');
    return result.session;
  }, []);

  const signUp = useCallback(
    async (input: { name: string; email: string; password: string; workspaceName?: string }) => {
      const result = await apiRequest<SessionEnvelope>('/auth/signup', { method: 'POST', body: input });
      setEnvelope(result);
      if (!result.session) throw new Error('Sign up did not return a session.');
      return result.session;
    },
    [],
  );

  const signOut = useCallback(async () => {
    await apiRequest('/auth/signout', { method: 'POST', body: {} });
    setEnvelope({ authenticated: false, authMode: meta?.authMode ?? 'local', session: null });
  }, [meta?.authMode]);

  const setSession = useCallback((session: SessionPayload) => {
    setEnvelope((current) => ({
      authenticated: true,
      authMode: current?.authMode ?? 'local',
      session,
    }));
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      loading,
      meta,
      session: envelope?.session ?? null,
      authMode: envelope?.authMode ?? meta?.authMode ?? 'local',
      refresh,
      signIn,
      signUp,
      signOut,
      setSession,
    }),
    [loading, meta, envelope, refresh, signIn, signUp, signOut, setSession],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider');
  return context;
}
