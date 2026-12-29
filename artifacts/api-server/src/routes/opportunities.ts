import { Router, type IRouter } from "express";
import ExcelJS from "exceljs";
import { getAzureCrmFallbackSchema, getAzureCrmPool } from "@workspace/db";
import {
  OPPORTUNITY_ADDRESS_KEYS,
  OPPORTUNITY_FIELDS,
  OPPORTUNITY_GRID_KEYS,
  REGION_FIELDS,
  isRegionField,
  type OpportunityAddressKey,
  type OpportunityFieldKey,
  type RegionFieldKey,
  resolveColumns,
  normalizeColumnName,
  proposalPriceListFor,
} from "../lib/opportunity-columns";
import { signedInUser } from "../middlewares/auth";
import { coordinatorTeam } from "../lib/coordinators";

/**
 * Open opportunities read from the CRM view crm.vw_open_opportunities.
 *
 * The view is read-only here. Its column names are discovered at runtime
 * (information_schema) and matched to the grid fields, so the grid keeps
 * working whether the view exposes Dataverse logical names (name,
 * estimatedvalue, cf_usukin_name, …) or display names (Topic, Est. Revenue, …).
 * Values are always passed as parameters and identifiers are only ever taken
 * from the introspected column list.
 */

/** Column names of crm.contact (lower case), read once every 10 minutes. */
let contactColumnsCache: { at: number; cols: Set<string> } | null = null;
async function contactColumns(crmPool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: { column_name: string }[] }> }): Promise<Set<string>> {
  if (contactColumnsCache && Date.now() - contactColumnsCache.at < 10 * 60_000) return contactColumnsCache.cols;
  const { rows } = await crmPool.query(
    "select column_name from information_schema.columns where table_schema = 'crm' and table_name = 'contact'",
  );
  contactColumnsCache = { at: Date.now(), cols: new Set(rows.map((r) => r.column_name.toLowerCase())) };
  return contactColumnsCache.cols;
}

const router: IRouter = Router();
const VIEW_SCHEMA = "crm";
const VIEW_NAME = "vw_open_opportunities";
const CACHE_MS = 5 * 60 * 1000;
const MAX_PAGE_SIZE = 200;

/** Columns offered as dropdown filters (like the Product Database classification columns). */
const DROPDOWN_KEYS: OpportunityFieldKey[] = [
  "currency", "usukin", "priceList", "rating", "status", "statusReason", "owner", "modifiedBy", "sellingEntity",
  "salesGroup", "deliveryTerm", "paymentTerm", "modeOfDelivery", "methodOfPayment",
];
const NUMERIC_KEYS = new Set<OpportunityFieldKey>(["actualRevenue", "estRevenue", "probability"]);
const DATE_KEYS = new Set<OpportunityFieldKey>(["actualCloseDate", "estCloseDate", "createdOn", "modifiedOn"]);

type ColumnInfo = { name: string; dataType: string };
type Resolved = {
  viewRef: string;
  columns: ColumnInfo[];
  expressions: Record<OpportunityFieldKey, string>;
  addressExpressions: Record<OpportunityAddressKey, string>;
  idExpression: string | null;
  customerIdExpression: string;
  customerProspectExpression: string;
  accountTelephone1Expression: string;
  customerGroupExpression: string;
  countryExpression: string;
  /** The owner's email columns (owner_internalemailaddress, owner_domainname), for "My Opportunities". */
  ownerEmailExpressions: string[];
  mapping: Record<string, string | null>;
};

let cache: { at: number; value: Resolved } | null = null;

class ViewUnavailableError extends Error {}

