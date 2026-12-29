import type { PartPlacementInput } from "@workspace/api-zod";
import hardnessData from "./hardness-parts.json";

export const HARDNESS_SYSTEM = "Hardness";

/** Retired Hardness machines (Red rows) excluded completely from Product Database and Configurator. */
export const HARDNESS_EXCLUDED_ITEMS: readonly string[] = hardnessData.excluded;

/** Force Range Extension items (Orange rows) shown after selecting a Hardness machine. */
export const HARDNESS_FORCE_RANGE_PARTS: readonly string[] = hardnessData.forceRange;
export const HARDNESS_FORCE_RANGE_SET = new Set<string>(HARDNESS_FORCE_RANGE_PARTS);

/** Yellow Hardness machines split into 4 subclasses per columns F–I. */
export const HARDNESS_SUBCLASSES = ["Rockwell", "Brinell", "Vickers/Knoop", "Universal"] as const;
export type HardnessSubclass = typeof HARDNESS_SUBCLASSES[number];

export const HARDNESS_SUBCLASS_PARTS: Record<HardnessSubclass, readonly string[]> = hardnessData.subclasses;

export function hardnessMachineItems(subclass?: HardnessSubclass): readonly string[] {
  if (subclass) return HARDNESS_SUBCLASS_PARTS[subclass];
  return [...new Set(Object.values(HARDNESS_SUBCLASS_PARTS).flat())];
}

/** Tooling and Accessories for Hardness grouped by SC2 from the supplied sheet (7 options). */
export const HARDNESS_TOOLING_PARTS = hardnessData.tooling;
export type HardnessToolingOption = keyof typeof HARDNESS_TOOLING_PARTS;

export function hardnessToolingItems(option?: HardnessToolingOption): readonly string[] {
  if (option) return HARDNESS_TOOLING_PARTS[option];
  return Object.values(HARDNESS_TOOLING_PARTS).flat();
}

type Existing = { itemNumber: string; quotePath: string; step: string };

export function missingHardnessPlacements(
  catalogItems: string[],
  existing: Existing[],
): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  const out: (PartPlacementInput & { itemNumber: string })[] = [];

  for (const itemNumber of HARDNESS_FORCE_RANGE_PARTS) {
    const step = "hardness-force-range" as PartPlacementInput["step"];
    if (!catalog.has(itemNumber)) continue;
    if (existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === step)) continue;
    out.push({ itemNumber, quotePath: "new-system", step, systemType: null, modelType: null });
  }

  for (const [option, ids] of Object.entries(HARDNESS_TOOLING_PARTS)) {
    const step = `tooling-hardness-${option}` as PartPlacementInput["step"];
    for (const itemNumber of ids) {
      if (!catalog.has(itemNumber)) continue;
      if (existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === step)) continue;
      out.push({ itemNumber, quotePath: "new-system", step, systemType: null, modelType: null });
    }
  }

  return out;
}
