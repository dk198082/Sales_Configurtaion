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
  // cf_mappedtoax is a true/false column; text forms ("Yes", "true", "t", "1") are accepted too.
  if (["yes", "true", "t", "1", "y", "mapped"].includes(s)) return true;
  if (["no", "false", "f", "0", "n", "not mapped", "unknown"].includes(s)) return false;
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
  contactNumber: string | null; contactNumbers: Record<string, string>; usukin: string | null; customerGroup: Record<string, string>; contactEmail: string | null;
  /** The contact's id and name in the view (one row per contact of an opportunity is possible). */
  contactId: string | null;
  contactName: string | null;
  opportunityName: string | null;
  customerId: string | null;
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
          // toadditionalsupport, else another ...additionalsupport column, never a ..._name label column.
          additionalSupport: pick((n) => n === "toadditionalsupport")
            ?? pick((n) => n.includes("additionalsupport") && !n.endsWith("name")),
          // The contact's "mapped to AX" flag: cf_mappedtoax in this view (a contact_... name is used if present).
          contactMapped: pick((n) => n.includes("contact") && (n.includes("mappedtoax") || n.includes("maptoax")))
            ?? pick((n) => n === "cfmappedtoax" || n === "mappedtoax"),
          contactAxStatus: pick((n) => n.includes("contact") && n.includes("axstatus")),
          // The contact's number in F&O (ContactPersonId).
          contactNumber: pick((n) => n === "cfcontactnumber" || n === "contactcfcontactnumber" || n === "contactnumber"),
          contactNumbers: contactNumberCols(cols),
          // The opportunity's region (US / UK / IN / CN): which cf_contactnumber.. column to read.
          usukin: pick((n) => n === "cfusukinname") ?? pick((n) => n === "usukinname"),
          customerGroup: group,
          contactEmail: pick((n) => n.includes("contact") && n.includes("email")),
          // The opportunity's contact: parentcontactid / parent_contact_name in crm.vw_proposal_opportunities.
          contactId: pick((n) => n === "parentcontactid" || n === "contactid" || n === "contactcontactid" || n === "primarycontactid" || n === "cfcontactid"),
          contactName: pick((n) => n === "parentcontactname" || n === "contactfullname" || n === "fullname" || n === "contactname" || n === "contact"),
          opportunityName: pick((n) => n === "name" || n === "opportunityname"),
          customerId: pick((n) => n === "customerid"),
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

/** The proposal's contact, as the proposal knows it (CRM contact id when it was picked from CRM): picks the view row when an opportunity has several. */
export type ProposalContact = { id: string; email: string; name: string; accountId: string };

/**
 * The contact's F&O number as SQL: cf_contactnumber; when it is blank, the column for the opportunity's
 * cf_usukin_name (US → cf_contactnumberus, UK → cf_contactnumberuk, IN → cf_contactnumberin,
 * CN → cf_contactnumbercn). Without a cf_usukin_name column, the order company's region is used.
 */
function contactNumberSql(cols: Record<string, string>, usukinCol: string | null, region: string): string {
  const parts: string[] = [];
  if (cols.any) parts.push(`nullif(trim(${quote(cols.any)}::text), '')`);
  const regional = (["us", "uk", "in", "cn"] as const).filter((r) => cols[r]);
  if (regional.length) {
    if (usukinCol) {
      parts.push(`case lower(trim(${quote(usukinCol)}::text)) ${regional.map((r) => `when '${r}' then nullif(trim(${quote(cols[r]!)}::text), '')`).join(" ")} end`);
    } else if (cols[region]) {
      parts.push(`nullif(trim(${quote(cols[region]!)}::text), '')`);
    }
  }
  return parts.length ? `coalesce(${parts.join(", ")})` : "null";
}

/** cf_contactnumber, cf_contactnumberus/uk/in/cn (also contact_… names) found in a column list. */
function contactNumberCols(columns: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of columns) {
    const m = /^(?:contact)?(?:cf)?contactnumber(us|uk|in|cn)?$/.exec(norm(c));
    if (m && !out[m[1] ?? "any"]) out[m[1] ?? "any"] = c;
  }
  return out;
}

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