function requireCrmPool() {
  const crmPool = getAzureCrmPool();
  if (!crmPool) {
    throw new ViewUnavailableError("Azure PostgreSQL CRM connection is not configured (AZURE_PG_HOST, AZURE_PG_DATABASE, AZURE_PG_USER).");
  }
  return crmPool;
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

async function loadColumnsForSchema(schema: string): Promise<ColumnInfo[]> {
  const crmPool = requireCrmPool();
  const result = await crmPool.query<{ column_name: string; data_type: string }>(
    `select column_name, data_type from information_schema.columns
      where table_schema = $1 and table_name = $2 order by ordinal_position`,
    [schema, VIEW_NAME],
  );
  return result.rows.map((row) => ({ name: row.column_name, dataType: row.data_type }));
}

async function resolve(): Promise<Resolved> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let schema = VIEW_SCHEMA;
  let columns = await loadColumnsForSchema(schema);
  if (columns.length === 0) {
    const fallbackSchema = getAzureCrmFallbackSchema();
    if (fallbackSchema && fallbackSchema !== VIEW_SCHEMA) {
      const altColumns = await loadColumnsForSchema(fallbackSchema);
      if (altColumns.length > 0) {
        schema = fallbackSchema;
        columns = altColumns;
      }
    }
  }
  if (columns.length === 0) {
    throw new ViewUnavailableError(`The view ${VIEW_SCHEMA}.${VIEW_NAME} was not found, or this database user cannot read it.`);
  }
  const viewRef = `${ident(schema)}.${ident(VIEW_NAME)}`;
  const found = resolveColumns(columns.map((c) => c.name));
  const col = (name: string | null) => (name ? `${ident(name)}` : "null");
  const text = (name: string | null) => (name ? `nullif(trim(${ident(name)}::text), '')` : "null::text");
  const ownerEmailExpressions = ["owner_internalemailaddress", "owner_domainname", "owneremail", "owner_email", "owneremailaddress"]
    .map((candidate) => columns.find((c) => normalizeColumnName(c.name) === normalizeColumnName(candidate))?.name ?? null)
    .filter((name, i, all): name is string => Boolean(name) && all.indexOf(name) === i)
    .map((name) => text(name));

  const expressions = {} as Record<OpportunityFieldKey, string>;
  for (const field of OPPORTUNITY_FIELDS) {
    if (isRegionField(field.key)) continue;
    const name = found.fields[field.key];
    if (NUMERIC_KEYS.has(field.key) || DATE_KEYS.has(field.key)) expressions[field.key] = col(name);
    else expressions[field.key] = text(name);
  }

  // accountnum, salesgroup, deliveryterm, paymentterm, modeofdelivery, methodofpayment:
  // pick the account column that matches the opportunity's US/UK/IN/CN value.
  const usukin = `upper(trim(coalesce(${expressions.usukin}, '')))`;
  for (const key of Object.keys(REGION_FIELDS) as RegionFieldKey[]) {
    const direct = found.fields[key];
    const perRegion = found.region[key];
    const branches = (["US", "UK", "IN", "CN"] as const)
      .filter((code) => perRegion[code])
      .map((code) => `when '${code}' then ${text(perRegion[code])}`);
    const caseExpr = branches.length ? `(case ${usukin} ${branches.join(" ")} else null end)` : "null::text";
    expressions[key] = direct ? `coalesce(${text(direct)}, ${caseExpr})` : caseExpr;
  }

  // Customer group (for the ETO request's Distributor): same US/UK/IN/CN rule.
  const groupBranches = (["US", "UK", "IN", "CN"] as const)
    .filter((code) => found.customerGroup.region[code])
    .map((code) => `when '${code}' then ${text(found.customerGroup.region[code])}`);
  const groupCase = groupBranches.length ? `(case ${usukin} ${groupBranches.join(" ")} else null end)` : "null::text";
  const customerGroupExpression = found.customerGroup.direct
    ? `coalesce(${text(found.customerGroup.direct)}, ${groupCase})`
    : groupCase;

  const addressExpressions = {} as Record<OpportunityAddressKey, string>;
  for (const key of OPPORTUNITY_ADDRESS_KEYS) {
    addressExpressions[key] = text(found.address[key]);
  }

  const value: Resolved = {
    viewRef,
    columns,
    expressions,
    addressExpressions,
    idExpression: found.id ? `${ident(found.id)}::text` : null,
    customerIdExpression: text(found.customerId),
    customerProspectExpression: text(found.customerProspect),
    accountTelephone1Expression: text(found.accountTelephone1),
    customerGroupExpression,
    countryExpression: text(found.country),
    ownerEmailExpressions,
    mapping: {
      opportunityId: found.id,
      customerId: found.customerId,
      customerProspect: found.customerProspect,
      accountTelephone1: found.accountTelephone1,
      customerGroup: found.customerGroup.direct
        ?? (Object.entries(found.customerGroup.region).filter(([, v]) => v).map(([code, v]) => `${code}: ${v}`).join(", ") || null),
      country: found.country,
      ...Object.fromEntries(OPPORTUNITY_ADDRESS_KEYS.map((key) => [key, found.address[key]])),
      ...Object.fromEntries(OPPORTUNITY_FIELDS.filter((f) => !isRegionField(f.key)).map((f) => [f.key, found.fields[f.key]])),
      ...Object.fromEntries((Object.keys(REGION_FIELDS) as RegionFieldKey[]).map((key) => [
        key,
        found.fields[key] ?? (Object.entries(found.region[key]).filter(([, v]) => v).map(([code, v]) => `${code}: ${v}`).join(", ") || null),
      ])),
    },
  };
  cache = { at: Date.now(), value };
  return value;
}

