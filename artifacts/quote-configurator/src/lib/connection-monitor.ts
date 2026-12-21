/**
 * Notices when the app cannot reach its server, says why, and recovers by itself.
 *
 * Every call to /api goes through window.fetch. When one fails at the network level ("Failed to
 * fetch"), the monitor asks /api/healthz once to find out why:
 *  - "signed-out": Replit's sign-in for this private app has expired (the request is sent to
 *    replit.com to sign in again). Only a page reload fixes that.
 *  - "offline": the server or the network cannot be reached (restart, Autoscale waking up, VPN).
 *    The monitor checks again every few seconds and reloads the screen's data when it is back.
 * A single failed request with a healthy server changes nothing, so there are no false alarms.
 */

export type ConnectionState = "ok" | "offline" | "signed-out";

export type ProbeResult = { type?: string; status: number } | "network-error";

/** What a /api/healthz answer means. */
export function classifyProbe(result: ProbeResult): ConnectionState {
  if (result === "network-error") return "offline";
  // A redirect (to replit.com sign-in) is returned as "opaqueredirect" with redirect: "manual".
  if (result.type === "opaqueredirect" || result.status === 401 || result.status === 403) return "signed-out";
  if (result.status >= 200 && result.status < 300) return "ok";
  return "offline";
}

/** Is this a request to our own API (not a picture, not another site)? */
export function isApiRequest(url: string, origin: string, base: string): boolean {
  try {
    const u = new URL(url, origin);
    if (u.origin !== origin) return false;
    const apiPrefix = `${base.replace(/\/$/, "")}/api/`;
    return u.pathname.startsWith(apiPrefix) && !u.pathname.startsWith(`${apiPrefix}part-images/sp/`);
  } catch {
    return false;
  }
}

type Listener = () => void;

export function createConnectionMonitor(options: {
  probe: () => Promise<ProbeResult>;
  onRecovered: () => void;
  recheckMs?: number;
}) {
  const recheckMs = options.recheckMs ?? 5000;
  let state: ConnectionState = "ok";
  let checking: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<Listener>();

  const set = (next: ConnectionState) => {
    if (next === state) return;
    const recovered = state !== "ok" && next === "ok";
    state = next;
    for (const l of listeners) l();
    if (recovered) options.onRecovered();
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = state === "offline" ? setTimeout(() => void check(), recheckMs) : null;
  };

  const check = (): Promise<void> => {
    if (!checking) {
      checking = options
        .probe()
        .catch(() => "network-error" as const)
        .then((r) => set(classifyProbe(r)))
        .finally(() => {
          checking = null;
          schedule();
        });
    }
    return checking;
  };

  return {
    getState: () => state,
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** A request to /api could not be sent or got no answer. */
    reportFailure: () => check(),
    /** A request to /api got an answer: the connection is fine. */
    reportSuccess: () => {
      if (state === "offline") set("ok");
      schedule();
    },
    check,
  };
}

let installed: ReturnType<typeof createConnectionMonitor> | null = null;

/** Wraps window.fetch once. `onRecovered` reloads the screens' data. */
export function installConnectionMonitor(onRecovered: () => void, onUnauthorized?: () => void, onReadOnly?: () => void) {
  if (installed || typeof window === "undefined") return installed;
  const base = import.meta.env?.BASE_URL ?? "/";
  const realFetch = window.fetch.bind(window);
  const monitor = createConnectionMonitor({
    onRecovered,
    probe: async () => {
      const res = await realFetch(`${base.replace(/\/$/, "")}/api/healthz`, {
        cache: "no-store",
        redirect: "manual",
        credentials: "same-origin",
        signal: AbortSignal.timeout(8000),
      });
      return { type: res.type, status: res.status };
    },
  });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const watched = isApiRequest(url, window.location.origin, base);
    try {
      const res = await realFetch(input, init);
      if (watched) monitor.reportSuccess();
      // Session ended (signed out elsewhere, or expired): show the sign-in screen.
      if (watched && res.status === 401 && !/\/api\/me(?:\?|$)/.test(url)) onUnauthorized?.();
      // Read Only access (Admin Console): the server refused a change; say why.
      if (watched && res.status === 403 && onReadOnly) {
        void res.clone().json().then((b: { code?: string } | null) => { if (b?.code === "READ_ONLY") onReadOnly(); }).catch(() => undefined);
      }
      return res;
    } catch (err) {
      // A request the page itself cancelled is not a connection problem.
      if (watched && !(err instanceof DOMException && err.name === "AbortError")) void monitor.reportFailure();
      throw err;
    }
  };
  window.addEventListener("online", () => void monitor.check());
  window.addEventListener("offline", () => void monitor.reportFailure());
  installed = monitor;
  return monitor;
}

export function getConnectionMonitor() {
  return installed;
}
