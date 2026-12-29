import { and, eq, inArray, isNull, ne, type SQL } from "drizzle-orm";
import { db, partPlacementsTable, partPlacementSeedsTable } from "@workspace/db";
import type { PartPlacementInput } from "@workspace/api-zod";
import { getCatalog } from "./catalog-store";
import { logger } from "./logger";
import { missingComputerPlacements } from "./computer-placements";
import { CHAMBER_CLASSIFICATIONS, missingChamberPlacements } from "./chamber-placements";
import { extensometerItemNumbers, VECTOR_EXTENSOMETER_SC1 } from "./extensometer-pages";
import { missingExtensometerPlacements } from "./extensometer-placements";
import { HDT_TOOLING_PARTS, missingHdtToolingPlacements } from "./hdt-tooling-placements";
import { HORIZONTAL_TOOLING_PARTS, missingHorizontalToolingPlacements } from "./horizontal-tooling-placements";
import { METAL_IMPACT_ACCESSORIES, METAL_IMPACT_BASE_PARTS, missingMetalImpactPlacements } from "./metal-impact-parts";
import { missingMfiToolingPlacements } from "./mfi-tooling-placements";
import { MISC_TOOLING_PARTS, missingMiscToolingPlacements } from "./misc-tooling-parts";
import { plasticToolingItems, missingPlasticToolingPlacements } from "./plastic-tooling-parts";
import { TORSION_TOOLING_PARTS, missingTorsionToolingPlacements } from "./torsion-tooling-placements";
import { missingModelToolingPlacements } from "./model-tooling-parts";
import { HARDNESS_FORCE_RANGE_PARTS, hardnessToolingItems, missingHardnessPlacements } from "./hardness-parts";

export class PartPlacementError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Path = PartPlacementInput["quotePath"];
type Step = PartPlacementInput["step"];

const ALL_PATHS: Path[] = ["new-system", "tooling-only", "software-only"];
const STEP_PATHS: Record<Step, Path[]> = {
  machine: ["new-system"],
  notcher: ["new-system"],
  tooling: ["new-system", "tooling-only"],
  "software-license": ALL_PATHS,
  "software-libraries": ALL_PATHS,
  "software-afms": ALL_PATHS,
  "computer-system": ALL_PATHS,
  "tooling-chambers-machines": ["tooling-only"],
  "tooling-chambers-accessories": ["tooling-only"],
  "tooling-extensometers-misc-accs": ["tooling-only"],
  "tooling-extensometers-vector": ["tooling-only"],
  "tooling-extensometers-clip-on": ["tooling-only"],
  "tooling-extensometers-laser": ["tooling-only"],
  "tooling-extensometers-long-travel": ["tooling-only"],
  "tooling-extensometers-other-extensometers": ["tooling-only"],
  "tooling-hdt-weight": ["new-system"],
  "tooling-hdt-accessory": ["new-system"],
  "tooling-horizontal": ["new-system"],
  "tooling-torsion": ["new-system"],
  "metals-impact-base": ["new-system"],
  "tooling-metals-impact": ["new-system"],
  "tooling-misc": ["tooling-only"],
  "tooling-plastic-tup": ["new-system"],
  "tooling-plastic-weight": ["new-system"],
  "tooling-plastic-anvils": ["new-system"],
  "tooling-plastic-tool": ["new-system"],
  "tooling-plastic-accessory": ["new-system"],
  "tooling-plastic-cutter": ["new-system"],
  "tooling-mfi-tooling-accessory-tool": ["new-system"],
  "tooling-mfi-tooling-accessory-weight": ["new-system"],
  "tooling-mfi-tooling-accessory-accessory": ["new-system"],
  "tooling-mfi-consumables-orifice": ["new-system"],
  "tooling-mfi-consumables-tool": ["new-system"],
  "tooling-mfi-consumables-pistonfoot": ["new-system"],
  "tooling-mfi-consumables-misc": ["new-system"],
  "tooling-mfi-consumables-accessory": ["new-system"],
  "tooling-l-series": ["new-system"],
  "tooling-sl-series": ["new-system"],
  "tooling-st-series": ["new-system"],
  "tooling-only-sc2": ["tooling-only"],
  "hardness-force-range": ["new-system"],
  "tooling-hardness-accessory": ["new-system"],
  "tooling-hardness-blocks": ["new-system"],
  "tooling-hardness-indenters": ["new-system"],
  "tooling-hardness-packing": ["new-system"],
  "tooling-hardness-software": ["new-system"],
  "tooling-hardness-table": ["new-system"],
  "tooling-hardness-verification": ["new-system"],
};
const PLAS_IMPAC = "Plas-Impac";
const NOTCHER_MODELS = ["799", "899"];
const IMPACT_FAMILIES = ["IT503", "IT504"];
const SOFTWARE_LICENSES = ["21001197", "21001198", "21001199"];

