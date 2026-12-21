import type { PartPlacementInput } from "@workspace/api-zod";

/** Exact Page assignments shown in the supplied HDT table. */
export const HDT_TOOLING_PARTS = {
  weight: ["02005013", "02005015", "02005084", "02005085"],
  accessory: ["02005011", "02005014", "02005016", "02005054", "02005055"],
};
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingHdtToolingPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  const keys = new Set(existing.map((row) => JSON.stringify([row.itemNumber, row.quotePath, row.step])));
  return Object.entries(HDT_TOOLING_PARTS).flatMap(([page, ids]) => ids.flatMap((itemNumber) => {
    const step = `tooling-hdt-${page}` as PartPlacementInput["step"];
    const key = JSON.stringify([itemNumber, "new-system", step]);
    if (!catalog.has(itemNumber) || keys.has(key)) return [];
    keys.add(key);
    return [{ itemNumber, quotePath: "new-system" as const, step, systemType: null, modelType: null }];
  }));
}
