/**
 * Matching-only commercial text import. Does not insert products or touch prices.
 * Usage: pnpm --filter @workspace/scripts import-commercial-texts <xlsx> [--apply]
 * Defaults to a dry run. Python (standard library only) reads CRM-exported XLSX.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { db, pool, partsTable, partPricesTable } from "@workspace/db";

async function main() {
  const args = process.argv.slice(2);
  const filename = args.find((arg) => !arg.startsWith("--"));
  if (!filename) throw new Error("Provide an XLSX path. Add --apply to save matching commercial texts.");
  const parsed: unknown = JSON.parse(execFileSync("python", [
    fileURLToPath(new URL("./read-commercial-texts.py", import.meta.url)), path.resolve(filename),
  ], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }));
  if (!Array.isArray(parsed) || !parsed.every((row) =>
    row && typeof row.itemNumber === "string" && typeof row.text === "string"
  )) throw new Error("Invalid commercial-text workbook data");
  const rows = parsed as { itemNumber: string; text: string }[];
  const apply = args.includes("--apply");
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const result = await db.transaction(async (tx) => {
    const before = await tx.select().from(partsTable).orderBy(asc(partsTable.itemNumber));
    const pricesBefore = await tx.select().from(partPricesTable).orderBy(asc(partPricesTable.id));
    const existing = new Map(before.map((part) => [part.itemNumber, part]));
    const matched = new Map<string, string | null>();
    let ignored = 0;
    for (const row of rows) {
      if (!existing.has(row.itemNumber)) { ignored++; continue; }
      const text = row.text.trim() ? row.text : null;
      if (matched.has(row.itemNumber) && matched.get(row.itemNumber) !== text)
        throw new Error(`Conflicting commercial text for item ${row.itemNumber}`);
      matched.set(row.itemNumber, text);
    }
    let changed = 0;
    for (const [itemNumber, commercialText] of matched) {
      if (existing.get(itemNumber)!.commercialText === commercialText) continue;
      changed++;
      if (apply) await tx.update(partsTable).set({ commercialText }).where(eq(partsTable.itemNumber, itemNumber));
    }
    const after = await tx.select().from(partsTable).orderBy(asc(partsTable.itemNumber));
    const pricesAfter = await tx.select().from(partPricesTable).orderBy(asc(partPricesTable.id));
    const withoutText = (parts: typeof before) => parts.map(({ commercialText: _text, ...part }) => part);
    if (hash(withoutText(before)) !== hash(withoutText(after)) || hash(pricesBefore) !== hash(pricesAfter))
      throw new Error("Catalog or prices changed unexpectedly; import rolled back");
    for (const part of after) {
      const expected = apply && matched.has(part.itemNumber)
        ? matched.get(part.itemNumber) : existing.get(part.itemNumber)!.commercialText;
      if (part.commercialText !== expected) throw new Error(`Text verification failed for ${part.itemNumber}`);
    }
    return {
      mode: apply ? "applied" : "dry-run", spreadsheetRows: rows.length,
      catalogParts: after.length, matchedItems: matched.size,
      withText: [...matched.values()].filter((text) => text !== null).length,
      blank: [...matched.values()].filter((text) => text === null).length,
      ignoredRows: ignored, changedItems: changed,
      catalogAndPricesUnchanged: true,
    };
  });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
