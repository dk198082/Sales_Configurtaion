import { useEffect, type ReactNode } from "react";
import { Loader2, LogIn, RefreshCw } from "lucide-react";
import { loadSession, signIn, useAuthState } from "@/lib/auth-session";

/**
 * Shows the app only to signed-in users (Microsoft + Admin Console). With sign-in turned off
 * (local development), the app shows as before.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const auth = useAuthState();
  useEffect(() => { void loadSession(); }, []);
  // After signing in from another tab (Replit preview), come back here and check again.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible" && auth.status === "signed-out") void loadSession(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [auth.status]);

  if (auth.status === "off") return <>{children}</>;
  if (auth.status === "signed-in") {
    if (auth.user.access !== "read") return <>{children}</>;
    return (
      <>
        <div role="status" data-testid="banner-read-only"
          className="fixed inset-x-0 top-0 z-[60] bg-amber-100 px-3 py-1 text-center text-[12px] font-medium text-amber-900 shadow-sm print:hidden">
          Read Only access: you can view everything, but changes are not saved.
        </div>
        <div className="pt-6 print:pt-0">{children}</div>
      </>
    );
  }
  const embedded = typeof window !== "undefined" && window.top !== window.self;

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6" data-testid="sign-in-gate">
      <div className="w-full max-w-sm rounded-md border border-border bg-card p-7 text-center shadow-sm">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Tinius Olsen</p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight">Sales Configurator</h1>
        {auth.status === "loading" ? (
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking your sign-in…</p>
        ) : auth.status === "error" ? (
          <>
            <p className="mt-5 text-sm text-destructive" role="alert">{auth.message}</p>
            <button type="button" onClick={() => void loadSession()} className="mt-4 inline-flex h-10 items-center gap-2 rounded-sm border border-border px-4 text-sm font-medium hover:bg-muted">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </>
        ) : (
          <>
            <p className="mt-5 text-sm text-muted-foreground">
              {auth.reason === "expired" ? "Your session has ended. Sign in again to continue." : "Sign in with your Tinius Olsen Microsoft account."}
            </p>
            <button type="button" onClick={signIn} data-testid="button-sign-in"
              className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              <LogIn className="h-4 w-4" /> Sign in with Microsoft
            </button>
            {embedded && (
              <p className="mt-4 text-xs text-muted-foreground">
                Sign-in opens in a new tab. After signing in there,{" "}
                <button type="button" className="underline" onClick={() => void loadSession()}>check again</button>
                {" "}or open the app in its own tab.
              </p>
            )}
            <p className="mt-5 text-[11px] text-muted-foreground">Access is managed in the Admin Console.</p>
          </>
        )}
      </div>
    </div>
  );
}