function selectList(r: Resolved): string {
  const parts = [
    `${r.idExpression ?? "null::text"} as "id"`,
    `${r.customerIdExpression} as "customerId"`,
    `${r.customerProspectExpression} as "customerProspect"`,
    `${r.accountTelephone1Expression} as "accountTelephone1"`,
    `${r.customerGroupExpression} as "customerGroup"`,
    `${r.countryExpression} as "country"`,
    ...OPPORTUNITY_ADDRESS_KEYS.map((key) => `${r.addressExpressions[key]} as ${ident(key)}`),
    ...OPPORTUNITY_FIELDS.map((f) => `${r.expressions[f.key]} as ${ident(f.key)}`),
  ];
  return parts.join(",\n      ");
}

function parseFilters(raw: unknown): Partial<Record<OpportunityFieldKey, string>> {
  if (typeof raw !== "string" || !raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid column filters");
  const out: Partial<Record<OpportunityFieldKey, string>> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!(OPPORTUNITY_GRID_KEYS as readonly string[]).includes(key) || typeof value !== "string" || value.length > 500) {
      throw new Error("Invalid column filters");
    }
    if (value.trim()) out[key as OpportunityFieldKey] = value.trim();
  }
  return out;
}

/** Builds WHERE conditions on the projected columns of the "o" subquery. */
function buildWhere(filters: Partial<Record<OpportunityFieldKey, string>>, params: unknown[]): string {
  const conditions: string[] = [];
  const add = (value: unknown) => { params.push(value); return `$${params.length}`; };
  for (const [key, raw] of Object.entries(filters) as [OpportunityFieldKey, string][]) {
    const column = `o.${ident(key)}`;
    if (NUMERIC_KEYS.has(key)) {
      const m = /^(<=|>=|<|>|=)?(-?\d+(?:\.\d+)?)$/.exec(raw.replace(/[$£¥,\s%]/g, ""));
      if (m) { conditions.push(`${column}::numeric ${m[1] ?? "="} ${add(Number(m[2]))}`); continue; }
    }
    if (DATE_KEYS.has(key)) {
      const m = /^(<=|>=|<|>|=)?(\d{4}-\d{2}-\d{2})$/.exec(raw.replace(/\s+/g, ""));
      if (m && m[1]) { conditions.push(`${column}::date ${m[1]} ${add(m[2])}::date`); continue; }
      conditions.push(`${column}::text ilike ${add(`%${escapeLike(raw)}%`)}`);
      continue;
    }
    if (raw.startsWith("=")) {
      const v = raw.slice(1);
      conditions.push(v === "—" ? `${column} is null` : `${column}::text = ${add(v)}`);
      continue;
    }
    if (raw.toLowerCase() === "blank" || raw === "—") { conditions.push(`${column} is null`); continue; }
    conditions.push(`${column}::text ilike ${add(`%${escapeLike(raw)}%`)}`);
  }
  return conditions.length ? `where ${conditions.join(" and ")}` : "";
}

function serialize(row: Record<string, unknown>) {
  const out: Record<string, unknown> = {
    id: row.id ?? null,
    customerId: row.customerId ?? null,
    customerProspect: row.customerProspect ?? null,
    accountTelephone1: row.accountTelephone1 ?? null,
    customerGroup: row.customerGroup ?? null,
    country: row.country ?? null,
  };
  for (const key of OPPORTUNITY_ADDRESS_KEYS) {
    out[key] = row[key] ?? null;
  }
  for (const field of OPPORTUNITY_FIELDS) {
    const v = row[field.key];
    if (v instanceof Date) out[field.key] = v.toISOString();
    else if (v === undefined) out[field.key] = null;
    else if (typeof v === "string" && (NUMERIC_KEYS.has(field.key))) out[field.key] = Number(v);
    else out[field.key] = v;
  }
  out.proposalPriceList = proposalPriceListFor(
    out.priceList as string | null,
    out.currency as string | null,
    out.country as string | null,
  );
  return out;
}

