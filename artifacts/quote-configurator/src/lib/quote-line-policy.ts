import { effectiveUnitPrice, isQuoteDiscount, quoteDiscountError, type QuoteDiscount } from "./quote-discounts";
import { currencyFor, type RegionKey } from "./format";
import type { QuoteReviewLayout } from "./quote-review-layout";
import type { QuoteItem } from "./quote-items";
import type { QuoteSystemState } from "./quote-systems";
import { isHorizonLibrary } from "./quote-libraries";
import { isCustomItem } from "./quote-custom-items";

export type LineMode = "all" | "line" | "none";
export type QuoteLinePolicy = {
  optional: LineMode;
  discount: { mode: "all"; discount: QuoteDiscount } | { mode: "line" | "none" };
};
export const DEFAULT_QUOTE_LINE_POLICY: QuoteLinePolicy = { optional: "none", discount: { mode: "none" } };
export type PolicyFields = { discount?: boolean; optional?: boolean };

export function isQuoteLinePolicy(value: unknown): value is QuoteLinePolicy {
  if (!value || typeof value !== "object") return false;
  const policy = value as QuoteLinePolicy;
  return ["all", "line", "none"].includes(policy.optional) && !!policy.discount &&
    (policy.discount.mode === "line" || policy.discount.mode === "none" ||
      (policy.discount.mode === "all" && isQuoteDiscount(policy.discount.discount)));
}

export function readQuoteLinePolicy(raw: string | null): QuoteLinePolicy | null {
  if (raw === null) return null;
  const value = JSON.parse(raw);
  if (Array.isArray(value)) return null; // Legacy drafts used a plain line array.
  if (value?.linePolicy === null) return null;
  if (!isQuoteLinePolicy(value?.linePolicy)) throw new Error("Invalid saved line options.");
  return value.linePolicy;
}

/** Items and their policy are saved in one write so neither can get ahead of the other. */
export function serializeQuoteDraft(items: QuoteItem[], linePolicy: QuoteLinePolicy | null, reviewLayout?: QuoteReviewLayout | null, systems?: QuoteSystemState): string {
  return JSON.stringify({ items, linePolicy, ...(reviewLayout ? { reviewLayout } : {}), ...(systems ? { systems } : {}) });
}

const SOFTWARE_LICENSE_ITEMS = new Set(["21001197", "21001198", "21001199"]);

export function applyQuoteLinePolicy(item: QuoteItem, policy: QuoteLinePolicy | null, region: RegionKey, fields: PolicyFields = { discount: true, optional: true }): QuoteItem {
  if (!policy) return item;
  const exemptFromGlobalDiscount =
    !fields.discount ||
    isHorizonLibrary(item) ||
    (item.packageDiscount === true && !SOFTWARE_LICENSE_ITEMS.has(item.itemNumber)) ||
    item.distributorDiscount === true ||
    isCustomItem(item);
  const discount = exemptFromGlobalDiscount ? item.discount : policy.discount.mode === "all" ? policy.discount.discount :
    policy.discount.mode === "none" ? { type: "percent" as const, value: 0 } : item.discount;
  if (!exemptFromGlobalDiscount && policy.discount.mode !== "line") {
    const error = quoteDiscountError(discount, effectiveUnitPrice(item, region), currencyFor(region, item.prices));
    if (error) throw new Error(`${item.itemNumber}: ${error}`);
  }
  return {
    ...item,
    ...(fields.optional && policy.optional !== "line" ? { optional: policy.optional === "all" } : {}),
    ...(!exemptFromGlobalDiscount && policy.discount.mode !== "line" ? { discount } : {}),
  };
}

export function lineEntrySettings(policy: QuoteLinePolicy | null | undefined) {
  return {
    askOptional: !policy || policy.optional === "line",
    askDiscount: !policy || policy.discount.mode === "line",
    optional: policy?.optional === "all",
    discount: policy?.discount.mode === "all" ? policy.discount.discount : { type: "percent" as const, value: 0 },
  };
}
