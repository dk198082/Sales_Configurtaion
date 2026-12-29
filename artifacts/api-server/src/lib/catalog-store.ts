import { getAzureCrmPool, type Part, type PartPrice } from "@workspace/db";
import { HARDNESS_EXCLUDED_ITEMS } from "./hardness-parts";

const CATALOG_TTL_MS = 5 * 60 * 1000;
const CATALOG_PRICE_YEAR = Number(process.env.CATALOG_PRICE_YEAR || 2027);

/** Retired parts explicitly excluded from the active catalog (Product Database & Configurator). */
const EXCLUDED_ITEM_NUMBERS = new Set([
  "99-999-1092",
  "99-999-1092/1",
  "99-999-1092/2",
  "99-999-1093",
  "99-999-1093/1",
  "99-SP-S678",
  "99-SP-S678/1",
  ...HARDNESS_EXCLUDED_ITEMS,
]);

export type CatalogSnapshot = {
  builtAt: number;
  parts: Part[];
  prices: PartPrice[];
  partsByItem: Map<string, Part>;
  pricesByItem: Map<string, PartPrice[]>;
  /** F&O price model per item (view column pricemodel), used when an order is created in F&O. */
  priceModelsByItem: Map<string, string | null>;
};

let snapshotCache: CatalogSnapshot | null = null;
let inflightLoad: Promise<CatalogSnapshot> | null = null;

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

type AzureCatalogRow = {
  itemnumber: string | null;
  itemdesc: string | null;
  configuration: string | null;
  configurationname: string | null;
  price_us: string | number | null;
  price_sa: string | number | null;
  price_eu_asia: string | number | null;
  gbpinternational: string | number | null;
  price_china: string | number | null;
  salesunit: string | null;
  salesclassification1: string | null;
  salesclassification2: string | null;
  salesclassification3: string | null;
  itemcommgroup: string | null;
  itemcategory: string | null;
  teststandard: string | null;
  salesnotes: string | null;
  commercialtext: string | null;
  pricemodel?: string | null;
};

let priceModelColumn: Promise<string | null> | null = null;
/** The view's price model column, if it has one (looked up once, so an older view keeps working). */
function findPriceModelColumn(pool: NonNullable<ReturnType<typeof getAzureCrmPool>>): Promise<string | null> {
  if (!priceModelColumn) {
    priceModelColumn = pool
      .query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'd365fo' and table_name = 'vw_crmfopricelist_commercialtext'",
      )
      .then(({ rows }) => rows.map((r) => r.column_name).find((c) => /^(to)?_?price_?model(_?id)?$/i.test(c)) ?? null)
      .catch(() => {
        priceModelColumn = null;
        return null;
      });
  }
  return priceModelColumn;
}

