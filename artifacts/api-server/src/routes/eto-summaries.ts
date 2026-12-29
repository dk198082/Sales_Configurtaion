/**
 * ETO Request summaries on proposals.
 *
 * POST /api/proposals/:id/eto-summaries attaches one PDF per ETO request of the proposal
 * ("ETO Summary ETO-0042.pdf"), made from the ETO app's data, so it is kept with the proposal and sent to the
 * F&O sales order with the other attachments. It runs by itself when an order is started (Create Order) and
 * after Finalize & Accept, and from the ETO Requests box on the proposal. A summary already attached is
 * replaced, so the newest ETO data goes to the order.
 *
 * The proposal's ETO requests: those whose Quote Number is the proposal number, and the ETO numbers on the
 * proposal's ETO lines. Drafts are skipped; Declined, Lost and Abandoned requests are skipped unless one of
 * the proposal's lines uses them. Read from the ETO app as the proposal's creator (the salesperson who raised
 * the request), else as the signed-in user; both must be ETO users with the Sales role.
 */
import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { appUsersTable, db, proposalAttachmentsTable, proposalRevisionsTable, proposalsTable } from "@workspace/db";
import { callEtoApp, EtoAppError, etoAppConfigured, type EtoRequestSummary } from "../lib/eto-app";
import {
  blobNameFor, blobStorageConfigured, deleteAttachmentBlob, newAttachmentUpload, uploadAttachmentBuffer,
} from "../lib/attachment-storage";
import { buildEtoSummaryPdf, etoNumbersOnLines, etoSummaryFileName, type EtoSummaryFinal, type EtoSummaryRequest } from "../lib/eto-summary";
import { signedInUser } from "../middlewares/auth";
import {
  applyEtoFinalToItems, ETO_FINAL_STAGES, proposalTotals, type EtoFinalData, type EtoLineChange, type EtoLineSkip,
} from "../lib/eto-lines";
import { logger } from "../lib/logger";
import { isProposalOrderedOrLinkedToFo, proposalLockedErrorMessage } from "../lib/proposal-lock";

const router: IRouter = Router();

const SKIP_STAGES = new Set(["draft", "declined", "lost", "closed", "abandoned"]);

export type EtoSummaryResult = {
  configured: boolean;
  /** unchanged: the summary already attached was still up to date, so it was kept as it is (no new file). */
  attached: { etoNumber: string; fileName: string; attachmentId: number; replaced: boolean; unchanged?: boolean }[];
  skipped: { etoNumber: string; reason: string }[];
  /** ETO lines updated from the ART final output (price, lead time, description) before the summaries were made. */
  lines?: EtoLineSyncResult;
  error?: string;
};

export type EtoLineSyncResult = {
  configured: boolean;
  changes: EtoLineChange[];
  skipped: EtoLineSkip[];
  error?: string;
};

const parse = <T>(json: string | null | undefined, fallback: T): T => {
  try { return json ? (JSON.parse(json) as T) : fallback; } catch { return fallback; }
};

/**
 * One run at a time per proposal and kind: a second call while one runs (page open, Finalize & Accept and
 * Create Order can overlap) gets the same answer instead of writing the same lines or files again.
 */
const inFlight = new Map<string, Promise<unknown>>();
function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const started = run().finally(() => inFlight.delete(key));
  inFlight.set(key, started);
  return started;
}

/** Readers the ETO app accepted recently (10 minutes), so each run does not ask again. */
const acceptedReaders = new Map<string, number>();
const READER_TTL_MS = 10 * 60_000;

/** The summary last attached per proposal and file: the ETO data it was made from, and its attachment. */
const summaryMade = new Map<string, { hash: string; attachmentId: number }>();

