import type { PriceSet } from "@workspace/api-client-react";
import { REGIONS, type RegionKey } from "@/lib/format";
import { isSoftwareCatalogStep, type SoftwareCatalogStepId } from "./quote-software";
import { isServiceItemNumber, parseServicePrice, type ServiceCurrency } from "./quote-services";
import { currencyFor } from "./format";
import { effectiveUnitPrice, isQuoteDiscount, quoteDiscountError, quoteDiscountKey, type QuoteDiscount } from "./quote-discounts";
import { isSystemNumber, quoteItemSystemNumber } from "./quote-systems";
import { isImpactFamily, isNotcherFamily, PLAS_IMPAC, type ImpactFamily } from "./plas-impac";
import { isChamberCategory, type ChamberCategory, isExtensometerPage, type ExtensometerPage, isHdtToolingPage, type HdtToolingPage, isVectorStage, type VectorStage } from "./quote-tooling";
import { isMetalImpactStage, type MetalImpactStage } from "./quote-metal-impact";
import { isPlasticToolingOption, type PlasticToolingOption } from "./quote-plastic-tooling";
import { isHardnessSubclass, isHardnessToolingOption, type HardnessSubclass, type HardnessToolingOption } from "./quote-hardness";
import { isMfiCategory, isMfiSc2, type MfiCategory, type MfiSc2 } from "./quote-mfi-tooling";
import { isModelToolingSc2 } from "./quote-model-tooling";
import { isCustomItem } from "./quote-custom-items";

export type PriceListId = "us" | "sa" | "eu-asia" | "cn";
export const PRICE_LIST_REGION: Record<PriceListId, RegionKey> = {
  us: "unitedStates", sa: "southAmerica", "eu-asia": "europeAsia", cn: "china",
};

export type MachineQuoteType = "new-system" | "tooling-accessories" | "eto";
export type QuoteSystemContext = { quoteType: MachineQuoteType; classification1: string | null; classification3: string | null };
export type QuoteItemSource =
  | { kind: "catalog"; system?: never }
  | { kind: "tbc"; system?: never }
  | { kind: "eto"; system?: never }
  | { kind: "tooling"; group: "chambers-furnaces"; category: ChamberCategory;
      system: { quoteType: "tooling-accessories"; classification1: null; classification3: null } }
  | { kind: "tooling"; group: "extensometers"; page: ExtensometerPage; sc3?: string; stage?: VectorStage;
      system: { quoteType: "tooling-accessories"; classification1: null; classification3: null } }
  | { kind: "tooling"; group: "misc";
      system: { quoteType: "tooling-accessories"; classification1: null; classification3: null } }
  | { kind: "tooling"; group: "tooling-only-sc2"; sc2: string;
      system: { quoteType: "tooling-accessories"; classification1: null; classification3: null } }
  | { kind: "tooling"; group: "l-series"; sc2: string;
      system: { quoteType: "new-system"; classification1: "L-Series"; classification3: string } }
  | { kind: "tooling"; group: "sl-series"; sc2: string;
      system: { quoteType: "new-system"; classification1: "SL-Series"; classification3: string } }
  | { kind: "tooling"; group: "st-series"; sc2: string;
      system: { quoteType: "new-system"; classification1: "ST-Series"; classification3: string } }
  | { kind: "tooling"; group: "hdt"; page: HdtToolingPage;
      system: { quoteType: "new-system"; classification1: "HDT"; classification3: string } }
  | { kind: "tooling"; group: "horizontal";
      system: { quoteType: "new-system"; classification1: "Horizontal"; classification3: string } }
  | { kind: "tooling"; group: "torsion";
      system: { quoteType: "new-system"; classification1: "Torsion"; classification3: string } }
  | { kind: "tooling"; group: "metals-impact"; stage: MetalImpactStage;
      system: { quoteType: "new-system"; classification1: "Met-Impact"; classification3: string } }
  | { kind: "tooling"; group: "mfi"; category: MfiCategory; sc2: MfiSc2;
      system: { quoteType: "new-system"; classification1: "MFI"; classification3: string } }
  | { kind: "tooling"; group: "plastics-impact"; page: PlasticToolingOption;
      system: { quoteType: "new-system"; classification1: "Plas-Impac"; classification3: ImpactFamily } }
  | { kind: "tooling"; group: "hardness-force-range";
      system: { quoteType: "new-system"; classification1: "Hardness"; classification3: HardnessSubclass } }
  | { kind: "tooling"; group: "hardness-tooling"; page: HardnessToolingOption;
      system: { quoteType: "new-system"; classification1: "Hardness"; classification3: HardnessSubclass } }
  | { kind: "software"; step?: SoftwareCatalogStepId; system?: QuoteSystemContext }
  | { kind: "service"; system?: QuoteSystemContext }
  | ({ kind: "machine"; classification1: string; impactFamily?: ImpactFamily } & QuoteSystemContext);

