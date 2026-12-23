import type { SoftwarePackage } from "@workspace/api-client-react";
import { type QuoteItem, type QuoteSystemContext } from "./quote-items";
import { softwareQuoteSource } from "./quote-line-source";
import { isHorizonLibrary } from "./quote-libraries";
import { isSystemNumber, quoteItemSystemNumber } from "./quote-systems";

export type SoftwarePackageLineAgentPricing = {
  itemCommGroup?: string | null;
  agencySalesPrice: number;
  agencyFee: number;
  agencyCommissionDiscount: number;
};

export function softwarePackageLineKey(item: Pick<QuoteItem, "itemNumber" | "configurationCode">): string {
  return `${item.itemNumber}::${item.configurationCode ?? ""}`;
}

/**
 * Return only non-library missing lines from a software package that require
 * Agent pricing (Agency Sales Price & Agency Fee). Horizon Library lines are excluded.
 */
export function agentPricedPackageLines(missingItems: QuoteItem[]): QuoteItem[] {
  return missingItems.filter((item) => !isHorizonLibrary(item));
}

/**
 * Apply Agent pricing fields to non-library package lines; library lines are never modified.
 */
export function applyAgentPricingToPackageItems(
  items: QuoteItem[],
  pricingByLineKey?: Record<string, SoftwarePackageLineAgentPricing>,
): QuoteItem[] {
  if (!pricingByLineKey) return items;
  return items.map((item) => {
    if (isHorizonLibrary(item)) return item;
    const agentPricing = pricingByLineKey[softwarePackageLineKey(item)];
    if (!agentPricing) return item;
    return {
      ...item,
      ...(agentPricing.itemCommGroup ? { itemCommGroup: agentPricing.itemCommGroup } : {}),
      agencySalesPrice: agentPricing.agencySalesPrice,
      agencyFee: agentPricing.agencyFee,
      agencyCommissionDiscount: agentPricing.agencyCommissionDiscount,
    };
  });
}

/** Build the visible heading from current lines, not potentially outdated variant names. */
export function softwarePackageHeading(pkg: Pick<SoftwarePackage, "name" | "lines">): string {
  const name = pkg.name.replace(/\s+—\s+(?:PP|L|AFM)\d+(?:\s*\/\s*(?:PP|L|AFM)\d+)*\s*$/i, "");
  const contents = pkg.lines.map((line) => (line.configurationCode ?? line.itemNumber).replace(/^21001197H?-/, ""));
  return contents.length ? `${name} — ${contents.join(" / ")}` : name;
}

export function buildSoftwarePackageItems(pkg: SoftwarePackage, system: QuoteSystemContext | undefined, systemNumber: number | null,
  _existing?: QuoteItem[]): QuoteItem[] {
  if (system?.quoteType === "new-system"
    ? pkg.sc1 !== system.classification1 || !isSystemNumber(systemNumber)
    : systemNumber !== null || (!!system && system.quoteType !== "tooling-accessories")) {
    throw new Error("This software package does not match the active New System's System Type.");
  }
  if (!pkg.lines.length) throw new Error("This software package has no lines. Edit it in Software Packages first.");
  const prepared: QuoteItem[] = [];
  for (const line of pkg.lines) {
    if (!line.available || !line.prices) throw new Error(`${line.itemNumber}: ${line.validationError || "No longer available in the Product Database."} Edit the software package first.`);
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error(`${line.itemNumber}: Invalid package quantity.`);
    if (!Number.isFinite(line.discountPercent) || line.discountPercent < 0 || line.discountPercent > 100) {
      throw new Error(`${line.itemNumber}: Invalid package discount. Reload or edit the software package.`);
    }
    prepared.push({
      systemNumber, itemNumber: line.itemNumber, description: line.description,
      configurationCode: line.configurationCode, configurationName: line.configurationName,
      quantity: line.quantity, prices: line.prices, horizonLibrary: line.horizonLibrary, optional: false, packageDiscount: true,
      source: softwareQuoteSource("software-license", system),
      discount: { type: "percent", value: line.discountPercent },
    });
  }
  return prepared;
}

const samePackagePart = (a: QuoteItem, b: QuoteItem) => a.itemNumber === b.itemNumber &&
  a.configurationCode === b.configurationCode && quoteItemSystemNumber(a) === quoteItemSystemNumber(b);

/** Add only missing quantities; edited discounts never cause duplicate additions. */
export function missingRecommendedSoftware(items: QuoteItem[], recommended: QuoteItem[]) {
  return recommended.flatMap((item) => {
    const existing = items.filter((line) => samePackagePart(line, item)).reduce((sum, line) => sum + line.quantity, 0);
    return existing >= item.quantity ? [] : [{ ...item, quantity: item.quantity - existing }];
  });
}
