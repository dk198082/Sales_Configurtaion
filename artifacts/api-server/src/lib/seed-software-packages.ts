import { db, softwarePackagesTable, softwarePackageLinesTable, softwarePackageSeedsTable } from "@workspace/db";
import { CreateSoftwarePackageBody, type SoftwarePackageInput } from "@workspace/api-zod";
import { INITIAL_SOFTWARE_PACKAGES, softwarePackageContentsKey } from "./software-package-defaults";
import { validateSoftwarePackage } from "./software-packages";
import { logger } from "./logger";

/** Add the requested initial set once, without resetting edits or recreating deletions. */
export async function seedRequestedSoftwarePackages() {
  const result = await db.transaction(async (tx) => {
    const claimed = await tx.insert(softwarePackageSeedsTable).values({ key: "initial-2027-software-package-table" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;

    // Validate the complete input before inserting any package.
    const definitions: SoftwarePackageInput[] = [];
    for (const entry of INITIAL_SOFTWARE_PACKAGES) {
      definitions.push(await validateSoftwarePackage(CreateSoftwarePackageBody.parse(entry)));
    }
    const packages = await tx.select().from(softwarePackagesTable);
    const lines = await tx.select().from(softwarePackageLinesTable);
    const existing = new Set(packages.map((pkg) => softwarePackageContentsKey({
      sc1: pkg.sc1, lines: lines.filter((line) => line.packageId === pkg.id),
    })));
    let created = 0, reused = 0;
    for (const definition of definitions) {
      const key = softwarePackageContentsKey(definition);
      if (existing.has(key)) { reused++; continue; }
      const [pkg] = await tx.insert(softwarePackagesTable).values({ name: definition.name, sc1: definition.sc1 }).returning();
      if (!pkg) throw new Error(`Could not create the ${definition.sc1} software package.`);
      await tx.insert(softwarePackageLinesTable).values(
        definition.lines.map((line, position) => ({ ...line, position, packageId: pkg.id })),
      );
      existing.add(key);
      created++;
    }
    return { created, reused };
  });
  if (result) logger.info(result, "Loaded initial software packages");
}
