import type { NextFunction, Request, RequestHandler, Response } from "express";
import connectPgSimple from "connect-pg-simple";
import session from "express-session";
import { pool } from "@workspace/db";
import { authConfig, authDisabled, ensureSessionTable, SESSION_SCHEMA, SESSION_TABLE, type SessionUser } from "../lib/auth";
import { logger } from "../lib/logger";

declare module "express-session" {
  interface SessionData {
    user?: SessionUser;
    pendingLogin?: { state: string; nonce: string; codeVerifier: string; returnTo: string; at: number };
  }
}

/** Sessions in PostgreSQL (app.user_sessions), so they survive restarts and work with several instances. */
export function sessionMiddleware(): RequestHandler {
  const PgStore = connectPgSimple(session);
  ensureSessionTable().catch((err) => logger.error({ err }, "Sessions table app.user_sessions could not be created; create it with the SQL in SIGN-IN.md"));
  // Replit's development preview runs inside a frame on replit.com: its cookie must be SameSite=None.
  const embeddedDev = process.env.NODE_ENV !== "production" && Boolean(process.env.REPLIT_DEV_DOMAIN);
  return session({
    name: "qc.sid",
    store: new PgStore({ pool, schemaName: SESSION_SCHEMA, tableName: SESSION_TABLE, createTableIfMissing: false }),
    secret: authConfig().sessionSecret || "sign-in-not-configured",
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: true,
    cookie: {
      httpOnly: true,
      maxAge: 12 * 60 * 60 * 1000,
      secure: embeddedDev ? true : "auto",
      // sameSite: embeddedDev ? "none" : "lax",
      sameSite: embeddedDev || process.env.NODE_ENV === "production" ? "none" : "lax",
    },
  });
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** POST calls that only look data up, so Read Only users may make them. */
const READ_ONLY_POSTS = [/^\/parts\/commercial-text$/, /^\/part-images\/primary$/, /^\/sales-groups\/agency-sheet-rates$/];

/** Paths that work without signing in. */
// const PUBLIC = [/^\/healthz$/, /^\/login$/, /^\/auth\/callback$/, /^\/me$/, /^\/logout$/];

  const PUBLIC = [
    /^\/healthz$/,
    /^\/login$/,
    /^\/auth\/callback$/,
    /^\/auth\/embedded-sso$/,
    /^\/me$/,
    /^\/logout$/,
  ];

export function signedInUser(res: Response): SessionUser | null {
  return (res.locals.authUser as SessionUser | undefined) ?? null;
}

/**
 * Every other /api call needs a signed-in user (401 otherwise). Read Only users may only read (403 READ_ONLY). The signed-in user's id then replaces
 * any user id the browser sends (userId, ownerUserId, actingUserId, createdByUserId, uploadedBy), so
 * nobody can act as someone else.
 */
export const requireSignIn: RequestHandler = (req, res, next) => {
  if (authDisabled() || PUBLIC.some((re) => re.test(req.path))) { next(); return; }
  const user = req.session?.user;
  if (!user) { res.status(401).json({ error: "Sign in required", code: "SIGN_IN" }); return; }
  if (user.access === "read" && !READ_METHODS.has(req.method) && !READ_ONLY_POSTS.some((re) => re.test(req.path))) {
    res.status(403).json({ error: "You have Read Only access to the Sales Configurator, so you cannot make changes.", code: "READ_ONLY" });
    return;
  }
  res.locals.authUser = user;
  bindIdentity(req, user);
  next();
};

function bindIdentity(req: Request, user: SessionUser) {
  if (req.query && "userId" in req.query) {
    Object.defineProperty(req, "query", { value: { ...req.query, userId: String(user.appUserId) }, writable: true, configurable: true });
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const key of ["userId", "ownerUserId", "actingUserId", "createdByUserId"] as const) {
      if (key in body && body[key] != null) body[key] = user.appUserId;
    }
    if ("uploadedBy" in body) body.uploadedBy = user.name;
  }
}

/** Admin only (403 for Sales). With sign-in off, the old name-based check in the routes applies. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (authDisabled()) { next(); return; }
  const user = signedInUser(res) ?? req.session?.user ?? null;
  if (!user) { res.status(401).json({ error: "Sign in required", code: "SIGN_IN" }); return; }
  if (user.role !== "admin") { res.status(403).json({ error: "Only Admin users can do this.", code: "ADMIN_ONLY" }); return; }
  next();
}

/** True when the signed-in user is Admin; null when sign-in is off (callers use their old check). */
export function isSignedInAdmin(res: Response): boolean | null {
  if (authDisabled()) return null;
  return signedInUser(res)?.role === "admin";
}
