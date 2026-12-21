import { asc, inArray } from "drizzle-orm";
import { db, softwarePackagesTable, softwarePackageLinesTable, softwarePackageSeedsTable,
  type Part, type PartPrice } from "@workspace/db";
import type { SoftwarePackageInput } from "@workspace/api-zod";
import { getCatalog } from "./catalog-store";

export class SoftwarePackageError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const lineKey = (line: { itemNumber: string; configurationCode: string | null }) =>
  JSON.stringify([line.itemNumber, line.configurationCode]);

function lineProblem(part: Part | undefined, prices: PartPrice[], code: string | null) {
  if (!part) return "Part is no longer available in the Product Database.";
  if (code === null && prices.some((price) => price.configurationCode !== null)) return "Select a catalog configuration for this part.";
  if (!prices.some((price) => price.configurationCode === code)) return "This configuration or pricing record is no longer available.";
  return null;
}

export async function validateSoftwarePackage(input: SoftwarePackageInput): Promise<SoftwarePackageInput> {
  const clean = {
    name: input.name.trim(), sc1: input.sc1.trim(),
    lines: input.lines.map((line) => ({ ...line, itemNumber: line.itemNumber.trim(),
      configurationCode: line.configurationCode === null ? null : line.configurationCode.trim() })),
  };
  if (!clean.name || !clean.sc1 || clean.lines.some((line) => !line.itemNumber || line.configurationCode === "")) {
    throw new SoftwarePackageError(400, "Enter a package name, a System Type (SC1), and valid catalog lines.");
  }
  if (new Set(clean.lines.map(lineKey)).size !== clean.lines.length) {
    throw new SoftwarePackageError(400, "Each part/configuration may appear only once. Adjust its quantity instead.");
  }
  const catalog = await getCatalog();
  const hasClassification = catalog.parts.some(
    (part) => part.salesClassification1 === clean.sc1 && part.salesClassification2 === "Machine",
  );
  if (!hasClassification) throw new SoftwarePackageError(400, "Select an available System Type (SC1).");
  for (const line of clean.lines) {
    const problem = lineProblem(
      catalog.partsByItem.get(line.itemNumber),
      catalog.pricesByItem.get(line.itemNumber) ?? [],
      line.configurationCode,
    );
    if (problem) throw new SoftwarePackageError(400, `${line.itemNumber}: ${problem}`);
  }
  return clean;
}

export async function softwarePackagesWithLines(packages: (typeof softwarePackagesTable.$inferSelect)[]) {
  if (!packages.length) return [];
  const [lines, catalog] = await Promise.all([
    db.select().from(softwarePackageLinesTable)
      .where(inArray(softwarePackageLinesTable.packageId, packages.map((pkg) => pkg.id)))
      .orderBy(asc(softwarePackageLinesTable.position), asc(softwarePackageLinesTable.id)),
    getCatalog(),
  ]);
  return packages.map((pkg) => ({
    ...pkg,
    lines: lines.filter((line) => line.packageId === pkg.id).map((line) => {
      const part = catalog.partsByItem.get(line.itemNumber);
      const itemPrices = catalog.pricesByItem.get(line.itemNumber) ?? [];
      const price = itemPrices.find((entry) => entry.configurationCode === line.configurationCode);
      const problem = lineProblem(part, itemPrices, line.configurationCode);
      return {
        id: line.id, itemNumber: line.itemNumber, configurationCode: line.configurationCode, quantity: line.quantity,
        discountPercent: line.discountPercent,
        description: part?.description ?? "Unavailable catalog part", configurationName: price?.configurationName ?? null,
        horizonLibrary: part?.salesClassification3 === "Horiz-LIB", available: problem === null, validationError: problem,
        prices: !problem && price ? {
          unitedStates: price.priceUnitedStates, southAmerica: price.priceSouthAmerica,
          europeAsia: price.priceEuropeAsia, europeAsiaCurrency: price.europeAsiaCurrency, china: price.priceChina,
        } : null,
      };
    }),
  }));
}

/** One-time, transactional seed. Its marker survives package deletion and edits. */
export async function seedInitialSoftwarePackage() {
  await db.transaction(async (tx) => {
    const claimed = await tx.insert(softwarePackageSeedsTable).values({ key: "initial-mfi-package" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return;
    const lines = [
      { itemNumber: "21001197", configurationCode: "21001197-PP3", quantity: 1, discountPercent: 0 },
      { itemNumber: "21001197H-L2", configurationCode: null, quantity: 1, discountPercent: 100 },
    ];
    await validateSoftwarePackage({ name: "MFI Software Package", sc1: "MFI", lines });
    const [pkg] = await tx.insert(softwarePackagesTable).values({ name: "MFI Software Package", sc1: "MFI" }).returning();
    await tx.insert(softwarePackageLinesTable).values(lines.map((line, position) => ({ ...line, position, packageId: pkg!.id })));
  });
  // Convert the previous first-library default into an editable package setting once.
  // The marker prevents later restarts from undoing an intentionally edited discount.
  await db.transaction(async (tx) => {
    const claimed = await tx.insert(softwarePackageSeedsTable).values({ key: "package-line-discounts" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return;
    const catalog = await getCatalog();
    const allLines = await tx.select().from(softwarePackageLinesTable)
      .orderBy(asc(softwarePackageLinesTable.packageId), asc(softwarePackageLinesTable.position), asc(softwarePackageLinesTable.id));
    const firstLibByPkg = new Map<number, number>();
    for (const line of allLines) {
      if (firstLibByPkg.has(line.packageId)) continue;
      if (catalog.partsByItem.get(line.itemNumber)?.salesClassification3 === "Horiz-LIB") {
        firstLibByPkg.set(line.packageId, line.id);
      }
    }
    if (firstLibByPkg.size) {
      await tx.update(softwarePackageLinesTable).set({ discountPercent: 100 })
        .where(inArray(softwarePackageLinesTable.id, [...firstLibByPkg.values()]));
      await tx.update(softwarePackagesTable).set({ updatedAt: new Date() })
        .where(inArray(softwarePackagesTable.id, [...firstLibByPkg.keys()]));
    }
  });
}
