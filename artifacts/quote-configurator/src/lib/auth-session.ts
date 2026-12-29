import { useSyncExternalStore } from "react";

/**
 * Who is signed in (GET /api/me). Microsoft Entra ID + the Admin Console decide this on the server;
 * the browser only reads the answer. "off" means sign-in is turned off (local development only), and
 * the old "Working as" picker is used instead.
 */
export type RegionKey = "unitedStates" | "southAmerica" | "europeAsia" | "china";
export type SignedInUser = {
  id: number;
  name: string;
  email: string;
  /** admin: everything; manager (Sales Manager): sees every RM's opportunities and proposals, no master data; sales. */
  role: "admin" | "manager" | "coordinator" | "sales";
  /** Coordinator 1 or 2, for role "coordinator". */
  coordinatorGroup?: 1 | 2 | null;
  /** Admin Console level for the Sales Configurator: "read" = Read Only, "write" = Read / Write. */
  access: "read" | "write";
  workerRoles: string[];
  hiddenRegions: RegionKey[];
};
export type AuthState =
  | { status: "loading" }
  | { status: "off" }
  | { status: "signed-out"; reason?: "expired" }
  | { status: "signed-in"; user: SignedInUser }
  | { status: "error"; message: string };

let state: AuthState = { status: "loading" };
const listeners = new Set<() => void>();
const set = (next: AuthState) => { state = next; listeners.forEach((l) => l()); };
const base = () => (import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "");

let loading: Promise<void> | null = null;
export function loadSession(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      try {
        const res = await fetch(`${base()}/api/me`, { credentials: "same-origin", cache: "no-store" });
        if (res.status === 401) { set({ status: "signed-out" }); return; }
        if (!res.ok) { set({ status: "error", message: `The server answered ${res.status}.` }); return; }
        const body = (await res.json()) as ({ authMode: "off" } | ({ authMode: "entra" } & SignedInUser));
        set(body.authMode === "off" ? { status: "off" } : { status: "signed-in", user: body });
      } catch {
        set({ status: "error", message: "The server could not be reached." });
      } finally {
        loading = null;
      }
    })();
  }
  return loading;
}

/** Any /api call answered 401 (session ended): show the sign-in screen. */
export function markSignedOut() {
  if (state.status === "signed-in") set({ status: "signed-out", reason: "expired" });
}

export function useAuthState(): AuthState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => state);
}

export function getAuthState(): AuthState {
  return state;
}

/** Microsoft sign-in. Inside Replit's preview frame Microsoft refuses to show, so a new tab is used. */
export function signIn() {
  const returnTo = `${window.location.pathname}${window.location.search}`.replace(new RegExp(`^${base()}`), "") || "/";
  const url = `${base()}/api/login?returnTo=${encodeURIComponent(returnTo)}`;
  if (window.top !== window.self) window.open(url, "_blank", "noopener");
  else window.location.href = url;
}

export async function signOut() {
  try {
    const res = await fetch(`${base()}/api/logout`, { method: "POST", credentials: "same-origin" });
    const body = (await res.json().catch(() => null)) as { redirect?: string } | null;
    window.location.href = body?.redirect || `${base()}/`;
  } catch {
    window.location.href = `${base()}/`;
  }
}

/** Price columns this user sees (worker role in d365fo.vw_sales_users; Admin and others see all). */
export function useHiddenRegions(): RegionKey[] {
  const s = useAuthState();
  return s.status === "signed-in" ? s.user.hiddenRegions : [];
}

/** False for Read Only users (Admin Console); true otherwise, and when sign-in is off. */
export function useCanWrite(): boolean {
  const s = useAuthState();
  return s.status !== "signed-in" || s.user.access !== "read";
}

let lastReadOnlyNotice = 0;
/** Called when the server refuses a change because the user has Read Only access. */
export function noticeReadOnly(show: (message: string) => void) {
  if (Date.now() - lastReadOnlyNotice < 4000) return;
  lastReadOnlyNotice = Date.now();
  show("You have Read Only access to the Sales Configurator, so changes are not saved. Ask for Read / Write in the Admin Console.");
}