function sendError(res: import("express").Response, error: unknown, req: import("express").Request) {
  if (error instanceof ViewUnavailableError) {
    res.status(503).json({ error: error.message });
    return;
  }
  if (error instanceof Error && error.message === "Invalid column filters") {
    res.status(400).json({ error: error.message });
    return;
  }
  req.log.error({ err: error }, "Opportunities query failed");
  res.status(500).json({ error: "Could not read open opportunities from the CRM view." });
}

const GLOBAL_SEARCH_FIELDS = [
  "topic", "potentialCustomer", "emailAddress", "contact", "contactEmail",
  "owner", "priceList", "usukin", "status", "accountNum", "salesGroup", "sellingEntity",
] as const;

function appendGlobalSearch(where: string, search: string, params: unknown[]): string {
  const term = search.trim();
  if (!term) return where;
  params.push(`%${term}%`);
  const idx = params.length;
  const searchSql = `(${GLOBAL_SEARCH_FIELDS.map((field) => `coalesce(o."${field}"::text, '') ilike $${idx}`).join(" or ")})`;
  return where ? `${where} and ${searchSql}` : `where ${searchSql}`;
}

/**
 * "My Opportunities" (mine=1): the opportunity's owner is the signed-in user. Matched on the owner's email
 * (owner_internalemailaddress or owner_domainname) or, as a fallback, the owner's full name; both ignore capitals
 * and surrounding spaces. Without sign-in (development), the ownerEmail / ownerName sent by the page are used.
 * Returns a SQL condition on the view's own columns, or null when mine=1 was not asked for.
 */
/**
 * Coordinators only ever see their team's opportunities (owner email in the team, else owner name), whatever the
 * screen asks; everyone else gets the "mine" rule below when the screen asks for it.
 */
async function ownerCondition(req: { query: Record<string, unknown> }, res: Parameters<typeof signedInUser>[0], r: Resolved, params: unknown[]): Promise<string | null> {
  const team = await coordinatorTeam(signedInUser(res));
  if (!team) return mineCondition(req, res, r, params);
  const add = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const parts: string[] = [];
  const emails = add(team.emails);
  for (const expr of r.ownerEmailExpressions) parts.push(`lower(trim(coalesce(${expr}, ''))) = any(${emails}::text[])`);
  if (team.names.length && r.expressions.owner !== "null::text") {
    parts.push(`lower(regexp_replace(trim(coalesce(${r.expressions.owner}, '')), '\\s+', ' ', 'g')) = any(${add(team.names)}::text[])`);
  }
  return parts.length ? `(${parts.join(" or ")})` : "false";
}

function mineCondition(req: { query: Record<string, unknown> }, res: Parameters<typeof signedInUser>[0], r: Resolved, params: unknown[]): string | null {
  if (String(req.query.mine ?? "") !== "1") return null;
  const user = signedInUser(res);
  const email = (user?.email ?? (typeof req.query.ownerEmail === "string" ? req.query.ownerEmail : "")).trim().toLowerCase();
  const name = (user?.name ?? (typeof req.query.ownerName === "string" ? req.query.ownerName : "")).trim().toLowerCase();
  const add = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const parts: string[] = [];
  if (email) {
    const e = add(email);
    for (const expr of r.ownerEmailExpressions) parts.push(`lower(trim(coalesce(${expr}, ''))) = ${e}`);
  }
  if (name && r.expressions.owner !== "null::text") {
    parts.push(`lower(regexp_replace(trim(coalesce(${r.expressions.owner}, '')), '\\s+', ' ', 'g')) = ${add(name.replace(/\s+/g, " "))}`);
  }
  return parts.length ? `(${parts.join(" or ")})` : "false";
}