/** Runs fn over the items, at most `limit` at a time, keeping the order of the results. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); }
  }));
  return out;
}

async function readAs<T>(email: string, path: string): Promise<T | null> {
  try {
    return await callEtoApp<T>(`/read${path}`, { headers: { "x-eto-user-email": email } });
  } catch (err) {
    if (err instanceof EtoAppError && err.status === 404) return null;
    throw err;
  }
}

/** The email that reads the ETO app for this proposal: its creator, else the signed-in user; the first the ETO app accepts. */
async function etoReaderFor(proposal: typeof proposalsTable.$inferSelect, signedInEmail: string | null): Promise<{ reader: string; error?: string }> {
  let email = "";
  if (proposal.createdByUserId) {
    const [creator] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, proposal.createdByUserId)).limit(1);
    email = creator?.email?.trim() ?? "";
  }
  const readers = [...new Set([email, signedInEmail?.trim() ?? ""].filter(Boolean))];
  if (!readers.length) return { reader: "", error: "Neither the proposal's creator nor you has an email address to read the ETO app with." };
  let readError = "";
  for (const r of readers) {
    if ((acceptedReaders.get(r) ?? 0) > Date.now()) return { reader: r };
  }
  for (const r of readers) {
    try {
      await readAs(r, "/users");
      acceptedReaders.set(r, Date.now() + READER_TTL_MS);
      return { reader: r };
    } catch (err) { readError = err instanceof Error ? err.message : String(err); }
  }
  return { reader: "", error: readError || "The ETO app did not accept the reader." };
}

/**
 * Writes the ART final output (Price, Lead Time, Description) into the proposal's ETO lines once the ETO request
 * has passed the Final ART Review. Only lines whose values differ are changed, together with the saved totals of
 * the proposal and of its current revision. Never throws for one bad request.
 */
export function syncEtoLines(proposalId: number, signedInEmail: string | null): Promise<EtoLineSyncResult> {
  return once(`sync:${proposalId}`, () => syncEtoLinesNow(proposalId, signedInEmail));
}

async function syncEtoLinesNow(proposalId: number, signedInEmail: string | null): Promise<EtoLineSyncResult> {
  const result: EtoLineSyncResult = { configured: etoAppConfigured(), changes: [], skipped: [] };
  if (!result.configured) return result;
  const [proposal] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, proposalId)).limit(1);
  if (!proposal) throw Object.assign(new Error("Proposal not found."), { status: 404 });
  if (isProposalOrderedOrLinkedToFo(proposal)) return result; // ordered proposals never change
  const items = parse<unknown[]>(proposal.itemsJson, []);
  const onLines = etoNumbersOnLines(items);
  if (!onLines.length) return result;

  let requests: EtoRequestSummary[] = [];
  try {
    ({ items: requests } = await callEtoApp<{ items: EtoRequestSummary[] }>(`/eto-requests?quoteNumber=${encodeURIComponent(proposal.proposalNumber)}`));
  } catch (err) {
    return { ...result, error: err instanceof Error ? err.message : "The ETO Request app could not be read." };
  }
  const { reader, error } = await etoReaderFor(proposal, signedInEmail);
  if (!reader) return { ...result, error };

  const finals = new Map<string, EtoFinalData>();
  await mapLimit(onLines, 4, async (n) => {
    try {
      let hit = requests.find((r) => r.etoNumber?.toUpperCase() === n) ?? null;
      if (!hit) {
        const list = await readAs<{ items?: EtoRequestSummary[] } | EtoRequestSummary[]>(reader, `/eto-requests?search=${encodeURIComponent(n)}&limit=20`);
        hit = (Array.isArray(list) ? list : list?.items ?? []).find((r) => r.etoNumber?.toUpperCase() === n) ?? null;
      }
      if (!hit) { result.skipped.push({ etoNumber: n, reason: "Not found in the ETO Request app." }); return; }
      const stage = String(hit.stage);
      if (!ETO_FINAL_STAGES.has(stage)) { finals.set(n, { etoNumber: n, stage }); return; }
      const final = await readAs<EtoSummaryFinal>(reader, `/eto-requests/${hit.id}/art-final-output`);
      if (!final) { result.skipped.push({ etoNumber: n, reason: "ART has not entered the final output yet." }); return; }
      finals.set(n, { etoNumber: n, stage, ...final });
    } catch (err) {
      result.skipped.push({ etoNumber: n, reason: err instanceof Error ? err.message : "Could not be read." });
    }
  });

  const applied = applyEtoFinalToItems(items, proposal.priceListId, finals);
  result.skipped.push(...applied.skipped);
  if (!applied.changes.length) return result;

  const itemsJson = JSON.stringify(applied.items);
  const totalsJson = JSON.stringify(proposalTotals(applied.items, proposal.priceListId));
  await db.update(proposalsTable).set({ itemsJson, totalsJson, updatedAt: new Date() }).where(eq(proposalsTable.id, proposalId));
  await db.update(proposalRevisionsTable).set({ itemsJson, totalsJson })
    .where(and(eq(proposalRevisionsTable.proposalId, proposalId), eq(proposalRevisionsTable.revisionId, proposal.revisionId)));
  logger.info({ proposalId, changes: applied.changes }, "ETO lines updated from the ART final output");
  result.changes = applied.changes;
  return result;
}

