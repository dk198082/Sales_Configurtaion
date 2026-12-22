import { Router, type IRouter, type Request } from "express";
import {
  AccessDeniedError,
  authConfig,
  authDisabled,
  authorizeUrl,
  appRoleFor,
  checkAppAccess,
  displayName,
  hiddenRegionsFor,
  logoutUrl,
  missingAuthSettings,
  randomToken,
  redeemCode,
  upsertAppUser,
  workerRolesFor,
  type SessionUser,
} from "../lib/auth";
import { logger } from "../lib/logger";
import { createHmac, timingSafeEqual } from "node:crypto";
import { pool } from "@workspace/db";
import { verifyAndConsumeEmbeddedToken } from "../lib/embedded-sso";


/** /api/login, /api/auth/callback, /api/me, /api/logout. See lib/auth.ts. */
const router: IRouter = Router();

type EmbeddedSsoPayload = {
  iss: string;
  aud: string;
  sub: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
  nonce: string;
};

function verifyEmbeddedSsoToken(token: unknown): EmbeddedSsoPayload | null {
  if (typeof token !== "string" || token.length > 8192) return null;

  const secret = process.env.EMBEDDED_SSO_SECRET;
  if (!secret) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, encodedSignature] = parts;
  if (!encodedPayload || !encodedSignature) return null;

  const expected = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();

  let supplied: Buffer;
  let payload: EmbeddedSsoPayload;

  try {
    supplied = Buffer.from(encodedSignature, "base64url");
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as EmbeddedSsoPayload;
  } catch {
    return null;
  }

  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    payload.iss !== "workspace" ||
    payload.aud !== "standalone-management" ||
    typeof payload.sub !== "string" ||
    !payload.sub.trim() ||
    typeof payload.email !== "string" ||
    !payload.email.trim() ||
    typeof payload.name !== "string" ||
    !payload.name.trim() ||
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp) ||
    payload.iat > now + 5 ||
    payload.exp <= now ||
    payload.exp <= payload.iat ||
    payload.exp - payload.iat > 60 ||
    typeof payload.nonce !== "string" ||
    !/^[a-f0-9]{32}$/i.test(payload.nonce)
  ) {
    return null;
  }

  return payload;
}

async function consumeEmbeddedSsoNonce(
  nonce: string,
  expiresAt: number,
): Promise<boolean> {
  await pool.query(`
    create table if not exists app.embedded_sso_nonces (
      nonce varchar primary key,
      expires_at timestamptz not null
    )
  `);

  await pool.query(
    `delete from app.embedded_sso_nonces where expires_at < now()`,
  );

  const result = await pool.query(
    `insert into app.embedded_sso_nonces (nonce, expires_at)
     values ($1, $2)
     on conflict (nonce) do nothing
     returning nonce`,
    [nonce, new Date(expiresAt * 1000)],
  );

  return result.rowCount === 1;
}

/** Only a path on this site ("/proposals/12"), never another site. */
export function safeReturnTo(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value.slice(0, 500) : "/";
}

function siteOrigin(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

function redirectUri(req: Request): string {
  return authConfig().redirectUri || `${siteOrigin(req)}/api/auth/callback`;
}

function page(title: string, message: string, retry = true): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f4f4f2;color:#10231d;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:460px;background:#fff;border:1px solid #d9dcd8;border-radius:8px;padding:28px}h1{font-size:20px;margin:0 0 8px}a{color:#0a5c41}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(message)}</p>${retry ? '<p><a href="/">Back to the Sales Configurator</a></p>' : ""}</main></body></html>`;
}

/**
 * At most every 30 minutes: asks the Admin Console again (so a changed level or removed access takes effect
 * without signing out) and re-reads worker roles. Returns null when the Admin Console now refuses access.
 * If the Admin Console or the view cannot be reached, the last answer is kept.
 */
export async function refreshSessionUser(user: SessionUser): Promise<SessionUser | null> {
  if (Date.now() - user.checkedAt < 30 * 60_000) return user;
  let next: SessionUser = { ...user, checkedAt: Date.now() };
  try {
    const { access } = await checkAppAccess(user.entraOid);
    next = { ...next, access, role: appRoleFor(access, user.email) };
  } catch (err) {
    if (err instanceof AccessDeniedError) return null;
    logger.warn({ err }, "Admin Console could not be asked again; keeping the last access level");
  }
  try {
    next = { ...next, workerRoles: await workerRolesFor(user.email) };
  } catch (err) {
    logger.warn({ err }, "Worker roles could not be re-read; keeping the last ones");
  }
  return { ...next, hiddenRegions: next.role === "admin" ? [] : hiddenRegionsFor(next.workerRoles) };
}

router.get("/login", (req, res) => {
  if (authDisabled()) { res.redirect(safeReturnTo(req.query.returnTo)); return; }
  const missing = missingAuthSettings();
  if (missing.length) {
    res.status(503).type("html").send(page("Sign-in is not set up", `These secrets are missing: ${missing.join(", ")}.`, false));
    return;
  }
  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();
  req.session.pendingLogin = { state, nonce, codeVerifier, returnTo: safeReturnTo(req.query.returnTo), at: Date.now() };
  req.session.save((err) => {
    if (err) { res.status(500).type("html").send(page("Sign-in failed", "The sign-in could not be started. Please try again.")); return; }
    res.redirect(authorizeUrl({ redirectUri: redirectUri(req), state, nonce, codeVerifier }));
  });
});