router.get("/opportunities", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const r = await resolve();
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(String(req.query.pageSize ?? "50"), 10) || 50));
    const filters = parseFilters(req.query.columnFilters);
    const search = typeof req.query.search === "string" ? req.query.search : "";
    const params: unknown[] = [];
    const mine = await ownerCondition(req, res, r, params);
    const inner = mine ? `where ${mine}` : "";
    const where = appendGlobalSearch(buildWhere(filters, params), search, params);
    params.push(pageSize, (page - 1) * pageSize);
    const result = await crmPool.query(
      `select o.*, count(*) over() as "__total" from (
      select ${selectList(r)}
      from ${r.viewRef} ${inner}) o
      ${where}
      order by o."topic" asc nulls last, o."id" asc
      limit $${params.length - 1} offset $${params.length}`,
      params,
    );
    let total = result.rows.length ? Number(result.rows[0].__total) : 0;
    if (!result.rows.length && page > 1) {
      const count = await crmPool.query(`select count(*)::int as n from (select ${selectList(r)} from ${r.viewRef} ${inner}) o ${where}`, params.slice(0, -2));
      total = count.rows[0]?.n ?? 0;
    }
    res.json({ page, pageSize, total, items: result.rows.map(serialize) });
  } catch (error) {
    sendError(res, error, req);
  }
});

router.get("/opportunities/export", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const r = await resolve();
    const filters = parseFilters(req.query.columnFilters);
    const search = typeof req.query.search === "string" ? req.query.search : "";
    const params: unknown[] = [];
    const mine = await ownerCondition(req, res, r, params);
    const where = appendGlobalSearch(buildWhere(filters, params), search, params);
    const result = await crmPool.query(
      `select o.* from (select ${selectList(r)} from ${r.viewRef} ${mine ? `where ${mine}` : ""}) o ${where} order by o."topic" asc nulls last, o."id" asc limit 5000`,
      params,
    );
    const items = result.rows.map(serialize) as Record<string, unknown>[];

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Opportunities");
    sheet.columns = [
      { header: "Topic", key: "topic", width: 38 },
      { header: "Potential Customer", key: "potentialCustomer", width: 28 },
      { header: "Email Address", key: "emailAddress", width: 26 },
      { header: "Contact", key: "contact", width: 22 },
      { header: "Contact Email", key: "contactEmail", width: 26 },
      { header: "Mobile Phone", key: "contactMobile", width: 18 },
      { header: "Home Phone", key: "contactHomePhone", width: 18 },
      { header: "Currency", key: "currency", width: 12 },
      { header: "US/UK/IN/CN", key: "usukin", width: 14 },
      { header: "Price List", key: "priceList", width: 22 },
      { header: "Est. Revenue", key: "estRevenue", width: 16 },
      { header: "Est. Close Date", key: "estCloseDate", width: 16 },
      { header: "Actual Revenue", key: "actualRevenue", width: 16 },
      { header: "Actual Close Date", key: "actualCloseDate", width: 16 },
      { header: "Rating", key: "rating", width: 14 },
      { header: "Probability", key: "probability", width: 12 },
      { header: "Status", key: "status", width: 12 },
      { header: "Status Reason", key: "statusReason", width: 16 },
      { header: "Owner", key: "owner", width: 22 },
      { header: "Account Number", key: "accountNum", width: 16 },
      { header: "Sales Group", key: "salesGroup", width: 14 },
      { header: "Delivery Terms", key: "deliveryTerm", width: 16 },
      { header: "Payment Terms", key: "paymentTerm", width: 16 },
      { header: "Mode of Delivery", key: "modeOfDelivery", width: 18 },
      { header: "Method of Payment", key: "methodOfPayment", width: 18 },
      { header: "Selling Entity", key: "sellingEntity", width: 16 },
      { header: "Created On", key: "createdOn", width: 20 },
      { header: "Modified On", key: "modifiedOn", width: 20 },
      { header: "Modified By", key: "modifiedBy", width: 20 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const item of items) {
      sheet.addRow(item);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="opportunities-export.xlsx"');
    res.send(Buffer.from(buffer));
  } catch (error) {
    sendError(res, error, req);
  }
});

router.get("/opportunities/filters", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const r = await resolve();
    const entries = await Promise.all(DROPDOWN_KEYS.map(async (key) => {
      const expr = r.expressions[key];
      if (expr === "null" || expr === "null::text") return [key, []] as const;
      const result = await crmPool.query<{ v: string }>(
        `select distinct v from (select ${expr} as v from ${r.viewRef}) d where v is not null order by v limit 300`,
      );
      return [key, result.rows.map((row) => row.v)] as const;
    }));
    res.json(Object.fromEntries(entries));
  } catch (error) {
    sendError(res, error, req);
  }
});

