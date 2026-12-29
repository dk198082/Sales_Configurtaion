/**
 * Dynamics 365 Finance & Operations (F&O) OData connection, server to server.
 *
 * Settings (secrets, never sent to the browser):
 *   FO_BASE_URL       e.g. https://toprod-uat.sandbox.operations.dynamics.com (no trailing /data)
 *   FO_TENANT_ID      Entra tenant (falls back to ENTRA_TENANT_ID / AZURE_TENANT_ID / TENANT_ID)
 *   FO_CLIENT_ID      App Registration added as a user in F&O (System administration > Microsoft Entra applications)
 *   FO_CLIENT_SECRET
 *   FO_ENVIRONMENT    label shown to users, e.g. "UAT" or "PROD". When not set: "UAT" for a sandbox or uat address,
 *                     otherwise "PROD" (so a production address is never shown as UAT).
 * Optional: FO_AUTHORITY_HOST (default https://login.microsoftonline.com), FO_TIMEOUT_MS (default 120000).
 *
 * Every call adds cross-company=true, as the company is chosen by dataAreaId on each record.
 */

const env = (...names: string[]) => names.map((n) => process.env[n]?.trim()).find(Boolean) ?? "";

export function foConfig() {
  const baseUrl = env("FO_BASE_URL").replace(/\/+$/, "").replace(/\/data$/i, "");
  return {
    baseUrl,
    tenantId: env("FO_TENANT_ID", "ENTRA_TENANT_ID", "AZURE_TENANT_ID", "TENANT_ID"),
    clientId: env("FO_CLIENT_ID"),
    clientSecret: env("FO_CLIENT_SECRET"),
    environment: env("FO_ENVIRONMENT") || (/sandbox|uat|test|dev/i.test(baseUrl) ? "UAT" : "PROD"),
    authorityHost: (env("FO_AUTHORITY_HOST") || "https://login.microsoftonline.com").replace(/\/+$/, ""),
    timeoutMs: Number(env("FO_TIMEOUT_MS")) || 120_000,
  };
}

/** Names (never values) of the F&O settings that are missing. */
export function missingFoSettings(): string[] {
  const c = foConfig();
  const out: string[] = [];
  if (!c.baseUrl) out.push("FO_BASE_URL");
  if (!c.tenantId) out.push("FO_TENANT_ID");
  if (!c.clientId) out.push("FO_CLIENT_ID");
  if (!c.clientSecret) out.push("FO_CLIENT_SECRET");
  return out;
}

export const foConfigured = () => missingFoSettings().length === 0;

export class FoError extends Error {
  constructor(message: string, readonly status: number, readonly detail?: string) {
    super(message);
    this.name = "FoError";
  }
}

let token: { value: string; expiresAt: number; key: string } | null = null;

async function accessToken(): Promise<string> {
  const c = foConfig();
  const key = `${c.tenantId}|${c.clientId}|${c.baseUrl}`;
  if (token && token.key === key && token.expiresAt - 60_000 > Date.now()) return token.value;
  const res = await fetch(`${c.authorityHost}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: c.clientId,
      client_secret: c.clientSecret,
      scope: `${c.baseUrl}/.default`,
    }),
    signal: AbortSignal.timeout(30_000),
  }).catch((err) => {
    throw isTimeout(err)
      ? new FoError("Microsoft sign-in for F&O did not answer within 30 seconds.", 504)
      : new FoError(`Microsoft sign-in for F&O could not be reached: ${(err as Error).message}`, 502);
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new FoError("Could not sign in to F&O with the app's credentials.", res.status, body.error_description?.split("\n")[0]);
  }
  token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, key };
  return token.value;
}

/** F&O's own error text, shortened (OData error.message or innererror). */
function foErrorText(body: unknown): string | undefined {
  const e = (body as { error?: { message?: string; innererror?: { message?: string; internalexception?: { message?: string } } } })?.error;
  const parts = [e?.innererror?.message, e?.innererror?.internalexception?.message, e?.message].filter(Boolean) as string[];
  const text = parts.find((p) => !/^An error has occurred\.?$/i.test(p)) ?? parts[0];
  return text?.replace(/\s+/g, " ").trim().slice(0, 600);
}

const isTimeout = (err: unknown) => err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const c = foConfig();
  const url = new URL(`${c.baseUrl}/data/${path.replace(/^\/+/, "")}`);
  url.searchParams.set("cross-company", "true");
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      "OData-Version": "4.0",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(c.timeoutMs),
  }).catch((err) => {
    const what = `${method} ${path.split("?")[0]}`;
    throw isTimeout(err)
      ? new FoError(`F&O did not answer within ${Math.round(c.timeoutMs / 1000)} seconds for ${what}.`, 504,
        method === "POST" ? "F&O may still finish this record; Continue checks what is already on the order before sending again." : undefined)
      : new FoError(`F&O could not be reached for ${what}: ${(err as Error).message}`, 502);
  });
  const text = await res.text();
  let parsed: unknown = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  if (!res.ok) {
    throw new FoError(`F&O answered ${res.status} for ${method} ${path.split("?")[0]}.`, res.status, foErrorText(parsed) ?? text.slice(0, 300));
  }
  return parsed as T;
}

export const foGet = <T>(path: string) => call<T>("GET", path);
export const foPost = <T>(entity: string, body: Record<string, unknown>) => call<T>("POST", entity, body);

/** OData string literal: 'it''s'. */
export const odataString = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** Rows of an entity set matching a filter (one page, max 1000). */
export async function foQuery<T>(entity: string, filter: string, select: string[], top = 1000): Promise<T[]> {
  const q = new URLSearchParams({ $filter: filter, $select: select.join(","), $top: String(top) });
  const body = await foGet<{ value?: T[] }>(`${entity}?${q.toString().replace(/\+/g, "%20")}`);
  return body?.value ?? [];
}

/**
 * Checks that every field the app writes exists on the entity in this F&O environment: asks for exactly those
 * fields, filtered on a key value that cannot exist (so F&O answers at once from its index instead of reading
 * the table), and F&O refuses an unknown field with 400. Results are kept 10 minutes per environment.
 */
const fieldCheckCache = new Map<string, { at: number; problem: string | null }>();
export async function checkEntityFields(entity: string, fields: string[], noMatchFilter: string): Promise<string | null> {
  const key = `${foConfig().baseUrl}|${entity}|${[...fields].sort().join(",")}`;
  const cached = fieldCheckCache.get(key);
  // Entity fields change only with an F&O release: a clean answer is reused for 6 hours, a problem for 10 minutes
  // (so a field added in F&O shows up quickly).
  if (cached && Date.now() - cached.at < (cached.problem ? 10 * 60_000 : 6 * 60 * 60_000)) return cached.problem;
  let problem: string | null = null;
  try {
    const q = new URLSearchParams({ $filter: noMatchFilter, $select: fields.join(","), $top: "1" });
    await foGet(`${entity}?${q.toString().replace(/\+/g, "%20")}`);
  } catch (err) {
    if (err instanceof FoError && (err.status === 400 || err.status === 404)) {
      problem = `${entity}: ${err.detail ?? err.message}`;
    } else {
      throw err;
    }
  }
  fieldCheckCache.set(key, { at: Date.now(), problem });
  return problem;
}

/** For tests. */
export function resetFoClient() {
  token = null;
  fieldCheckCache.clear();
}
