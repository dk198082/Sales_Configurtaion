import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { appUsersTable, db, getAzureCrmPool, pool, proposalsTable } from "@workspace/db";
import { callEtoApp, EtoAppError, etoAppConfigured, etoAppUrl, type EtoFormOptions, type EtoRequestSummary } from "../lib/eto-app";
import { isProposalOrderedOrLinkedToFo, proposalLockedErrorMessage } from "../lib/proposal-lock";

/**
 * New ETO Request inside the Quote Configurator. The request is created and submitted to ART by the
 * ETO Request app (through lib/eto-app.ts); nothing is written to the ETO tables from here.
 */
const router: IRouter = Router();

// source=quote-configurator: after signing in to the ETO app, the user comes back to this request.
const linkFor = (id: number) => `${etoAppUrl()}/eto-requests/${id}?source=quote-configurator`;

function sendError(res: import("express").Response, err: unknown, next: (err: unknown) => void) {
  if (err instanceof EtoAppError) {
    res.status(err.status).json({ error: err.message, ...(err.body && typeof err.body === "object" ? { code: (err.body as { code?: string }).code, existing: (err.body as { existing?: EtoRequestSummary[] }).existing?.map((e) => ({ ...e, url: linkFor(e.id) })) } : {}) });
    return;
  }
  next(err);
}

/** The form's choices, from the ETO app, so both forms always match. */
let formCache: { at: number; value: EtoFormOptions } | null = null;
router.get("/eto/form", async (_req, res, next) => {
  try {
    if (!formCache || Date.now() - formCache.at > 10 * 60_000) {
      formCache = { at: Date.now(), value: await callEtoApp<EtoFormOptions>("/eto-form") };
    }
    res.json({ ...formCache.value, etoAppUrl: etoAppUrl(), configured: etoAppConfigured() });
  } catch (err) {
    sendError(res, err, next);
  }
});

/** ETO requests submitted by the active user (read-only lookup from crm.eto_requests). */
router.get("/eto/requests/mine", async (req, res, next) => {
  try {
    const rawUserId = Number(req.query.userId);
    let email = typeof req.query.email === "string" ? req.query.email.trim() : "";
    if (!email && Number.isInteger(rawUserId) && rawUserId > 0) {
      const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, rawUserId)).limit(1);
      email = user?.email?.trim() ?? "";
    }
    if (!email) {
      res.json({ items: [], noEmail: true });
      return;
    }
    const crmPool = getAzureCrmPool() ?? pool;
    const result = await crmPool.query<{
      id: number;
      eto_number: string | null;
      customer_name: string | null;
      quote_number: string | null;
      stage: string | null;
      request_type: string | null;
      machine_type: string | null;
      custom_details: string | null;
      created_at: Date | string;
    }>(
      `SELECT r.id, r.eto_number, r.customer_name, r.quote_number, r.stage,
              r.request_type, r.machine_type, r.custom_details, r.created_at
         FROM crm.eto_requests r
         JOIN crm.eto_users u ON u.id = r.submitted_by_id
        WHERE LOWER(TRIM(u.email)) = LOWER(TRIM($1))
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT 100`,
      [email],
    );
    res.json({
      items: result.rows.map((row) => ({
        id: row.id,
        etoNumber: row.eto_number,
        customerName: row.customer_name ?? "",
        quoteNumber: row.quote_number ?? "",
        stage: row.stage ?? "draft",
        requestType: row.request_type ?? "",
        machineType: row.machine_type ?? "",
        customDetails: row.custom_details ?? "",
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        url: linkFor(row.id),
      })),
      noEmail: false,
    });
  } catch (err) {
    sendError(res, err, next);
  }
});

/** ETO requests made for this proposal number (shown on the proposal). */
router.get("/eto/requests", async (req, res, next) => {
  try {
    const quoteNumber = String(req.query.quoteNumber ?? "").trim();
    if (!quoteNumber) { res.status(400).json({ error: "quoteNumber is required" }); return; }
    if (!etoAppConfigured()) { res.json({ items: [], configured: false }); return; }
    const { items } = await callEtoApp<{ items: EtoRequestSummary[] }>(`/eto-requests?quoteNumber=${encodeURIComponent(quoteNumber)}`);
    res.json({ items: items.map((e) => ({ ...e, url: linkFor(e.id) })), configured: true });
  } catch (err) {
    sendError(res, err, next);
  }
});

/**
 * Create + submit to ART. The proposal must be saved first. Quote Number is always the proposal number,
 * and the sales person is the user who created the proposal (or the given user for an old proposal
 * without a creator).
 */
