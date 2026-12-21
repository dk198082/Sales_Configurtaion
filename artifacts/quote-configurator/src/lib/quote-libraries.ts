import type { QuoteItem } from "./quote-items";
import { quoteItemSystemNumber } from "./quote-systems";
import type { QuoteDiscount } from "./quote-discounts";

export const HORIZON_LIBRARY_CLASSIFICATION = "Horiz-LIB";

export function isHorizonLibrary(item: QuoteItem): boolean {
  return item.horizonLibrary ?? ((item as QuoteItem & { discountOverride?: unknown }).discountOverride === "mfi-recommended-library" ||
    (item.source?.kind === "software" && item.source.step === "software-libraries"));
}

export function libraryClassificationKnown(item: QuoteItem): boolean {
  return item.horizonLibrary !== undefined || isHorizonLibrary(item) ||
    item.source?.kind === "machine" || item.source?.kind === "service" || item.source?.kind === "tooling" ||
    (item.source?.kind === "software" && (item.source.step === "software-afms" ||
      ["21001197", "21001198", "21001199"].includes(item.itemNumber)));
}

export function classifyQuoteLibrary(item: QuoteItem, catalog?: ReadonlySet<string>): QuoteItem {
  const { discountOverride, ...line } = item as QuoteItem & { discountOverride?: unknown };
  if (discountOverride === "mfi-recommended-library") return { ...line, horizonLibrary: true };
  if (item.horizonLibrary !== undefined) return item;
  if (isHorizonLibrary(item)) return { ...item, horizonLibrary: true };
  return catalog ? { ...item, horizonLibrary: catalog.has(item.itemNumber) } : item;
}

export function firstLibraryDiscount(items: QuoteItem[], systemNumber: number | null, quoteType?: string | null): QuoteDiscount {
  const eligible = systemNumber !== null || quoteType === "software";
  const alreadyAdded = items.some((item) => isHorizonLibrary(item) && quoteItemSystemNumber(item) === systemNumber);
  return { type: "percent", value: eligible && !alreadyAdded ? 100 : 0 };
}
