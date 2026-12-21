import type { QuoteItem } from "./quote-items";
import { quoteItemSystemNumber } from "./quote-systems";

export const METAL_IMPACT = "Met-Impact";
export const METAL_BASE_PARTS = { yes: "12007084-1", no: "12001035" } as const;
export type MetalBaseChoice = keyof typeof METAL_BASE_PARTS;
export type MetalImpactStage = "concrete-base" | "accessories";
export const metalBaseChoice = (value: unknown): MetalBaseChoice | null => value === "yes" || value === "no" ? value : null;
export const isMetalImpactStage = (value: unknown): value is MetalImpactStage => value === "concrete-base" || value === "accessories";

export function hasQuotedMetalImpact(items: QuoteItem[], model: string | null, systemNumber: number | null) {
  return !!model && items.some((item) => item.source?.kind === "machine" &&
    item.source.quoteType === "new-system" && item.source.classification1 === METAL_IMPACT &&
    item.source.classification3 === model && quoteItemSystemNumber(item) === systemNumber);
}
