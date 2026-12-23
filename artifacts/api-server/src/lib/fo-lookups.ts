import { db, pool, getAzureCrmPool, proposalAttachmentsTable, quoteSalesOrderNotesTable } from "@workspace/db";
import { isBlobPath } from "./attachment-storage";
import { eq } from "drizzle-orm";
import { getCatalog } from "./catalog-store";
import { logger } from "./logger";
import { buildChargeCodes, type FoLookups } from "./fo-order";

/**
 * Database lookups for an F&O order. Views are read by finding their column names once (as the app does for
 * other CRM views), so a renamed or added column does not break the app; a missing column is reported in the
 * readiness check instead.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const quote = (c: string) => `"${c.replace(/"/g, '""')}"`;

async function columnsOf(client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: { column_name: string }[] }> }, schema: string, table: string) {
  const { rows } = await client.query(
    "select column_name from information_schema.columns where table_schema = $1 and table_name = $2",
    [schema, table],
  );
  return rows.map((r) => r.column_name);
}

function truthy(v: unknown): boolean | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (["yes", "true", "1", "y", "mapped"].includes(s)) return true;
  if (["no", "false", "0", "n", "not mapped"].includes(s)) return false;
  return null;
}

function numberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

// ── crm.vw_proposal_opportunities ────────────────────────────────────────────
type OppColumns = {
  id: string | null; additionalSupport: string | null; contactMapped: string | null; contactAxStatus: string | null;
  contactNumber: string | null; customerGroup: Record<string, string>; contactEmail: string | null;
  /** A proposal number column, if the view has one: then the proposal's own row is used. */
  proposalNumber: string | null;
  all?: string[];
};
let oppColumns: Promise<OppColumns> | null = null;
let oppColumnsAt = 0;

/** The view's columns, read again every 10 minutes (so a column added to the view is picked up without a restart). */
export function findProposalOpportunityColumns(): Promise<OppColumns> {
  if (oppColumns && Date.now() - oppColumnsAt > 10 * 60_000) oppColumns = null;
  if (!oppColumns) {
    oppColumnsAt = Date.now();
    const crm = getAzureCrmPool();
    oppColumns = (crm ? columnsOf(crm, "crm", "vw_proposal_opportunities") : Promise.resolve([] as string[]))
      .then((cols) => {
        const pick = (test: (n: string) => boolean) => cols.find((c) => test(norm(c))) ?? null;
        const group: Record<string, string> = {};
        for (const c of cols) {
          const m = /^(?:cf)?(?:customergroup|custgroup)(?:id)?(us|uk|in|cn)?$/.exec(norm(c));
          if (m) group[m[1] ?? "any"] = c;
        }
        const found: OppColumns = {
          // opportunityid / opportunity_id, then cf_opportunityid or any ..._opportunityid, then id.
          id: pick((n) => n === "opportunityid") ?? pick((n) => n === "cfopportunityid")
            ?? pick((n) => n.endsWith("opportunityid") && !n.includes("contact")) ?? pick((n) => n === "id"),
          additionalSupport: pick((n) => n.includes("additionalsupport")),
          // The contact's "mapped to AX" flag: cf_mappedtoax in this view (a contact_... name is used if present).
          contactMapped: pick((n) => n.includes("contact") && (n.includes("mappedtoax") || n.includes("maptoax")))
            ?? pick((n) => n === "cfmappedtoax" || n === "mappedtoax"),
          contactAxStatus: pick((n) => n.includes("contact") && n.includes("axstatus")),
          // The contact's number in F&O (ContactPersonId).
          contactNumber: pick((n) => n === "cfcontactnumber" || n === "contactcfcontactnumber" || n === "contactnumber"),
          customerGroup: group,
          contactEmail: pick((n) => n.includes("contact") && n.includes("email")),
          proposalNumber: pick((n) => n === "proposalnumber" || n === "cfproposalnumber" || n === "proposalnumberref" || n === "quotenumber"),
        };
        found.all = cols;
        if (!found.id || !found.additionalSupport || !found.contactMapped) {
          logger.warn({ columns: cols, found }, "crm.vw_proposal_opportunities: some columns for F&O orders were not found");
        }
        return found;
      })
      .catch((err) => {
        oppColumns = null;
        throw err;
      });
  }
  return oppColumns;
}

