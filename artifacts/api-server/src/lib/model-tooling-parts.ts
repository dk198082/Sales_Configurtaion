import type { PartPlacementInput } from "@workspace/api-zod";
import data from "./model-tooling-parts.json";

export type ModelToolingGroup = "l-series" | "sl-series" | "st-series" | "tooling-only-sc2";

export const MODEL_TOOLING_GROUPS: readonly ModelToolingGroup[] = [
  "l-series",
  "sl-series",
  "st-series",
  "tooling-only-sc2",
];

export function isModelToolingGroup(value: unknown): value is ModelToolingGroup {
  return typeof value === "string" && (MODEL_TOOLING_GROUPS as readonly string[]).includes(value);
}

const GROUPS: Record<ModelToolingGroup, Record<string, string[]>> = data.groups;

/** Non-overlapping SC2=Misc items from TOSeries_ModelSM1 merged into Tooling/Accessories Only → Misc. */
export const TOOLING_ONLY_EXTRA_MISC_PARTS: readonly string[] = data.toolingOnlyExtraMisc;

export function modelToolingItems(group: ModelToolingGroup, sc2?: string): string[] {
  const bySc2 = GROUPS[group];
  if (sc2) return bySc2[sc2] ?? [];
  return Object.values(bySc2).flat();
}

type Existing = { itemNumber: string; quotePath: string; step: string };

const GROUP_PLACEMENT: Record<ModelToolingGroup, { quotePath: "new-system" | "tooling-only"; step: PartPlacementInput["step"] }> = {
  "l-series": { quotePath: "new-system", step: "tooling-l-series" },
  "sl-series": { quotePath: "new-system", step: "tooling-sl-series" },
  "st-series": { quotePath: "new-system", step: "tooling-st-series" },
  "tooling-only-sc2": { quotePath: "tooling-only", step: "tooling-only-sc2" },
};

export function missingModelToolingPlacements(
  catalogItems: string[],
  existing: Existing[],
): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  const existingKeys = new Set(existing.map((row) => `${row.itemNumber}\0${row.quotePath}\0${row.step}`));
  const rows: (PartPlacementInput & { itemNumber: string })[] = [];

  const pushIfMissing = (itemNumber: string, quotePath: "new-system" | "tooling-only", step: PartPlacementInput["step"]) => {
    if (!catalog.has(itemNumber)) return;
    const key = `${itemNumber}\0${quotePath}\0${step}`;
    if (existingKeys.has(key)) return;
    existingKeys.add(key);
    rows.push({ itemNumber, quotePath, step, systemType: null, modelType: null });
  };

  for (const group of MODEL_TOOLING_GROUPS) {
    const target = GROUP_PLACEMENT[group];
    for (const itemNumber of modelToolingItems(group)) {
      pushIfMissing(itemNumber, target.quotePath, target.step);
    }
  }
  for (const itemNumber of TOOLING_ONLY_EXTRA_MISC_PARTS) {
    pushIfMissing(itemNumber, "tooling-only", "tooling-misc");
  }
  return rows;
}
