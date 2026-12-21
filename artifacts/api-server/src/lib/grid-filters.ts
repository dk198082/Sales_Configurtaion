const textColumns = [
  "itemNumber", "description", "salesClassification1", "salesClassification2",
  "salesClassification3", "itemCategory",
] as const;
const regions = ["unitedStates", "southAmerica", "europeAsia", "china"] as const;
const allowedColumns = new Set<string>([...textColumns, "locationCount", ...regions]);

export function parseGridFilters(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid column filters");
  const entries = Object.entries(value);
  if (entries.some(([key, v]) => !allowedColumns.has(key) || typeof v !== "string" || v.length > 500)) {
    throw new Error("Invalid column filters");
  }
  return Object.fromEntries(entries.map(([key, v]) => [key, (v as string).trim()]).filter(([, v]) => v));
}

type GridPart = {
  itemNumber: string;
  description: string;
  salesClassification1: string | null;
  salesClassification2: string | null;
  salesClassification3: string | null;
  itemCategory: string | null;
  locationCount?: number;
  gridPrices: {
    unitedStates: number | null;
    southAmerica: number | null;
    europeAsia: number | null;
    china: number | null;
    europeAsiaCurrency: string | null;
  } | null;
  varyingPriceRegions: readonly string[];
};

export function matchesGridFilters(part: GridPart, filters: Record<string, string>): boolean {
  return Object.entries(filters).every(([key, rawFilter]) => {
    const filter = rawFilter.toLowerCase();
    if ((textColumns as readonly string[]).includes(key)) {
      if (rawFilter.startsWith("!=")) return (part[key as typeof textColumns[number]] ?? "—") !== rawFilter.slice(2);
      if (rawFilter.startsWith("=")) return (part[key as typeof textColumns[number]] ?? "—") === rawFilter.slice(1);
      return (part[key as typeof textColumns[number]] ?? "—").toLowerCase().includes(filter);
    }
    if (key === "locationCount") {
      const normalized = filter.replace(/\s+/g, "");
      const numeric = /^(!=|<=|>=|<|>|=)?(\d+)$/.exec(normalized);
      if (!numeric) return false;
      const count = part.locationCount ?? 0;
      const n = Number(numeric[2]);
      switch (numeric[1]) {
        case "!=": return count !== n;
        case "<": return count < n;
        case "<=": return count <= n;
        case ">": return count > n;
        case ">=": return count >= n;
        default: return count === n;
      }
    }
    const region = key as typeof regions[number];
    const amount = part.gridPrices?.[region];
    const varying = part.varyingPriceRegions.includes(region);
    if (varying) return "per config".includes(filter);
    if (amount == null) return "no price".includes(filter);
    const normalized = filter.replace(/[$£¥,\s]/g, "");
    const numeric = /^(<=|>=|<|>|=)?(-?\d+(?:\.\d+)?)$/.exec(normalized);
    if (numeric) {
      const n = Number(numeric[2]);
      switch (numeric[1]) {
        case "<": return amount < n;
        case "<=": return amount <= n;
        case ">": return amount > n;
        case ">=": return amount >= n;
        default: return amount === n;
      }
    }
    const currency = region === "china" ? "CNY" : region === "europeAsia" ? part.gridPrices?.europeAsiaCurrency : "USD";
    return `${amount.toFixed(2)} ${currency}`.toLowerCase().includes(filter);
  });
}