function isSystemContext(value: unknown): value is QuoteSystemContext {
  if (!value || typeof value !== "object") return false;
  const context = value as Record<string, unknown>;
  return ["new-system", "tooling-accessories", "eto"].includes(context.quoteType as string) &&
    ((typeof context.classification1 === "string" && context.classification1.length > 0) ||
      (context.quoteType === "tooling-accessories" && context.classification1 === null)) &&
    (context.classification3 === null || typeof context.classification3 === "string");
}

export function isQuoteItemSource(value: unknown): value is QuoteItemSource {
  if (!value || typeof value !== "object") return false;
  const source = value as Record<string, unknown>;
  const impactFamily = source.impactFamily;
  return (source.kind === "catalog" && source.system === undefined) ||
    (source.kind === "tbc" && source.system === undefined) ||
    (source.kind === "eto" && source.system === undefined) ||
    (source.kind === "tooling" && source.group === "metals-impact" && isMetalImpactStage(source.stage) &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Met-Impact" &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "tooling" && source.group === "mfi" && isMfiCategory(source.category) && isMfiSc2(source.category, source.sc2) &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "MFI" &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "tooling" && source.group === "plastics-impact" && isPlasticToolingOption(source.page) &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Plas-Impac" &&
      isImpactFamily(source.system.classification3)) ||
    (source.kind === "tooling" && source.group === "hardness-force-range" &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Hardness" &&
      isHardnessSubclass(source.system.classification3)) ||
    (source.kind === "tooling" && source.group === "hardness-tooling" && isHardnessToolingOption(source.page) &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Hardness" &&
      isHardnessSubclass(source.system.classification3)) ||
    (source.kind === "tooling" && source.group === "torsion" &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Torsion" &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "tooling" && source.group === "horizontal" &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "Horizontal" &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "tooling" && source.group === "hdt" && isHdtToolingPage(source.page) &&
      isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "HDT" &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "tooling" && ((source.group === "chambers-furnaces" && isChamberCategory(source.category)) ||
      (source.group === "extensometers" && isExtensometerPage(source.page) &&
        (source.sc3 === undefined || (typeof source.sc3 === "string" && source.sc3.length > 0)) &&
        (source.stage === undefined || isVectorStage(source.stage))) || source.group === "misc" ||
      (source.group === "tooling-only-sc2" && isModelToolingSc2("tooling-only-sc2", source.sc2))) &&
      isSystemContext(source.system) && source.system.quoteType === "tooling-accessories" &&
      source.system.classification1 === null && source.system.classification3 === null) ||
    (source.kind === "tooling" &&
      ((source.group === "l-series" && isModelToolingSc2("l-series", source.sc2) && isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "L-Series") ||
       (source.group === "sl-series" && isModelToolingSc2("sl-series", source.sc2) && isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "SL-Series") ||
       (source.group === "st-series" && isModelToolingSc2("st-series", source.sc2) && isSystemContext(source.system) && source.system.quoteType === "new-system" && source.system.classification1 === "ST-Series")) &&
      typeof source.system.classification3 === "string" && source.system.classification3.length > 0) ||
    (source.kind === "software" && (source.step === undefined || isSoftwareCatalogStep(source.step)) &&
    (source.system === undefined || isSystemContext(source.system))) ||
    (source.kind === "service" && (source.system === undefined || isSystemContext(source.system))) ||
    (source.kind === "machine" && isSystemContext(source) && typeof source.classification1 === "string" && source.classification1.length > 0 &&
      (impactFamily === undefined || (source.quoteType === "new-system" && source.classification1 === PLAS_IMPAC &&
        isNotcherFamily(source.classification3) && isImpactFamily(impactFamily))));
}

export type QuoteItem = {
  lineId?: string;
  systemNumber?: number | null;
  optional?: boolean;
  itemNumber: string;
  /** Optional item number displayed on the printed proposal document instead of itemNumber (e.g. TBC/ETO lines). */
  displayItemNumber?: string;
  /** Optional ETO Request Number associated with an ETO line. */
  etoRequestNumber?: string;
  /** Lead time of an ETO line, from the ETO app's ART final output (e.g. "12 weeks"). */
  leadTime?: string;
  description: string;
  configurationCode: string | null;
  configurationName: string | null;
  quantity: number;
  prices: PriceSet;
  source?: QuoteItemSource;
  discount?: QuoteDiscount;
  horizonLibrary?: boolean;
  /** Package discounts are explicit defaults, independently editable from Step 04. */
  packageDiscount?: boolean;
  /** Item commission group from catalog (for Agent/Distributor commission lookup). */
  itemCommGroup?: string | null;
  /** Manual Agency Sales Price (Unit Sales Price) when cf_sellingentity_name === "Agent". */
  agencySalesPrice?: number | null;
  /** Calculated Agency Fee total when cf_sellingentity_name === "Agent". */
  agencyFee?: number | null;
  /** Commission discount % from d365fo.vw_quote_salesgroup_commission_details used for Agency Fee. */
  agencyCommissionDiscount?: number | null;
  /** True when line discount was populated from Distributor commission lookup. */
  distributorDiscount?: boolean;
};