/** Normalised GUID text: lower case, no braces or spaces. */
const guidText = (v: string) => v.trim().replace(/^\{|\}$/g, "").toLowerCase();

export async function proposalOpportunity(opportunityId: string, companyCode: string, contactEmail: string, proposalNumber = "") {
  const cols = await findProposalOpportunityColumns();
  const crm = getAzureCrmPool();
  const columns = { additionalSupport: Boolean(cols.additionalSupport), contactMapped: Boolean(cols.contactMapped || cols.contactAxStatus) };
  const none = (reason: string) => ({ row: null, columns, reason });
  if (!crm) return none("The CRM database (Azure d365crm) is not connected, so crm.vw_proposal_opportunities could not be read.");
  if (!cols.all?.length) return none("crm.vw_proposal_opportunities was not found in the CRM database.");
  if (!cols.id && !cols.proposalNumber) return none(`crm.vw_proposal_opportunities has no opportunity id column (it has: ${cols.all.join(", ")}).`);
  if (!opportunityId && !(cols.proposalNumber && proposalNumber)) return none("The proposal has no opportunity. Create it from an opportunity, or pick one on the proposal.");
  const region = companyCode.toUpperCase().replace(/^TO/, "").toLowerCase();
  const groupCol = cols.customerGroup[region] ?? cols.customerGroup.any ?? null;
  const select = [
    cols.additionalSupport ? `${quote(cols.additionalSupport)} as additional_support` : "null as additional_support",
    cols.contactMapped ? `${quote(cols.contactMapped)} as contact_mapped` : "null as contact_mapped",
    cols.contactAxStatus ? `${quote(cols.contactAxStatus)}::text as contact_ax_status` : "null as contact_ax_status",
    cols.contactNumber ? `${quote(cols.contactNumber)}::text as contact_number` : "null as contact_number",
    groupCol ? `${quote(groupCol)}::text as customer_group` : "null as customer_group",
    cols.contactEmail ? `${quote(cols.contactEmail)}::text as contact_email` : "null as contact_email",
  ].join(", ");
  let rows: {
    additional_support: unknown; contact_mapped: unknown; contact_ax_status: string | null; contact_number: string | null;
    customer_group: string | null; contact_email: string | null;
  }[];
  // By the proposal's own number when the view has that column, else by the opportunity id. Ids are compared as
  // lower-case text without braces, so a GUID written in upper case or as {…} still matches.
  const tries: { where: string; value: string; label: string }[] = [];
  if (cols.proposalNumber && proposalNumber) {
    tries.push({ where: `lower(btrim(${quote(cols.proposalNumber)}::text)) = $1`, value: proposalNumber.trim().toLowerCase(), label: `${cols.proposalNumber} = ${proposalNumber}` });
  }
  if (cols.id && opportunityId) {
    tries.push({ where: `lower(btrim(${quote(cols.id)}::text, '{} ')) = $1`, value: guidText(opportunityId), label: `${cols.id} = ${guidText(opportunityId)}` });
  }
  rows = [];
  try {
    for (const t of tries) {
      ({ rows } = await crm.query(`select ${select} from crm.vw_proposal_opportunities where ${t.where} limit 50`, [t.value]));
      if (rows.length) break;
    }
  } catch (err) {
    logger.warn({ err, opportunityId }, "crm.vw_proposal_opportunities could not be read");
    return none(`crm.vw_proposal_opportunities could not be read: ${(err as Error).message}`);
  }
  // One row per contact is possible: prefer the proposal's contact.
  const row = rows.find((r) => contactEmail && r.contact_email && r.contact_email.trim().toLowerCase() === contactEmail.trim().toLowerCase()) ?? rows[0];
  if (!row) {
    return none(`No row in crm.vw_proposal_opportunities where ${tries.map((t) => t.label).join(" or ")}. If the view lists proposals through d365fo.proposals.opportunityid, save the proposal once (or run deploy/backfill-proposal-opportunityid.sql) so that column is filled.`);
  }
  return {
    row: {
      additionalSupport: numberOrNull(row.additional_support),
      contactMapped: truthy(row.contact_mapped) ?? truthy(row.contact_ax_status),
      contactAxStatus: row.contact_ax_status?.trim() || null,
      contactNumber: row.contact_number?.trim() || null,
      customerGroup: row.customer_group?.trim() || null,
    },
    columns,
    reason: null as string | null,
  };
}

