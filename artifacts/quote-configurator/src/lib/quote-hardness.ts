import type { QuoteItem } from "./quote-items";
import { quoteItemSystemNumber } from "./quote-systems";

export const HARDNESS_SYSTEM = "Hardness";

export const HARDNESS_SUBCLASSES = ["Rockwell", "Brinell", "Vickers/Knoop", "Universal"] as const;
export type HardnessSubclass = typeof HARDNESS_SUBCLASSES[number];
export const isHardnessSubclass = (value: unknown): value is HardnessSubclass =>
  typeof value === "string" && HARDNESS_SUBCLASSES.some((entry) => entry === value);

export type HardnessForceRangeStep = "force-range" | "force-range-items";
export const isHardnessForceRangeStep = (value: unknown): value is HardnessForceRangeStep =>
  value === "force-range" || value === "force-range-items";

export const HARDNESS_TOOLING_OPTIONS = [
  { id: "accessory", label: "Accessory" },
  { id: "blocks", label: "Blocks" },
  { id: "indenters", label: "Indenters" },
  { id: "packing", label: "Packing" },
  { id: "software", label: "Software" },
  { id: "table", label: "Table" },
  { id: "verification", label: "Verification" },
] as const;
export type HardnessToolingOption = typeof HARDNESS_TOOLING_OPTIONS[number]["id"];
export const isHardnessToolingOption = (value: unknown): value is HardnessToolingOption =>
  HARDNESS_TOOLING_OPTIONS.some((entry) => entry.id === value);
export const hardnessToolingLabel = (option: HardnessToolingOption) =>
  HARDNESS_TOOLING_OPTIONS.find((entry) => entry.id === option)!.label;
export const hardnessToolingHref = (option: HardnessToolingOption) =>
  `/quote/tooling-accessories?section=${option}`;

export function hasQuotedHardnessMachine(items: QuoteItem[], subclass: string | null, systemNumber: number | null) {
  return isHardnessSubclass(subclass) && items.some((item) =>
    item.source?.kind === "machine" &&
    item.source.quoteType === "new-system" &&
    item.source.classification1 === HARDNESS_SYSTEM &&
    item.source.classification3 === subclass &&
    quoteItemSystemNumber(item) === systemNumber
  );
}
