import type { PartPlacementInput } from "@workspace/api-zod";

/** The supplied accessory list, excluding the two dedicated Concrete Base prompt items. */
export const METAL_IMPACT_ACCESSORIES = [
  "12001003", "12001004", "12001006", "12001007", "12001008", "12001011", "12001012", "12001013",
  "12001018", "12001022", "12001025", "12001031", "12001032", "12001142", "12001143", "12001144",
  "12001145", "12001247", "12001250", "12001251", "12001313", "12001314", "12001315", "12005001",
  "12005002", "12006001", "90002461", "90002467", "90004715", "90004753", "90005371", "90005722",
];
export const METAL_IMPACT_BASE_PARTS = ["12007084-1", "12001035"];
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingMetalImpactPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  return [...METAL_IMPACT_ACCESSORIES, ...METAL_IMPACT_BASE_PARTS].flatMap((itemNumber) => {
    const step = METAL_IMPACT_BASE_PARTS.includes(itemNumber) ? "metals-impact-base" : "tooling-metals-impact";
    if (!catalog.has(itemNumber) || existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === step)) return [];
    return [{ itemNumber, quotePath: "new-system" as const, step, systemType: null, modelType: null }];
  });
}