router.get("/opportunities/summary", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const r = await resolve();
    const params: unknown[] = [];
    // mine=1: the signed-in user's opportunities (email or name, see mineCondition); owner= is still accepted.
    const mine = await ownerCondition(req, res, r, params);
    const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
    if (!mine && owner) params.push(owner);
    const whereClause = mine ? `where ${mine}` : owner ? `where lower(trim(coalesce(${r.expressions.owner}, ''))) = lower($1)` : "";
    const result = await crmPool.query<{ code: string | null; n: number }>(
      `select upper(trim(coalesce(${r.expressions.usukin}, ''))) as code, count(*)::int as n from ${r.viewRef} ${whereClause} group by 1`,
      params,
    );
    const by = (code: string) => result.rows.find((row) => row.code === code)?.n ?? 0;
    res.json({
      total: result.rows.reduce((sum, row) => sum + row.n, 0),
      us: by("US"), uk: by("UK"), in: by("IN"), cn: by("CN"),
    });
  } catch (error) {
    sendError(res, error, req);
  }
});

/** Shows which view column feeds each grid field — useful if the view's columns are renamed. */
router.get("/opportunities/columns", async (req, res) => {
  try {
    cache = null;
    const r = await resolve();
    res.json({ view: r.viewRef, columns: r.columns, mapping: r.mapping });
  } catch (error) {
    sendError(res, error, req);
  }
});

/** Lookup contacts linked to a CRM account (by customerId UUID or account name). */
router.get("/opportunities/contacts", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const accountId = typeof req.query.accountId === "string" ? req.query.accountId.trim() : "";
    const accountName = typeof req.query.accountName === "string" ? req.query.accountName.trim() : "";

    let resolvedAccountId: string | null = null;
    let resolvedAccountName: string | null = null;
    let accountTelephone1: string | null = null;
    let accountEmail: string | null = null;

    if (accountId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId)) {
      const acc = await crmPool.query<{ accountid: string; name: string | null; telephone1: string | null; emailaddress1: string | null }>(
        `select accountid::text as accountid, nullif(trim(name), '') as name, nullif(trim(telephone1), '') as telephone1, nullif(trim(emailaddress1), '') as emailaddress1
         from "crm"."account" where accountid = $1::uuid limit 1`,
        [accountId],
      );
      if (acc.rows[0]) {
        resolvedAccountId = acc.rows[0].accountid;
        resolvedAccountName = acc.rows[0].name;
        accountTelephone1 = acc.rows[0].telephone1;
        accountEmail = acc.rows[0].emailaddress1;
      } else {
        resolvedAccountId = accountId;
      }
    } else if (accountName) {
      const acc = await crmPool.query<{ accountid: string; name: string | null; telephone1: string | null; emailaddress1: string | null }>(
        `select accountid::text as accountid, nullif(trim(name), '') as name, nullif(trim(telephone1), '') as telephone1, nullif(trim(emailaddress1), '') as emailaddress1
         from "crm"."account"
         where lower(trim(name)) = lower(trim($1))
         order by coalesce(statecode, 0) asc
         limit 1`,
        [accountName],
      );
      if (acc.rows[0]) {
        resolvedAccountId = acc.rows[0].accountid;
        resolvedAccountName = acc.rows[0].name;
        accountTelephone1 = acc.rows[0].telephone1;
        accountEmail = acc.rows[0].emailaddress1;
      }
    }

    if (!resolvedAccountId) {
      res.json({ accountId: null, accountName: accountName || null, accountTelephone1: null, accountEmail: null, contacts: [] });
      return;
    }

    // cf_mappedtoax (True / False) and is_deleted, when crm.contact has them.
    const contactCols = await contactColumns(crmPool);
    const contactsRes = await crmPool.query<{
      id: string;
      fullName: string | null;
      firstName: string | null;
      email: string | null;
      mobilePhone: string | null;
      telephone1: string | null;
      mappedToAx: unknown;
    }>(
      `select
         contactid::text as "id",
         coalesce(nullif(trim(fullname), ''), nullif(trim(concat_ws(' ', firstname, lastname)), '')) as "fullName",
         nullif(trim(firstname), '') as "firstName",
         nullif(trim(emailaddress1), '') as "email",
         nullif(trim(mobilephone), '') as "mobilePhone",
         nullif(trim(telephone1), '') as "telephone1",
         ${contactCols.has("cf_mappedtoax") ? `"cf_mappedtoax"` : "null"} as "mappedToAx"
       from "crm"."contact"
       where parentcustomerid = $1::uuid
         and coalesce(statecode, 0) = 0${contactCols.has("is_deleted") ? `
         and "is_deleted" is not true` : ""}
       order by coalesce(nullif(trim(fullname), ''), nullif(trim(concat_ws(' ', firstname, lastname)), ''), emailaddress1) asc nulls last
       limit 200`,
      [resolvedAccountId],
    );

    const contacts = contactsRes.rows
      .filter((c) => c.fullName || c.email)
      .map((c) => ({
        id: c.id,
        fullName: c.fullName ?? c.email ?? "",
        firstName: c.firstName,
        // cf_mappedtoax exactly as stored: true / false (null when the column is missing or empty).
        mappedToAx: c.mappedToAx === true || String(c.mappedToAx ?? "").toLowerCase() === "true" || String(c.mappedToAx ?? "").toLowerCase() === "t"
          ? true : c.mappedToAx === false || ["false", "f"].includes(String(c.mappedToAx ?? "").toLowerCase()) ? false : null,
        email: c.email,
        mobilePhone: c.mobilePhone,
        telephone1: c.telephone1,
        phone: c.mobilePhone ?? accountTelephone1 ?? null,
      }));

    res.json({
      accountId: resolvedAccountId,
      accountName: resolvedAccountName,
      accountTelephone1,
      accountEmail,
      contacts,
    });
  } catch (error) {
    sendError(res, error, req);
  }
});

