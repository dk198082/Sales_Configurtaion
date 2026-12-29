import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import ExcelJS from "exceljs";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  proposalsTable,
  proposalRevisionsTable,
  proposalAttachmentsTable,
  quoteSalesOrderNotesTable,
} from "@workspace/db";
import {
  attachmentSize,
  blobNameFor,
  blobStorageConfigured,
  deleteAttachmentBlob,
  downloadAttachmentStream,
  isBlobPath,
  newAttachmentUpload,
  safeFileName,
  UploadTooLargeError,
  uploadAttachmentStream,
} from "../lib/attachment-storage";
import { parsePoDocument } from "../lib/po-parser";
import {
  isAgentSellingEntity,
  isValidEmail,
  normalizeEmailList,
  orderAgencySheetAttachmentName,
  proposalReportAttachmentName,
  resolveProposalEmailAttachments,
  sendProposalEmailTransport,
  type EmailAttachmentBinary,
} from "../lib/proposal-email";
import { authDisabled } from "../lib/auth";
import { resolveNamedPlaceOnActivate } from "../lib/proposal-named-place";
import { isProposalOrderedOrLinkedToFo, proposalLockedErrorMessage } from "../lib/proposal-lock";
import { signedInUser } from "../middlewares/auth";
import { coordinatorTeam } from "../lib/coordinators";

const router: IRouter = Router();

const VALID_STATUSES = new Set(["draft", "sent", "accepted", "ordered", "archived"]);
const VALID_PRICE_LISTS = new Set(["us", "sa", "eu-asia", "cn"]);
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const VALID_SALES_ORDER_NOTE_TYPES = new Set([
  "Engineering Notes",
  "Accounting Note",
  "Hold Note",
  "Sales Order Note",
  "Sales Order Confirm",
  "Shipping Notes",
  "Software Note",
  "Item Note",
  "Manufacturing Note",
]);
const VALID_SALES_ORDER_NOTE_RESTRICTIONS = new Set(["External", "Internal"]);

function normalizeStatus(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "generated") return "draft";
  if (trimmed === "active") return "sent";
  if (trimmed === "closed") return "archived";
  return VALID_STATUSES.has(trimmed) ? trimmed : null;
}

function isDraftProposalNumber(value: string): boolean {
  return /^DRAFT-/i.test(value.trim());
}

function generateServerProposalNumber(_now = new Date()): string {
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  return `P-${token}`;
}

function generateServerDraftNumber(now = new Date()): string {
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
  return `DRAFT-${now.getFullYear()}-${token}`;
}

type ShippingAddress = {
  street1: string;
  street2: string;
  street3: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

function nonEmptyString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function optionalString(value: unknown, maxLength: number): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function extractShippingAddress(row: typeof proposalsTable.$inferSelect): ShippingAddress {
  return {
    street1: row.shippingStreet1 ?? "",
    street2: row.shippingStreet2 ?? "",
    street3: row.shippingStreet3 ?? "",
    city: row.shippingCity ?? "",
    state: row.shippingState ?? "",
    postalCode: row.shippingPostalCode ?? "",
    country: row.shippingCountry ?? "",
  };
}

function parseShippingInput(raw: unknown): ShippingAddress | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  return {
    street1: str(obj.street1),
    street2: str(obj.street2),
    street3: str(obj.street3),
    city: str(obj.city),
    state: str(obj.state),
    postalCode: str(obj.postalCode),
    country: str(obj.country),
  };
}

function missingShippingFields(addr: ShippingAddress): string[] {
  const missing: string[] = [];
  if (!addr.street1.trim()) missing.push("street1");
  if (!addr.city.trim()) missing.push("city");
  if (!addr.state.trim()) missing.push("state");
  if (!addr.postalCode.trim()) missing.push("postalCode");
  if (!addr.country.trim()) missing.push("country");
  return missing;
}