export async function proposalOpportunity(opportunityId: string, companyCode: string, contact: ProposalContact, proposalNumber = "") {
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
    cols.contactMapped ? `${quote(cols.contactMapped)}::text as contact_mapped` : "null as contact_mapped",
    cols.contactAxStatus ? `${quote(cols.contactAxStatus)}::text as contact_ax_status` : "null as contact_ax_status",
    `${contactNumberSql(cols.contactNumbers, cols.usukin, region)} as contact_number`,
    cols.usukin ? `${quote(cols.usukin)}::text as usukin` : "null as usukin",
    groupCol ? `${quote(groupCol)}::text as customer_group` : "null as customer_group",
    cols.contactEmail ? `${quote(cols.contactEmail)}::text as contact_email` : "null as contact_email",
    cols.contactId ? `${quote(cols.contactId)}::text as contact_id` : "null as contact_id",
    cols.contactName ? `${quote(cols.contactName)}::text as contact_name` : "null as contact_name",
    cols.opportunityName ? `${quote(cols.opportunityName)}::text as opportunity_name` : "null as opportunity_name",
    cols.customerId ? `${quote(cols.customerId)}::text as customer_id` : "null as customer_id",
  ].join(", ");
  type Row = {
    additional_support: unknown; contact_mapped: string | null; contact_ax_status: string | null; contact_number: string | null;
    customer_group: string | null; contact_email: string | null; contact_id: string | null; contact_name: string | null;
    opportunity_name: string | null; usukin: string | null; customer_id: string | null;
  };
  let rows: Row[] = [];
  // By the proposal's own number when the view has that column, else by the opportunity id. Ids are compared as
  // lower-case text without braces, so a GUID written in upper case or as {…} still matches.
  const tries: { where: string; value: string; label: string }[] = [];
  if (cols.proposalNumber && proposalNumber) {
    tries.push({ where: `lower(btrim(${quote(cols.proposalNumber)}::text)) = $1`, value: proposalNumber.trim().toLowerCase(), label: `${cols.proposalNumber} = ${proposalNumber}` });
  }
  if (cols.id && opportunityId) {
    tries.push({ where: `lower(btrim(${quote(cols.id)}::text, '{} ')) = $1`, value: guidText(opportunityId), label: `${cols.id} = ${guidText(opportunityId)}` });
  }
  try {
    for (const t of tries) {
      ({ rows } = await crm.query<Row>(`select ${select} from crm.vw_proposal_opportunities where ${t.where} limit 100`, [t.value]));
      if (rows.length) break;
    }
  } catch (err) {
    logger.warn({ err, opportunityId }, "crm.vw_proposal_opportunities could not be read");
    return none(`crm.vw_proposal_opportunities could not be read: ${(err as Error).message}`);
  }
  if (!rows.length) {
    return none(`No row in crm.vw_proposal_opportunities where ${tries.map((t) => t.label).join(" or ")}. If the view lists proposals through d365fo.proposals.opportunityid, save the proposal once (or run deploy/backfill-proposal-opportunityid.sql) so that column is filled.`);
  }

  // ── The contact: only from crm.vw_proposal_opportunities ──
  // The view's row for the proposal's opportunity gives cf_mappedtoax, contact_ax_status and cf_contactnumber.
  // With several rows (one per contact), the proposal's contact's row; else the row with a contact number.
  const ids = [contact.id].filter(Boolean).map((v) => guidText(v));
  const emails = [contact.email].filter(Boolean).map((v) => lower(v));
  const names = [contact.name].filter(Boolean).map((v) => lower(v));
  const contactRow =
    rows.find((r) => r.contact_id && ids.includes(guidText(r.contact_id))) ??
    rows.find((r) => r.contact_email && emails.includes(lower(r.contact_email))) ??
    rows.find((r) => r.contact_name && names.includes(lower(r.contact_name))) ??
    rows.find((r) => r.contact_number?.trim()) ??
    rows[0]!;
  const oppRow = contactRow;
  const contactLabel = [contactRow.contact_name, contactRow.contact_email && `<${contactRow.contact_email}>`].filter(Boolean).join(" ")
    || [contact.name, contact.email && `<${contact.email}>`].filter(Boolean).join(" ") || null;
  const mappedRaw = contactRow.contact_mapped ?? null;
  const axStatus = contactRow.contact_ax_status ?? null;
  const number = contactRow.contact_number ?? null;
  const contactNote: string | null = null;
  return {
    row: {
      additionalSupport: numberOrNull(oppRow.additional_support),
      // Mapped only when cf_mappedtoax is true (contact_ax_status is shown, not used).
      contactMapped: contactNote ? null : truthy(mappedRaw),
      contactAxStatus: axStatus?.trim() || null,
      contactNumber: number?.trim() || null,
      customerGroup: oppRow.customer_group?.trim() || null,
      contactLabel,
      contactMappedRaw: mappedRaw === null || mappedRaw === undefined ? null : String(mappedRaw).trim(),
      contactSource: "crm.vw_proposal_opportunities",
      // Which columns were read for the F&O contact number (company's own first).
      contactNumberColumns: (() => {
        const r = (contactRow.usukin ?? "").trim().toLowerCase();
        const regional = cols.usukin ? cols.contactNumbers[r] : cols.contactNumbers[region];
        return [cols.contactNumbers.any, regional && `${regional}${cols.usukin && contactRow.usukin ? ` (cf_usukin_name ${contactRow.usukin})` : ""}`].filter(Boolean) as string[];
      })(),
      contactNote,
      opportunityName: rows[0]!.opportunity_name?.trim() || null,
      // For the order's contact: the opportunity's contact (parentcontactid) and customer account.
      opportunityContactId: contactRow.contact_id?.trim() || null,
      opportunityCustomerId: contactRow.customer_id?.trim() || null,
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

/** FO_SALES_TYPE: Journal (default) or Sales; any other value of F&O's SalesType enum is passed on as given. */
export function salesType(): string {
  const v = process.env.FO_SALES_TYPE?.trim();
  if (!v) return "Journal";
  const known = ["Journal", "Sales", "Subscription", "ReturnItem", "ItemReq", "Prepayment"];
  return known.find((k) => k.toLowerCase() === v.toLowerCase()) ?? "Journal";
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

// ── The order's contact, read live from crm.contact ─────────────────────────
/**
 * The contact checked for the F&O order and sent as ContactPersonId:
 * 1. the contact selected on the proposal (its crm.contact contactid; for older proposals that kept only the
 *    name and email, the account's contact with that email, else that full name);
 * 2. only when the proposal has no contact: the opportunity's parentcontactid.
 * Read from crm.contact every time (no cache), so Check again sees changes at once. Valid when the contact
 * belongs to the proposal's customer account (parentcustomerid), cf_mappedtoax IS TRUE, is_deleted IS FALSE and
 * the contact number of the order's company is filled (TOUS → cf_contactnumberus, TOUK → …uk, TOIN → …in,
 * TOCN → …cn).
 */
export type OrderContact = {
  source: "proposal" | "opportunity" | null;
  contactId: string | null;
  label: string | null;
  mapped: boolean;
  mappedRaw: string | null;
  number: string | null;
  numberColumn: string | null;
  /** Why the contact cannot be used (blocking), or null. */
  problem: string | null;
};

type ContactTableCols = { mapped: string | null; deleted: string | null; numbers: Record<string, string> };
let contactTableCols: Promise<ContactTableCols> | null = null;
let contactTableColsAt = 0;
function findContactTableCols(): Promise<ContactTableCols> {
  if (contactTableCols && Date.now() - contactTableColsAt > 10 * 60_000) contactTableCols = null;
  if (!contactTableCols) {
    contactTableColsAt = Date.now();
    const crm = getAzureCrmPool();
    contactTableCols = (crm ? columnsOf(crm, "crm", "contact") : Promise.resolve([] as string[]))
      .then((cols) => {
        const pick = (test: (n: string) => boolean) => cols.find((c) => test(norm(c))) ?? null;
        const numbers: Record<string, string> = {};
        for (const c of cols) {
          const m = /^cfcontactnumber(us|uk|in|cn)$/.exec(norm(c));
          if (m) numbers[m[1]!] = c;
        }
        return { mapped: pick((n) => n === "cfmappedtoax"), deleted: pick((n) => n === "isdeleted"), numbers };
      })
      .catch((err) => {
        contactTableCols = null;
        throw err;
      });
  }
  return contactTableCols;
}

/** cf_mappedtoax as stored (True / False); only TRUE counts. */
export const isMappedTrue = (v: unknown) => v === true || ["true", "t"].includes(String(v ?? "").trim().toLowerCase());

export async function orderContact(input: {
  contactId: string; contactEmail: string; contactName: string;
  accountId: string; companyCode: string; opportunityContactId: string | null;
}): Promise<OrderContact> {
  const result: OrderContact = { source: null, contactId: null, label: null, mapped: false, mappedRaw: null, number: null, numberColumn: null, problem: null };
  const crm = getAzureCrmPool();
  if (!crm) return { ...result, problem: "The CRM database (Azure d365crm) is not connected, so crm.contact could not be read." };
  const cols = await findContactTableCols();
  if (!cols.mapped) return { ...result, problem: "crm.contact has no cf_mappedtoax column." };
  const region = input.companyCode.toUpperCase().replace(/^TO/, "").toLowerCase();
  const numberCol = cols.numbers[region] ?? null;
  result.numberColumn = numberCol ?? `cf_contactnumber${region || ".."}`;
  const sel = `contactid::text as id,
    coalesce(nullif(trim(fullname), ''), nullif(trim(concat_ws(' ', firstname, lastname)), '')) as name,
    nullif(trim(emailaddress1), '') as email, parentcustomerid::text as account,
    ${quote(cols.mapped)} as mapped, ${cols.deleted ? `${quote(cols.deleted)}` : "false"} as deleted,
    ${numberCol ? `nullif(trim(${quote(numberCol)}::text), '')` : "null"} as number`;
  type Row = { id: string; name: string | null; email: string | null; account: string | null; mapped: unknown; deleted: unknown; number: string | null };
  const notDeleted = cols.deleted ? ` and ${quote(cols.deleted)} is not true` : "";
  const account = input.accountId ? guidText(input.accountId) : "";

  let row: Row | undefined;
  const hasProposalContact = Boolean(input.contactId || input.contactEmail || input.contactName);
  if (input.contactId) {
    row = (await crm.query<Row>(`select ${sel} from crm.contact where contactid::text = $1 limit 1`, [guidText(input.contactId)])).rows[0];
    result.source = "proposal";
  } else if (hasProposalContact) {
    // Older proposals kept the contact's name and email only: the account's contact with that email, else name.
    result.source = "proposal";
    const within = account ? " and lower(parentcustomerid::text) = $2" : "";
    if (input.contactEmail) {
      row = (await crm.query<Row>(`select ${sel} from crm.contact where lower(trim(emailaddress1)) = $1${within}${notDeleted} limit 1`,
        account ? [lower(input.contactEmail), account] : [lower(input.contactEmail)])).rows[0];
    }
    if (!row && input.contactName) {
      row = (await crm.query<Row>(`select ${sel} from crm.contact
        where lower(coalesce(nullif(trim(fullname), ''), trim(concat_ws(' ', firstname, lastname)))) = $1${within}${notDeleted} limit 1`,
        account ? [lower(input.contactName), account] : [lower(input.contactName)])).rows[0];
    }
  } else if (input.opportunityContactId) {
    result.source = "opportunity";
    row = (await crm.query<Row>(`select ${sel} from crm.contact where contactid::text = $1 limit 1`, [guidText(input.opportunityContactId)])).rows[0];
  }

  const asked = [input.contactName, input.contactEmail && `<${input.contactEmail}>`].filter(Boolean).join(" ") || null;
  if (!result.source) return { ...result, problem: "No contact is selected on the proposal, and the opportunity has no contact. Select the contact on the proposal (Order details)." };
  if (!row) {
    return { ...result, label: asked, problem: `${asked ?? "The selected contact"} was not found in crm.contact${account && !input.contactId ? " for this customer account" : ""}. Select the contact again on the proposal (Order details).` };
  }
  result.contactId = row.id;
  result.label = [row.name, row.email && `<${row.email}>`].filter(Boolean).join(" ") || asked;
  result.mappedRaw = row.mapped === null || row.mapped === undefined ? null : row.mapped === true ? "True" : row.mapped === false ? "False" : String(row.mapped);
  result.mapped = isMappedTrue(row.mapped);
  result.number = row.number?.trim() || null;
  const who = result.label ?? "The contact";
  if (isMappedTrue(row.deleted)) return { ...result, problem: `${who} is deleted in CRM (is_deleted). Select another contact on the proposal.` };
  if (account && row.account && guidText(row.account) !== account) {
    return { ...result, problem: `${who} does not belong to the proposal's customer account (parentcustomerid differs). Select a contact of this customer.` };
  }
  return result;
}
