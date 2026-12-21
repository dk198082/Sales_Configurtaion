import type { PartPlacementInput } from "@workspace/api-zod";

export const HORIZONTAL_TOOLING_PARTS = ["08001038", "08007010", "08007016", "90004339"];
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingHorizontalToolingPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  return HORIZONTAL_TOOLING_PARTS.filter((itemNumber) => catalog.has(itemNumber) &&
    !existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === "tooling-horizontal"))
    .map((itemNumber) => ({
      itemNumber, quotePath: "new-system", step: "tooling-horizontal", systemType: null, modelType: null,
    }));
}
