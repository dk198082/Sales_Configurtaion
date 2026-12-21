import type { QuoteItem } from "./quote-items";
import { currencyFor, money, type RegionKey } from "./format";

export type QuoteDiscount =
  | { type: "percent"; value: number }
  | { type: "amount"; value: number; currency: string };

export function isQuoteDiscount(value: unknown): value is QuoteDiscount {
  if (!value || typeof value !== "object") return false;
  const discount = value as Record<string, unknown>;
  const amount = discount.value;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 ||
    !Number.isSafeInteger(Math.round(amount * 100)) || Number(amount.toFixed(2)) !== amount) return false;
  return discount.type === "percent" ? amount <= 100 :
    discount.type === "amount" && typeof discount.currency === "string" && /^[A-Z]{3}$/.test(discount.currency);
}

export function parseQuoteDiscount(type: QuoteDiscount["type"], text: string, currency: string): QuoteDiscount {
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text.trim())) {
    throw new Error("Enter a non-negative discount with up to two decimal places.");
  }
  const value = Number(text.trim());
  const discount: QuoteDiscount = type === "percent" ? { type, value } : { type, value, currency };
  if (!isQuoteDiscount(discount)) throw new Error(type === "percent" ? "Percentage must be between 0 and 100." : "Enter a valid discount amount.");
  return discount;
}

export function quoteDiscountError(discount: QuoteDiscount | undefined, unitPrice: number | null, currency: string): string | null {
  if (discount === undefined) return null;
  if (!isQuoteDiscount(discount)) return "Enter a valid discount.";
  if (discount.value === 0) return null;
  if (discount.type === "amount" && discount.currency !== currency) {
    return `Discount is in ${discount.currency}. Enter the discount in ${currency}; currencies are not converted.`;
  }
  if (discount.type === "amount" && unitPrice !== null && Math.round(discount.value * 100) > Math.round(unitPrice * 100)) {
    return "Discount per quantity cannot exceed the unit price.";
  }
  return null;
}

export function quoteDiscountKey(discount?: QuoteDiscount): string {
  return !discount || discount.value === 0 ? "" : JSON.stringify([discount.type, discount.value, discount.type === "amount" ? discount.currency : null]);
}

export function quoteDiscountLabel(discount?: QuoteDiscount, showCurrencyCode = true): string {
  if (!discount) return "0%";
  return discount.type === "percent" ? `${discount.value}%` : `${money(discount.value, discount.currency)}${showCurrencyCode ? ` ${discount.currency}` : ""} / unit`;
}

export function effectiveUnitPrice(item: QuoteItem, region: RegionKey): number | null {
  if (typeof item.agencySalesPrice === "number" && Number.isFinite(item.agencySalesPrice) && item.agencySalesPrice > 0) {
    return item.agencySalesPrice;
  }
  return item.prices[region];
}

export function quoteLinePricing(item: QuoteItem, region: RegionKey) {
  const currency = currencyFor(region, item.prices);
  const gross = effectiveUnitPrice(item, region);
  const problem = quoteDiscountError(item.discount, gross, currency);
  if (gross === null || problem) return { currency, unitPrice: null, lineTotal: null, lineCents: null, problem };
  const grossCents = Math.round(gross * 100);
  const discount = item.discount;
  const discountCents = !discount ? 0 : discount.type === "percent"
    ? Math.round(grossCents * discount.value / 100)
    : Math.round(discount.value * 100);
  const netCents = grossCents - discountCents;
  const lineCents = netCents * item.quantity;
  return { currency, unitPrice: netCents / 100, lineTotal: lineCents / 100, lineCents, problem: null };
}
