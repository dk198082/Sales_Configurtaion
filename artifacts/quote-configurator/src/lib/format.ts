import type { PriceSet } from "@workspace/api-client-react";

export const REGIONS = [
  { key: "unitedStates", label: "United States", short: "US" },
  { key: "southAmerica", label: "South America", short: "SA" },
  { key: "europeAsia", label: "Europe / Asia", short: "EU/AS" },
  { key: "china", label: "China", short: "CN" },
] as const;

export type RegionKey = (typeof REGIONS)[number]["key"];

export function currencyFor(key: RegionKey, p: PriceSet): string {
  if (key === "china") return "CNY";
  if (key === "europeAsia") return p.europeAsiaCurrency || "USD";
  return "USD";
}

const SYMBOL: Record<string, string> = { USD: "$", GBP: "£", CNY: "¥" };

export function money(value: number | null | undefined, currency: string): string | null {
  if (value === null || value === undefined) return null;
  const n = value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${SYMBOL[currency] ?? ""}${n}`;
}

export const fmtInt = (n: number) => n.toLocaleString("en-US");