router.get("/auth/callback", async (req, res) => {
  const pending = req.session.pendingLogin;
  const fail = (status: number, title: string, message: string) => res.status(status).type("html").send(page(title, message));
  if (typeof req.query.error === "string") {
    fail(401, "Sign-in cancelled", String(req.query.error_description ?? req.query.error).split("\n")[0]!);
    return;
  }
  if (!pending || typeof req.query.state !== "string" || req.query.state !== pending.state || Date.now() - pending.at > 15 * 60_000) {
    fail(400, "Sign-in expired", "This sign-in link has expired or was already used. Please sign in again.");
    return;
  }
  if (typeof req.query.code !== "string") { fail(400, "Sign-in failed", "Microsoft did not return a sign-in code."); return; }
  try {
    const claims = await redeemCode({ code: req.query.code, redirectUri: redirectUri(req), codeVerifier: pending.codeVerifier, nonce: pending.nonce });
    const email = (claims.email || claims.preferred_username || claims.upn || "").trim().toLowerCase();
    if (!email.includes("@")) { fail(403, "No email address", "Your Microsoft account has no email address, so it cannot be used here."); return; }
    const { access } = await checkAppAccess(claims.oid);
    const role = appRoleFor(access, email);
    const appUser = await upsertAppUser(email, displayName(claims.name, email));
    let workerRoles: string[] = [];
    try {
      workerRoles = await workerRolesFor(email);
    } catch (err) {
      logger.warn({ err }, "d365fo.vw_sales_users could not be read at sign-in; no price columns hidden");
    }
    const user: SessionUser = {
      appUserId: appUser.id,
      entraOid: claims.oid,
      email,
      name: appUser.name,
      role,
      access,
      workerRoles,
      hiddenRegions: role === "admin" ? [] : hiddenRegionsFor(workerRoles),
      checkedAt: Date.now(),
    };
    const returnTo = pending.returnTo;
    // New session id after sign-in (prevents session fixation).
    req.session.regenerate((err) => {
      if (err) { fail(500, "Sign-in failed", "Your session could not be created. Please try again."); return; }
      req.session.user = user;
      req.session.save((saveErr) => {
        if (saveErr) { fail(500, "Sign-in failed", "Your session could not be saved. Please try again."); return; }
        logger.info({ appUserId: user.appUserId, role: user.role, access: user.access, workerRoles }, "User signed in");
        res.redirect(returnTo);
      });
    });
  } catch (err) {
    if (err instanceof AccessDeniedError) { fail(403, "No access", err.message); return; }
    logger.error({ err }, "Sign-in failed");
    fail(502, "Sign-in failed", err instanceof Error ? err.message : "Please try again.");
  }
});


router.get("/auth/embedded-sso", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

  try {
    const payload = await verifyAndConsumeEmbeddedToken(req.query.token);

    const { access } = await checkAppAccess(payload.sub);
    const role = appRoleFor(access, payload.email);

    const appUser = await upsertAppUser(
      payload.email,
      displayName(payload.name, payload.email),
    );

    let workerRoles: string[] = [];

    try {
      workerRoles = await workerRolesFor(payload.email);
    } catch (err) {
      logger.warn({ err }, "Could not load worker roles during embedded SSO");
    }

    const user: SessionUser = {
      appUserId: appUser.id,
      entraOid: payload.sub,
      email: payload.email,
      name: appUser.name,
      role,
      access,
      workerRoles,
      hiddenRegions: role === "admin" ? [] : hiddenRegionsFor(workerRoles),
      checkedAt: Date.now(),
    };

    const returnTo = safeReturnTo(req.query.returnTo);

    req.session.regenerate((err) => {
      if (err) {
        logger.error({ err }, "Embedded SSO session regeneration failed");
        res.status(500).send("Could not create application session");
        return;
      }

      req.session.user = user;

      req.session.save((saveErr) => {
        if (saveErr) {
          logger.error({ err: saveErr }, "Embedded SSO session save failed");
          res.status(500).send("Could not save application session");
          return;
        }

        logger.info({ email: user.email }, "User signed in through embedded SSO");
        res.redirect(returnTo);
      });
    });
  } catch (err) {
    logger.warn({ err }, "Embedded SSO authentication failed");
    res.status(401).send("Embedded sign-in failed. Please return to the Workspace and try again.");
  }
});

router.get("/me", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (authDisabled()) { res.json({ authMode: "off" }); return; }
  const current = req.session.user;
  if (!current) { res.status(401).json({ error: "Sign in required", code: "SIGN_IN" }); return; }
  const user = await refreshSessionUser(current);
  if (!user) {
    req.session.destroy(() => res.status(401).json({ error: "Your access to the Sales Configurator was removed.", code: "SIGN_IN" }));
    return;
  }
  if (user !== current) req.session.user = user;
  res.json({
    authMode: "entra",
    id: user.appUserId,
    name: user.name,
    email: user.email,
    role: user.role,
    access: user.access ?? "write",
    workerRoles: user.workerRoles,
    hiddenRegions: user.hiddenRegions,
  });
});


router.post("/logout", (req, res) => {
  const back = `${siteOrigin(req)}/`;
  req.session.destroy(() => {
    res.clearCookie("qc.sid", { path: "/" });
    const tenant = authConfig().tenantId;
    res.json({ redirect: tenant && !authDisabled() ? logoutUrl(back) : "/" });
  });
});

export default router;