function formatShippingAddressText(addr: ShippingAddress): string {
  const lines: string[] = [];
  if (addr.street1) lines.push(addr.street1);
  if (addr.street2) lines.push(addr.street2);
  if (addr.street3) lines.push(addr.street3);
  const cityStateZip = [addr.city, [addr.state, addr.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  if (cityStateZip) lines.push(cityStateZip);
  if (addr.country) lines.push(addr.country);
  return lines.join("\n");
}

function summarizeSystemTypes(row: typeof proposalsTable.$inferSelect) {
  const items = parseJson<Record<string, unknown>[]>(row.itemsJson, []);
  const systemTypes = new Map<number, string>();
  for (const item of items) {
    const source = item.source && typeof item.source === "object"
      ? item.source as Record<string, unknown>
      : null;
    const context = source?.kind === "machine"
      ? source
      : source?.system && typeof source.system === "object"
        ? source.system as Record<string, unknown>
        : null;
    if (context?.quoteType !== "new-system" || typeof context.classification1 !== "string" || !context.classification1) continue;
    const systemNumber = Number.isSafeInteger(item.systemNumber)
      ? item.systemNumber as number
      : context.quoteType === "new-system" ? 1 : null;
    if (systemNumber === null) continue;
    const type = context.classification1 === "Plas-Impac" ? "Plas-Impact" : context.classification1;
    const previousType = systemTypes.get(systemNumber);
    systemTypes.set(systemNumber, previousType && previousType !== type ? "Mixed" : type);
  }
  const counts = new Map<string, number>();
  for (const type of systemTypes.values()) counts.set(type, (counts.get(type) ?? 0) + 1);
  const untypedCount = Math.max(0, row.systemCount - systemTypes.size);
  if (untypedCount) counts.set("", untypedCount);
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

function deriveSalesPool(input: {
  quoteType?: string | null;
  systemCount?: number | null;
  items?: unknown[] | null;
}): "System" | "Parts" | "" {
  const qt = (input.quoteType ?? "").trim().toLowerCase();
  const items = Array.isArray(input.items) ? input.items : [];
  const hasSystems =
    (typeof input.systemCount === "number" && input.systemCount > 0) ||
    qt.includes("system") ||
    items.some((raw) => {
      if (!raw || typeof raw !== "object") return false;
      const item = raw as { systemNumber?: unknown; source?: { kind?: unknown } | null };
      return (typeof item.systemNumber === "number" && Number.isFinite(item.systemNumber)) || item.source?.kind === "machine";
    });
  if (hasSystems) return "System";

  const isSoftwareOnly =
    qt.includes("software") ||
    (items.length > 0 &&
      items.every((raw) => Boolean(raw && typeof raw === "object" && (raw as { source?: { kind?: unknown } | null }).source?.kind === "software")));
  if (isSoftwareOnly) return "System";

  if (qt.includes("tooling") || qt.includes("accessor") || qt.includes("part") || items.length > 0) {
    return "Parts";
  }

  return "";
}

const OPPORTUNITY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractOpportunityUuid(
  explicit: unknown,
  details: Record<string, unknown>,
  fallback: string | null = null,
): string | null {
  const candidates = [explicit, details.opportunityId, details.opportunityid, fallback];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (OPPORTUNITY_UUID_RE.test(trimmed)) return trimmed.toLowerCase();
  }
  return null;
}

function serializeSummary(row: typeof proposalsTable.$inferSelect) {
  const shippingAddress = extractShippingAddress(row);
  const details = parseJson<Record<string, unknown>>(row.detailsJson, {});
  const items = parseJson<unknown[]>(row.itemsJson, []);
  const salesPool = deriveSalesPool({ quoteType: row.quoteType, systemCount: row.systemCount, items });
  const opportunityId =
    row.opportunityid ??
    (typeof details.opportunityId === "string" && details.opportunityId.trim() ? details.opportunityId.trim() : null);
  const opportunityTopic = typeof details.opportunityTopic === "string" && details.opportunityTopic.trim() ? details.opportunityTopic.trim() : null;
  return {
    id: row.id,
    proposalNumber: row.proposalNumber,
    revisionId: row.revisionId,
    opportunityId,
    opportunityTopic,
    customerCompany: row.customerCompany,
    endUser: row.endUser,
    preparedBy: row.preparedBy,
    quoteDate: row.quoteDate,
    validUntil: row.validUntil,
    priceListId: row.priceListId,
    priceListLabel: row.priceListLabel,
    quoteType: row.quoteType,
    salesPool,
    status: normalizeStatus(row.status) ?? row.status,
    lineCount: row.lineCount,
    systemCount: row.systemCount,
    systemTypes: summarizeSystemTypes(row),
    totals: parseJson(row.totalsJson, []),
    shippingAddress,
    hasShippingAddress: missingShippingFields(shippingAddress).length === 0,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeRevision(row: typeof proposalRevisionsTable.$inferSelect) {
  return {
    id: row.id,
    proposalId: row.proposalId,
    revisionId: row.revisionId,
    summary: row.summary,
    savedBy: row.savedBy,
    status: normalizeStatus(row.status) ?? row.status,
    totals: parseJson(row.totalsJson, []),
    details: parseJson(row.detailsJson, {}),
    items: parseJson(row.itemsJson, []),
    layout: parseJson(row.layoutJson, null),
    createdAt: row.createdAt.toISOString(),
  };
}

type StoredSentEmail = {
  from: string | null;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  attachments: string[];
  sentAt: string;
  mode: string;
};

async function updateRevisionSentDetails(
  proposalId: number,
  revisionId: number,
  sentDetails: {
    sentFrom?: string;
    sentTo: string;
    sentDate: string;
    sentAt: string;
    sentEmail?: StoredSentEmail;
    namedPlace?: string;
  },
) {
  const [revision] = await db
    .select()
    .from(proposalRevisionsTable)
    .where(and(
      eq(proposalRevisionsTable.proposalId, proposalId),
      eq(proposalRevisionsTable.revisionId, revisionId),
    ))
    .limit(1);
  if (!revision) return;
  const details = parseJson<Record<string, unknown>>(revision.detailsJson, {});
  await db
    .update(proposalRevisionsTable)
    .set({ detailsJson: JSON.stringify({ ...details, ...sentDetails }) })
    .where(eq(proposalRevisionsTable.id, revision.id));
}

function serializeAttachment(row: typeof proposalAttachmentsTable.$inferSelect) {
  return {
    id: row.id,
    proposalId: row.proposalId,
    fileName: row.fileName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    uploadedBy: row.uploadedBy,
    downloadPath: `/api/proposals/${row.proposalId}/attachments/${row.id}/download`,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeNote(row: typeof quoteSalesOrderNotesTable.$inferSelect) {
  const details = row.details ?? "";
  const createdOn = row.createdOn.toISOString();
  return {
    rowid: row.rowid,
    id: row.rowid,
    salesOrderNoteId: row.salesOrderNoteId,
    notesType: row.notesType,
    restrictions: row.restrictions ?? null,
    details,
    proposalNumberRef: row.proposalNumberRef,
    createdOn,
    body: details,
    createdAt: createdOn,
  };
}

async function syncSalesOrderNotesProposalNumber(previousNumber: string, nextNumber: string) {
  if (!previousNumber || !nextNumber || previousNumber === nextNumber) return;
  await db
    .update(quoteSalesOrderNotesTable)
    .set({ proposalNumberRef: nextNumber })
    .where(eq(quoteSalesOrderNotesTable.proposalNumberRef, previousNumber));
}

async function loadFullProposal(id: number) {
  const [row] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
  if (!row) return null;
  const [revisions, attachments, notes] = await Promise.all([
    db
      .select()
      .from(proposalRevisionsTable)
      .where(eq(proposalRevisionsTable.proposalId, id))
      .orderBy(desc(proposalRevisionsTable.revisionId), desc(proposalRevisionsTable.id)),
    db
      .select()
      .from(proposalAttachmentsTable)
      .where(eq(proposalAttachmentsTable.proposalId, id))
      .orderBy(desc(proposalAttachmentsTable.createdAt), desc(proposalAttachmentsTable.id)),
    db
      .select()
      .from(quoteSalesOrderNotesTable)
      .where(eq(quoteSalesOrderNotesTable.proposalNumberRef, row.proposalNumber))
      .orderBy(desc(quoteSalesOrderNotesTable.createdOn), desc(quoteSalesOrderNotesTable.rowid)),
  ]);
  const summary = serializeSummary(row);
  const parsedDetails = parseJson<Record<string, unknown>>(row.detailsJson, {});
  const parsedItems = parseJson<unknown[]>(row.itemsJson, []);
  return {
    ...summary,
    details: { ...parsedDetails, salesPool: summary.salesPool },
    items: parsedItems,
    layout: parseJson(row.layoutJson, null),
    revisions: revisions.map(serializeRevision),
    attachments: attachments.map(serializeAttachment),
    notes: notes.map(serializeNote),
  };
}

/**
 * Coordinators only see their team's proposals: created by, or Prepared By (name or email), someone in the team,
 * whatever the screen asks. Undefined for everyone else.
 */
async function coordinatorProposalFilter(res: Parameters<typeof signedInUser>[0]): Promise<SQL | undefined> {
  const team = await coordinatorTeam(signedInUser(res));
  if (!team) return undefined;
  const list = (values: string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
  const parts: (SQL | undefined)[] = [
    team.userIds.length ? inArray(proposalsTable.createdByUserId, team.userIds) : undefined,
    team.names.length
      ? sql`lower(regexp_replace(trim(coalesce(${proposalsTable.preparedBy}, '')), '\s+', ' ', 'g')) in (${list(team.names)})`
      : undefined,
    sql`lower(trim(coalesce((${proposalsTable.detailsJson})::json->>'preparedByEmail', ''))) in (${list(team.emails)})`,
  ];
  return or(...parts.filter((p): p is SQL => Boolean(p))) ?? sql`false`;
}

router.get("/proposals", async (req, res, next) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status = normalizeStatus(req.query.status);
    const opportunityId = typeof req.query.opportunityId === "string" ? req.query.opportunityId.trim().toLowerCase() : "";
    const preparedBy = typeof req.query.preparedBy === "string" ? req.query.preparedBy.trim().toLowerCase() : "";
    const rawCreatedBy = typeof req.query.createdByUserId === "string" ? Number(req.query.createdByUserId) : NaN;
    const createdByUserId = Number.isInteger(rawCreatedBy) && rawCreatedBy > 0 ? rawCreatedBy : null;
    const team = await coordinatorProposalFilter(res);

    const rows = await db
      .select()
      .from(proposalsTable)
      .where(and(
        search
          ? or(
              ilike(proposalsTable.proposalNumber, `%${search}%`),
              ilike(proposalsTable.customerCompany, `%${search}%`),
              ilike(proposalsTable.endUser, `%${search}%`),
              ilike(proposalsTable.preparedBy, `%${search}%`),
            )
          : undefined,
        team,
      ))
      .orderBy(desc(proposalsTable.updatedAt), desc(proposalsTable.id))
      .limit(500);

    let serialized = rows.map(serializeSummary);
    if (status && VALID_STATUSES.has(status)) {
      serialized = serialized.filter((row) => row.status === status);
    }
    if (opportunityId) {
      serialized = serialized.filter((row) => (row.opportunityId ?? "").toLowerCase() === opportunityId);
    }
    if (preparedBy || createdByUserId !== null) {
      serialized = serialized.filter((row) => {
        const matchesPreparedBy = preparedBy ? (row.preparedBy ?? "").trim().toLowerCase() === preparedBy : false;
        const matchesCreator = createdByUserId !== null ? row.createdByUserId === createdByUserId : false;
        return matchesPreparedBy || matchesCreator;
      });
    }

    res.json({ items: serialized, total: serialized.length });
  } catch (err) {
    next(err);
  }
});

router.get("/proposals/export", async (req, res, next) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status = normalizeStatus(req.query.status);
    const view = typeof req.query.view === "string" ? req.query.view.trim().toLowerCase() : "";
    const opportunityId = typeof req.query.opportunityId === "string" ? req.query.opportunityId.trim().toLowerCase() : "";
    const preparedBy = typeof req.query.preparedBy === "string" ? req.query.preparedBy.trim().toLowerCase() : "";
    // Same rule as the list ("My Proposals"): created by the user, or Prepared By the user's name.
    const rawExportCreatedBy = typeof req.query.createdByUserId === "string" ? Number(req.query.createdByUserId) : NaN;
    const exportCreatedByUserId = Number.isInteger(rawExportCreatedBy) && rawExportCreatedBy > 0 ? rawExportCreatedBy : null;
    let colFilters: Record<string, string> = {};
    if (typeof req.query.columnFilters === "string" && req.query.columnFilters.trim()) {
      try {
        const parsed = JSON.parse(req.query.columnFilters);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) colFilters = parsed;
      } catch { /* ignore invalid */ }
    }

    const team = await coordinatorProposalFilter(res);
    const rows = await db
      .select()
      .from(proposalsTable)
      .where(and(
        search
          ? or(
              ilike(proposalsTable.proposalNumber, `%${search}%`),
              ilike(proposalsTable.customerCompany, `%${search}%`),
              ilike(proposalsTable.endUser, `%${search}%`),
              ilike(proposalsTable.preparedBy, `%${search}%`),
            )
          : undefined,
        team,
      ))
      .orderBy(desc(proposalsTable.updatedAt), desc(proposalsTable.id))
      .limit(2000);

    let serialized = rows.map(serializeSummary);
    if (view === "open") {
      serialized = serialized.filter((row) => row.status === "draft" || row.status === "sent");
    } else if (view === "activated" || view === "active") {
      serialized = serialized.filter((row) => row.status === "sent");
    } else if (view === "archived" || view === "closed") {
      serialized = serialized.filter((row) => row.status === "archived");
    }
    if (status && VALID_STATUSES.has(status)) {
      serialized = serialized.filter((row) => row.status === status);
    }
    if (opportunityId) {
      serialized = serialized.filter((row) => (row.opportunityId ?? "").toLowerCase() === opportunityId);
    }
    if (preparedBy || exportCreatedByUserId !== null) {
      serialized = serialized.filter((row) =>
        (preparedBy ? (row.preparedBy ?? "").trim().toLowerCase() === preparedBy : false)
        || (exportCreatedByUserId !== null ? row.createdByUserId === exportCreatedByUserId : false));
    }
    for (const [key, rawVal] of Object.entries(colFilters)) {
      const val = String(rawVal ?? "").trim().toLowerCase();
      if (!val) continue;
      if (key === "proposalNumber") serialized = serialized.filter((r) => r.proposalNumber.toLowerCase().includes(val));
      else if (key === "customer") serialized = serialized.filter((r) => [r.customerCompany, r.endUser, r.preparedBy].some((v) => (v ?? "").toLowerCase().includes(val)));
      else if (key === "priceListLabel") serialized = serialized.filter((r) => r.priceListLabel.toLowerCase().includes(val));
      else if (key === "quoteDate") serialized = serialized.filter((r) => r.quoteDate.toLowerCase().includes(val));
      else if (key === "status") {
        const target = normalizeStatus(val) ?? val;
        serialized = serialized.filter((r) => r.status.toLowerCase() === target);
      }
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Proposals");
    sheet.columns = [
      { header: "Proposal #", key: "proposalNumber", width: 24 },
      { header: "Revision", key: "revisionId", width: 10 },
      { header: "Customer", key: "customerCompany", width: 28 },
      { header: "End User", key: "endUser", width: 24 },
      { header: "Prepared By", key: "preparedBy", width: 22 },
      { header: "Price List", key: "priceListLabel", width: 24 },
      { header: "Systems", key: "systemCount", width: 10 },
      { header: "Lines", key: "lineCount", width: 10 },
      { header: "Total", key: "totalDisplay", width: 18 },
      { header: "Date", key: "quoteDate", width: 14 },
      { header: "Status", key: "status", width: 14 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const row of serialized) {
      const totals = Array.isArray(row.totals)
        ? (row.totals as { currency: string; net: number }[]).map((t) => `${t.net.toFixed(2)} ${t.currency}`).join(" / ")
        : "";
      sheet.addRow({
        proposalNumber: row.proposalNumber,
        revisionId: row.revisionId,
        customerCompany: row.customerCompany,
        endUser: row.endUser ?? "",
        preparedBy: row.preparedBy ?? "",
        priceListLabel: row.priceListLabel,
        systemCount: row.systemCount,
        lineCount: row.lineCount,
        totalDisplay: totals,
        quoteDate: row.quoteDate,
        status:
          row.status === "sent"
            ? "Active"
            : row.status.charAt(0).toUpperCase() + row.status.slice(1),
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="proposals-export.xlsx"');
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
});

router.get("/proposals/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const detail = await loadFullProposal(id);
    if (!detail) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.post("/proposals", async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid proposal payload." });
      return;
    }

    const now = new Date();
    const status = normalizeStatus(body.status) ?? "draft";
    const isDraft = status === "draft";
    const draftId = typeof body.draftId === "number" && Number.isInteger(body.draftId) && body.draftId > 0 ? body.draftId : null;

    const rawProposalNumber = nonEmptyString(body.proposalNumber, 120);
    const proposalNumber = rawProposalNumber && !isDraftProposalNumber(rawProposalNumber)
      ? rawProposalNumber
      : generateServerProposalNumber(now);

    const customerCompany = nonEmptyString(body.customerCompany, 300) ?? (isDraft ? "(Draft)" : null);
    const quoteDate = nonEmptyString(body.quoteDate, 60) ?? now.toISOString().slice(0, 10);
    const priceListId = typeof body.priceListId === "string" && VALID_PRICE_LISTS.has(body.priceListId) ? body.priceListId : null;
    const priceListLabel = nonEmptyString(body.priceListLabel, 120);
    const rawDetails = body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? (body.details as Record<string, unknown>)
      : null;
    const items = Array.isArray(body.items) ? body.items : null;

    if (!customerCompany || !quoteDate || !priceListId || !priceListLabel || !rawDetails || !items || (!isDraft && items.length === 0)) {
      res.status(400).json({ error: "Proposal requires customerCompany, quoteDate, priceListId, priceListLabel, details, and at least one item (unless saving as Draft)." });
      return;
    }

    const lineCount = typeof body.lineCount === "number" && Number.isInteger(body.lineCount) && body.lineCount >= 0 ? body.lineCount : items.length;
    const systemCount = typeof body.systemCount === "number" && Number.isInteger(body.systemCount) && body.systemCount >= 0 ? body.systemCount : 0;
    const quoteType = optionalString(body.quoteType, 80);
    const salesPool = deriveSalesPool({ quoteType, systemCount, items });
    const details = { ...rawDetails, quoteNumber: proposalNumber, salesPool };

    const rawTotals = Array.isArray(body.totals) ? body.totals : [];
    const totals = rawTotals
      .filter((entry): entry is { currency: string; net: number; list: number } =>
        Boolean(entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).currency === "string" &&
          typeof (entry as Record<string, unknown>).net === "number" && typeof (entry as Record<string, unknown>).list === "number"),
      )
      .map((entry) => ({ currency: entry.currency.slice(0, 16), net: entry.net, list: entry.list }));

    const createdByUserId = typeof body.createdByUserId === "number" && Number.isInteger(body.createdByUserId) && body.createdByUserId > 0 ? body.createdByUserId : null;
    const shipping = parseShippingInput(body.shippingAddress);

    const opportunityid = extractOpportunityUuid(body.opportunityid ?? body.opportunityId, details);

    const values = {
      proposalNumber,
      opportunityid,
      customerCompany,
      endUser: optionalString(body.endUser, 300),
      preparedBy: optionalString(body.preparedBy, 200),
      quoteDate,
      validUntil: optionalString(body.validUntil, 60),
      priceListId,
      priceListLabel,
      quoteType,
      status,
      lineCount,
      systemCount,
      totalsJson: JSON.stringify(totals),
      detailsJson: JSON.stringify(details),
      itemsJson: JSON.stringify(items),
      layoutJson: body.layout ? JSON.stringify(body.layout) : null,
      ...(shipping
        ? {
            shippingStreet1: shipping.street1 || null,
            shippingStreet2: shipping.street2 || null,
            shippingStreet3: shipping.street3 || null,
            shippingCity: shipping.city || null,
            shippingState: shipping.state || null,
            shippingPostalCode: shipping.postalCode || null,
            shippingCountry: shipping.country || null,
          }
        : {}),
      createdByUserId,
      updatedAt: now,
    };

    let existing: (typeof proposalsTable.$inferSelect) | undefined;
    if (draftId) {
      const [byId] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, draftId)).limit(1);
      existing = byId;
    }
    if (!existing) {
      const [byNumber] = await db
        .select()
        .from(proposalsTable)
        .where(eq(proposalsTable.proposalNumber, proposalNumber))
        .orderBy(desc(proposalsTable.id))
        .limit(1);
      existing = byNumber;
    }

    if (existing) {
      if (isProposalOrderedOrLinkedToFo(existing)) {
        res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
        return;
      }
      const resolvedStatus = status ?? normalizeStatus(existing.status) ?? "draft";
      const resolvedNumber =
        isDraftProposalNumber(existing.proposalNumber) && !isDraftProposalNumber(proposalNumber)
          ? proposalNumber
          : normalizeStatus(existing.status) === "draft" && resolvedStatus !== "draft" && isDraftProposalNumber(existing.proposalNumber)
            ? generateServerProposalNumber(now)
            : isDraftProposalNumber(existing.proposalNumber)
              ? existing.proposalNumber
              : proposalNumber;
      const syncedDetails = { ...rawDetails, quoteNumber: resolvedNumber, salesPool };
      const syncedDetailsJson = JSON.stringify(syncedDetails);
      await db
        .update(proposalsTable)
        .set({ ...values, proposalNumber: resolvedNumber, detailsJson: syncedDetailsJson, status: resolvedStatus })
        .where(eq(proposalsTable.id, existing.id));
      await db
        .update(proposalRevisionsTable)
        .set({
          status: resolvedStatus,
          totalsJson: values.totalsJson,
          detailsJson: syncedDetailsJson,
          itemsJson: values.itemsJson,
          layoutJson: values.layoutJson,
        })
        .where(
          and(
            eq(proposalRevisionsTable.proposalId, existing.id),
            eq(proposalRevisionsTable.revisionId, existing.revisionId),
          ),
        );
      const detail = await loadFullProposal(existing.id);
      res.status(200).json(detail);
      return;
    }

    const [created] = await db
      .insert(proposalsTable)
      .values({ ...values, revisionId: 1, createdAt: now })
      .returning();

    await db.insert(proposalRevisionsTable).values({
      proposalId: created!.id,
      revisionId: 1,
      summary: isDraft ? "Saved as draft" : "Initial generated proposal",
      savedBy: values.preparedBy,
      status: values.status,
      totalsJson: values.totalsJson,
      detailsJson: values.detailsJson,
      itemsJson: values.itemsJson,
      layoutJson: values.layoutJson,
      createdAt: now,
    });

    const detail = await loadFullProposal(created!.id);
    res.status(201).json(detail);
  } catch (err) {
    next(err);
  }
});

router.patch("/proposals/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextStatus = typeof body.status === "string"
      ? normalizeStatus(body.status)
      : (normalizeStatus(existing.status) ?? existing.status);
    if (!nextStatus) {
      res.status(400).json({ error: "Invalid status." });
      return;
    }
    if ((existing.status === "accepted" || existing.status === "ordered") && nextStatus === "archived") {
      res.status(400).json({ error: "Accepted or Ordered proposals cannot be archived." });
      return;
    }

    const incomingShipping = parseShippingInput(body.shippingAddress);
    const nextShipping = incomingShipping ?? extractShippingAddress(existing);

    if (nextStatus === "ordered") {
      const missing = missingShippingFields(nextShipping);
      if (missing.length > 0) {
        res.status(400).json({
          error: "A complete Shipping Address (Street 1, City, State/Province, Postal Code, and Country) is required before marking a Proposal as Ordered.",
          missingShippingFields: missing,
        });
        return;
      }
    }

    const existingDetails = parseJson<Record<string, unknown>>(existing.detailsJson, {});
    const incomingDetails = body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? (body.details as Record<string, unknown>)
      : null;

    const promotedNumber =
      existing.status === "draft" && nextStatus !== "draft" && isDraftProposalNumber(existing.proposalNumber)
        ? generateServerProposalNumber()
        : existing.proposalNumber;

    const existingItems = parseJson<unknown[]>(existing.itemsJson, []);
    const salesPool = deriveSalesPool({
      quoteType: existing.quoteType,
      systemCount: existing.systemCount,
      items: existingItems,
    });
    const mergedDetails: Record<string, unknown> = {
      ...existingDetails,
      ...(incomingDetails ?? {}),
      ...(incomingShipping ? { shipToAddress: formatShippingAddressText(nextShipping) } : {}),
      quoteNumber: promotedNumber,
      salesPool,
    };
    if (normalizeStatus(existing.status) === "draft" && nextStatus === "sent") {
      const resolvedNamedPlace = await resolveNamedPlaceOnActivate({
        details: mergedDetails,
        shippingAddress: nextShipping,
        customerCompany: existing.customerCompany,
      });
      if (resolvedNamedPlace) {
        mergedDetails.namedPlace = resolvedNamedPlace;
      }
    }

    const nextCustomerCompany = nonEmptyString(body.customerCompany ?? mergedDetails.customerCompany, 300) ?? existing.customerCompany;
    const nextQuoteDate = nonEmptyString(body.quoteDate ?? mergedDetails.quoteDate, 60) ?? existing.quoteDate;
    const nextEndUser = body.endUser !== undefined
      ? optionalString(body.endUser, 300)
      : incomingDetails && "endUser" in incomingDetails
        ? optionalString(incomingDetails.endUser, 300)
        : existing.endUser;
    const nextPreparedBy = body.preparedBy !== undefined
      ? optionalString(body.preparedBy, 200)
      : incomingDetails && "preparedBy" in incomingDetails
        ? optionalString(incomingDetails.preparedBy, 200)
        : existing.preparedBy;
    const nextValidUntil = body.validUntil !== undefined
      ? optionalString(body.validUntil, 60)
      : incomingDetails && "validUntil" in incomingDetails
        ? optionalString(incomingDetails.validUntil, 60)
        : existing.validUntil;

    const nextOpportunityId = extractOpportunityUuid(
      body.opportunityid ?? body.opportunityId,
      mergedDetails,
      existing.opportunityid,
    );

    await db
      .update(proposalsTable)
      .set({
        proposalNumber: promotedNumber,
        opportunityid: nextOpportunityId,
        status: nextStatus,
        customerCompany: nextCustomerCompany,
        endUser: nextEndUser,
        preparedBy: nextPreparedBy,
        quoteDate: nextQuoteDate,
        validUntil: nextValidUntil,
        detailsJson: JSON.stringify(mergedDetails),
        shippingStreet1: nextShipping.street1 || null,
        shippingStreet2: nextShipping.street2 || null,
        shippingStreet3: nextShipping.street3 || null,
        shippingCity: nextShipping.city || null,
        shippingState: nextShipping.state || null,
        shippingPostalCode: nextShipping.postalCode || null,
        shippingCountry: nextShipping.country || null,
        updatedAt: new Date(),
      })
      .where(eq(proposalsTable.id, id));

    await syncSalesOrderNotesProposalNumber(existing.proposalNumber, promotedNumber);

    await db
      .update(proposalRevisionsTable)
      .set({
        status: nextStatus,
        detailsJson: JSON.stringify(mergedDetails),
      })
      .where(
        and(
          eq(proposalRevisionsTable.proposalId, id),
          eq(proposalRevisionsTable.revisionId, existing.revisionId),
        ),
      );

    const detail = await loadFullProposal(id);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

/** Save a new tracked revision snapshot (increments revisionId). */
router.post("/proposals/:id/revisions", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    if (existing.status !== "sent") {
      res.status(400).json({ error: "Only Active proposals can be revised." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const summary = optionalString(body.summary, 500);
    const savedBy = optionalString(body.savedBy, 200) ?? existing.preparedBy;
    const nextStatus = "draft";
    const incomingShipping = parseShippingInput(body.shippingAddress);
    const nextShipping = incomingShipping ?? extractShippingAddress(existing);

    const existingDetails = parseJson<Record<string, unknown>>(existing.detailsJson, {});
    const incomingDetails = body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? (body.details as Record<string, unknown>)
      : null;

    const mergedDetails: Record<string, unknown> = {
      ...existingDetails,
      ...(incomingDetails ?? {}),
      ...(incomingShipping ? { shipToAddress: formatShippingAddressText(nextShipping) } : {}),
    };
    delete mergedDetails.sentFrom;
    delete mergedDetails.sentTo;
    delete mergedDetails.sentDate;
    delete mergedDetails.sentAt;
    delete mergedDetails.sentEmail;

    const nextRevisionId = existing.revisionId + 1;
    const now = new Date();
    const detailsJson = JSON.stringify(mergedDetails);

    const nextOpportunityId = extractOpportunityUuid(
      body.opportunityid ?? body.opportunityId,
      mergedDetails,
      existing.opportunityid,
    );

    await db
      .update(proposalsTable)
      .set({
        revisionId: nextRevisionId,
        opportunityid: nextOpportunityId,
        status: nextStatus,
        customerCompany: nonEmptyString(mergedDetails.customerCompany, 300) ?? existing.customerCompany,
        endUser: optionalString(mergedDetails.endUser, 300) ?? existing.endUser,
        preparedBy: optionalString(mergedDetails.preparedBy, 200) ?? existing.preparedBy,
        quoteDate: nonEmptyString(mergedDetails.quoteDate, 60) ?? existing.quoteDate,
        validUntil: optionalString(mergedDetails.validUntil, 60) ?? existing.validUntil,
        detailsJson,
        shippingStreet1: nextShipping.street1 || null,
        shippingStreet2: nextShipping.street2 || null,
        shippingStreet3: nextShipping.street3 || null,
        shippingCity: nextShipping.city || null,
        shippingState: nextShipping.state || null,
        shippingPostalCode: nextShipping.postalCode || null,
        shippingCountry: nextShipping.country || null,
        updatedAt: now,
      })
      .where(eq(proposalsTable.id, id));

    await db.insert(proposalRevisionsTable).values({
      proposalId: id,
      revisionId: nextRevisionId,
      summary: summary ?? `Revision ${nextRevisionId}`,
      savedBy,
      status: nextStatus,
      totalsJson: existing.totalsJson,
      detailsJson,
      itemsJson: existing.itemsJson,
      layoutJson: existing.layoutJson,
      createdAt: now,
    });

    const detail = await loadFullProposal(id);
    res.status(201).json(detail);
  } catch (err) {
    next(err);
  }
});

/** Send proposal email (test/simulated transport until live email provider is connected). Transitions Draft -> Active. */
router.post("/proposals/:id/send-email", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const currentStatus = normalizeStatus(existing.status) ?? "draft";
    if (!["draft", "sent", "accepted"].includes(currentStatus)) {
      res.status(400).json({ error: "Send Email is only available for Draft, Active, or Accepted proposals." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const to = normalizeEmailList(body.to);
    const cc = normalizeEmailList(body.cc);
    if (to.length === 0) {
      res.status(400).json({ error: "At least one recipient email address is required." });
      return;
    }
    const invalidTo = to.find((addr) => !isValidEmail(addr));
    if (invalidTo) {
      res.status(400).json({ error: `Invalid recipient email address: ${invalidTo}` });
      return;
    }
    const invalidCc = cc.find((addr) => !isValidEmail(addr));
    if (invalidCc) {
      res.status(400).json({ error: `Invalid CC email address: ${invalidCc}` });
      return;
    }

    const authUser = signedInUser(res);
    const from =
      authUser?.email?.trim() ||
      (authDisabled() ? optionalString(body.from, 320) : null) ||
      null;
    if (from && !isValidEmail(from)) {
      res.status(400).json({ error: `Invalid sender email address: ${from}` });
      return;
    }

    const subject = nonEmptyString(body.subject, 300);
    if (!subject) {
      res.status(400).json({ error: "Email subject is required." });
      return;
    }
    const message = nonEmptyString(body.body, 10000);
    if (!message) {
      res.status(400).json({ error: "Email message cannot be empty." });
      return;
    }

    const includeProposalPdf = body.includeProposalPdf !== false;
    const includeOrderAgencySheetRequested = body.includeOrderAgencySheet !== false;
    const requestedAttachmentIds = Array.isArray(body.attachmentIds)
      ? body.attachmentIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const sentBy = authUser?.name ?? optionalString(body.sentBy, 200) ?? existing.preparedBy;

    const existingDetails = parseJson<Record<string, unknown>>(existing.detailsJson, {});
    const existingAttachments = await db
      .select()
      .from(proposalAttachmentsTable)
      .where(eq(proposalAttachmentsTable.proposalId, id));
    const selectedAttachmentNames = existingAttachments
      .filter((att) => requestedAttachmentIds.includes(att.id))
      .map((att) => att.fileName);

    const now = new Date();
    const isDraft = currentStatus === "draft";
    const promotedNumber = isDraft && isDraftProposalNumber(existing.proposalNumber)
      ? generateServerProposalNumber(now)
      : existing.proposalNumber;

    const resolvedAttachments = resolveProposalEmailAttachments({
      proposalNumber: promotedNumber,
      revisionId: existing.revisionId,
      status: currentStatus,
      sellingEntity: existingDetails.sellingEntity,
      includeProposalPdf,
      includeOrderAgencySheet: includeOrderAgencySheetRequested,
      selectedAttachmentNames,
    });

    const isAccepted = currentStatus === "accepted";
    const allowAgencySheet = isAgentSellingEntity(existingDetails.sellingEntity) && isAccepted;
    const expectedProposalNames = new Set([
      proposalReportAttachmentName(promotedNumber, existing.revisionId, isAccepted).toLowerCase(),
      proposalReportAttachmentName(existing.proposalNumber, existing.revisionId, isAccepted).toLowerCase(),
    ]);
    const expectedAgencyNames = new Set([
      orderAgencySheetAttachmentName(promotedNumber, existing.revisionId).toLowerCase(),
      orderAgencySheetAttachmentName(existing.proposalNumber, existing.revisionId).toLowerCase(),
    ]);

    const binaryAttachments: EmailAttachmentBinary[] = [];
    const seenBinaryNames = new Set<string>();
    const addBinary = (att: EmailAttachmentBinary) => {
      const key = att.fileName.trim().toLowerCase();
      if (!key || seenBinaryNames.has(key) || att.content.length === 0) return;
      if (!allowAgencySheet && /order-agency-sheet/i.test(att.fileName)) return;
      seenBinaryNames.add(key);
      binaryAttachments.push(att);
    };

    const rawGenerated = Array.isArray(body.generatedAttachments) ? body.generatedAttachments : [];
    for (const entry of rawGenerated) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as { fileName?: unknown; contentType?: unknown; contentBase64?: unknown };
      const fileName = nonEmptyString(item.fileName, 255);
      const contentBase64 = typeof item.contentBase64 === "string" ? item.contentBase64.trim() : "";
      if (!fileName || !contentBase64) continue;
      const contentType = nonEmptyString(item.contentType, 160) ?? "application/pdf";
      const content = Buffer.from(contentBase64, "base64");
      addBinary({ fileName, contentType, content });
    }

    const storedToAttach = existingAttachments.filter((att) => {
      const lower = att.fileName.trim().toLowerCase();
      if (requestedAttachmentIds.includes(att.id)) return true;
      if (resolvedAttachments.includeProposalPdf && expectedProposalNames.has(lower)) return true;
      if (resolvedAttachments.includeOrderAgencySheet && expectedAgencyNames.has(lower)) return true;
      return false;
    });

    for (const att of storedToAttach) {
      const key = att.fileName.trim().toLowerCase();
      if (seenBinaryNames.has(key)) continue;
      if (!allowAgencySheet && /order-agency-sheet/i.test(att.fileName)) continue;
      if (!isBlobPath(att.storagePath)) continue;
      try {
        const stream = await downloadAttachmentStream(att.storagePath);
        if (!stream) {
          res.status(502).json({
            error: `Attachment "${att.fileName}" could not be found in storage.`,
          });
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        addBinary({
          fileName: att.fileName,
          contentType: att.contentType || "application/octet-stream",
          content: Buffer.concat(chunks),
        });
      } catch (attErr) {
        res.status(502).json({
          error: `Could not read attachment "${att.fileName}" from storage: ${attErr instanceof Error ? attErr.message : String(attErr)}`,
        });
        return;
      }
    }

    let emailResult;
    try {
      emailResult = await sendProposalEmailTransport({
        proposalId: id,
        proposalNumber: promotedNumber,
        revisionId: existing.revisionId,
        from,
        to,
        cc,
        subject,
        body: message,
        includeProposalPdf: resolvedAttachments.includeProposalPdf,
        includeOrderAgencySheet: resolvedAttachments.includeOrderAgencySheet,
        attachmentNames: resolvedAttachments.attachmentNames,
        attachments: binaryAttachments,
        sentBy,
      });
    } catch (mailErr) {
      res.status(502).json({
        error: mailErr instanceof Error ? mailErr.message : "Failed to send email via Microsoft Graph.",
      });
      return;
    }

    const sentDate = now.toISOString().slice(0, 10);
    const sentAt = now.toISOString();
    const sentTo = to.join(", ");
    const sentEmail: StoredSentEmail = {
      from: from || null,
      to,
      cc,
      subject,
      body: message,
      attachments: binaryAttachments.length > 0
        ? binaryAttachments.map((a) => a.fileName)
        : resolvedAttachments.attachmentNames,
      sentAt,
      mode: emailResult.mode,
    };
    const resolvedNamedPlace = isDraft
      ? await resolveNamedPlaceOnActivate({
          details: existingDetails,
          shippingAddress: extractShippingAddress(existing),
          customerCompany: existing.customerCompany,
        })
      : "";

    const updatedDetailsJson = JSON.stringify({
      ...existingDetails,
      quoteNumber: promotedNumber,
      ...(resolvedNamedPlace ? { namedPlace: resolvedNamedPlace } : {}),
      ...(from ? { sentFrom: from } : {}),
      sentTo,
      sentDate,
      sentAt,
      sentEmail,
    });

    await db
      .update(proposalsTable)
      .set({
        proposalNumber: promotedNumber,
        detailsJson: updatedDetailsJson,
        status: isDraft ? "sent" : currentStatus,
        updatedAt: now,
      })
      .where(eq(proposalsTable.id, id));

    if (promotedNumber !== existing.proposalNumber) {
      await syncSalesOrderNotesProposalNumber(existing.proposalNumber, promotedNumber);
    }
    await updateRevisionSentDetails(id, existing.revisionId, {
      ...(from ? { sentFrom: from } : {}),
      sentTo,
      sentDate,
      sentAt,
      sentEmail,
      ...(resolvedNamedPlace ? { namedPlace: resolvedNamedPlace } : {}),
    });
    const detail = await loadFullProposal(id);
    res.json({ proposal: detail, email: emailResult });
  } catch (err) {
    next(err);
  }
});

/** Manually mark a Draft proposal as Sent with recipient and sent date. */
router.post("/proposals/:id/mark-sent", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    if (normalizeStatus(existing.status) !== "draft") {
      res.status(400).json({ error: "Activate is only available when the Proposal status is Draft." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const sentTo = nonEmptyString(body.sentTo, 500);
    if (!sentTo) {
      res.status(400).json({ error: "Enter who the proposal was sent to." });
      return;
    }
    const sentDate = nonEmptyString(body.sentDate, 32);
    if (!sentDate || !/^\d{4}-\d{2}-\d{2}$/.test(sentDate)) {
      res.status(400).json({ error: "Enter a valid sent date (YYYY-MM-DD)." });
      return;
    }
    const now = new Date();
    const sentAt = now.toISOString();

    const promotedNumber = isDraftProposalNumber(existing.proposalNumber)
      ? generateServerProposalNumber(now)
      : existing.proposalNumber;
    const existingDetails = parseJson<Record<string, unknown>>(existing.detailsJson, {});
    const resolvedNamedPlace = await resolveNamedPlaceOnActivate({
      details: existingDetails,
      shippingAddress: extractShippingAddress(existing),
      customerCompany: existing.customerCompany,
    });
    const updatedDetailsJson = JSON.stringify({
      ...existingDetails,
      quoteNumber: promotedNumber,
      ...(resolvedNamedPlace ? { namedPlace: resolvedNamedPlace } : {}),
      sentTo,
      sentDate,
      sentAt,
    });

    await db
      .update(proposalsTable)
      .set({
        proposalNumber: promotedNumber,
        detailsJson: updatedDetailsJson,
        status: "sent",
        updatedAt: now,
      })
      .where(eq(proposalsTable.id, id));

    await syncSalesOrderNotesProposalNumber(existing.proposalNumber, promotedNumber);
    await updateRevisionSentDetails(id, existing.revisionId, {
      sentTo,
      sentDate,
      sentAt,
      ...(resolvedNamedPlace ? { namedPlace: resolvedNamedPlace } : {}),
    });
    const detail = await loadFullProposal(id);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

/** Sales Notes (stored in crm.quote_salesordernotes) */
router.post("/proposals/:id/notes", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db
      .select({
        id: proposalsTable.id,
        proposalNumber: proposalsTable.proposalNumber,
        status: proposalsTable.status,
        detailsJson: proposalsTable.detailsJson,
      })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const salesOrderNoteId = nonEmptyString(req.body?.salesOrderNoteId, 255);
    if (!salesOrderNoteId) {
      res.status(400).json({ error: "Sales Note Description is required." });
      return;
    }
    const notesType = nonEmptyString(req.body?.notesType, 120);
    if (!notesType) {
      res.status(400).json({ error: "Notes Type is required." });
      return;
    }
    if (!VALID_SALES_ORDER_NOTE_TYPES.has(notesType)) {
      res.status(400).json({ error: "Invalid Notes Type selected." });
      return;
    }
    const rawRestrictions = optionalString(req.body?.restrictions, 60);
    if (rawRestrictions && !VALID_SALES_ORDER_NOTE_RESTRICTIONS.has(rawRestrictions)) {
      res.status(400).json({ error: "Invalid Restrictions selected." });
      return;
    }
    const details = optionalString(req.body?.details, 4000);

    const [created] = await db
      .insert(quoteSalesOrderNotesTable)
      .values({
        salesOrderNoteId,
        notesType,
        restrictions: rawRestrictions,
        details,
        proposalNumberRef: existing.proposalNumber,
      })
      .returning();
    await db.update(proposalsTable).set({ updatedAt: new Date() }).where(eq(proposalsTable.id, id));
    res.status(201).json(serializeNote(created!));
  } catch (err) {
    next(err);
  }
});

router.patch("/proposals/:id/notes/:noteId", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const noteId = Number(req.params.noteId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(noteId) || noteId <= 0) {
      res.status(400).json({ error: "Invalid id." });
      return;
    }
    const [existing] = await db
      .select({
        id: proposalsTable.id,
        proposalNumber: proposalsTable.proposalNumber,
        status: proposalsTable.status,
        detailsJson: proposalsTable.detailsJson,
      })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const salesOrderNoteId = nonEmptyString(req.body?.salesOrderNoteId, 255);
    if (!salesOrderNoteId) {
      res.status(400).json({ error: "Sales Note Description is required." });
      return;
    }
    const notesType = nonEmptyString(req.body?.notesType, 120);
    if (!notesType) {
      res.status(400).json({ error: "Notes Type is required." });
      return;
    }
    if (!VALID_SALES_ORDER_NOTE_TYPES.has(notesType)) {
      res.status(400).json({ error: "Invalid Notes Type selected." });
      return;
    }
    const rawRestrictions = optionalString(req.body?.restrictions, 60);
    if (rawRestrictions && !VALID_SALES_ORDER_NOTE_RESTRICTIONS.has(rawRestrictions)) {
      res.status(400).json({ error: "Invalid Restrictions selected." });
      return;
    }
    const details = optionalString(req.body?.details, 4000);

    const [updated] = await db
      .update(quoteSalesOrderNotesTable)
      .set({
        salesOrderNoteId,
        notesType,
        restrictions: rawRestrictions,
        details,
      })
      .where(
        and(
          eq(quoteSalesOrderNotesTable.rowid, noteId),
          eq(quoteSalesOrderNotesTable.proposalNumberRef, existing.proposalNumber),
        ),
      )
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Note not found." });
      return;
    }
    await db.update(proposalsTable).set({ updatedAt: new Date() }).where(eq(proposalsTable.id, id));
    res.json(serializeNote(updated));
  } catch (err) {
    next(err);
  }
});

router.delete("/proposals/:id/notes/:noteId", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const noteId = Number(req.params.noteId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(noteId) || noteId <= 0) {
      res.status(400).json({ error: "Invalid id." });
      return;
    }
    const [existing] = await db
      .select({
        id: proposalsTable.id,
        proposalNumber: proposalsTable.proposalNumber,
        status: proposalsTable.status,
        detailsJson: proposalsTable.detailsJson,
      })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const [deleted] = await db
      .delete(quoteSalesOrderNotesTable)
      .where(
        and(
          eq(quoteSalesOrderNotesTable.rowid, noteId),
          eq(quoteSalesOrderNotesTable.proposalNumberRef, existing.proposalNumber),
        ),
      )
      .returning({ rowid: quoteSalesOrderNotesTable.rowid });
    if (!deleted) {
      res.status(404).json({ error: "Note not found." });
      return;
    }
    res.json({ ok: true, id: deleted.rowid });
  } catch (err) {
    next(err);
  }
});

/** Parse an attached Customer Purchase Order to extract PO number and verify Delivery Address. */
router.post("/proposals/:id/parse-po", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fileName = nonEmptyString(body.fileName, 255) ?? "po.pdf";
    const contentType = nonEmptyString(body.contentType, 150) ?? "application/octet-stream";
    const contentBase64 = typeof body.contentBase64 === "string" ? body.contentBase64.trim() : "";
    if (!contentBase64) {
      res.status(400).json({ error: "PO file content is required." });
      return;
    }
    const buffer = Buffer.from(contentBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_ATTACHMENT_BYTES) {
      res.status(400).json({ error: "PO file is empty or exceeds the 25 MB limit." });
      return;
    }
    const proposalShipping = extractShippingAddress(existing);
    const result = await parsePoDocument({
      buffer,
      fileName,
      contentType,
      proposalShipping,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/** Attachments: presigned upload URL -> record metadata -> download -> delete */
router.post("/proposals/:id/attachments/upload-url", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db
      .select({ id: proposalsTable.id, status: proposalsTable.status, detailsJson: proposalsTable.detailsJson })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fileName = nonEmptyString(body.fileName, 255);
    const contentType = nonEmptyString(body.contentType, 150) ?? "application/octet-stream";
    const size = typeof body.size === "number" ? body.size : NaN;
    if (!fileName || !Number.isSafeInteger(size) || size <= 0 || size > MAX_ATTACHMENT_BYTES) {
      res.status(400).json({ error: "Invalid attachment upload. Maximum file size is 25 MB." });
      return;
    }
    if (!blobStorageConfigured()) {
      res.status(503).json({ error: "File storage is not set up: the Azure Blob Storage secrets (AZURE_STORAGE_*) are missing." });
      return;
    }
    // Azure Blob: the browser sends the file to this server, which writes it to the container.
    const upload = newAttachmentUpload(id, fileName);
    res.json({ uploadURL: upload.uploadPath, uploadPath: upload.uploadPath, objectPath: upload.objectPath, contentType, storage: "azure-blob" });
  } catch (err) {
    next(err);
  }
});

/** Receives one file (raw body) and writes it to Azure Blob Storage. Never overwrites an existing blob. */
router.put("/proposals/:id/attachments/upload/:uploadId", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const uploadId = String(req.params.uploadId);
    const name = typeof req.query.name === "string" ? req.query.name : "";
    if (!Number.isInteger(id) || id <= 0 || !name || safeFileName(name) !== name) {
      res.status(400).json({ error: "Invalid upload." });
      return;
    }
    const blobName = blobNameFor(`azure-blob:proposals/${id}/${uploadId}/${name}`, id);
    if (!blobName || !blobStorageConfigured()) {
      res.status(400).json({ error: "Invalid upload." });
      return;
    }
    const declared = Number(req.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_ATTACHMENT_BYTES) {
      res.status(413).json({ error: "Maximum file size is 25 MB." });
      return;
    }
    const [existing] = await db
      .select({ id: proposalsTable.id, status: proposalsTable.status, detailsJson: proposalsTable.detailsJson })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const size = await uploadAttachmentStream(blobName, req, req.get("content-type") ?? "application/octet-stream");
    res.status(201).json({ ok: true, size });
  } catch (err) {
    if (err instanceof UploadTooLargeError) {
      res.status(413).json({ error: err.message });
      return;
    }
    if ((err as { statusCode?: number }).statusCode === 409) {
      res.status(409).json({ error: "This upload was already sent." });
      return;
    }
    next(err);
  }
});

router.post("/proposals/:id/attachments", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db
      .select({ id: proposalsTable.id, status: proposalsTable.status, detailsJson: proposalsTable.detailsJson })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawObjectPath = nonEmptyString(body.objectPath, 500);
    const fileName = nonEmptyString(body.fileName, 255);
    const contentType = nonEmptyString(body.contentType, 150) ?? "application/octet-stream";
    const sizeBytes = typeof body.sizeBytes === "number" && Number.isSafeInteger(body.sizeBytes) && body.sizeBytes > 0 ? body.sizeBytes : null;
    if (!rawObjectPath || !fileName || !sizeBytes || sizeBytes > MAX_ATTACHMENT_BYTES) {
      res.status(400).json({ error: "Invalid attachment metadata." });
      return;
    }
    const blobName = blobNameFor(rawObjectPath, id);
    const stored = blobName && blobStorageConfigured() ? await attachmentSize(blobName) : null;
    if (stored === null || stored !== sizeBytes) {
      res.status(400).json({ error: "The file was not received completely. Please attach it again." });
      return;
    }
    const storagePath = rawObjectPath;
    const uploadedBy = optionalString(body.uploadedBy, 200);
    const [created] = await db
      .insert(proposalAttachmentsTable)
      .values({ proposalId: id, storagePath, fileName, contentType, sizeBytes, uploadedBy })
      .returning();
    await db.update(proposalsTable).set({ updatedAt: new Date() }).where(eq(proposalsTable.id, id));
    res.status(201).json(serializeAttachment(created!));
  } catch (err) {
    next(err);
  }
});

