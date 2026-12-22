import { Router, type IRouter } from "express";
import ExcelJS from "exceljs";
import { getAzureCrmPool, pool } from "@workspace/db";
import { getCatalog } from "../lib/catalog-store";

const router: IRouter = Router();

const VIEW_NAME = "d365fo.vw_quote_salesgroup_commission_details";

type RawRow = {
  salesgroup: string | null;
  salesgroupname: string | null;
  commissiongroup: string | null;
  commissiongroupname: string | null;
  discount: string | number | null;
};

type SerializedRow = {
  salesgroup: string;
  salesgroupname: string;
  commissiongroup: string;
  commissiongroupname: string;
  discount: number;
};

function serializeRow(row: RawRow): SerializedRow {
  const num = row.discount == null ? 0 : Number(row.discount);
  return {
    salesgroup: (row.salesgroup ?? "").trim(),
    salesgroupname: (row.salesgroupname ?? "").trim(),
    commissiongroup: (row.commissiongroup ?? "").trim(),
    commissiongroupname: (row.commissiongroupname ?? "").trim(),
    discount: Number.isFinite(num) ? num : 0,
  };
}

function buildWhereClause(search: string, columnFiltersRaw: string): { whereSql: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    conditions.push(
      `(COALESCE(salesgroup, '') ILIKE ${p} OR COALESCE(salesgroupname, '') ILIKE ${p} OR COALESCE(commissiongroup, '') ILIKE ${p} OR COALESCE(commissiongroupname, '') ILIKE ${p} OR COALESCE(discount::text, '') ILIKE ${p})`,
    );
  }

  let parsedFilters: Record<string, string> = {};
  if (columnFiltersRaw) {
    try {
      const parsed = JSON.parse(columnFiltersRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        parsedFilters = parsed as Record<string, string>;
      }
    } catch {
      // Ignore malformed columnFilters JSON.
    }
  }

  const textColMap: Record<string, string> = {
    salesgroup: "COALESCE(salesgroup, '')",
    salesgroupname: "COALESCE(salesgroupname, '')",
    commissiongroup: "COALESCE(commissiongroup, '')",
    commissiongroupname: "COALESCE(commissiongroupname, '')",
  };

  for (const [key, rawVal] of Object.entries(parsedFilters)) {
    const val = String(rawVal ?? "").trim();
    if (!val) continue;

    if (key in textColMap) {
      const col = textColMap[key];
      if (val.startsWith("=")) {
        params.push(val.slice(1).trim());
        conditions.push(`TRIM(${col}) = $${params.length}`);
      } else {
        params.push(`%${val}%`);
        conditions.push(`${col} ILIKE $${params.length}`);
      }
    } else if (key === "discount") {
      const cleaned = val.replace(/%/g, "").trim();
      const cmpMatch = /^(>=|<=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/.exec(cleaned);
      if (cmpMatch) {
        params.push(Number(cmpMatch[2]));
        conditions.push(`COALESCE(discount, 0) ${cmpMatch[1]} $${params.length}`);
      } else if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
        params.push(Number(cleaned));
        conditions.push(`COALESCE(discount, 0) = $${params.length}`);
      } else {
        params.push(`%${cleaned}%`);
        conditions.push(`COALESCE(discount::text, '') ILIKE $${params.length}`);
      }
    }
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereSql, params };
}