/** Only Select [System Type] carries System Type + Model Type; other steps never do. */
export function normalizePlacement(input: PartPlacementInput): PartPlacementInput {
  const systemType = input.systemType?.trim() || null;
  const modelType = input.modelType?.trim() || null;
  if (!STEP_PATHS[input.step].includes(input.quotePath)) {
    throw new PartPlacementError(400, "That step is not part of the selected quote path.");
  }
  if (input.step !== "machine") return { quotePath: input.quotePath, step: input.step, systemType: null, modelType: null };
  if (!systemType || !modelType) throw new PartPlacementError(400, "Choose a System Type and Model Type for machine selection.");
  return { quotePath: input.quotePath, step: input.step, systemType, modelType };
}

const nullableEq = (column: typeof partPlacementsTable.systemType | typeof partPlacementsTable.modelType, value: string | null) =>
  value === null ? isNull(column) : eq(column, value);

export async function assertUniquePlacement(tx: Tx, itemNumber: string, input: PartPlacementInput, exceptId?: number) {
  const conditions: SQL[] = [
    eq(partPlacementsTable.itemNumber, itemNumber), eq(partPlacementsTable.quotePath, input.quotePath),
    eq(partPlacementsTable.step, input.step),
    nullableEq(partPlacementsTable.systemType, input.systemType), nullableEq(partPlacementsTable.modelType, input.modelType),
  ];
  if (exceptId !== undefined) conditions.push(ne(partPlacementsTable.id, exceptId));
  const [duplicate] = await tx.select({ id: partPlacementsTable.id }).from(partPlacementsTable).where(and(...conditions)).limit(1);
  if (duplicate) throw new PartPlacementError(409, "This item is already listed in that location.");
}

/** Snapshot where each existing item currently appears, once. Later edits/removals are preserved. */
export async function seedInitialPartPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "initial-quote-configurator-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const rows: (typeof partPlacementsTable.$inferInsert)[] = [];
    const machines = catalog.parts.filter((p) => p.salesClassification2 === "Machine");
    for (const part of machines) {
      const sc1 = part.salesClassification1?.trim(), sc3 = part.salesClassification3?.trim();
      if (!sc1 || !sc3) continue;
      if (sc1 === PLAS_IMPAC && NOTCHER_MODELS.includes(sc3)) {
        rows.push({ itemNumber: part.itemNumber, quotePath: "new-system", step: "notcher" });
      } else if (sc1 !== PLAS_IMPAC || IMPACT_FAMILIES.includes(sc3)) {
        rows.push({ itemNumber: part.itemNumber, quotePath: "new-system", step: "machine", systemType: sc1, modelType: sc3 });
      }
    }
    const software = catalog.parts
      .filter((p) => p.salesClassification3 === "Horiz-LIB" || p.salesClassification3 === "Horiz-AFM")
      .map((p) => ({ itemNumber: p.itemNumber, sc3: p.salesClassification3 }));
    const licenseSet = new Set<string>(SOFTWARE_LICENSES);
    const licenses = catalog.parts.filter((p) => licenseSet.has(p.itemNumber));
    for (const quotePath of ALL_PATHS) {
      for (const { itemNumber } of licenses) rows.push({ itemNumber, quotePath, step: "software-license" });
      for (const part of software) {
        rows.push({ itemNumber: part.itemNumber, quotePath, step: part.sc3 === "Horiz-LIB" ? "software-libraries" : "software-afms" });
      }
    }
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded initial Quote Configurator item placements");
}

/** One-time addition for the newly introduced computer stage, not a live catalog synchronizer. */
export async function seedComputerPartPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "computer-system-quote-configurator-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const computers = catalog.parts.filter((p) => p.salesClassification2 === "CPTRHardw");
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.step, "computer-system"));
    const rows = missingComputerPlacements(computers.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Computer System item placements");
}

export async function seedChamberPartPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "tooling-only-chambers-furnaces-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const chamberSet = new Set<string>(CHAMBER_CLASSIFICATIONS);
    const parts = catalog.parts.filter((p) => chamberSet.has(p.salesClassification1 ?? ""));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "tooling-only"));
    const rows = missingChamberPlacements(parts, existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Chambers and Furnaces item placements");
}

export async function seedExtensometerPartPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "tooling-only-extensometer-page-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const extSet = new Set(extensometerItemNumbers());
    const parts = catalog.parts.filter((p) => extSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "tooling-only"));
    const rows = missingExtensometerPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Extensometer Page item placements");
}

