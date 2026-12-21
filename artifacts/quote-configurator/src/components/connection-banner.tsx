import { useSyncExternalStore } from "react";
import { RefreshCw, WifiOff, LogIn } from "lucide-react";
import { getConnectionMonitor, type ConnectionState } from "@/lib/connection-monitor";

const noop = () => () => {};

/**
 * One notice at the bottom of the page instead of "Could not load …" on every screen when the app
 * cannot reach its server. Goes away by itself when the connection is back.
 */
export function ConnectionBanner() {
  const monitor = getConnectionMonitor();
  const state = useSyncExternalStore<ConnectionState>(
    monitor ? monitor.subscribe : noop,
    () => monitor?.getState() ?? "ok",
  );
  if (state === "ok") return null;
  const signedOut = state === "signed-out";
  return (
    <div
      role="alert"
      className="fixed inset-x-0 bottom-0 z-[100] flex flex-wrap items-center justify-center gap-3 border-t border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 shadow-md"
    >
      {signedOut ? <LogIn className="h-4 w-4 shrink-0" /> : <WifiOff className="h-4 w-4 shrink-0" />}
      <span>
        {signedOut
          ? "Your sign-in has expired. Reload the page to sign in again."
          : "Connection lost. Reconnecting… Screens reload by themselves when it is back."}
      </span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 font-medium hover:bg-amber-100"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Reload page
      </button>
    </div>
  );
}