// ── d365fo.vw_sales_users personnel number ───────────────────────────────────
let salesUserCols: Promise<{ email: string | null; personnel: string | null }> | null = null;
function findSalesUserCols() {
  if (!salesUserCols) {
    salesUserCols = columnsOf(pool, "d365fo", "vw_sales_users")
      .then((cols) => {
        const email = ["emailid", "email", "emailaddress", "primaryemail", "email_id"].map((n) => cols.find((c) => norm(c) === norm(n))).find(Boolean) ?? null;
        const personnel = cols.find((c) => norm(c).includes("personnel")) ?? null;
        if (!personnel) logger.warn({ columns: cols }, "d365fo.vw_sales_users: no personnel number column found");
        return { email, personnel };
      })
      .catch((err) => {
        salesUserCols = null;
        throw err;
      });
  }
  return salesUserCols;
}

export async function personnelNumberFor(preparedByEmail: string, preparedByName: string): Promise<string | null> {
  const cols = await findSalesUserCols();
  if (!cols.email || !cols.personnel) return null;
  let email = preparedByEmail.trim();
  if (!email && preparedByName.trim()) {
    const { rows } = await pool.query<{ email: string | null }>(
      "select email from app.app_users where lower(trim(name)) = lower(trim($1)) and coalesce(email, '') <> '' limit 1",
      [preparedByName],
    );
    email = rows[0]?.email ?? "";
  }
  if (!email) return null;
  const { rows } = await pool.query<{ personnel: string | null }>(
    `select ${quote(cols.personnel)}::text as personnel from d365fo.vw_sales_users where lower(trim(${quote(cols.email)})) = lower(trim($1)) limit 1`,
    [email],
  );
  return rows[0]?.personnel?.trim() || null;
}

// ── Catalog and notes ────────────────────────────────────────────────────────
export async function catalogLookup(): Promise<FoLookups["catalog"]> {
  const snap = await getCatalog();
  return (itemNumber) => {
    const part = snap.partsByItem.get(itemNumber);
    if (!part) return null;
    return {
      sc1: part.salesClassification1 ?? null,
      sc2: part.salesClassification2 ?? null,
      sc3: part.salesClassification3 ?? null,
      commGroup: part.itemCommGroup ?? null,
      priceModel: snap.priceModelsByItem?.get(itemNumber) ?? null,
    };
  };
}

export async function salesOrderNotes(proposalNumber: string): Promise<FoLookups["notes"]> {
  const rows = await db.select().from(quoteSalesOrderNotesTable).where(eq(quoteSalesOrderNotesTable.proposalNumberRef, proposalNumber));
  return rows
    .sort((a, b) => a.rowid - b.rowid)
    .map((r) => ({ salesOrderNoteId: r.salesOrderNoteId, restrictions: r.restrictions, details: r.details }));
}

export async function proposalAttachments(proposalId: number): Promise<FoLookups["attachments"]> {
  const rows = await db.select().from(proposalAttachmentsTable).where(eq(proposalAttachmentsTable.proposalId, proposalId));
  return rows
    .sort((a, b) => a.id - b.id)
    .map((r) => ({ id: r.id, fileName: r.fileName, sizeBytes: r.sizeBytes, inBlob: isBlobPath(r.storagePath) }));
}

// ── Settings ─────────────────────────────────────────────────────────────────
/** F&O document type for proposal files: "SO File" (Sales Order File, class Attach file, stored in Azure storage). */
export const attachmentType = () => process.env.FO_ATTACHMENT_TYPE?.trim() || "SO File";
export const attachmentRestriction = (): "Internal" | "External" =>
  process.env.FO_ATTACHMENT_RESTRICTION?.trim().toLowerCase() === "external" ? "External" : "Internal";

/** Charge codes: the built-in Fee-100 … Fee-340 list, plus FO_CHARGE_CODES overrides. Service items stay order lines. */
export function chargeCodes(itemNumbers: string[] = []): FoLookups["chargeCodes"] {
  return buildChargeCodes(itemNumbers, process.env.FO_CHARGE_CODES, () =>
    logger.warn("FO_CHARGE_CODES is not valid JSON; only the built-in fee charge codes are used"));
}

