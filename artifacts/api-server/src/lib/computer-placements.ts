import type { PartPlacementInput } from "@workspace/api-zod";

type Placement = PartPlacementInput & { itemNumber: string };
type ExistingPlacement = { itemNumber: string; quotePath: string; step: string };

/** Add missing records only; do not replace existing user-maintained locations. */
export function missingComputerPlacements(itemNumbers: string[], existing: ExistingPlacement[]): Placement[] {
  const paths = ["new-system", "tooling-only", "software-only"] as const;
  const recorded = new Set(existing.filter((row) => row.step === "computer-system")
    .map((row) => JSON.stringify([row.itemNumber, row.quotePath])));
  return [...new Set(itemNumbers)].flatMap((itemNumber) => paths
    .filter((quotePath) => !recorded.has(JSON.stringify([itemNumber, quotePath])))
    .map((quotePath) => ({ itemNumber, quotePath, step: "computer-system" as const, systemType: null, modelType: null })));
}