/** Lookup Invoice and Delivery addresses linked to a CRM account (crm.vw_account_customeraddress.parentid = customerid). */
router.get("/opportunities/addresses", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const accountId = typeof req.query.accountId === "string" ? req.query.accountId.trim() : "";
    const accountName = typeof req.query.accountName === "string" ? req.query.accountName.trim() : "";

    let resolvedAccountId: string | null = null;
    if (accountId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId)) {
      resolvedAccountId = accountId;
    } else if (accountName) {
      const acc = await crmPool.query<{ accountid: string }>(
        `select accountid::text as accountid
         from "crm"."account"
         where lower(trim(name)) = lower(trim($1))
         order by coalesce(statecode, 0) asc
         limit 1`,
        [accountName],
      );
      resolvedAccountId = acc.rows[0]?.accountid ?? null;
    }

    if (!resolvedAccountId) {
      res.json({ accountId: null, addresses: [] });
      return;
    }

    const [addrResult, primaryResult] = await Promise.all([
      crmPool.query<{
        id: string;
        addressNumber: number | null;
        addressType: string;
        addressName: string | null;
        street1: string | null;
        street2: string | null;
        street3: string | null;
        city: string | null;
        postalCode: string | null;
        state: string | null;
        country: string | null;
        locationId: string | null;
        mappedToAx: boolean | null;
      }>(
        `select
           customeraddressid::text as "id",
           addressnumber as "addressNumber",
           addresstypecode_label as "addressType",
           nullif(trim(name), '') as "addressName",
           nullif(trim(line1), '') as "street1",
           nullif(trim(line2), '') as "street2",
           nullif(trim(line3), '') as "street3",
           nullif(trim(city), '') as "city",
           nullif(trim(postalcode), '') as "postalCode",
           nullif(trim(stateorprovince), '') as "state",
           nullif(trim(country), '') as "country",
           nullif(trim(cf_axrecid), '') as "locationId",
           cf_mappedtoax as "mappedToAx"
         from "crm"."vw_account_customeraddress"
         where parentid = $1::uuid
           and addresstypecode_label in ('Invoice', 'Delivery', 'Alternate Delivery', 'Third Party Shipping Address')
         order by addressnumber asc nulls last`,
        [resolvedAccountId],
      ),
      crmPool.query<{
        id: string;
        street1: string | null;
        street2: string | null;
        street3: string | null;
        city: string | null;
        postalCode: string | null;
        state: string | null;
        country: string | null;
      }>(
        `select
           ('primary-' || accountid::text) as "id",
           nullif(trim(address1_line1), '') as "street1",
           nullif(trim(address1_line2), '') as "street2",
           nullif(trim(address1_line3), '') as "street3",
           nullif(trim(address1_city), '') as "city",
           nullif(trim(address1_postalcode), '') as "postalCode",
           nullif(trim(address1_stateorprovince), '') as "state",
           nullif(trim(address1_country), '') as "country"
         from "crm"."account"
         where accountid = $1::uuid
         limit 1`,
        [resolvedAccountId],
      ),
    ]);

    const addresses = [...addrResult.rows];
    const primary = primaryResult.rows[0];
    if (primary && (primary.street1 || primary.city)) {
      const norm = (v: string | null) => (v ?? "").trim().toLowerCase();
      const alreadyListed = addresses.some(
        (a) =>
          a.addressType === "Invoice" &&
          norm(a.street1) === norm(primary.street1) &&
          norm(a.city) === norm(primary.city) &&
          norm(a.postalCode) === norm(primary.postalCode),
      );
      if (!alreadyListed) {
        addresses.push({
          id: primary.id,
          addressNumber: 1,
          addressType: "Primary",
          addressName: "Primary Account Address",
          street1: primary.street1,
          street2: primary.street2,
          street3: primary.street3,
          city: primary.city,
          postalCode: primary.postalCode,
          state: primary.state,
          country: primary.country,
          locationId: null,
          mappedToAx: null,
        });
      }
    }

    res.json({
      accountId: resolvedAccountId,
      addresses,
    });
  } catch (error) {
    sendError(res, error, req);
  }
});

