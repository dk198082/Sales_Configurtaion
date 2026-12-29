import { listParts, type PartSummary } from "@workspace/api-client-react";
import type { QuoteItem, QuoteItemSource, QuoteSystemContext } from "./quote-items";
import { COMPUTER_SYSTEM_ITEMS, SOFTWARE_OPTIONS, SOFTWARE_CATALOG_CLASSIFICATIONS, isSoftwareCatalogStep, softwareCatalogFilters, type SoftwareCatalogStepId } from "./quote-software";
import { machinePartFilters } from "./machine-classifications";
import { isPlasNotcherSource } from "./plas-impac";
import { listNotcherParts } from "./quote-notcher-parts";
import { chamberCategoryLabel, chamberSelectionHref, extensometerSelectionHref, hdtToolingFilters, hdtToolingHref, horizontalToolingFilters, torsionToolingFilters, vectorSc3Filters } from "./quote-tooling";
import { METAL_BASE_PARTS } from "./quote-metal-impact";
import { plasticToolingHref } from "./quote-plastic-tooling";
import { mfiToolingFilters, mfiToolingHref } from "./quote-mfi-tooling";
import { modelToolingHref, toolingOnlySc2Href } from "./quote-model-tooling";
import { HARDNESS_SYSTEM, hardnessToolingHref, isHardnessSubclass } from "./quote-hardness";

export const MACHINE_PAGE_SIZE = 50;

export function softwareQuoteSource(step: "software-license" | SoftwareCatalogStepId, system?: QuoteSystemContext): QuoteItemSource {
  return { kind: "software", ...(isSoftwareCatalogStep(step) ? { step } : {}), ...(system ? { system } : {}) };
}

export function sourceFromPart(part: Pick<PartSummary, "itemNumber" | "salesClassification1" | "salesClassification2" | "salesClassification3"> & Partial<Pick<PartSummary, "itemCategory">>): QuoteItemSource {
  if (["Chamb_Fur", "EnvironC&F"].includes(part.salesClassification1 ?? "") &&
    ["Machines", "Tooling / Accessory"].includes(part.itemCategory ?? "")) {
    return { kind: "tooling", group: "chambers-furnaces", category: part.itemCategory === "Machines" ? "machines" : "accessories",
      system: { quoteType: "tooling-accessories", classification1: null, classification3: null } };
  }
  if (SOFTWARE_OPTIONS.some((option) => option.itemNumber === part.itemNumber)) return { kind: "software" };
  if (part.salesClassification2 === "CPTRHardw") return { kind: "software", step: "computer-system" };
  for (const step of Object.keys(SOFTWARE_CATALOG_CLASSIFICATIONS) as SoftwareCatalogStepId[]) {
    if (step === "computer-system") continue;
    if (part.salesClassification3 === SOFTWARE_CATALOG_CLASSIFICATIONS[step]) return { kind: "software", step };
  }
  if (part.salesClassification2 === "Machine" && part.salesClassification1 && part.salesClassification3) {
    return { kind: "machine", quoteType: "new-system", classification1: part.salesClassification1, classification3: part.salesClassification3 };
  }
  throw new Error("The original selection screen is not available for this item.");
}

