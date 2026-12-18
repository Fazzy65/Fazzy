import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppShell from './components/AppShell';
import { Spinner } from './components/ui';
import { useSession } from './session';
import Landing from './pages/Landing';
import { SignIn, SignUp } from './pages/Auth';
import Onboarding from './pages/Onboarding';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';
import Pricing from './pages/Pricing';
import Modules from './pages/Modules';
import Assistant from './pages/Assistant';
import Builder from './pages/Builder';
import Opportunities from './pages/Opportunities';
import Content from './pages/Content';
import SiteBuilder from './pages/SiteBuilder';
import Products from './pages/Products';
import Marketplace from './pages/Marketplace';
import Automations from './pages/Automations';
import Analytics from './pages/Analytics';
import NotFound from './pages/NotFound';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { loading, session } = useSession();
  const location = useLocation();

  if (loading) return <Spinner label="Checking your session" />;
  if (!session) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/signin?next=${next}`} replace />;
  }
  if (!session.profile.onboardingCompletedAt && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/signin" element={<SignIn />} />
      <Route path="/signup" element={<SignUp />} />
      <Route path="/pricing" element={<Pricing />} />

      <Route
        path="/onboarding"
        element={
          <RequireAuth>
            <Onboarding />
          </RequireAuth>
        }
      />

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/app" element={<Dashboard />} />
        <Route path="/app/modules" element={<Modules />} />
        <Route path="/app/assistant" element={<Assistant />} />
        <Route path="/app/builder" element={<Builder />} />
        <Route path="/app/opportunities" element={<Opportunities />} />
        <Route path="/app/content" element={<Content />} />
        <Route path="/app/sites" element={<SiteBuilder />} />
        <Route path="/app/products" element={<Products />} />
        <Route path="/app/marketplace" element={<Marketplace />} />
        <Route path="/app/automations" element={<Automations />} />
        <Route path="/app/analytics" element={<Analytics />} />
        <Route path="/app/settings" element={<Settings />} />
        <Route path="/app/pricing" element={<Pricing />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