export async function syncVectorExtensometerPlacements() {
  const result = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "tooling-only-extensometer-vector-sc1-v2" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const vectorParts = catalog.parts.filter((p) => p.salesClassification1 === VECTOR_EXTENSOMETER_SC1);
    const vectorSet = new Set(vectorParts.map((part) => part.itemNumber));
    const existing = await tx.select().from(partPlacementsTable)
      .where(and(eq(partPlacementsTable.quotePath, "tooling-only"), eq(partPlacementsTable.step, "tooling-extensometers-vector")));
    const staleIds = existing.filter((row) => !vectorSet.has(row.itemNumber)).map((row) => row.id);
    if (staleIds.length) await tx.delete(partPlacementsTable).where(inArray(partPlacementsTable.id, staleIds));
    const existingItems = new Set(existing.map((row) => row.itemNumber));
    const rows = vectorParts.filter((part) => !existingItems.has(part.itemNumber))
      .map((part) => ({
        itemNumber: part.itemNumber,
        quotePath: "tooling-only" as const,
        step: "tooling-extensometers-vector" as const,
        systemType: null,
        modelType: null,
      }));
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return { created: rows.length, removed: staleIds.length };
  });
  if (result !== null) logger.info(result, "Synced Vector extensometer placements to Sales Classification 1 = Vector");
}

export async function seedHdtToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "hdt-tooling-page-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const hdtSet = new Set(Object.values(HDT_TOOLING_PARTS).flat());
    const parts = catalog.parts.filter((p) => hdtSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingHdtToolingPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded HDT Tooling Page item placements");
}

export async function seedHorizontalToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "horizontal-tooling-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const horizSet = new Set<string>(HORIZONTAL_TOOLING_PARTS);
    const parts = catalog.parts.filter((p) => horizSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingHorizontalToolingPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Horizontal Tooling item placements");
}

export async function seedMetalImpactPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "metals-impact-base-and-accessories-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const metalSet = new Set<string>([...METAL_IMPACT_ACCESSORIES, ...METAL_IMPACT_BASE_PARTS]);
    const parts = catalog.parts.filter((p) => metalSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingMetalImpactPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Metals Impact Base and Accessory placements");
}

export async function seedMfiToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "mfi-category-sc2-tooling-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const parts = catalog.parts.filter((p) => p.salesClassification1 === "MFI");
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingMfiToolingPlacements(parts, existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded MFI Category and SC2 tooling placements");
}

export async function seedMiscToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "misc-tooling-only-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const miscSet = new Set<string>(MISC_TOOLING_PARTS);
    const parts = catalog.parts.filter((p) => miscSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "tooling-only"));
    const rows = missingMiscToolingPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Misc Tooling Only item placements");
}

export async function seedPlasticToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "plastic-impact-sc2-tooling-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const plasticSet = new Set(plasticToolingItems());
    const parts = catalog.parts.filter((p) => plasticSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingPlasticToolingPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Plastic Impact tooling option placements");
}

export async function seedTorsionToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "torsion-tooling-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const torsionSet = new Set<string>(TORSION_TOOLING_PARTS);
    const parts = catalog.parts.filter((p) => torsionSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingTorsionToolingPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Torsion Tooling item placements");
}

export async function seedHardnessPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "hardness-force-range-and-tooling-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const hardnessSet = new Set<string>([...HARDNESS_FORCE_RANGE_PARTS, ...hardnessToolingItems()]);
    const parts = catalog.parts.filter((p) => hardnessSet.has(p.itemNumber));
    const existing = await tx.select().from(partPlacementsTable).where(eq(partPlacementsTable.quotePath, "new-system"));
    const rows = missingHardnessPlacements(parts.map((part) => part.itemNumber), existing);
    if (rows.length) await tx.insert(partPlacementsTable).values(rows);
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded Hardness Force Range Extension and Tooling placements");
}

export async function seedModelToolingPlacements() {
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.insert(partPlacementSeedsTable).values({ key: "l-sl-st-tooling-only-sc2-placements" })
      .onConflictDoNothing().returning();
    if (!claimed.length) return null;
    const catalog = await getCatalog();
    const existing = await tx.select({
      itemNumber: partPlacementsTable.itemNumber,
      quotePath: partPlacementsTable.quotePath,
      step: partPlacementsTable.step,
    }).from(partPlacementsTable);
    const rows = missingModelToolingPlacements(catalog.parts.map((part) => part.itemNumber), existing);
    for (let i = 0; i < rows.length; i += 500) {
      await tx.insert(partPlacementsTable).values(rows.slice(i, i + 500));
    }
    return rows.length;
  });
  if (created !== null) logger.info({ created }, "Recorded L-Series, SL-Series, ST-Series, and Tooling Only SC2 placements");
}
