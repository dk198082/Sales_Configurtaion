import type { PartPlacementInput } from "@workspace/api-zod";
import { EXTENSOMETER_PARTS } from "./extensometer-pages";

type Existing = { itemNumber: string; quotePath: string; step: string };
export function missingExtensometerPlacements(catalogItems: string[], existing: Existing[]): (PartPlacementInput & { itemNumber: string })[] {
  const catalog = new Set(catalogItems);
  const keys = new Set(existing.map((row) => JSON.stringify([row.itemNumber, row.quotePath, row.step])));
  return Object.entries(EXTENSOMETER_PARTS).flatMap(([page, itemNumbers]) =>
    itemNumbers.flatMap((itemNumber) => {
      const step = `tooling-extensometers-${page}` as PartPlacementInput["step"];
      const key = JSON.stringify([itemNumber, "tooling-only", step]);
      if (!catalog.has(itemNumber) || keys.has(key)) return [];
      keys.add(key);
      return [{ itemNumber, quotePath: "tooling-only" as const, step, systemType: null, modelType: null }];
    }));
}