/** Batch lookup of item commission groups + Sales Group discount % for the Order Agency Sheet report. */
router.post("/sales-groups/agency-sheet-rates", async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { salesGroup?: unknown; itemNumbers?: unknown };
    const salesGroup = typeof body.salesGroup === "string" ? body.salesGroup.trim() : "";
    const rawItems = Array.isArray(body.itemNumbers) ? body.itemNumbers : [];
    const itemNumbers = [...new Set(rawItems.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim()))];

    const catalog = await getCatalog();
    const partCommGroupByItem = new Map<string, string | null>();
    for (const part of catalog.parts) {
      if (itemNumbers.includes(part.itemNumber)) {
        partCommGroupByItem.set(part.itemNumber, part.itemCommGroup ?? null);
      }
    }

    let sgRows: ReturnType<typeof serializeRow>[] = [];
    if (salesGroup) {
      const crmPool = getAzureCrmPool() ?? pool;
      const result = await crmPool.query<RawRow>(
        `SELECT salesgroup, salesgroupname, commissiongroup, commissiongroupname, discount
           FROM ${VIEW_NAME}
          WHERE LOWER(TRIM(COALESCE(salesgroup, ''))) = LOWER($1)
          ORDER BY commissiongroup`,
        [salesGroup],
      );
      sgRows = result.rows.map(serializeRow);
    }

    const salesGroupName = sgRows.find((r) => r.salesgroupname)?.salesgroupname ?? "";
    const ratesByItemNumber: Record<
      string,
      { itemCommGroup: string | null; commissionGroup: string | null; commissionGroupName: string | null; discountPercent: number }
    > = {};

    for (const itemNumber of itemNumbers) {
      const itemCommGroup = partCommGroupByItem.get(itemNumber) ?? null;
      const needle = (itemCommGroup ?? "").trim().toLowerCase();
      const match = needle
        ? sgRows.find(
            (r) =>
              r.commissiongroup.trim().toLowerCase() === needle ||
              r.commissiongroupname.trim().toLowerCase() === needle,
          )
        : undefined;
      ratesByItemNumber[itemNumber] = {
        itemCommGroup,
        commissionGroup: match?.commissiongroup ?? null,
        commissionGroupName: match?.commissiongroupname ?? null,
        discountPercent: match ? match.discount : 0,
      };
    }

    res.json({
      salesGroup,
      salesGroupName,
      ratesByItemNumber,
    });
  } catch (err) {
    next(err);
  }
});

/** Look up all commission rows for a single Sales Group (used by Agent / Distributor pricing). */
router.get("/sales-groups/by-sales-group", async (req, res, next) => {
  try {
    const salesGroup = String(req.query.salesGroup ?? "").trim();
    if (!salesGroup) {
      res.json({ salesGroup: "", items: [] });
      return;
    }
    const crmPool = getAzureCrmPool() ?? pool;
    const result = await crmPool.query<RawRow>(
      `SELECT salesgroup, salesgroupname, commissiongroup, commissiongroupname, discount
         FROM ${VIEW_NAME}
        WHERE LOWER(TRIM(COALESCE(salesgroup, ''))) = LOWER($1)
        ORDER BY commissiongroup`,
      [salesGroup],
    );
    res.json({
      salesGroup,
      items: result.rows.map(serializeRow),
    });
  } catch (err) {
    next(err);
  }
});

/** Look up a single Sales Group + Commission Group discount %. */
router.get("/sales-groups/discount", async (req, res, next) => {
  try {
    const salesGroup = String(req.query.salesGroup ?? "").trim();
    const commissionGroup = String(req.query.commissionGroup ?? "").trim();
    if (!salesGroup || !commissionGroup) {
      res.json({ found: false, discount: 0, salesgroup: salesGroup, commissiongroup: commissionGroup, commissiongroupname: "" });
      return;
    }
    const crmPool = getAzureCrmPool() ?? pool;
    const result = await crmPool.query<RawRow>(
      `SELECT salesgroup, salesgroupname, commissiongroup, commissiongroupname, discount
         FROM ${VIEW_NAME}
        WHERE LOWER(TRIM(COALESCE(salesgroup, ''))) = LOWER($1)
          AND (
            LOWER(TRIM(COALESCE(commissiongroup, ''))) = LOWER($2)
            OR LOWER(TRIM(COALESCE(commissiongroupname, ''))) = LOWER($2)
          )
        LIMIT 1`,
      [salesGroup, commissionGroup],
    );
    const row = result.rows[0];
    if (!row) {
      res.json({ found: false, discount: 0, salesgroup: salesGroup, commissiongroup: commissionGroup, commissiongroupname: "" });
      return;
    }
    const serialized = serializeRow(row);
    res.json({
      found: true,
      discount: serialized.discount ?? 0,
      salesgroup: serialized.salesgroup,
      commissiongroup: serialized.commissiongroup,
      commissiongroupname: serialized.commissiongroupname,
    });
  } catch (err) {
    next(err);
  }
});

