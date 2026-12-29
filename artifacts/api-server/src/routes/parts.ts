import { Router, type IRouter } from "express";
import { requireAdmin, signedInUser } from "../middlewares/auth";
import { eq, inArray, sql } from "drizzle-orm";
import { db, partPlacementsTable, type Part, type PartPrice } from "@workspace/db";
import {
  ListPartsQueryParams,
  ListPartsResponse,
  GetPartParams,
  GetPartResponse,
  GetCatalogSummaryResponse,
  GetCatalogFiltersResponse,
  GetQuoteClassificationsResponse,
} from "@workspace/api-zod";
import { getCatalog, refreshCatalog } from "../lib/catalog-store";
import { matchesGridFilters, parseGridFilters } from "../lib/grid-filters";
import { buildPartsExcelBuffer } from "../lib/parts-export";
import { orderPartConfigurations } from "../lib/part-configuration-order";
import { CHAMBER_CLASSIFICATIONS } from "../lib/chamber-placements";
import { extensometerItemNumbers, VECTOR_EXTENSOMETER_SC1 } from "../lib/extensometer-pages";
import { METAL_IMPACT_ACCESSORIES } from "../lib/metal-impact-parts";
import { MISC_TOOLING_PARTS } from "../lib/misc-tooling-parts";
import { plasticToolingItems } from "../lib/plastic-tooling-parts";
import { isModelToolingGroup, modelToolingItems, TOOLING_ONLY_EXTRA_MISC_PARTS } from "../lib/model-tooling-parts";
import {
  HARDNESS_FORCE_RANGE_SET,
  HARDNESS_SYSTEM,
  hardnessMachineItems,
  hardnessToolingItems,
} from "../lib/hardness-parts";

const router: IRouter = Router();
const COMPUTER_SYSTEM_ITEMS = ["21001205", "21001207", "21001206", "21001201", "21001202"];
const COMPUTER_SYSTEM_SET = new Set(COMPUTER_SYSTEM_ITEMS);
const CHAMBER_SET = new Set<string>(CHAMBER_CLASSIFICATIONS);
const METAL_IMPACT_SET = new Set<string>(METAL_IMPACT_ACCESSORIES);
const MISC_TOOLING_SET = new Set<string>([...MISC_TOOLING_PARTS, ...TOOLING_ONLY_EXTRA_MISC_PARTS]);

router.get("/quote/classifications", async (_req, res) => {
  const catalog = await getCatalog();
  const counts = new Map<string, number>();
  for (const part of catalog.parts) {
    if (part.salesClassification2 !== "Machine") continue;
    const sc1 = part.salesClassification1?.trim();
    if (!sc1) continue;
    if (sc1 === HARDNESS_SYSTEM && HARDNESS_FORCE_RANGE_SET.has(part.itemNumber)) continue;
    counts.set(sc1, (counts.get(sc1) ?? 0) + 1);
  }
  const options = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, count]) => ({ label, count }));
  res.json(GetQuoteClassificationsResponse.parse(options));
});

router.post("/parts/commercial-text", async (req, res) => {
  const raw = req.body?.itemNumbers;
  if (!Array.isArray(raw)) {
    res.status(400).json({ error: "itemNumbers array is required" });
    return;
  }
  const unique = [...new Set(raw.filter((v): v is string => typeof v === "string" && v.trim().length > 0))];
  const catalog = await getCatalog();
  const commercialTextByItem: Record<string, string | null> = {};
  for (const itemNumber of unique) {
    const part = catalog.partsByItem.get(itemNumber);
    commercialTextByItem[itemNumber] = part?.commercialText?.trim() ? part.commercialText : null;
  }
  res.json({ commercialTextByItem });
});

router.post("/parts/refresh", requireAdmin, async (_req, res) => {
  const catalog = await refreshCatalog();
  res.json({
    refreshedAt: new Date(catalog.builtAt).toISOString(),
    totalParts: catalog.parts.length,
    totalPriceRows: catalog.prices.length,
  });
});

function toPriceSet(p: PartPrice) {
  return {
    unitedStates: p.priceUnitedStates,
    southAmerica: p.priceSouthAmerica,
    europeAsia: p.priceEuropeAsia,
    europeAsiaCurrency: p.europeAsiaCurrency,
    china: p.priceChina,
  };
}