/** Attaches (or refreshes) the ETO summaries of one proposal. Never throws for one bad request. */
export function attachEtoSummaries(
  proposalId: number, signedInEmail: string | null, uploadedBy: string | null, options: { syncLines?: boolean } = {},
): Promise<EtoSummaryResult> {
  return once(`attach:${proposalId}`, () => attachEtoSummariesNow(proposalId, signedInEmail, uploadedBy, options.syncLines !== false));
}

async function attachEtoSummariesNow(proposalId: number, signedInEmail: string | null, uploadedBy: string | null, syncLines: boolean): Promise<EtoSummaryResult> {
  const result: EtoSummaryResult = { configured: etoAppConfigured(), attached: [], skipped: [] };
  if (!result.configured) return result;
  const [proposal] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, proposalId)).limit(1);
  if (!proposal) throw Object.assign(new Error("Proposal not found."), { status: 404 });
  if (isProposalOrderedOrLinkedToFo(proposal)) {
    throw Object.assign(new Error(proposalLockedErrorMessage(proposal)), { status: 409 });
  }
  // ETO lines first take the ART final output, so the order gets the final price, lead time and description.
  if (syncLines) result.lines = await syncEtoLines(proposalId, signedInEmail).catch((err: unknown) => ({
    configured: true, changes: [], skipped: [], error: err instanceof Error ? err.message : "ETO lines could not be updated.",
  }));
  if (!blobStorageConfigured()) {
    return { ...result, error: "Azure Blob Storage is not set up (AZURE_STORAGE_*), so ETO summaries cannot be attached." };
  }

  const [fresh] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, proposalId)).limit(1);

  const onLines = etoNumbersOnLines(parse<unknown[]>((fresh ?? proposal).itemsJson, []));
  let requests: EtoRequestSummary[] = [];
  try {
    ({ items: requests } = await callEtoApp<{ items: EtoRequestSummary[] }>(`/eto-requests?quoteNumber=${encodeURIComponent(proposal.proposalNumber)}`));
  } catch (err) {
    return { ...result, error: err instanceof Error ? err.message : "The ETO Request app could not be read." };
  }

  // Who reads the ETO app: the proposal's creator, else the signed-in user (the first the ETO app accepts).
  const { reader, error: readerError } = await etoReaderFor(proposal, signedInEmail);
  if (!reader) return { ...result, error: readerError };

  // ETO numbers on lines that were raised under another proposal number.
  for (const n of onLines) {
    if (requests.some((r) => r.etoNumber?.toUpperCase() === n)) continue;
    try {
      const list = await readAs<{ items?: (EtoRequestSummary & { etoNumber?: string | null })[] } | (EtoRequestSummary & { etoNumber?: string | null })[]>(
        reader, `/eto-requests?search=${encodeURIComponent(n)}&limit=20`);
      const items = Array.isArray(list) ? list : list?.items ?? [];
      const hit = items.find((r) => r.etoNumber?.toUpperCase() === n);
      if (hit) requests.push(hit);
      else result.skipped.push({ etoNumber: n, reason: "Not found in the ETO Request app." });
    } catch (err) {
      result.skipped.push({ etoNumber: n, reason: err instanceof Error ? err.message : "Could not be read." });
    }
  }

  const existing = await db.select().from(proposalAttachmentsTable).where(eq(proposalAttachmentsTable.proposalId, proposalId));
  const todo = requests.filter((r) => {
    const label = r.etoNumber?.trim() || `Draft #${r.id}`;
    const usedOnLine = Boolean(r.etoNumber && onLines.includes(r.etoNumber.toUpperCase()));
    if (!r.etoNumber || (SKIP_STAGES.has(String(r.stage)) && !usedOnLine)) {
      result.skipped.push({ etoNumber: label, reason: !r.etoNumber ? "Draft (not submitted yet)." : `Stage ${r.stage}.` });
      return false;
    }
    return true;
  });
  let changed = false;
  // The requests are read at the same time (at most 4), not one after another.
  await mapLimit(todo, 4, async (r) => {
    const label = r.etoNumber?.trim() || `Draft #${r.id}`;
    try {
      const [detail, final] = await Promise.all([
        readAs<EtoSummaryRequest>(reader, `/eto-requests/${r.id}`),
        readAs<EtoSummaryFinal>(reader, `/eto-requests/${r.id}/art-final-output`),
      ]);
      if (!detail) { result.skipped.push({ etoNumber: label, reason: "Not found in the ETO Request app." }); return; }
      const fileName = etoSummaryFileName({ id: r.id, etoNumber: detail.etoNumber ?? r.etoNumber });
      const old = existing.filter((a) => a.fileName.toLowerCase() === fileName.toLowerCase());
      // Same ETO data as the summary already attached: keep that file (nothing to make or upload).
      const hash = createHash("sha256").update(JSON.stringify({ detail, final, stage: r.stage })).digest("hex");
      const cacheKey = `${proposalId}|${fileName.toLowerCase()}`;
      const made = summaryMade.get(cacheKey);
      if (made && made.hash === hash && old.length === 1 && old[0]!.id === made.attachmentId) {
        result.attached.push({ etoNumber: label, fileName, attachmentId: made.attachmentId, replaced: false, unchanged: true });
        return;
      }
      const pdf = buildEtoSummaryPdf({ ...detail, id: r.id, etoNumber: detail.etoNumber ?? r.etoNumber, stage: detail.stage ?? r.stage }, final);
      const upload = newAttachmentUpload(proposalId, fileName);
      await uploadAttachmentBuffer(upload.blobName, pdf, "application/pdf");
      const [created] = await db.insert(proposalAttachmentsTable).values({
        proposalId, storagePath: upload.objectPath, fileName, contentType: "application/pdf", sizeBytes: pdf.length,
        uploadedBy: uploadedBy ?? "ETO summary (automatic)",
      }).returning();
      // The new summary replaces older ones of the same request.
      if (old.length) {
        await db.delete(proposalAttachmentsTable).where(and(eq(proposalAttachmentsTable.proposalId, proposalId), inArray(proposalAttachmentsTable.id, old.map((a) => a.id))));
        for (const a of old) {
          const blob = blobNameFor(a.storagePath, proposalId);
          if (blob) await deleteAttachmentBlob(blob).catch((err) => logger.warn({ err, blob }, "Old ETO summary blob not deleted"));
        }
      }
      summaryMade.set(cacheKey, { hash, attachmentId: created!.id });
      changed = true;
      result.attached.push({ etoNumber: label, fileName, attachmentId: created!.id, replaced: old.length > 0 });
    } catch (err) {
      logger.warn({ err, proposalId, eto: label }, "ETO summary not attached");
      result.skipped.push({ etoNumber: label, reason: err instanceof Error ? err.message : "Could not be attached." });
    }
  });
  if (changed) await db.update(proposalsTable).set({ updatedAt: new Date() }).where(eq(proposalsTable.id, proposalId));
  return result;
}

router.post("/proposals/:id/eto-lines/sync", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(404).json({ error: "Proposal not found." }); return; }
    res.json(await syncEtoLines(id, signedInUser(res)?.email ?? null));
  } catch (err) {
    if ((err as { status?: number }).status === 404) { res.status(404).json({ error: "Proposal not found." }); return; }
    next(err);
  }
});

router.post("/proposals/:id/eto-summaries", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(404).json({ error: "Proposal not found." }); return; }
    const user = signedInUser(res);
    res.json(await attachEtoSummaries(id, user?.email ?? null, user?.name ? `${user.name} (ETO summary)` : null,
      { syncLines: req.query.sync !== "0" }));
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) { res.status(404).json({ error: "Proposal not found." }); return; }
    if (status === 409) { res.status(409).json({ error: err instanceof Error ? err.message : "Proposal is ordered and locked.", locked: true }); return; }
    next(err);
  }
});

export default router;