export async function resolveQuoteLineSource(item: QuoteItem) {
  // Older browser drafts have no source metadata; recover it from the real catalog.
  let source = item.source;
  if (!source) {
    const result = await listParts({ columnFilters: JSON.stringify({ itemNumber: `=${item.itemNumber}` }), page: 1, pageSize: 1 });
    const part = result.items.find((part) => part.itemNumber === item.itemNumber);
    if (!part) throw new Error("This quoted item could not be found in the catalog.");
    source = sourceFromPart(part);
  }
  const system = source.kind === "machine" ? source : source.system;
  if (source.kind === "catalog") {
    return { source, href: `/quote/review?item=${encodeURIComponent(item.itemNumber)}&visit=${Date.now()}` };
  }
  if (source.kind === "tbc" || source.kind === "eto") {
    return { source, href: `/quote/review?visit=${Date.now()}` };
  }
  if (system?.quoteType === "eto") return { source, href: "/quote/eto" };
  const focus = `item=${encodeURIComponent(item.itemNumber)}&visit=${Date.now()}`;
  if (source.kind === "tooling" && source.group === "metals-impact" && source.stage === "concrete-base") {
    const choice = item.itemNumber === METAL_BASE_PARTS.yes ? "yes" : item.itemNumber === METAL_BASE_PARTS.no ? "no" : null;
    if (!choice) throw new Error("This item is not a Concrete Base choice.");
    return { source, href: `/quote/concrete-base?choice=${choice}&${focus}` };
  }
  if (source.kind === "tooling") {
    let page = 1;
    let offset = 0;
    while (true) {
      const selection = source.group === "plastics-impact" ? { toolingGroup: "plastics-impact" as const, plasticToolingOption: source.page }
        : source.group === "hardness-force-range" ? { toolingGroup: "hardness-force-range" as const }
        : source.group === "hardness-tooling" ? { toolingGroup: "hardness-tooling" as const, hardnessToolingOption: source.page }
        : source.group === "l-series" || source.group === "sl-series" || source.group === "st-series" || source.group === "tooling-only-sc2"
          ? { toolingGroup: source.group, toolingSc2: source.sc2 }
        : source.group === "misc" ? { toolingGroup: "misc" as const }
        : source.group === "torsion" ? { columnFilters: JSON.stringify(torsionToolingFilters()) }
        : source.group === "mfi" ? { columnFilters: JSON.stringify(mfiToolingFilters(source.category, source.sc2)) }
        : source.group === "metals-impact" ? { toolingGroup: "metals-impact" as const }
        : source.group === "horizontal" ? { columnFilters: JSON.stringify(horizontalToolingFilters()) }
        : source.group === "hdt" ? { columnFilters: JSON.stringify(hdtToolingFilters(source.page)) } : source.group === "chambers-furnaces"
        ? { toolingGroup: source.group, category: chamberCategoryLabel(source.category) }
        : source.page === "vector" && source.sc3
        ? { toolingGroup: source.group, toolingPage: source.page, columnFilters: JSON.stringify(vectorSc3Filters(source.sc3, source.stage)) }
        : { toolingGroup: source.group, toolingPage: source.page };
      const destination = source.group === "plastics-impact" ? plasticToolingHref(source.page)
        : source.group === "hardness-force-range" ? "/quote/force-range-items"
        : source.group === "hardness-tooling" ? hardnessToolingHref(source.page)
        : source.group === "l-series" || source.group === "sl-series" || source.group === "st-series" ? modelToolingHref(source.sc2)
        : source.group === "tooling-only-sc2" ? toolingOnlySc2Href(source.sc2)
        : source.group === "misc" ? "/quote/tooling-accessories?group=misc"
        : source.group === "mfi" ? mfiToolingHref(source.category, source.sc2)
        : source.group === "horizontal" || source.group === "torsion" || source.group === "metals-impact" ? "/quote/tooling-accessories" : source.group === "hdt" ? hdtToolingHref(source.page) : source.group === "chambers-furnaces" ? chamberSelectionHref(source.category) : extensometerSelectionHref(source.page, source.sc3, source.stage);
      const result = await listParts({ ...selection, page, pageSize: 200 });
      const index = result.items.findIndex((part) => part.itemNumber === item.itemNumber);
      if (index >= 0) return { source, href: `${destination}${destination.includes("?") ? "&" : "?"}${focus}&page=${Math.floor((offset + index) / MACHINE_PAGE_SIZE) + 1}` };
      offset += result.items.length;
      if (!result.items.length || offset >= result.total) throw new Error("This item is no longer available in its original selection.");
      page++;
    }
  }
  if (source.kind === "machine" && source.quoteType === "tooling-accessories") {
    return { source, href: `/quote/tooling-accessories?${focus}` };
  }
  if (isPlasNotcherSource(source) && !source.impactFamily) {
    return { source, href: `/quote/classification3?${focus}` };
  }
  if (isPlasNotcherSource(source)) {
    const parts = await listNotcherParts();
    const index = parts.findIndex((part) => part.itemNumber === item.itemNumber);
    if (index < 0) throw new Error("This Notcher is no longer available in its original selection.");
    return { source, href: `/quote/notcher-type?${focus}&page=${Math.floor(index / MACHINE_PAGE_SIZE) + 1}` };
  }
  if (source.kind === "service") return { source, href: `/quote/service-calibration?items=1&${focus}` };
  let filters: Record<string, string>;
  let destination: string;
  if (source.kind === "software") {
    if (!source.step) return { source, href: `/quote/${source.system ? "software" : "software-license"}?${focus}` };
    filters = softwareCatalogFilters(source.step);
    destination = `/quote/${source.step}`;
  } else {
    filters = machinePartFilters(source.classification1, source.quoteType === "new-system" ? source.classification3 : undefined);
    destination = "/quote/next";
  }
  let page = 1;
  let offset = 0;
  const computerSystemStage = source.kind === "software" && source.step === "computer-system"
    ? COMPUTER_SYSTEM_ITEMS.some((id) => id === item.itemNumber) ? "systems" as const : "accessories" as const
    : undefined;
  const hardnessSubclass = source.kind === "machine" && source.classification1 === HARDNESS_SYSTEM && isHardnessSubclass(source.classification3)
    ? source.classification3 : undefined;
  while (true) {
    const result = await listParts(
      hardnessSubclass
        ? { toolingGroup: "hardness-machine", hardnessSubclass, page, pageSize: 200 }
        : {
            columnFilters: JSON.stringify(filters),
            ...(computerSystemStage ? { computerSystemStage } : {}),
            page, pageSize: 200,
          },
    );
    const index = result.items.findIndex((part) => part.itemNumber === item.itemNumber);
    if (index >= 0) {
      const sourcePage = Math.floor((offset + index) / MACHINE_PAGE_SIZE) + 1;
      return { source, href: `${destination}?${computerSystemStage ? computerSystemStage === "systems" ? "systems=1&" : "items=1&" : ""}${focus}&page=${sourcePage}` };
    }
    offset += result.items.length;
    if (!result.items.length || offset >= result.total) throw new Error("This item is no longer available in its original selection.");
    page++;
  }
}