function toSummary(part: Part, prices: PartPrice[], locationCount = 0) {
  const configs = prices.filter((p) => p.configurationCode !== null);
  const base = prices.find((p) => p.configurationCode === null);
  const gridPrices = prices[0] ? toPriceSet(prices[0]) : null;
  const regions = ["unitedStates", "southAmerica", "europeAsia", "china"] as const;
  const varyingPriceRegions = regions.filter((region) =>
    prices.some((p) => {
      const value = toPriceSet(p);
      return value[region] !== gridPrices?.[region] ||
        (region === "europeAsia" && value.europeAsiaCurrency !== gridPrices?.europeAsiaCurrency);
    }),
  );
  return {
    itemNumber: part.itemNumber,
    description: part.description,
    salesUnit: part.salesUnit,
    salesClassification1: part.salesClassification1,
    salesClassification2: part.salesClassification2,
    salesClassification3: part.salesClassification3,
    itemCommGroup: part.itemCommGroup,
    itemCategory: part.itemCategory,
    testStandard: part.testStandard,
    salesNotes: part.salesNotes,
    configurationCount: configs.length,
    locationCount,
    basePrices: base ? toPriceSet(base) : null,
    gridPrices,
    varyingPriceRegions,
  };
}

router.get("/parts", async (req, res) => {
  const q = ListPartsQueryParams.parse(req.query);
  const page = q.page ?? 1;
  const pageSize = q.pageSize ?? 50;
  let columnFilters: Record<string, string>;
  try {
    columnFilters = parseGridFilters(q.columnFilters);
  } catch {
    res.status(400).json({ error: "Invalid column filters" });
    return;
  }
  if (q.toolingPage && q.toolingGroup !== "extensometers") {
    res.status(400).json({ error: "An Extensometer Page requires the extensometers tooling group." });
    return;
  }
  if (q.plasticToolingOption && q.toolingGroup !== "plastics-impact") {
    res.status(400).json({ error: "A Plastic Impact tooling option requires the plastics-impact tooling group." });
    return;
  }
  if (q.toolingSc2 && !isModelToolingGroup(q.toolingGroup)) {
    res.status(400).json({ error: "A toolingSc2 sub-class requires a model tooling group." });
    return;
  }
  if (q.hardnessSubclass && q.toolingGroup !== "hardness-machine") {
    res.status(400).json({ error: "A hardnessSubclass requires the hardness-machine tooling group." });
    return;
  }
  if (q.hardnessToolingOption && q.toolingGroup !== "hardness-tooling") {
    res.status(400).json({ error: "A hardnessToolingOption requires the hardness-tooling tooling group." });
    return;
  }

  const catalog = await getCatalog();
  const hasColumnFilters = Object.keys(columnFilters).length > 0 || !!q.computerSystemStage;
  const searchLower = q.search?.trim().toLowerCase() || "";
  const extensometerSet =
    q.toolingGroup === "extensometers"
      ? new Set(extensometerItemNumbers(q.toolingPage === "vector" ? undefined : q.toolingPage))
      : null;
  const plasticSet =
    q.toolingGroup === "plastics-impact" ? new Set(plasticToolingItems(q.plasticToolingOption)) : null;
  const modelToolingSet =
    isModelToolingGroup(q.toolingGroup) ? new Set(modelToolingItems(q.toolingGroup, q.toolingSc2)) : null;
  const hardnessMachineSet =
    q.toolingGroup === "hardness-machine" ? new Set(hardnessMachineItems(q.hardnessSubclass)) : null;
  const hardnessToolingSet =
    q.toolingGroup === "hardness-tooling" ? new Set(hardnessToolingItems(q.hardnessToolingOption)) : null;

  const filteredParts = catalog.parts.filter((part) => {
    if (q.computerSystemStage) {
      if (part.salesClassification2 !== "CPTRHardw") return false;
      const isStarter = COMPUTER_SYSTEM_SET.has(part.itemNumber);
      if (q.computerSystemStage === "systems" ? !isStarter : isStarter) return false;
    }
    if (searchLower) {
      const prices = catalog.pricesByItem.get(part.itemNumber) ?? [];
      const hitItem = part.itemNumber.toLowerCase().includes(searchLower);
      const hitDesc = part.description.toLowerCase().includes(searchLower);
      const hitConfig = prices.some(
        (p) =>
          (p.configurationCode?.toLowerCase().includes(searchLower) ?? false) ||
          (p.configurationName?.toLowerCase().includes(searchLower) ?? false),
      );
      if (!hitItem && !hitDesc && !hitConfig) return false;
    }
    if (q.category && part.itemCategory !== q.category) return false;
    if (q.toolingGroup === "chambers-furnaces" && !CHAMBER_SET.has(part.salesClassification1 ?? "")) return false;
    if (q.toolingGroup === "extensometers") {
      if (q.toolingPage === "vector") {
        if (part.salesClassification1 !== VECTOR_EXTENSOMETER_SC1) return false;
      } else if (q.toolingPage) {
        if (!extensometerSet!.has(part.itemNumber)) return false;
      } else {
        if (!extensometerSet!.has(part.itemNumber) && part.salesClassification1 !== VECTOR_EXTENSOMETER_SC1) {
          return false;
        }
      }
    }
    if (q.toolingGroup === "metals-impact" && !METAL_IMPACT_SET.has(part.itemNumber)) return false;
    if (q.toolingGroup === "misc" && !MISC_TOOLING_SET.has(part.itemNumber)) return false;
    if (q.toolingGroup === "plastics-impact" && !plasticSet!.has(part.itemNumber)) return false;
    if (q.toolingGroup === "hardness-machine" && !hardnessMachineSet!.has(part.itemNumber)) return false;
    if (q.toolingGroup === "hardness-force-range" && !HARDNESS_FORCE_RANGE_SET.has(part.itemNumber)) return false;
    if (q.toolingGroup === "hardness-tooling" && !hardnessToolingSet!.has(part.itemNumber)) return false;
    if (modelToolingSet && !modelToolingSet.has(part.itemNumber)) return false;
    if (q.classification && part.salesClassification1 !== q.classification) return false;
    if (q.hasConfigurations !== undefined) {
      const prices = catalog.pricesByItem.get(part.itemNumber) ?? [];
      const hasConfig = prices.some((p) => p.configurationCode !== null);
      if (q.hasConfigurations ? !hasConfig : hasConfig) return false;
    }
    return true;
  });

  const total = filteredParts.length;
  const pageParts = hasColumnFilters
    ? filteredParts
    : filteredParts.slice((page - 1) * pageSize, page * pageSize);

  const itemNumbers = pageParts.map((p) => p.itemNumber);
  const locationRows = itemNumbers.length
    ? await db
        .select({ itemNumber: partPlacementsTable.itemNumber, count: sql<number>`count(*)::int` })
        .from(partPlacementsTable)
        .where(inArray(partPlacementsTable.itemNumber, itemNumbers))
        .groupBy(partPlacementsTable.itemNumber)
    : [];
  const locationsByItem = new Map<string, number>(locationRows.map((row) => [row.itemNumber, row.count]));

  const summaries = pageParts.map((p) =>
    toSummary(p, catalog.pricesByItem.get(p.itemNumber) ?? [], locationsByItem.get(p.itemNumber) ?? 0),
  );
  const matching = hasColumnFilters ? summaries.filter((p) => matchesGridFilters(p, columnFilters)) : summaries;
  if (columnFilters.salesClassification3 === "=Horiz-AFM") {
    matching.sort((a, b) => a.itemNumber.localeCompare(b.itemNumber, "en", { numeric: true }));
  }
  if (columnFilters.salesClassification2 === "=CPTRHardw" || q.computerSystemStage) {
    // Keep the starter systems first before pagination (including Go to selection).
    const systems = COMPUTER_SYSTEM_ITEMS;
    const rank = (itemNumber: string) => {
      const index = systems.indexOf(itemNumber);
      return index < 0 ? systems.length : index;
    };
    matching.sort((a, b) => rank(a.itemNumber) - rank(b.itemNumber) || a.itemNumber.localeCompare(b.itemNumber));
  }
  res.json(
    ListPartsResponse.parse({
      items: hasColumnFilters ? matching.slice((page - 1) * pageSize, page * pageSize) : matching,
      total: hasColumnFilters ? matching.length : total,
      page,
      pageSize,
    }),
  );
});