const VALID_COMPANIES = new Set(["TOUS", "TOUK", "TOIN", "TOCN"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ProspectTermOption = { value: string; label: string };
type ProspectTermOptionsPayload = {
  opportunityid: string | null;
  dataareaid: string;
  fields: {
    methodofpayment: ProspectTermOption[];
    paymentterms: ProspectTermOption[];
    modeofdelivery: ProspectTermOption[];
    deliveryterms: ProspectTermOption[];
  };
};

router.get("/opportunities/sales-groups", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const result = await crmPool.query<{
      salesgroup: string;
      salesgroupDisplay: string;
      availableCommissionGroups: number;
    }>(
      `select
         salesgroup,
         salesgroup_display as "salesgroupDisplay",
         available_commission_groups::int as "availableCommissionGroups"
       from "d365fo"."vw_proposal_salesgroup_list"
       order by salesgroup_display asc, salesgroup asc`,
    );
    res.json({ salesGroups: result.rows });
  } catch (error) {
    sendError(res, error, req);
  }
});

router.get("/opportunities/prospect-terms", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const opportunityId = typeof req.query.opportunityId === "string" ? req.query.opportunityId.trim() : "";
    const requestedCompany = typeof req.query.company === "string" ? req.query.company.trim().toUpperCase() : "";

    let options: ProspectTermOptionsPayload | null = null;
    if (opportunityId && UUID_RE.test(opportunityId)) {
      const fnRes = await crmPool.query<{ options: ProspectTermOptionsPayload | null }>(
        `select crm.fn_prospect_term_options($1::uuid) as options`,
        [opportunityId],
      );
      options = fnRes.rows[0]?.options ?? null;
    }

    if (!options && VALID_COMPANIES.has(requestedCompany)) {
      const rowsRes = await crmPool.query<{
        field_name: keyof ProspectTermOptionsPayload["fields"];
        value: string;
        label: string;
      }>(
        `select field_name, value, label
         from "d365fo"."vw_proposal_term_options"
         where dataareaid = $1
         order by field_name asc, sort_order asc, value asc`,
        [requestedCompany],
      );
      const fields: ProspectTermOptionsPayload["fields"] = {
        methodofpayment: [],
        paymentterms: [],
        modeofdelivery: [],
        deliveryterms: [],
      };
      for (const row of rowsRes.rows) {
        if (row.field_name in fields) {
          fields[row.field_name].push({ value: row.value, label: row.label });
        }
      }
      options = {
        opportunityid: opportunityId || null,
        dataareaid: requestedCompany,
        fields,
      };
    }

    res.json({
      status: options ? "ok" : "unavailable",
      options,
    });
  } catch (error) {
    sendError(res, error, req);
  }
});

router.get("/opportunities/:id", async (req, res) => {
  try {
    const crmPool = requireCrmPool();
    const r = await resolve();
    if (!r.idExpression) {
      res.status(404).json({ error: "The opportunity view has no opportunity ID column." });
      return;
    }
    const id = String(req.params.id ?? "");
    const result = await crmPool.query(
      `select ${selectList(r)} from ${r.viewRef} where ${r.idExpression} = $1 limit 1`,
      [id],
    );
    if (!result.rows.length) {
      res.status(404).json({ error: "Opportunity not found among open opportunities." });
      return;
    }
    res.json(serialize(result.rows[0]));
  } catch (error) {
    sendError(res, error, req);
  }
});

export default router;