router.post("/eto/requests", async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { proposalId?: unknown; userId?: unknown; allowDuplicate?: unknown; request?: Record<string, unknown> };
    const proposalId = Number(body.proposalId);
    if (!Number.isInteger(proposalId) || proposalId <= 0 || !body.request || typeof body.request !== "object") {
      res.status(400).json({ error: "proposalId and request are required" });
      return;
    }
    const [proposal] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, proposalId)).limit(1);
    if (!proposal) { res.status(404).json({ error: "Proposal not found" }); return; }
    if (isProposalOrderedOrLinkedToFo(proposal)) {
      res.status(409).json({ error: proposalLockedErrorMessage(proposal), locked: true });
      return;
    }

    const creatorId = proposal.createdByUserId ?? (Number.isInteger(Number(body.userId)) ? Number(body.userId) : null);
    const [creator] = creatorId ? await db.select().from(appUsersTable).where(eq(appUsersTable.id, creatorId)).limit(1) : [];
    const email = creator?.email?.trim();
    if (!email) {
      res.status(422).json({
        error: creator
          ? `${creator.name} has no email address in the Quote Configurator. Add it under Users, then try again.`
          : "This proposal has no creating user, so the ETO sales person is unknown.",
        code: "NO_SALES_EMAIL",
      });
      return;
    }

    const proposalUrl = typeof req.get("origin") === "string" && /^https?:\/\//.test(req.get("origin")!)
      ? `${req.get("origin")}/proposals/${proposal.id}`
      : undefined;
    const created = await callEtoApp<EtoRequestSummary & { customerName: string; quoteNumber: string; submittedBy: { name: string; email: string } }>(
      "/eto-requests",
      {
        method: "POST",
        body: {
          salesPersonEmail: email,
          allowDuplicate: body.allowDuplicate === true,
          proposal: { id: proposal.id, number: proposal.proposalNumber, ...(proposalUrl ? { url: proposalUrl } : {}) },
          request: { ...body.request, quoteNumber: proposal.proposalNumber },
        },
      },
    );
    req.log?.info({ proposalId, etoId: created.id, etoNumber: created.etoNumber }, "ETO request created");
    res.status(201).json({ ...created, url: linkFor(created.id) });
  } catch (err) {
    sendError(res, err, next);
  }
});

/**
 * ETO Requests pages (read-only): passed to the ETO app's own list and detail, as the Quote
 * Configurator user (by email) with the Sales view. Same paths the ETO app allows for this.
 */
const READ_PATHS = [
  /^\/users$/,
  /^\/eto-requests$/,
  /^\/eto-requests\/\d+$/,
  /^\/eto-requests\/\d+\/(?:comments|transitions|attachments|art-final-output|detail-changes)$/,
  /^\/eto-requests\/\d+\/attachments\/\d+\/download$/,
];
const LIST_PARAMS = new Set([
  "page", "limit", "archive", "columnFilters", "sortBy", "sortDirection", "personalView", "stage",
  "assigneeId", "overdue", "splitOnly", "splitFamilyId", "search", "recordKey",
]);

router.get(/^\/eto\/read(\/.*)$/, async (req, res, next) => {
  try {
    const path = (req.params as Record<string, string>)[0] ?? "";
    if (!READ_PATHS.some((re) => re.test(path))) { res.status(404).json({ error: "Not found" }); return; }
    const userId = Number(req.query.userId);
    const [user] = Number.isInteger(userId) && userId > 0
      ? await db.select().from(appUsersTable).where(eq(appUsersTable.id, userId)).limit(1)
      : [];
    if (!user) { res.status(400).json({ error: "Choose who you are working as first.", code: "NO_USER" }); return; }
    if (!user.email?.trim()) {
      res.status(422).json({ error: `${user.name} has no email address in the Quote Configurator. Add it under Users to see ETO requests.`, code: "NO_SALES_EMAIL" });
      return;
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query)) {
      if (LIST_PARAMS.has(key) && typeof value === "string") query.set(key, value);
    }
    const qs = query.toString();
    const body = await callEtoApp<unknown>(`/read${path}${qs ? `?${qs}` : ""}`, { headers: { "x-eto-user-email": user.email.trim() } });
    // Keep sign-in ids and storage keys of the ETO app out of the browser.
    const clean = path === "/users" && Array.isArray(body)
      ? body.map((u: Record<string, unknown>) => ({ id: u.id, name: u.name, email: u.email, role: u.role }))
      : /\/attachments$/.test(path) && Array.isArray(body)
        ? body.map(({ storageKey: _storageKey, ...rest }: Record<string, unknown>) => rest)
        : /\/download$/.test(path) && body && typeof (body as { url?: unknown }).url === "string" && (body as { url: string }).url.startsWith("/")
          // The ETO app answers with a short-lived signed link on its own site; make it a full address.
          ? { url: `${etoAppUrl()}${(body as { url: string }).url}` }
          : body;
    res.set("Cache-Control", "no-store").json(clean);
  } catch (err) {
    sendError(res, err, next);
  }
});

export default router;