router.get("/parts/export", async (req, res) => {
  let columnFilters: Record<string, string>;
  try {
    const raw = typeof req.query.columnFilters === "string" ? req.query.columnFilters : undefined;
    columnFilters = parseGridFilters(raw);
  } catch {
    res.status(400).json({ error: "Invalid column filters" });
    return;
  }
  const hasColumnFilters = Object.keys(columnFilters).length > 0;
  const [catalog, locationRows] = await Promise.all([
    getCatalog(),
    db
      .select({ itemNumber: partPlacementsTable.itemNumber, count: sql<number>`count(*)::int` })
      .from(partPlacementsTable)
      .groupBy(partPlacementsTable.itemNumber),
  ]);
  const locationsByItem = new Map<string, number>(locationRows.map((row) => [row.itemNumber, row.count]));
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  const summaries = catalog.parts.map((p) =>
    toSummary(p, catalog.pricesByItem.get(p.itemNumber) ?? [], locationsByItem.get(p.itemNumber) ?? 0),
  );
  let matching = hasColumnFilters ? summaries.filter((p) => matchesGridFilters(p, columnFilters)) : summaries;
  if (search) {
    matching = matching.filter((p) =>
      [p.itemNumber, p.description, p.salesClassification1, p.salesClassification2, p.salesClassification3, p.itemCategory]
        .some((v) => (v ?? "").toLowerCase().includes(search)),
    );
  }
  const buffer = await buildPartsExcelBuffer(matching, signedInUser(res)?.hiddenRegions ?? []);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="product-database-export.xlsx"');
  res.send(buffer);
});

