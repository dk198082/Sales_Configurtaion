import type { PartPlacementInput } from "@workspace/api-zod";

export const TORSION_TOOLING_PARTS = [
  "10005001", "10005002", "10005003", "10005004", "10006001",
  "10006002", "10006003", "10008003", "10011006", "90004215",
];
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingTorsionToolingPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  return TORSION_TOOLING_PARTS.filter((itemNumber) => catalog.has(itemNumber) &&
    !existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === "tooling-torsion"))
    .map((itemNumber) => ({
      itemNumber, quotePath: "new-system", step: "tooling-torsion", systemType: null, modelType: null,
    }));
}
