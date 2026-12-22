import { currencyFor, type RegionKey } from "./format";
import { quoteItemKey, type QuoteItem } from "./quote-items";
import type { AgencySheetRate } from "./sales-groups-api";

export type OrderAgencySheetLine = {
  key: string;
  position: number;
  itemNumber: string;
  description: string;
  configurationCode: string | null;
  configurationName: string | null;
  optional: boolean;
  currency: string;
  qty: number;
  actualPrice: number | null;
  grossAmount: number | null;
  agencySalesPrice: number | null;
  hasExplicitAgencyPrice: boolean;
  agencyNet: number | null;
  itemCommGroup: string | null;
  discountPercent: number;
  discountAmount: number | null;
  diff: number | null;
  agencyCommission: number | null;
};

export type OrderAgencySheetCurrencyTotal = {
  currency: string;
  grossAmount: number;
  agencyNet: number;
  discountAmount: number;
  diff: number;
  totalAgencyCommission: number;
};

export type OrderAgencySheetModel = {
  lines: OrderAgencySheetLine[];
  totals: OrderAgencySheetCurrencyTotal[];
  unpricedLines: number;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Builds the Order Agency Sheet report model for all items on a proposal.
 *
 * Line formulas:
 *   grossAmount      = qty * actualPrice
 *   agencyNet        = agencySalesPrice * qty
 *   discountAmount   = (discountPercent / 100) * actualPrice * qty
 *   diff             = agencyNet - grossAmount
 *   agencyCommission = discountAmount + diff
 *                    = ((actualPrice * (discountPercent / 100)) + (agencySalesPrice - actualPrice)) * qty
 */
export function buildOrderAgencySheet(params: {
  items: QuoteItem[];
  region: RegionKey;
  ratesByItemNumber?: Record<string, AgencySheetRate>;
}): OrderAgencySheetModel {
  const { items, region, ratesByItemNumber = {} } = params;
  const lines: OrderAgencySheetLine[] = [];
  const totalsByCurrency = new Map<string, OrderAgencySheetCurrencyTotal>();
  let unpricedLines = 0;

  items.forEach((item, index) => {
    const currency = currencyFor(region, item.prices);
    const qty = item.quantity;
    const actualPrice = item.prices[region];
    const hasExplicitAgencyPrice =
      typeof item.agencySalesPrice === "number" &&
      Number.isFinite(item.agencySalesPrice) &&
      item.agencySalesPrice > 0;
    const agencySalesPrice = hasExplicitAgencyPrice ? item.agencySalesPrice! : actualPrice;

    const rate = ratesByItemNumber[item.itemNumber];
    const itemCommGroup = rate?.itemCommGroup ?? item.itemCommGroup ?? null;
    const discountPercent =
      rate !== undefined
        ? rate.discountPercent
        : typeof item.agencyCommissionDiscount === "number" && Number.isFinite(item.agencyCommissionDiscount)
          ? item.agencyCommissionDiscount
          : 0;

    const grossAmount = actualPrice !== null ? round2(qty * actualPrice) : null;
    const agencyNet = agencySalesPrice !== null ? round2(agencySalesPrice * qty) : null;
    const discountAmount =
      actualPrice !== null ? round2((discountPercent / 100) * actualPrice * qty) : null;
    const diff =
      grossAmount !== null && agencyNet !== null ? round2(agencyNet - grossAmount) : null;
    const agencyCommission =
      discountAmount !== null && diff !== null ? round2(discountAmount + diff) : null;

    if (grossAmount === null || agencyNet === null || discountAmount === null || diff === null || agencyCommission === null) {
      unpricedLines++;
    } else if (!item.optional) {
      const bucket = totalsByCurrency.get(currency) ?? {
        currency,
        grossAmount: 0,
        agencyNet: 0,
        discountAmount: 0,
        diff: 0,
        totalAgencyCommission: 0,
      };
      bucket.grossAmount = round2(bucket.grossAmount + grossAmount);
      bucket.agencyNet = round2(bucket.agencyNet + agencyNet);
      bucket.discountAmount = round2(bucket.discountAmount + discountAmount);
      bucket.diff = round2(bucket.diff + diff);
      bucket.totalAgencyCommission = round2(bucket.totalAgencyCommission + agencyCommission);
      totalsByCurrency.set(currency, bucket);
    }

    lines.push({
      key: quoteItemKey(item),
      position: index + 1,
      itemNumber: item.itemNumber,
      description: item.description,
      configurationCode: item.configurationCode,
      configurationName: item.configurationName,
      optional: item.optional === true,
      currency,
      qty,
      actualPrice,
      grossAmount,
      agencySalesPrice,
      hasExplicitAgencyPrice,
      agencyNet,
      itemCommGroup,
      discountPercent,
      discountAmount,
      diff,
      agencyCommission,
    });
  });

  return {
    lines,
    totals: [...totalsByCurrency.values()],
    unpricedLines,
  };
}
