import type { PartPlacementInput } from "@workspace/api-zod";

/** Exact SC2 assignments from the supplied table, not inferred from current catalog SC2. */
export const PLASTIC_TOOLING_PARTS = {
  tup: ["12002015", "12002016", "12002026"],
  weight: ["12002017", "12002018", "12002019", "12002022", "12002023", "12002024", "12002025", "12002111", "12002131", "12002134"],
  anvils: ["12002027", "12002028", "12002101"],
  tool: ["12002030", "12002031", "12002032", "12002095", "12002097", "12002102", "12002164"],
  // The supplied SC2 assignment for 12002038 is Accessory; its existing catalog SC2 remains Misc.
  accessory: ["12002038", "12002106", "12002126", "12002252"],
  cutter: ["12002049", "12002124", "12002201"],
};
export type PlasticToolingOption = keyof typeof PLASTIC_TOOLING_PARTS;
export const plasticToolingItems = (option?: PlasticToolingOption) =>
  option ? PLASTIC_TOOLING_PARTS[option] : Object.values(PLASTIC_TOOLING_PARTS).flat();
type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingPlasticToolingPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  return Object.entries(PLASTIC_TOOLING_PARTS).flatMap(([option, ids]) => ids.flatMap((itemNumber) => {
    const step = `tooling-plastic-${option}` as PartPlacementInput["step"];
    if (!catalog.has(itemNumber) || existing.some((row) => row.itemNumber === itemNumber && row.quotePath === "new-system" && row.step === step)) return [];
    return [{ itemNumber, quotePath: "new-system" as const, step, systemType: null, modelType: null }];
  }));
}