router.get("/parts/:itemNumber", async (req, res) => {
  const { itemNumber } = GetPartParams.parse(req.params);
  const catalog = await getCatalog();
  const part = catalog.partsByItem.get(itemNumber);
  if (!part) {
    res.status(404).json({ error: "Part not found" });
    return;
  }
  const prices = catalog.pricesByItem.get(itemNumber) ?? [];
  const [locRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(partPlacementsTable)
    .where(eq(partPlacementsTable.itemNumber, itemNumber));

  res.json(
    GetPartResponse.parse({
      ...toSummary(part, prices, locRow?.count ?? 0),
      commercialText: part.commercialText,
      configurations: orderPartConfigurations(
        part.salesClassification1,
        prices
          .filter((p) => p.configurationCode !== null)
          .map((p) => ({ code: p.configurationCode!, name: p.configurationName, prices: toPriceSet(p) })),
      ),
    }),
  );
});

function countByKey(items: string[], fallback: string) {
  const map = new Map<string, number>();
  for (const val of items) {
    const key = val || fallback;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => ({ label, count }));
}

router.get("/catalog/summary", async (_req, res) => {
  const catalog = await getCatalog();
  const configuredItems = new Set<string>();
  let totalConfigurations = 0;
  let missingChinaPrices = 0;
  const currencyLabels: string[] = [];

  for (const p of catalog.prices) {
    if (p.configurationCode !== null) {
      totalConfigurations++;
      configuredItems.add(p.itemNumber);
    }
    if (p.priceChina === null) missingChinaPrices++;
    currencyLabels.push(p.europeAsiaCurrency ?? "Unknown");
  }

  res.json(
    GetCatalogSummaryResponse.parse({
      totalParts: catalog.parts.length,
      totalConfigurations,
      partsWithConfigurations: configuredItems.size,
      totalPriceRows: catalog.prices.length,
      missingChinaPrices,
      europeAsiaCurrencies: countByKey(currencyLabels, "Unknown"),
      byCategory: countByKey(
        catalog.parts.map((p) => p.itemCategory ?? ""),
        "Unassigned",
      ),
      byClassification: countByKey(
        catalog.parts.map((p) => p.salesClassification1 ?? ""),
        "Unassigned",
      ),
    }),
  );
});

router.get("/catalog/filters", async (_req, res) => {
  const catalog = await getCatalog();
  const distinctNonNull = (getter: (p: Part) => string | null) =>
    [...new Set(catalog.parts.map(getter).filter((v): v is string => v !== null))].sort((a, b) => a.localeCompare(b));

  const distinctWithDash = (getter: (p: Part) => string | null) => {
    const hasNull = catalog.parts.some((p) => getter(p) === null);
    const nonNull = distinctNonNull(getter);
    return hasNull ? [...nonNull, "—"] : nonNull;
  };

  res.json(
    GetCatalogFiltersResponse.parse({
      categories: distinctNonNull((p) => p.itemCategory),
      classifications: distinctNonNull((p) => p.salesClassification1),
      classifications2: distinctWithDash((p) => p.salesClassification2),
      classifications3: distinctWithDash((p) => p.salesClassification3),
    }),
  );
});

export default router;
