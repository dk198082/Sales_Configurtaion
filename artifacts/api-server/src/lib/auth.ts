import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { appUsersTable, db, pool } from "@workspace/db";
import { coordinatorGroupFor, type CoordinatorGroup } from "./coordinators";

/**
 * Sign-in for the Quote Configurator.
 *
 * 1. Microsoft Entra ID confirms who the person is (OpenID Connect, authorization code + PKCE).
 * 2. The Admin Console confirms they may use the "Sales Configurator" app and with which level:
 *    "Read Only" → can open and read everything, cannot change anything.
 *    "Read / Write" → can work (proposals, ETO requests, own templates, attachments).
 *    Admin = "Read / Write" and the email is listed in SALES_CONFIGURATOR_ADMIN_EMAILS:
 *    System Templates, Software Packages, Product Database pictures and locations, catalog refresh.
 *    Sales Manager = "Read / Write" and the email is listed in SALES_CONFIGURATOR_MANAGER_EMAILS:
 *    a Sales user who sees every RM's opportunities and proposals; no master data changes.
 *    Coordinator = "Read / Write" and the email is listed in SALES_CONFIGURATOR_COORDINATOR1_EMAIL or …2_EMAIL:
 *    sees the data of that coordinator group's RMs (lib/coordinators.ts); no master data or template changes.
 *    No access → refused.
 * 3. The app's own user record (app.app_users) is found by email, or created.
 * 4. d365fo.vw_sales_users gives the person's worker roles, which hide Product Database price columns.
 *
 * Secrets: ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET, ENTRA_TENANT_ID (or AZURE_TENANT_ID), SESSION_SECRET,
 * ADMIN_CONSOLE_URL, ADMIN_CONSOLE_API_KEY, ADMIN_CONSOLE_APP_NAME (default "Sales Configurator"),
 * SALES_CONFIGURATOR_ADMIN_EMAILS and SALES_CONFIGURATOR_MANAGER_EMAILS (comma-separated).
 * Optional: AUTH_REDIRECT_URI (default <this site>/api/auth/callback).
 * AUTH_MODE=off turns sign-in off outside production only (the old "Working as" picker), for local work.
 */

const env = (name: string) => process.env[name]?.trim() || "";

/** admin: everything. manager (Sales Manager): like sales, but sees every RM's opportunities and proposals and all
 *  price columns; cannot change master data. sales: own opportunities and proposals. */
export type AppRole = "admin" | "manager" | "coordinator" | "sales";
export type AppAccess = "read" | "write";
export type RegionKey = "unitedStates" | "southAmerica" | "europeAsia" | "china";
export const REGION_KEYS: readonly RegionKey[] = ["unitedStates", "southAmerica", "europeAsia", "china"];

export type SessionUser = {
  appUserId: number;
  entraOid: string;
  email: string;
  name: string;
  role: AppRole;
  /** Coordinator 1 or 2 (SALES_CONFIGURATOR_COORDINATOR1_EMAIL / …2_EMAIL); only for role "coordinator". */
  coordinatorGroup?: CoordinatorGroup | null;
  access: AppAccess;
  workerRoles: string[];
  hiddenRegions: RegionKey[];
  checkedAt: number;
};

export function authConfig() {
  return {
    clientId: env("ENTRA_CLIENT_ID") || env("CLIENT_ID"),
    clientSecret: env("ENTRA_CLIENT_SECRET") || env("CLIENT_SECRET"),
    tenantId: env("ENTRA_TENANT_ID") || env("AZURE_TENANT_ID") || env("TENANT_ID"),
    sessionSecret: env("SESSION_SECRET"),
    adminConsoleUrl: env("ADMIN_CONSOLE_URL"),
    adminConsoleKey: env("ADMIN_CONSOLE_API_KEY"),
    appName: env("ADMIN_CONSOLE_APP_NAME") || "Sales Configurator",
    adminEmails: env("SALES_CONFIGURATOR_ADMIN_EMAILS").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean),
    managerEmails: env("SALES_CONFIGURATOR_MANAGER_EMAILS").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean),
    redirectUri: env("AUTH_REDIRECT_URI"),
    authorityHost: (env("ENTRA_AUTHORITY_HOST") || "https://login.microsoftonline.com").replace(/\/+$/, ""),
  };
}

/** Sign-in can be turned off only outside production (AUTH_MODE=off). */
export function authDisabled(): boolean {
  return env("AUTH_MODE").toLowerCase() === "off" && process.env.NODE_ENV !== "production";
}

/** The secrets sign-in needs that are missing (names only). */
export function missingAuthSettings(): string[] {
  const c = authConfig();
  return ([
    ["ENTRA_CLIENT_ID", c.clientId], ["ENTRA_CLIENT_SECRET", c.clientSecret], ["ENTRA_TENANT_ID", c.tenantId],
    ["SESSION_SECRET", c.sessionSecret], ["ADMIN_CONSOLE_URL", c.adminConsoleUrl], ["ADMIN_CONSOLE_API_KEY", c.adminConsoleKey],
  ] as const).filter(([, v]) => !v).map(([name]) => name);
}

