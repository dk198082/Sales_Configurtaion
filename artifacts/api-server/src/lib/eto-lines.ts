/**
 * ETO lines on a proposal take their Price, Lead Time and Description from the ETO app once ART has finished
 * the Final ART Review (the request has moved on to Proposed / "quoted", or later to Won).
 *
 *   ART final output       → proposal ETO line
 *   marketPrice (+currency) → unit price of the proposal's price list (only when the currency is the proposal's)
 *   marketLeadtime (weeks)  → leadTime, e.g. "12 weeks"
 *   quoteDescription        → description (replaces "Pending ETO completion")
 *
 * The line keeps its Item Number (ETO-1 … ETO-6), which is what the F&O order uses; the ETO request number
 * (e.g. ETO-0010) stays on the line as its document number.
 */
import { currencyOf, linePricing, type FoProposalItem } from "./fo-order";

/** Stages after the Final ART Review: the ART final output is complete. */
export const ETO_FINAL_STAGES = new Set(["quoted", "won"]);

export type Region = "unitedStates" | "southAmerica" | "europeAsia" | "china";

export const REGION_BY_PRICE_LIST: Record<string, Region> = {
  us: "unitedStates", sa: "southAmerica", "eu-asia": "europeAsia", cn: "china",
};

export type EtoFinalData = {
  etoNumber: string;
  stage: string;
  marketPrice?: string | number | null;
  marketPriceCurrency?: string | null;
  marketLeadtime?: string | number | null;
  quoteDescription?: string | null;
};

export type EtoLineChange = {
  etoNumber: string;
  itemNumber: string;
  price?: { from: number | null; to: number; currency: string };
  description?: { from: string; to: string };
  leadTime?: { from: string | null; to: string };
};

export type EtoLineSkip = { etoNumber: string; reason: string };

type Item = FoProposalItem & { leadTime?: string | null; optional?: boolean; [key: string]: unknown };

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** "12,500.00", "$12500", "GBP 9 999" → 12500; anything else → null. */
export function parseMoney(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  const cleaned = str(value).replace(/[^0-9.,-]/g, "");
  if (!cleaned) return null;
  // "1.234,56" (comma decimal) → 1234.56; "1,234.56" → 1234.56; "1,234" → 1234.
  const normalized = /,\d{1,2}$/.test(cleaned) && cleaned.includes(".")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** "12" → "12 weeks"; "12 weeks" / "10-12 wks" stay as entered. */
export function formatLeadTime(value: unknown): string {
  const v = str(value);
  if (!v) return "";
  return /^\d+(?:\.\d+)?$/.test(v) ? `${v} ${v === "1" ? "week" : "weeks"}` : v;
}

const isEtoLine = (i: Item) => i.source?.kind === "eto" || /^ETO-[1-6]$/i.test(i.itemNumber);

/**
 * Applies the ART final outputs to the proposal's ETO lines. Pure: returns the new items (same order) and what
 * changed; items is not modified. A value is only written when it differs, so running it again changes nothing.
 */
export function applyEtoFinalToItems(
  items: unknown[],
  priceListId: string,
  finals: Map<string, EtoFinalData>,
): { items: unknown[]; changes: EtoLineChange[]; skipped: EtoLineSkip[] } {
  const region = REGION_BY_PRICE_LIST[priceListId] ?? null;
  const changes: EtoLineChange[] = [];
  const skipped: EtoLineSkip[] = [];
  const list = items as Item[];

  // The proposal's currency: that of its other priced lines (an F&O order has one currency).
  const others = region
    ? list.filter((i) => !isEtoLine(i) && typeof i.prices?.[region] === "number").map((i) => currencyOf(i, region))
    : [];
  const proposalCurrency = others[0] ?? (region === "china" ? "CNY" : region === "europeAsia" ? null : "USD");

  const next = list.map((item) => {
    if (!item || !isEtoLine(item)) return item;
    const etoNumber = str(item.etoRequestNumber || item.displayItemNumber).toUpperCase();
    if (!/^ETO-\d+$/.test(etoNumber)) return item;
    const final = finals.get(etoNumber);
    if (!final) return item;
    if (!ETO_FINAL_STAGES.has(final.stage)) {
      skipped.push({ etoNumber, reason: `Final ART Review not finished yet (stage ${final.stage}).` });
      return item;
    }
    const change: EtoLineChange = { etoNumber, itemNumber: item.itemNumber };
    let updated: Item = item;

    const description = str(final.quoteDescription);
    if (description && description !== item.description) {
      change.description = { from: item.description, to: description };
      updated = { ...updated, description };
    }

    const leadTime = formatLeadTime(final.marketLeadtime);
    if (leadTime && leadTime !== str(item.leadTime)) {
      change.leadTime = { from: str(item.leadTime) || null, to: leadTime };
      updated = { ...updated, leadTime };
    }

    const price = parseMoney(final.marketPrice);
    const etoCurrency = str(final.marketPriceCurrency || "USD").toUpperCase();
    if (price !== null && region) {
      // Europe / Asia lines can be in USD, GBP or EUR: take the ETO currency when the other lines agree.
      const lineCurrency = region === "europeAsia" ? (proposalCurrency ?? etoCurrency) : proposalCurrency;
      if (lineCurrency !== etoCurrency) {
        skipped.push({ etoNumber, reason: `ART price is in ${etoCurrency}, the proposal is in ${lineCurrency}; enter the price yourself.` });
      } else {
        const current = typeof item.prices?.[region] === "number" ? (item.prices[region] as number) : null;
        const currencyChanges = region === "europeAsia" && item.prices.europeAsiaCurrency !== etoCurrency;
        if (current !== price || currencyChanges) {
          change.price = { from: current, to: price, currency: etoCurrency };
          updated = {
            ...updated,
            prices: { ...updated.prices, [region]: price, ...(region === "europeAsia" ? { europeAsiaCurrency: etoCurrency } : {}) },
          };
        }
      }
    } else if (price === null && str(final.marketPrice)) {
      skipped.push({ etoNumber, reason: `ART price "${str(final.marketPrice)}" is not a number.` });
    }

    if (change.price || change.description || change.leadTime) changes.push(change);
    return updated;
  });

  return { items: next, changes, skipped };
}

/** Totals per currency of the non-Optional lines, as the proposal saves them ({ currency, net, list }). */
export function proposalTotals(items: unknown[], priceListId: string): { currency: string; net: number; list: number }[] {
  const region = REGION_BY_PRICE_LIST[priceListId];
  if (!region) return [];
  const totals = new Map<string, { netCents: number; listCents: number }>();
  for (const item of items as Item[]) {
    if (!item || item.optional === true) continue;
    const p = linePricing(item, region);
    if (!p) continue;
    const currency = currencyOf(item, region);
    const t = totals.get(currency) ?? { netCents: 0, listCents: 0 };
    t.listCents += Math.round(p.unitPrice * 100) * item.quantity;
    t.netCents += Math.round(p.lineNet * 100);
    totals.set(currency, t);
  }
  return [...totals].map(([currency, t]) => ({ currency, net: t.netCents / 100, list: t.listCents / 100 }));
}
