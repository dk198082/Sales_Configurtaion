import type { PartPlacementInput } from "@workspace/api-zod";

export const CHAMBER_CLASSIFICATIONS = ["Chamb_Fur", "EnvironC&F"];
type Part = { itemNumber: string; salesClassification1: string | null; itemCategory: string | null };
type Existing = { itemNumber: string; quotePath: string; step: string };

export function missingChamberPlacements(parts: Part[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const keys = new Set(existing.map((row) => JSON.stringify([row.itemNumber, row.quotePath, row.step])));
  return parts.flatMap((part) => {
    if (!CHAMBER_CLASSIFICATIONS.includes(part.salesClassification1 ?? "")) return [];
    const step = part.itemCategory === "Machines" ? "tooling-chambers-machines"
      : part.itemCategory === "Tooling / Accessory" ? "tooling-chambers-accessories" : null;
    if (!step) return [];
    const key = JSON.stringify([part.itemNumber, "tooling-only", step]);
    if (keys.has(key)) return [];
    keys.add(key);
    return [{ itemNumber: part.itemNumber, quotePath: "tooling-only" as const, step, systemType: null, modelType: null }];
  });
}