export const quoteItemKey = (item: QuoteItem) => item.lineId ?? JSON.stringify([item.itemNumber, item.configurationCode]);
export type SetQuoteOptional = (item: QuoteItem, optional: boolean) => boolean;

/** Change only the selected line; never merge matching lines or reapply quote-wide defaults. */
export function setQuoteItemOptional(items: QuoteItem[], item: QuoteItem, optional: boolean): QuoteItem[] {
  if (typeof optional !== "boolean") throw new Error("Choose Yes or No for Optional.");
  const index = items.findIndex((line) => quoteItemKey(line) === quoteItemKey(item));
  if (index < 0) throw new Error("This quote line could not be found.");
  if ((items[index].optional === true) === optional) return items;
  return items.map((line, i) => i === index ? { ...line, optional } : line);
}

export const quoteItemMatchKey = (item: QuoteItem) => JSON.stringify([item.itemNumber, item.configurationCode, quoteDiscountKey(item.discount), quoteItemSystemNumber(item), item.optional === true, item.agencySalesPrice ?? null]) + (item.packageDiscount ? ":package" : "") + (item.distributorDiscount ? ":distributor" : "");

export function parseQuoteItems(raw: string | null): QuoteItem[] {
  if (raw === null) return [];
  const parsed = JSON.parse(raw);
  const items: unknown = Array.isArray(parsed) ? parsed : parsed?.items;
  if (!Array.isArray(items) || !items.every((item) =>
    item && typeof item.itemNumber === "string" && typeof item.description === "string" &&
    (item.displayItemNumber === undefined || (typeof item.displayItemNumber === "string" && item.displayItemNumber.trim().length > 0)) &&
    (item.etoRequestNumber === undefined || typeof item.etoRequestNumber === "string") &&
    (item.lineId === undefined || (typeof item.lineId === "string" && item.lineId.length > 0)) &&
    (item.systemNumber === undefined || item.systemNumber === null || isSystemNumber(item.systemNumber)) &&
    (item.optional === undefined || typeof item.optional === "boolean") &&
    (item.horizonLibrary === undefined || typeof item.horizonLibrary === "boolean") &&
    (item.packageDiscount === undefined || typeof item.packageDiscount === "boolean") &&
    (item.distributorDiscount === undefined || typeof item.distributorDiscount === "boolean") &&
    (item.itemCommGroup === undefined || item.itemCommGroup === null || typeof item.itemCommGroup === "string") &&
    (item.agencySalesPrice === undefined || item.agencySalesPrice === null || (typeof item.agencySalesPrice === "number" && Number.isFinite(item.agencySalesPrice))) &&
    (item.agencyFee === undefined || item.agencyFee === null || (typeof item.agencyFee === "number" && Number.isFinite(item.agencyFee))) &&
    (item.agencyCommissionDiscount === undefined || item.agencyCommissionDiscount === null || (typeof item.agencyCommissionDiscount === "number" && Number.isFinite(item.agencyCommissionDiscount))) &&
    (item.configurationCode === null || typeof item.configurationCode === "string") &&
    (item.configurationName === null || typeof item.configurationName === "string") &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0 &&
    item.prices && ["unitedStates", "southAmerica", "europeAsia", "china"].every((key) =>
      item.prices[key] === null || (typeof item.prices[key] === "number" && Number.isFinite(item.prices[key]))) &&
    (item.prices.europeAsiaCurrency === null || typeof item.prices.europeAsiaCurrency === "string") &&
    (item.source === undefined || isQuoteItemSource(item.source)) &&
    (item.discount === undefined || isQuoteDiscount(item.discount)) &&
    (item.discountOverride === undefined || (item.discountOverride === "mfi-recommended-library" &&
      item.itemNumber === "21001197H-L2" && item.configurationCode === null &&
      item.discount?.type === "percent" && item.discount.value === 100))
  )) throw new Error("Invalid saved quote items");
  if (new Set(items.map(quoteItemKey)).size !== items.length) throw new Error("Duplicate saved quote line identities");
  return items.map((item) => {
    if (item.discountOverride !== "mfi-recommended-library") return item;
    const { discountOverride: _legacyOverride, ...line } = item;
    return { ...line, horizonLibrary: true };
  });
}