// ---------------------------------------------------------------------------------------------
// Microsoft Entra ID (OpenID Connect)
// ---------------------------------------------------------------------------------------------

export const base64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const randomToken = () => base64url(randomBytes(32));
export const pkceChallenge = (verifier: string) => base64url(createHash("sha256").update(verifier).digest());

export function authorizeUrl(opts: { redirectUri: string; state: string; nonce: string; codeVerifier: string }): string {
  const c = authConfig();
  const url = new URL(`${c.authorityHost}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/authorize`);
  url.searchParams.set("client_id", c.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", opts.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", opts.state);
  url.searchParams.set("nonce", opts.nonce);
  url.searchParams.set("code_challenge", pkceChallenge(opts.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

const IdClaims = z.object({
  oid: z.string().min(1),
  tid: z.string().min(1),
  aud: z.string().min(1),
  iss: z.string().min(1),
  exp: z.number(),
  nonce: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
  preferred_username: z.string().optional(),
  upn: z.string().optional(),
});
export type IdClaims = z.infer<typeof IdClaims>;

/**
 * Exchanges the code for tokens (server to server, over TLS, with the client secret and PKCE) and
 * checks the ID token's audience, tenant, issuer, expiry and nonce.
 */
export async function redeemCode(opts: { code: string; redirectUri: string; codeVerifier: string; nonce: string }): Promise<IdClaims> {
  const c = authConfig();
  const res = await fetch(`${c.authorityHost}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
      code_verifier: opts.codeVerifier,
      scope: "openid profile email",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { id_token?: string; error?: string; error_description?: string } | null;
  if (!res.ok || !body?.id_token) {
    throw new Error(`Microsoft sign-in failed: ${body?.error_description?.split("\n")[0] ?? body?.error ?? res.status}`);
  }
  const payload = body.id_token.split(".")[1];
  if (!payload) throw new Error("Microsoft sign-in returned an invalid ID token.");
  const claims = IdClaims.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
  const tenantOk = claims.tid.toLowerCase() === c.tenantId.toLowerCase() || !/^[0-9a-f-]{36}$/i.test(c.tenantId);
  if (claims.aud !== c.clientId) throw new Error("ID token is for another application.");
  if (!tenantOk || !claims.iss.toLowerCase().includes(claims.tid.toLowerCase())) throw new Error("ID token is from another tenant.");
  if (claims.exp * 1000 < Date.now() - 60_000) throw new Error("ID token has expired.");
  if (claims.nonce !== opts.nonce) throw new Error("ID token does not match this sign-in.");
  return claims;
}

export function logoutUrl(postLogoutRedirectUri: string): string {
  const c = authConfig();
  const url = new URL(`${c.authorityHost}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/logout`);
  url.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
  return url.toString();
}

// ---------------------------------------------------------------------------------------------
// Admin Console
// ---------------------------------------------------------------------------------------------

const AccessCheck = z.object({ allowed: z.boolean(), reason: z.string().nullable(), roles: z.array(z.string()) });

export class AccessDeniedError extends Error {}

/** Asks the Admin Console; any failure refuses sign-in (fails closed). */
export async function checkAppAccess(entraOid: string): Promise<{ access: AppAccess; roles: string[] }> {
  const c = authConfig();
  if (!c.adminConsoleUrl || !c.adminConsoleKey) throw new Error("The Admin Console connection is not set up.");
  const url = new URL("/api/access-check", c.adminConsoleUrl);
  url.searchParams.set("entraObjectId", entraOid);
  url.searchParams.set("app", c.appName);
  let res: Response;
  try {
    res = await fetch(url, { headers: { "X-API-Key": c.adminConsoleKey, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error("The Admin Console could not be reached.");
  }
  if (!res.ok) throw new Error(`The Admin Console answered ${res.status}.`);
  const parsed = AccessCheck.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new Error("The Admin Console gave an unexpected answer.");
  if (!parsed.data.allowed) throw new AccessDeniedError(parsed.data.reason || "You do not have access to the Sales Configurator.");
  return { access: accessFromAdminConsole(parsed.data.roles), roles: parsed.data.roles };
}

/** "Read / Write" (also "Sales Configurator - Read / Write", Read/Write, ReadWrite) → write; anything else ("Read Only") → read. */
export function accessFromAdminConsole(roles: string[]): AppAccess {
  return roles.some((r) => /read\s*\/?\s*write/i.test(r)) ? "write" : "read";
}

/**
 * Admin needs "Read / Write" and an email listed in SALES_CONFIGURATOR_ADMIN_EMAILS. Sales Manager needs "Read / Write"
 * and an email listed in SALES_CONFIGURATOR_MANAGER_EMAILS (Admin wins when listed in both). Everyone else: Sales.
 */
export function appRoleFor(access: AppAccess, email: string): AppRole {
  if (access !== "write") return "sales";
  const e = email.trim().toLowerCase();
  const c = authConfig();
  if (c.adminEmails.includes(e)) return "admin";
  if (c.managerEmails.includes(e)) return "manager";
  if (coordinatorGroupFor(e)) return "coordinator";
  return "sales";
}

/** Admin and Sales Manager see every RM's opportunities and proposals, and every price column. */
export const seesAll = (role: AppRole | null | undefined) => role === "admin" || role === "manager";

// ---------------------------------------------------------------------------------------------
// App user record and worker roles
// ---------------------------------------------------------------------------------------------

/** "Tait, Bobby" → "Bobby Tait", so names match CRM owners; other names unchanged. */
export function displayName(name: string | undefined, email: string): string {
  const n = (name ?? "").trim();
  const parts = n.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 2) return `${parts[1]} ${parts[0]}`;
  return n || email.split("@")[0]!;
}

/** Finds the user by email (case-insensitive), or creates them. Existing names are kept. */
export async function upsertAppUser(email: string, name: string): Promise<{ id: number; name: string }> {
  const [existing] = await db.select().from(appUsersTable).where(sql`lower(${appUsersTable.email}) = lower(${email})`).limit(1);
  if (existing) return { id: existing.id, name: existing.name };
  // A user made earlier by the "Working as" picker has no email yet: take that record over by name,
  // so their proposals and templates stay theirs.
  const [byName] = await db
    .update(appUsersTable)
    .set({ email })
    .where(sql`${appUsersTable.id} = (select id from app.app_users where coalesce(trim(email), '') = '' and lower(trim(name)) = lower(trim(${name})) order by id limit 1)`)
    .returning();
  if (byName) return { id: byName.id, name: byName.name };
  const [created] = await db.insert(appUsersTable).values({ name, email }).returning();
  return { id: created!.id, name: created!.name };
}

/**
 * Which price columns a worker role hides in the Product Database.
 *   CNRM → only China · USRM → United States and South America · UKRM / INRM → only Europe / Asia
 * Several roles: a column is shown if any role shows it. No such role (or not in the view): nothing hidden.
 */
const SHOWN_BY_ROLE: Record<string, RegionKey[]> = {
  CNRM: ["china"],
  USRM: ["unitedStates", "southAmerica"],
  UKRM: ["europeAsia"],
  INRM: ["europeAsia"],
};

export function hiddenRegionsFor(workerRoles: string[]): RegionKey[] {
  const known = workerRoles.map((r) => r.trim().toUpperCase()).filter((r) => r in SHOWN_BY_ROLE);
  if (!known.length) return [];
  const shown = new Set(known.flatMap((r) => SHOWN_BY_ROLE[r]!));
  return REGION_KEYS.filter((k) => !shown.has(k));
}

let salesUserColumns: Promise<{ email: string; roles: string } | null> | null = null;

/** d365fo.vw_sales_users: finds its email and worker-role columns once. */
function findSalesUserColumns() {
  if (!salesUserColumns) {
    salesUserColumns = pool.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'd365fo' and table_name = 'vw_sales_users'",
    ).then(({ rows }) => {
      const names = rows.map((r) => r.column_name);
      const pick = (...wanted: string[]) => names.find((n) => wanted.includes(n.toLowerCase())) ?? null;
      const email = pick("emailid", "email", "emailaddress", "primaryemail", "email_id");
      const roles = pick("workerroles", "workerrole", "worker_roles", "roles");
      if (!email || !roles) {
        console.warn(`[auth] d365fo.vw_sales_users: email or worker-role column not found (columns: ${names.join(", ") || "view missing"})`);
        return null;
      }
      return { email, roles };
    }).catch((err) => {
      salesUserColumns = null;
      throw err;
    });
  }
  return salesUserColumns;
}

/** Worker roles for this email; "CNRM, USRM" and multiple rows are both read. Empty when not found. */
export async function workerRolesFor(email: string): Promise<string[]> {
  const cols = await findSalesUserColumns();
  if (!cols) return [];
  const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const { rows } = await pool.query<{ roles: string | null }>(
    `select ${q(cols.roles)}::text as roles from d365fo.vw_sales_users where lower(trim(${q(cols.email)}::text)) = lower(trim($1))`,
    [email],
  );
  return [...new Set(rows.flatMap((r) => (r.roles ?? "").split(/[,;|\s]+/)).map((r) => r.trim()).filter(Boolean))];
}

// ---------------------------------------------------------------------------------------------
// Sessions table (express-session + connect-pg-simple)
// ---------------------------------------------------------------------------------------------

export const SESSION_SCHEMA = "app";
export const SESSION_TABLE = "user_sessions";

export async function ensureSessionTable(): Promise<void> {
  await pool.query(`create table if not exists ${SESSION_SCHEMA}.${SESSION_TABLE} (
    sid varchar primary key,
    sess json not null,
    expire timestamp(6) not null
  )`);
  await pool.query(`create index if not exists ${SESSION_TABLE}_expire_idx on ${SESSION_SCHEMA}.${SESSION_TABLE} (expire)`);
}
