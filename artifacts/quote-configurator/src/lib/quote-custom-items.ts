import type { QuoteItem } from "./quote-items";
import { isQuoteDiscount, quoteDiscountError, type QuoteDiscount } from "./quote-discounts";
import { currencyFor, type RegionKey } from "./format";
import { parseServicePrice, type ServiceCurrency } from "./quote-services";

export type CustomItemKind = "tbc" | "eto";

export const MAX_CUSTOM_ITEMS_PER_KIND = 6;

export function formatCustomItemNumber(kind: CustomItemKind, slot: number): string {
  return kind === "tbc" ? `TBC-${String(slot).padStart(2, "0")}` : `ETO-${slot}`;
}

export function customItemNumbersForKind(kind: CustomItemKind): string[] {
  return Array.from({ length: MAX_CUSTOM_ITEMS_PER_KIND }, (_, index) => formatCustomItemNumber(kind, index + 1));
}

export function countCustomItems(items: Pick<QuoteItem, "itemNumber">[], kind: CustomItemKind): number {
  const valid = new Set(customItemNumbersForKind(kind).map((code) => code.toUpperCase()));
  const used = new Set<string>();
  for (const item of items) {
    const code = item.itemNumber.trim().toUpperCase();
    if (valid.has(code)) used.add(code);
  }
  return used.size;
}

export function nextCustomItemNumber(items: Pick<QuoteItem, "itemNumber">[], kind: CustomItemKind): string | null {
  const existing = new Set(items.map((item) => item.itemNumber.trim().toUpperCase()));
  for (const candidate of customItemNumbersForKind(kind)) {
    if (!existing.has(candidate.toUpperCase())) return candidate;
  }
  return null;
}

export function isCustomItem(item: Pick<QuoteItem, "itemNumber" | "source">): boolean {
  return item.source?.kind === "tbc" ||
    item.source?.kind === "eto" ||
    /^TBC-0[1-6]$/i.test(item.itemNumber) ||
    /^ETO-[1-6]$/i.test(item.itemNumber);
}

export function createCustomQuoteItem(input: {
  kind: CustomItemKind;
  itemNumber: string;
  displayItemNumber?: string;
  description: string;
  quantity: number;
  region: RegionKey;
  unitPrice: number | null;
  discount: QuoteDiscount;
  europeAsiaCurrency?: ServiceCurrency;
  etoRequestNumber?: string;
  optional?: boolean;
}): QuoteItem {
  const etoRequestNumber = input.kind === "eto" ? (input.etoRequestNumber ?? "").trim() : "";
  const displayItemNumber = input.kind === "eto" ? etoRequestNumber : (input.displayItemNumber ?? "").trim();
  const description = input.description.trim() || (input.kind === "eto" ? "Pending ETO completion" : "");
  if (input.kind === "eto" && !etoRequestNumber) throw new Error("Enter an ETO Request Number.");
  if (input.kind === "tbc" && !displayItemNumber) throw new Error("Enter a Display Item Number.");
  if (!description) throw new Error("Enter a custom description.");
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("Enter a positive whole-number quantity.");
  }
  const amount = input.unitPrice === null ? null : parseServicePrice(String(input.unitPrice));
  if (amount !== null && !Number.isSafeInteger(Math.round(amount * 100) * input.quantity)) {
    throw new Error("The line total is too large. Enter a smaller price or quantity.");
  }
  if (!isQuoteDiscount(input.discount)) {
    throw new Error("Enter a valid discount.");
  }
  const prices: QuoteItem["prices"] = {
    unitedStates: null,
    southAmerica: null,
    europeAsia: null,
    europeAsiaCurrency: input.region === "europeAsia" ? (input.europeAsiaCurrency ?? "USD") : null,
    china: null,
    [input.region]: amount,
  };
  if (amount !== null) {
    const discountError = quoteDiscountError(input.discount, amount, currencyFor(input.region, prices));
    if (discountError) throw new Error(discountError);
  }
  return {
    itemNumber: input.itemNumber,
    displayItemNumber,
    ...(etoRequestNumber ? { etoRequestNumber } : {}),
    description,
    configurationCode: null,
    configurationName: null,
    quantity: input.quantity,
    prices,
    discount: amount === null ? { type: "percent", value: 0 } : input.discount,
    source: { kind: input.kind },
    ...(input.optional !== undefined ? { optional: input.optional } : {}),
  };
}
