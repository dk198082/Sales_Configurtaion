import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import HomePage from '@/pages/home';
import DatabasePage from '@/pages/database';
import PartDetailPage from '@/pages/part-detail-page';
import QuotePage from '@/pages/quote';
import ProposalsPage from '@/pages/proposals';
import OpportunitiesPage from '@/pages/opportunities';
import OpportunityDetailPage from '@/pages/opportunity-detail';
import ProposalDetailPage from '@/pages/proposal-detail';
import TemplatesPage from '@/pages/templates';
import SoftwarePackagesPage from '@/pages/software-packages';
import EtoRequestsPage from '@/pages/eto-requests';
import EtoRequestDetailPage from '@/pages/eto-request-detail';
import SalesGroupsPage from '@/pages/sales-groups';
import { Shell } from '@/components/shell';
import { ConnectionBanner } from '@/components/connection-banner';
import { installConnectionMonitor } from '@/lib/connection-monitor';
import { markSignedOut, noticeReadOnly } from '@/lib/auth-session';
import { toast } from '@/hooks/use-toast';
import { SignInGate } from '@/components/sign-in-gate';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

/** HTTP status carried by an error, when the fetch helper put one on it. */
function errorStatus(error: unknown): number | undefined {
  const e = error as { status?: unknown; response?: { status?: unknown } } | null;
  const status = e?.status ?? e?.response?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Lists are tried again a few times (after 1, 2 and 4 seconds) before a screen shows "Could not
 * load …": a short network blip or a server restart then goes unnoticed. Answers such as "not
 * found" or "not allowed" (4xx) are final and shown at once. Screens also reload by themselves
 * when the connection comes back.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        const status = errorStatus(error);
        if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
        return failureCount < 3;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
  },
});

// Watches calls to /api: shows one "Connection lost" / "Sign-in expired" notice instead of an error on
// every screen, and reloads the screens' data when the server is reachable again.
installConnectionMonitor(
  () => void queryClient.invalidateQueries(),
  markSignedOut,
  () => noticeReadOnly((message) => toast({ title: 'Read Only access', description: message, variant: 'destructive' })),
);

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/database" component={DatabasePage} />
          <Route path="/parts/:itemNumber" component={PartDetailPage} />
          <Route path="/opportunities" component={OpportunitiesPage} />
          <Route path="/opportunities/:id" component={OpportunityDetailPage} />
          <Route path="/eto-requests" component={EtoRequestsPage} />
          <Route path="/eto-requests/:id" component={EtoRequestDetailPage} />
          <Route path="/sales-groups" component={SalesGroupsPage} />
          <Route path="/quote/:step?" component={QuotePage} />
          <Route path="/proposals" component={ProposalsPage} />
          <Route path="/proposals/:id" component={ProposalDetailPage} />
          <Route path="/templates" component={TemplatesPage} />
          <Route path="/software-packages" component={SoftwarePackagesPage} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const key = location.startsWith('/parts') ? '/database' : location.startsWith('/opportunities') ? '/opportunities' : location;
  return <ErrorBoundary resetKey={key}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <SignInGate>
            <Router />
          </SignInGate>
        </WouterRouter>
        <ConnectionBanner />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
