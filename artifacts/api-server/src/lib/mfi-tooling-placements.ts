import type { PartPlacementInput } from "@workspace/api-zod";

const OPTIONS: Record<string, string[]> = {
  "Tooling / Accessory": ["Tool", "Weight", "Accessory"],
  Consumables: ["Orifice", "Tool", "PistonFoot", "Misc", "Accessory"],
};
type CatalogPart = { itemNumber: string; salesClassification1: string | null; salesClassification2: string | null; itemCategory: string | null };
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingMfiToolingPlacements(parts: CatalogPart[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const keys = new Set(existing.map((row) => JSON.stringify([row.itemNumber, row.quotePath, row.step])));
  return parts.flatMap((part) => {
    const { itemNumber, itemCategory, salesClassification2: sc2 } = part;
    if (part.salesClassification1 !== "MFI" || !itemCategory || !sc2 || !OPTIONS[itemCategory]?.includes(sc2)) return [];
    const category = itemCategory === "Consumables" ? "consumables" : "tooling-accessory";
    const step = `tooling-mfi-${category}-${sc2.toLowerCase()}` as PartPlacementInput["step"];
    const key = JSON.stringify([itemNumber, "new-system", step]);
    if (keys.has(key)) return [];
    keys.add(key);
    return [{ itemNumber, quotePath: "new-system" as const, step, systemType: null, modelType: null }];
  });
}
