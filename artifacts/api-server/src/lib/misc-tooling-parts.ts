import type { PartPlacementInput } from "@workspace/api-zod";

/** Explicit list supplied for Misc in the Tooling/Accessories Only path. */
export const MISC_TOOLING_PARTS = [
  "13001001", "13001002", "13001003", "13001004", "13001005", "13001006",
  "99-1002964", "99-1007865/01", "99-1007865/02", "99-1007865/04",
  "99-999-0620", "99-999-0622", "99-999-0623", "99-999-0624", "99-999-0625",
  "99-999-0626", "99-999-0627", "99-999-0628", "99-999-0629", "99-999-1033",
  "99-999-1040/13", "99-999-1040/15", "99-999-1040/19", "99-999-1040/2",
  "99-999-1040/4", "99-999-1040/5", "99-999-1040/7", "99-999-1040/9",
];
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingMiscToolingPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  return MISC_TOOLING_PARTS.flatMap((itemNumber) => {
    if (!catalog.has(itemNumber) || existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "tooling-only" && row.step === "tooling-misc")) return [];
    return [{ itemNumber, quotePath: "tooling-only" as const, step: "tooling-misc" as const, systemType: null, modelType: null }];
  });
}
