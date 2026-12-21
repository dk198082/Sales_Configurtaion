/**
 * Talks to the ETO Request app (ETO Tracker) from this server. The shared key ETO_APP_API_KEY is sent
 * only from here, never to the browser. The ETO app checks it (its QUOTE_CONFIGURATOR_API_KEY) and then
 * creates the request for the Sales user and submits it to ART, with its own rules.
 *
 * Env: ETO_APP_URL (default https://process-brief-generator.replit.app), ETO_APP_API_KEY (secret).
 */

export const DEFAULT_ETO_APP_URL = "https://process-brief-generator.replit.app";

export function etoAppUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.ETO_APP_URL?.trim() || DEFAULT_ETO_APP_URL).replace(/\/+$/, "");
}

export class EtoAppError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

export function etoAppConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.ETO_APP_API_KEY?.trim().length ?? 0) >= 32;
}

/** One call to the ETO app. Errors come back as EtoAppError with the ETO app's own message. */
export async function callEtoApp<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const key = process.env.ETO_APP_API_KEY?.trim();
  if (!key || key.length < 32) {
    throw new EtoAppError(503, "The ETO Request app connection is not set up (ETO_APP_API_KEY is missing).");
  }
  let res: Response;
  try {
    res = await fetch(`${etoAppUrl()}/api/integrations/quote-configurator${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
      redirect: "manual",
    });
  } catch (err) {
    throw new EtoAppError(502, `The ETO Request app could not be reached (${err instanceof Error ? err.message : "network error"}).`);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message = (body as { error?: string } | null)?.error
      ?? (res.status >= 300 && res.status < 400 ? "The ETO Request app asked for a sign-in; check ETO_APP_URL." : `The ETO Request app answered ${res.status}.`);
    throw new EtoAppError(res.status === 401 ? 502 : res.status, res.status === 401 ? "The ETO Request app refused the key (ETO_APP_API_KEY does not match QUOTE_CONFIGURATOR_API_KEY there)." : message, body);
  }
  return body as T;
}

export type EtoFormOptions = {
  options: Record<"distributor" | "requestType" | "machineType" | "expectedForceUnit" | "expectedDisplacementUnit" | "budgetCurrency", string[]>;
  defaults: Record<string, string>;
};

export type EtoRequestSummary = { id: number; etoNumber: string | null; stage: string; createdAt: string };