export function addQuoteItem(items: QuoteItem[], item: QuoteItem): QuoteItem[] {
  if (item.optional !== undefined && typeof item.optional !== "boolean") throw new Error("Select Yes or No for Optional.");
  if (item.discount !== undefined && !isQuoteDiscount(item.discount)) throw new Error("Enter a valid discount.");
  const samePart = (entry: QuoteItem) => entry.itemNumber === item.itemNumber && entry.configurationCode === item.configurationCode;
  if (item.systemNumber !== undefined && item.systemNumber !== null && !isSystemNumber(item.systemNumber)) throw new Error("Invalid system number.");
  const existing = items.find((entry) => quoteItemMatchKey(entry) === quoteItemMatchKey(item));
  const quantity = (existing?.quantity ?? 0) + item.quantity;
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Invalid quantity");
  if (existing) {
    const { lineId: _incomingId, ...fields } = item;
    const mergedAgencyFee =
      typeof existing.agencyFee === "number" || typeof item.agencyFee === "number"
        ? Math.round(((existing.agencyFee ?? 0) + (item.agencyFee ?? 0)) * 100) / 100
        : undefined;
    return items.map((entry) => entry === existing ? {
      ...fields, ...(existing.lineId ? { lineId: existing.lineId } : {}), source: existing.source ?? item.source, quantity,
      ...(mergedAgencyFee !== undefined ? { agencyFee: mergedAgencyFee } : {}),
    } : entry);
  }
  return [...items, items.some(samePart) ? { ...item, lineId: crypto.randomUUID() } : item];
}

export function moveQuoteItem(items: QuoteItem[], item: QuoteItem, direction: -1 | 1): QuoteItem[] {
  const index = items.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(item));
  if (index < 0) return items;
  const group = items.map((entry, position) => ({ entry, position }))
    .filter(({ entry }) => quoteItemSystemNumber(entry) === quoteItemSystemNumber(items[index]));
  const target = group[group.findIndex(({ position }) => position === index) + direction]?.position;
  if (target === undefined) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function setQuoteItemQuantity(items: QuoteItem[], item: QuoteItem, quantity: number): QuoteItem[] {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("Enter a positive whole-number quantity.");
  const key = quoteItemKey(item);
  if (!items.some((entry) => quoteItemKey(entry) === key)) throw new Error("This quote line could not be found.");
  return items.map((entry) => {
    if (quoteItemKey(entry) !== key) return entry;
    const nextAgencyFee =
      typeof entry.agencyFee === "number" && Number.isFinite(entry.agencyFee) && entry.quantity > 0
        ? Math.round((entry.agencyFee / entry.quantity) * quantity * 100) / 100
        : entry.agencyFee;
    return { ...entry, quantity, ...(nextAgencyFee !== undefined ? { agencyFee: nextAgencyFee } : {}) };
  });
}

export function setQuoteItemServicePrice(items: QuoteItem[], item: QuoteItem, region: RegionKey, price: number, europeAsiaCurrency?: ServiceCurrency): QuoteItem[] {
  const key = quoteItemKey(item);
  const existing = items.find((entry) => quoteItemKey(entry) === key);
  if (!existing) throw new Error("This quote line could not be found.");
  const isManualPrice = (existing.source?.kind === "service" && isServiceItemNumber(existing.itemNumber)) || isCustomItem(existing);
  if (!isManualPrice) {
    throw new Error("Only service, calibration, TBC, and ETO prices can be entered manually.");
  }
  if (!REGIONS.some((entry) => entry.key === region)) throw new Error("Select a valid Price List.");
  if (europeAsiaCurrency !== undefined && !["USD", "GBP"].includes(europeAsiaCurrency)) throw new Error("Select USD or GBP.");
  const amount = parseServicePrice(String(price));
  if (!Number.isSafeInteger(Math.round(amount * 100) * existing.quantity)) throw new Error("The line total is too large. Enter a smaller price or quantity.");
  return items.map((entry) => quoteItemKey(entry) === key ? {
    ...entry,
    prices: { ...entry.prices, [region]: amount,
      ...(region === "europeAsia" ? { europeAsiaCurrency: europeAsiaCurrency ?? entry.prices.europeAsiaCurrency ?? "USD" } : {}) },
  } : entry);
}

export function setQuoteItemDiscount(items: QuoteItem[], item: QuoteItem, region: RegionKey, discount: QuoteDiscount): QuoteItem[] {
  const key = quoteItemKey(item);
  const existing = items.find((entry) => quoteItemKey(entry) === key);
  if (!existing) throw new Error("This quote line could not be found.");
  const error = quoteDiscountError(discount, effectiveUnitPrice(existing, region), currencyFor(region, existing.prices));
  if (error) throw new Error(error);
  return items.map((entry) => quoteItemKey(entry) === key ? { ...entry, discount } : entry);
}