export function repairLevel(): string | null {
  const v = process.env.FO_REPAIR_LEVEL?.trim();
  return v && /^TOLevel[1-5]$/.test(v) ? v : null;
}

// ── Saved progress of each order ─────────────────────────────────────────────
export type FoOrderRecord = {
  proposalId: number;
  baseUrl: string;
  environment: string;
  dataAreaId: string | null;
  salesOrderNumber: string | null;
  status: "in_progress" | "completed" | "failed";
  done: {
    notes: string[]; charges: string[]; lines: string[]; files: string[];
    /** Set before the header is posted, so a later run looks the header up only when it may already exist. */
    headerTried?: boolean;
    /** The step being worked on, and how many of each the order needs (for the progress shown in the dialog). */
    step?: string;
    totals?: { notes: number; charges: number; lines: number; files: number };
  };
  lastError: string | null;
  createdBy: string | null;
  updatedAt: string;
};

let tableReady: Promise<void> | null = null;
/** app.fo_sales_orders: one row per proposal and F&O environment (created at first use). */
export function ensureFoOrderTable(): Promise<void> {
  if (!tableReady) {
    tableReady = pool
      .query(`
        create table if not exists app.fo_sales_orders (
          proposal_id integer not null,
          base_url text not null,
          environment text not null,
          data_area_id text,
          sales_order_number text,
          status text not null default 'in_progress',
          done jsonb not null default '{"notes":[],"charges":[],"lines":[],"files":[]}'::jsonb,
          last_error text,
          created_by text,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now(),
          primary key (proposal_id, base_url)
        )`)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

function toRecord(r: Record<string, unknown>): FoOrderRecord {
  return {
    proposalId: Number(r.proposal_id),
    baseUrl: String(r.base_url),
    environment: String(r.environment),
    dataAreaId: (r.data_area_id as string) ?? null,
    salesOrderNumber: (r.sales_order_number as string) ?? null,
    status: r.status as FoOrderRecord["status"],
    done: { notes: [], charges: [], lines: [], files: [], ...((r.done as object) ?? {}) },
    lastError: (r.last_error as string) ?? null,
    createdBy: (r.created_by as string) ?? null,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  };
}

export async function loadFoOrders(proposalId: number): Promise<FoOrderRecord[]> {
  await ensureFoOrderTable();
  const { rows } = await pool.query("select * from app.fo_sales_orders where proposal_id = $1 order by updated_at desc", [proposalId]);
  return rows.map(toRecord);
}

export async function saveFoOrder(r: Omit<FoOrderRecord, "updatedAt">): Promise<void> {
  await ensureFoOrderTable();
  await pool.query(
    `insert into app.fo_sales_orders (proposal_id, base_url, environment, data_area_id, sales_order_number, status, done, last_error, created_by)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
     on conflict (proposal_id, base_url) do update set
       environment = excluded.environment, data_area_id = excluded.data_area_id,
       sales_order_number = excluded.sales_order_number, status = excluded.status, done = excluded.done,
       last_error = excluded.last_error, updated_at = now()`,
    [r.proposalId, r.baseUrl, r.environment, r.dataAreaId, r.salesOrderNumber, r.status, JSON.stringify(r.done), r.lastError, r.createdBy],
  );
}

/** One order run per proposal at a time, across every server instance (released when the run ends). */
/** True while some server (this one or another) is creating the order for this proposal. */
export async function proposalLocked(proposalId: number): Promise<boolean> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("select pg_try_advisory_lock(hashtext('fo-order'), $1) as locked", [proposalId]);
    if (!rows[0]?.locked) return true;
    await client.query("select pg_advisory_unlock(hashtext('fo-order'), $1)", [proposalId]).catch(() => undefined);
    return false;
  } finally {
    client.release();
  }
}

export async function withProposalLock<T>(proposalId: number, run: () => Promise<T>): Promise<T | "busy"> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("select pg_try_advisory_lock(hashtext('fo-order'), $1) as locked", [proposalId]);
    if (!rows[0]?.locked) return "busy";
    try {
      return await run();
    } finally {
      await client.query("select pg_advisory_unlock(hashtext('fo-order'), $1)", [proposalId]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}
