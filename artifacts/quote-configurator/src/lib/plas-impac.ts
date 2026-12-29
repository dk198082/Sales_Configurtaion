import type { MachineQuoteType, QuoteItem, QuoteItemSource } from "./quote-items";
import { quoteItemSystemNumber } from "./quote-systems";
import { METAL_IMPACT } from "./quote-metal-impact";
import { HARDNESS_SYSTEM } from "./quote-hardness";

export const PLAS_IMPAC = "Plas-Impac";
export const IMPACT_FAMILIES = ["IT503", "IT504"] as const;
export const NOTCHER_FAMILIES = ["799", "899"] as const;
export type ImpactFamily = typeof IMPACT_FAMILIES[number];
export type NotcherFamily = typeof NOTCHER_FAMILIES[number];
export type PlasImpacStep = "notcher" | "notcher-type" | "notcher-items";
export const isImpactFamily = (value: unknown): value is ImpactFamily => IMPACT_FAMILIES.some((entry) => entry === value);
export const isNotcherFamily = (value: unknown): value is NotcherFamily => NOTCHER_FAMILIES.some((entry) => entry === value);
export const isPlasImpacStep = (value: unknown): value is PlasImpacStep => ["notcher", "notcher-type", "notcher-items"].includes(value as string);

/** Impact testers must retain their Notcher question before continuing to tooling. */
export function machineAddedHref(quoteType: MachineQuoteType, classification1: string | null, classification3: string | null) {
  if (quoteType === "new-system" && classification1 === METAL_IMPACT) return "/quote/concrete-base";
  if (quoteType === "new-system" && classification1 === HARDNESS_SYSTEM) return "/quote/force-range";
  return quoteType === "new-system" && classification1 === PLAS_IMPAC && isImpactFamily(classification3)
    ? "/quote/notcher" : "/quote/tooling-accessories";
}

export function isPlasNotcherSource(source: QuoteItemSource | undefined): source is Extract<QuoteItemSource, { kind: "machine" }> & { classification3: NotcherFamily } {
  return source?.kind === "machine" && source.quoteType === "new-system" &&
    source.classification1 === PLAS_IMPAC && isNotcherFamily(source.classification3);
}

export function quotedImpactFamilies(items: QuoteItem[], systemNumber: number | null): ImpactFamily[] {
  return [...new Set(items.flatMap((item) => item.source?.kind === "machine" &&
    item.source.quoteType === "new-system" && item.source.classification1 === PLAS_IMPAC &&
    isImpactFamily(item.source.classification3) && quoteItemSystemNumber(item) === systemNumber
    ? [item.source.classification3] : []))];
}

export function hasQuotedImpact(items: QuoteItem[], family: string | null, systemNumber: number | null) {
  return isImpactFamily(family) && quotedImpactFamilies(items, systemNumber).includes(family);
}