async function fetchCatalogFromAzure(): Promise<CatalogSnapshot> {
  const pool = getAzureCrmPool();
  if (!pool) {
    throw new Error("Azure PostgreSQL CRM/D365FO pool is not configured.");
  }
  const priceModel = await findPriceModelColumn(pool);
  const { rows } = await pool.query<AzureCatalogRow>(
    `SELECT
       itemnumber,
       itemdesc,
       configuration,
       configurationname,
       "United States" AS price_us,
       "South America" AS price_sa,
       "Europe / Asia" AS price_eu_asia,
       gbpinternational,
       "China" AS price_china,
       salesunit,
       salesclassification1,
       salesclassification2,
       salesclassification3,
       itemcommgroup,
       itemcategory,
       teststandard,
       salesnotes,
       commercialtext${priceModel ? `,
       "${priceModel.replace(/"/g, '""')}" AS pricemodel` : ""}
     FROM d365fo.vw_crmfopricelist_commercialtext
     WHERE priceyear = $1
     ORDER BY trim(itemnumber), nullif(trim(coalesce(configuration, '')), '') NULLS FIRST`,
    [CATALOG_PRICE_YEAR],
  );

  const parts: Part[] = [];
  const prices: PartPrice[] = [];
  const partsByItem = new Map<string, Part>();
  const pricesByItem = new Map<string, PartPrice[]>();
  const priceModelsByItem = new Map<string, string | null>();

  let partSortOrder = 0;
  let priceId = 1;

  for (const row of rows) {
    const itemNumber = cleanText(row.itemnumber);
    if (!itemNumber || EXCLUDED_ITEM_NUMBERS.has(itemNumber)) continue;

    if (!partsByItem.has(itemNumber)) {
      let sc3 = cleanText(row.salesclassification3);
      // The Vector extensometer page groups by SC3; 99-1014102 must stay under Bracket
      // whatever D365FO holds (app-side correction carried over from the local catalog).
      if (itemNumber === "99-1014102") {
        sc3 = "Bracket";
      }
      const part: Part = {
        itemNumber,
        description: cleanText(row.itemdesc) ?? "",
        salesUnit: cleanText(row.salesunit),
        salesClassification1: cleanText(row.salesclassification1),
        salesClassification2: cleanText(row.salesclassification2),
        salesClassification3: sc3,
        itemCommGroup: cleanText(row.itemcommgroup),
        itemCategory: cleanText(row.itemcategory),
        testStandard: cleanText(row.teststandard),
        salesNotes: cleanText(row.salesnotes),
        commercialText: cleanText(row.commercialtext),
        sortOrder: partSortOrder++,
      };
      parts.push(part);
      partsByItem.set(itemNumber, part);
      priceModelsByItem.set(itemNumber, cleanText(row.pricemodel));
    }

    const priceEuropeAsia = cleanPrice(row.price_eu_asia);
    const gbpFlag = cleanPrice(row.gbpinternational);
    const europeAsiaCurrency =
      gbpFlag !== null ? "GBP" : priceEuropeAsia !== null ? "USD" : null;

    const itemPrices = pricesByItem.get(itemNumber) ?? [];
    const configurationCode = cleanText(row.configuration);
    // A repeated item/configuration row in the view would list the configuration twice.
    if (itemPrices.some((existing) => existing.configurationCode === configurationCode)) continue;
    const price: PartPrice = {
      id: priceId++,
      itemNumber,
      configurationCode,
      configurationName: cleanText(row.configurationname),
      priceUnitedStates: cleanPrice(row.price_us),
      priceSouthAmerica: cleanPrice(row.price_sa),
      priceEuropeAsia,
      europeAsiaCurrency,
      priceChina: cleanPrice(row.price_china),
      sortOrder: itemPrices.length,
    };
    prices.push(price);
    itemPrices.push(price);
    pricesByItem.set(itemNumber, itemPrices);
  }

  return {
    builtAt: Date.now(),
    parts,
    prices,
    partsByItem,
    pricesByItem,
    priceModelsByItem,
  };
}

function triggerBackgroundRefresh(): Promise<CatalogSnapshot> {
  if (!inflightLoad) {
    inflightLoad = fetchCatalogFromAzure()
      .then((snap) => {
        snapshotCache = snap;
        return snap;
      })
      .catch((err) => {
        if (snapshotCache) {
          console.warn(
            "[catalog-store] Background refresh from Azure view failed; serving cached snapshot:",
            err instanceof Error ? err.message : err,
          );
          return snapshotCache;
        }
        throw err;
      })
      .finally(() => {
        inflightLoad = null;
      });
  }
  return inflightLoad;
}

/**
 * Returns the live catalog snapshot from d365fo.vw_crmfopricelist_commercialtext
 * using a 5-minute stale-while-revalidate in-memory cache.
 */
export async function getCatalog(): Promise<CatalogSnapshot> {
  if (snapshotCache) {
    if (Date.now() - snapshotCache.builtAt >= CATALOG_TTL_MS) {
      void triggerBackgroundRefresh();
    }
    return snapshotCache;
  }
  return triggerBackgroundRefresh();
}

/**
 * Forces an immediate refresh of the catalog snapshot from Azure PostgreSQL.
 * The current snapshot keeps being served until the new one has loaded, and stays
 * in place if Azure fails, so a refresh can never empty the catalog.
 */
export async function refreshCatalog(): Promise<CatalogSnapshot> {
  return triggerBackgroundRefresh();
}