router.get("/proposals/:id/attachments/:attachmentId/download", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: "Invalid id." });
      return;
    }
    const [row] = await db
      .select()
      .from(proposalAttachmentsTable)
      .where(and(eq(proposalAttachmentsTable.id, attachmentId), eq(proposalAttachmentsTable.proposalId, id)));
    if (!row) {
      res.status(404).json({ error: "Attachment not found." });
      return;
    }
    const inlineRequested = req.query.inline === "1" || req.query.inline === "true";
    const safeName = row.fileName.replace(/["\r\n]/g, "");
    const lowerName = safeName.toLowerCase();
    let contentType = row.contentType || "application/octet-stream";
    if (inlineRequested) {
      if (lowerName.endsWith(".html") || lowerName.endsWith(".htm") || lowerName.endsWith(".svg")) {
        contentType = "text/plain; charset=utf-8";
      } else if (contentType === "application/octet-stream") {
        if (lowerName.endsWith(".pdf")) contentType = "application/pdf";
        else if (lowerName.endsWith(".png")) contentType = "image/png";
        else if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) contentType = "image/jpeg";
        else if (lowerName.endsWith(".gif")) contentType = "image/gif";
        else if (lowerName.endsWith(".webp")) contentType = "image/webp";
        else if (lowerName.endsWith(".txt") || lowerName.endsWith(".csv") || lowerName.endsWith(".json") || lowerName.endsWith(".log") || lowerName.endsWith(".md")) {
          contentType = "text/plain; charset=utf-8";
        }
      }
    }
    const sendHeaders = () => {
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Length", String(row.sizeBytes));
      res.setHeader(
        "Content-Disposition",
        `${inlineRequested ? "inline" : "attachment"}; filename="${safeName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
    };
    if (isBlobPath(row.storagePath)) {
      const blobName = blobNameFor(row.storagePath, id);
      const stream = blobName ? await downloadAttachmentStream(blobName) : null;
      if (!stream) {
        res.status(404).json({ error: "Attachment file not found in storage." });
        return;
      }
      sendHeaders();
      stream.on("error", next).pipe(res);
      return;
    }
    // Attached before Azure Blob and not copied yet (src/scripts/copy-attachments-to-blob.ts).
    res.status(404).json({ error: "This file is still in the old Replit storage. Ask an Admin to run the copy to Azure Blob Storage." });
  } catch (err) {
    next(err);
  }
});

router.delete("/proposals/:id/attachments/:attachmentId", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: "Invalid id." });
      return;
    }
    const [existing] = await db
      .select({ id: proposalsTable.id, status: proposalsTable.status, detailsJson: proposalsTable.detailsJson })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const [deleted] = await db
      .delete(proposalAttachmentsTable)
      .where(and(eq(proposalAttachmentsTable.id, attachmentId), eq(proposalAttachmentsTable.proposalId, id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Attachment not found." });
      return;
    }
    try {
      await removeStoredAttachment(deleted.storagePath, id);
    } catch {
      // Ignore if already removed from storage.
    }
    res.json({ ok: true, id: deleted.id });
  } catch (err) {
    next(err);
  }
});

/** Removes an attachment's file from Azure Blob Storage (files not copied from Replit storage are left there). */
async function removeStoredAttachment(storagePath: string, proposalId: number) {
  if (!isBlobPath(storagePath)) return;
  const blobName = blobNameFor(storagePath, proposalId);
  if (blobName) await deleteAttachmentBlob(blobName);
}

router.delete("/proposals/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid proposal id." });
      return;
    }
    const [existing] = await db
      .select({ id: proposalsTable.id, status: proposalsTable.status, detailsJson: proposalsTable.detailsJson })
      .from(proposalsTable)
      .where(eq(proposalsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    if (isProposalOrderedOrLinkedToFo(existing)) {
      res.status(409).json({ error: proposalLockedErrorMessage(existing), locked: true });
      return;
    }
    const attachments = await db
      .select()
      .from(proposalAttachmentsTable)
      .where(eq(proposalAttachmentsTable.proposalId, id));
    const [deleted] = await db
      .delete(proposalsTable)
      .where(eq(proposalsTable.id, id))
      .returning({ id: proposalsTable.id });
    if (!deleted) {
      res.status(404).json({ error: "Proposal not found." });
      return;
    }
    for (const att of attachments) {
      try {
        await removeStoredAttachment(att.storagePath, id);
      } catch {
        // Ignore missing storage object.
      }
    }
    res.json({ ok: true, id: deleted.id });
  } catch (err) {
    next(err);
  }
});

export default router;
