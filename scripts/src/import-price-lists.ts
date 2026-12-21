/**
 * Imports the four 2027 regional price list workbooks into the product database.
 *
 * Usage: pnpm --filter @workspace/scripts run import-price-lists [dir]
 * `dir` defaults to <repo>/attached_assets. Files are matched by region name.
 *
 * The script verifies that every workbook lists the same item numbers and
 * configurations (in the same order, with the same descriptions) and aborts
 * otherwise. It then replaces all parts and prices in one transaction.
 */
import path from "node:path";
import fs from "node:fs";
import ExcelJS from "exceljs";
import { db, pool, partsTable, partPricesTable, type InsertPart, type InsertPartPrice } from "@workspace/db";
import { EXCLUDED_CATALOG_ITEMS } from "./excluded-catalog-items";

type Region = "UNITED_STATES" | "SOUTH_AMERICA" | "EUROPE_ASIA" | "CHINA";
const REGIONS: Region[] = ["UNITED_STATES", "SOUTH_AMERICA", "EUROPE_ASIA", "CHINA"];

type Row = Record<string, string | number | null>;

function cellValue(v: ExcelJS.CellValue): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return v.trim() === "" ? null : v;
  if (typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("");
  if (typeof v === "object" && "result" in v) return cellValue(v.result as ExcelJS.CellValue);
  return String(v);
}

async function readSheet(file: string): Promise<Row[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error(`No worksheet in ${file}`);
  // Row 1 is a confidentiality banner; row 2 holds headers.
  const headerRow = ws.getRow(2);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (c, col) => {
    headers[col] = String(cellValue(c.value) ?? "").trim();
  });
  const rows: Row[] = [];
  for (let r = 3; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const out: Row = {};
    headers.forEach((h, col) => {
      if (h) out[h] = cellValue(row.getCell(col).value);
    });
    if (out["Item Number"] !== null && out["Item Number"] !== undefined) rows.push(out);
  }
  return rows;
}

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));
const num = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (Number.isNaN(n)) throw new Error(`Invalid price value: ${v}`);
  return n;
};

function priceKey(row: Row): string {
  const key = Object.keys(row).find((k) => k.includes("Sales Price"));
  if (!key) throw new Error("Could not find a Sales Price column");
  return key;
}

async function main() {
  const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "..", "..", "attached_assets"));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".xlsx"));
  const sheets = {} as Record<Region, Row[]>;
  for (const region of REGIONS) {
    const file = files.find((f) => f.includes(`_${region}_`));
    if (!file) throw new Error(`Missing price list for ${region} in ${dir}`);
    sheets[region] = await readSheet(path.join(dir, file));
    console.log(`Read ${sheets[region].length} rows from ${file}`);
  }

  // Verify all lists describe the same items/configurations.
  const base = sheets.UNITED_STATES;
  for (const region of REGIONS) {
    const rows = sheets[region];
    if (rows.length !== base.length) throw new Error(`${region} has ${rows.length} rows, expected ${base.length}`);
    rows.forEach((r, i) => {
      const b = base[i]!;
      if (str(r["Item Number"]) !== str(b["Item Number"]) || str(r["Configuration"]) !== str(b["Configuration"]) || str(r["Item Desc"]) !== str(b["Item Desc"])) {
        throw new Error(`${region} row ${i + 3} does not match United States list`);
      }
    });
  }

  const keys = Object.fromEntries(REGIONS.map((r) => [r, priceKey(sheets[r][0]!)])) as Record<Region, string>;

  const parts = new Map<string, InsertPart>();
  const prices: InsertPartPrice[] = [];
  base.forEach((row, i) => {
    const itemNumber = str(row["Item Number"])!;
    if (EXCLUDED_CATALOG_ITEMS.has(itemNumber)) return;
    if (!parts.has(itemNumber)) {
      parts.set(itemNumber, {
        itemNumber,
        description: str(row["Item Desc"]) ?? "",
        salesUnit: str(row["Sales Unit"]),
        salesClassification1: str(row["Sales Classification 1"]),
        salesClassification2: str(row["Sales Classification 2"]),
        salesClassification3: str(row["Sales Classification 3"]),
        itemCommGroup: str(row["Item Comm Group"]),
        itemCategory: str(row["Item Category"]),
        testStandard: str(row["Test Standard"]),
        salesNotes: str(row["Sales Notes"]),
        sortOrder: parts.size,
      });
    }
    const eu = sheets.EUROPE_ASIA[i]!;
    prices.push({
      itemNumber,
      configurationCode: str(row["Configuration"]),
      configurationName: str(row["Configuration Name"]),
      priceUnitedStates: num(row[keys.UNITED_STATES]),
      priceSouthAmerica: num(sheets.SOUTH_AMERICA[i]![keys.SOUTH_AMERICA]),
      priceEuropeAsia: num(eu[keys.EUROPE_ASIA]),
      europeAsiaCurrency: str(eu["Europe/Asia Currency"]),
      priceChina: num(sheets.CHINA[i]![keys.CHINA]),
      sortOrder: i,
    });
  });

  await db.transaction(async (tx) => {
    const existing = await tx.select({ itemNumber: partsTable.itemNumber, commercialText: partsTable.commercialText }).from(partsTable);
    const commercialTexts = new Map(existing.map((part) => [part.itemNumber, part.commercialText]));
    await tx.delete(partPricesTable);
    await tx.delete(partsTable);
    const partRows = [...parts.values()].map((part) => ({ ...part, commercialText: commercialTexts.get(part.itemNumber) ?? null }));
    for (let i = 0; i < partRows.length; i += 1000) await tx.insert(partsTable).values(partRows.slice(i, i + 1000));
    for (let i = 0; i < prices.length; i += 1000) await tx.insert(partPricesTable).values(prices.slice(i, i + 1000));
  });

  console.log(`Imported ${parts.size} parts and ${prices.length} price rows.`);
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