/** Distinct dropdown options for Sales Group grid column filters. */
router.get("/sales-groups/filters", async (_req, res, next) => {
  try {
    const crmPool = getAzureCrmPool() ?? pool;
    const [sgRes, cgRes, cgnRes] = await Promise.all([
      crmPool.query<{ val: string }>(
        `SELECT DISTINCT TRIM(salesgroup) AS val FROM ${VIEW_NAME} WHERE TRIM(COALESCE(salesgroup, '')) <> '' ORDER BY val`,
      ),
      crmPool.query<{ val: string }>(
        `SELECT DISTINCT TRIM(commissiongroup) AS val FROM ${VIEW_NAME} WHERE TRIM(COALESCE(commissiongroup, '')) <> '' ORDER BY val`,
      ),
      crmPool.query<{ val: string }>(
        `SELECT DISTINCT TRIM(commissiongroupname) AS val FROM ${VIEW_NAME} WHERE TRIM(COALESCE(commissiongroupname, '')) <> '' ORDER BY val`,
      ),
    ]);
    res.json({
      salesGroups: sgRes.rows.map((r) => r.val),
      commissionGroups: cgRes.rows.map((r) => r.val),
      commissionGroupNames: cgnRes.rows.map((r) => r.val),
    });
  } catch (err) {
    next(err);
  }
});

/** Export filtered Sales Group rows as an Excel (.xlsx) workbook. */
router.get("/sales-groups/export", async (req, res, next) => {
  try {
    const search = String(req.query.search ?? "").trim();
    const columnFiltersRaw = String(req.query.columnFilters ?? "").trim();
    const { whereSql, params } = buildWhereClause(search, columnFiltersRaw);
    const crmPool = getAzureCrmPool() ?? pool;
    const result = await crmPool.query<RawRow>(
      `SELECT salesgroup, salesgroupname, commissiongroup, commissiongroupname, discount
         FROM ${VIEW_NAME}
         ${whereSql}
        ORDER BY salesgroup, commissiongroup`,
      params,
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Sales Group");
    sheet.columns = [
      { header: "Sales Group", key: "salesgroup", width: 18 },
      { header: "Sales Group Name", key: "salesgroupname", width: 30 },
      { header: "Commission Group", key: "commissiongroup", width: 20 },
      { header: "Commission Group Name", key: "commissiongroupname", width: 36 },
      { header: "Discount (%)", key: "discount", width: 16 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const row of result.rows) {
      sheet.addRow(serializeRow(row));
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="sales-group-commission-details.xlsx"');
    const buffer = await workbook.xlsx.writeBuffer();
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
});

/** Paginated list of Sales Group commission details. */
router.get("/sales-groups", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(200, Math.max(1, Number.parseInt(String(req.query.pageSize ?? "50"), 10) || 50));
    const search = String(req.query.search ?? "").trim();
    const columnFiltersRaw = String(req.query.columnFilters ?? "").trim();
    const { whereSql, params } = buildWhereClause(search, columnFiltersRaw);
    const crmPool = getAzureCrmPool() ?? pool;

    const countResult = await crmPool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM ${VIEW_NAME} ${whereSql}`,
      params,
    );
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (page - 1) * pageSize;
    const dataParams = [...params, pageSize, offset];
    const dataResult = await crmPool.query<RawRow>(
      `SELECT salesgroup, salesgroupname, commissiongroup, commissiongroupname, discount
         FROM ${VIEW_NAME}
         ${whereSql}
        ORDER BY salesgroup, commissiongroup
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams,
    );

    res.json({
      items: dataResult.rows.map(serializeRow),
      total,
      page,
      pageSize,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
