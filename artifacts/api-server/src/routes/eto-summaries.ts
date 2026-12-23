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
import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { appUsersTable, db, proposalAttachmentsTable, proposalsTable } from "@workspace/db";
import { callEtoApp, EtoAppError, etoAppConfigured, type EtoRequestSummary } from "../lib/eto-app";
import {
  blobNameFor, blobStorageConfigured, deleteAttachmentBlob, newAttachmentUpload, uploadAttachmentBuffer,
} from "../lib/attachment-storage";
import { buildEtoSummaryPdf, etoNumbersOnLines, etoSummaryFileName, type EtoSummaryFinal, type EtoSummaryRequest } from "../lib/eto-summary";
import { signedInUser } from "../middlewares/auth";
import { logger } from "../lib/logger";
import { isProposalOrderedOrLinkedToFo, proposalLockedErrorMessage } from "../lib/proposal-lock";

const router: IRouter = Router();

const SKIP_STAGES = new Set(["draft", "declined", "lost", "closed", "abandoned"]);

export type EtoSummaryResult = {
  configured: boolean;
  attached: { etoNumber: string; fileName: string; attachmentId: number; replaced: boolean }[];
  skipped: { etoNumber: string; reason: string }[];
  error?: string;
};

const parse = <T>(json: string | null | undefined, fallback: T): T => {
  try { return json ? (JSON.parse(json) as T) : fallback; } catch { return fallback; }
};

async function readAs<T>(email: string, path: string): Promise<T | null> {
  try {
    return await callEtoApp<T>(`/read${path}`, { headers: { "x-eto-user-email": email } });
  } catch (err) {
    if (err instanceof EtoAppError && err.status === 404) return null;
    throw err;
  }
}

/** Attaches (or refreshes) the ETO summaries of one proposal. Never throws for one bad request. */
export async function attachEtoSummaries(proposalId: number, signedInEmail: string | null, uploadedBy: string | null): Promise<EtoSummaryResult> {
  const result: EtoSummaryResult = { configured: etoAppConfigured(), attached: [], skipped: [] };
  if (!result.configured) return result;
  const [proposal] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, proposalId)).limit(1);
  if (!proposal) throw Object.assign(new Error("Proposal not found."), { status: 404 });
  if (isProposalOrderedOrLinkedToFo(proposal)) {
    throw Object.assign(new Error(proposalLockedErrorMessage(proposal)), { status: 409 });
  }
  if (!blobStorageConfigured()) {
    return { ...result, error: "Azure Blob Storage is not set up (AZURE_STORAGE_*), so ETO summaries cannot be attached." };
  }

  // Who reads the ETO app: the proposal's creator, else the signed-in user.
  let email = "";
  if (proposal.createdByUserId) {
    const [creator] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, proposal.createdByUserId)).limit(1);
    email = creator?.email?.trim() ?? "";
  }
  const readers = [...new Set([email, signedInEmail?.trim() ?? ""].filter(Boolean))];
  if (!readers.length) return { ...result, error: "Neither the proposal's creator nor you has an email address to read the ETO app with." };

  const onLines = etoNumbersOnLines(parse<unknown[]>(proposal.itemsJson, []));
  let requests: EtoRequestSummary[] = [];
  try {
    ({ items: requests } = await callEtoApp<{ items: EtoRequestSummary[] }>(`/eto-requests?quoteNumber=${encodeURIComponent(proposal.proposalNumber)}`));
  } catch (err) {
    return { ...result, error: err instanceof Error ? err.message : "The ETO Request app could not be read." };
  }

  // Try readers in turn: the first that the ETO app accepts is used for every request.
  let reader = "";
  let readError = "";
  for (const r of readers) {
    try { await readAs(r, "/users"); reader = r; break; } catch (err) { readError = err instanceof Error ? err.message : String(err); }
  }
  if (!reader) return { ...result, error: readError || "The ETO app did not accept the reader." };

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
  for (const r of requests) {
    const label = r.etoNumber?.trim() || `Draft #${r.id}`;
    const usedOnLine = Boolean(r.etoNumber && onLines.includes(r.etoNumber.toUpperCase()));
    if (!r.etoNumber || (SKIP_STAGES.has(String(r.stage)) && !usedOnLine)) {
      result.skipped.push({ etoNumber: label, reason: !r.etoNumber ? "Draft (not submitted yet)." : `Stage ${r.stage}.` });
      continue;
    }
    try {
      const detail = await readAs<EtoSummaryRequest>(reader, `/eto-requests/${r.id}`);
      if (!detail) { result.skipped.push({ etoNumber: label, reason: "Not found in the ETO Request app." }); continue; }
      const final = await readAs<EtoSummaryFinal>(reader, `/eto-requests/${r.id}/art-final-output`);
      const pdf = buildEtoSummaryPdf({ ...detail, id: r.id, etoNumber: detail.etoNumber ?? r.etoNumber, stage: detail.stage ?? r.stage }, final);
      const fileName = etoSummaryFileName({ id: r.id, etoNumber: detail.etoNumber ?? r.etoNumber });
      const upload = newAttachmentUpload(proposalId, fileName);
      await uploadAttachmentBuffer(upload.blobName, pdf, "application/pdf");
      const [created] = await db.insert(proposalAttachmentsTable).values({
        proposalId, storagePath: upload.objectPath, fileName, contentType: "application/pdf", sizeBytes: pdf.length,
        uploadedBy: uploadedBy ?? "ETO summary (automatic)",
      }).returning();
      // The new summary replaces older ones of the same request.
      const old = existing.filter((a) => a.fileName.toLowerCase() === fileName.toLowerCase());
      if (old.length) {
        await db.delete(proposalAttachmentsTable).where(and(eq(proposalAttachmentsTable.proposalId, proposalId), inArray(proposalAttachmentsTable.id, old.map((a) => a.id))));
        for (const a of old) {
          const blob = blobNameFor(a.storagePath, proposalId);
          if (blob) await deleteAttachmentBlob(blob).catch((err) => logger.warn({ err, blob }, "Old ETO summary blob not deleted"));
        }
      }
      result.attached.push({ etoNumber: label, fileName, attachmentId: created!.id, replaced: old.length > 0 });
    } catch (err) {
      logger.warn({ err, proposalId, eto: label }, "ETO summary not attached");
      result.skipped.push({ etoNumber: label, reason: err instanceof Error ? err.message : "Could not be attached." });
    }
  }
  if (result.attached.length) await db.update(proposalsTable).set({ updatedAt: new Date() }).where(eq(proposalsTable.id, proposalId));
  return result;
}

router.post("/proposals/:id/eto-summaries", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(404).json({ error: "Proposal not found." }); return; }
    const user = signedInUser(res);
    res.json(await attachEtoSummaries(id, user?.email ?? null, user?.name ? `${user.name} (ETO summary)` : null));
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) { res.status(404).json({ error: "Proposal not found." }); return; }
    if (status === 409) { res.status(409).json({ error: err instanceof Error ? err.message : "Proposal is ordered and locked.", locked: true }); return; }
    next(err);
  }
});

export default router;
