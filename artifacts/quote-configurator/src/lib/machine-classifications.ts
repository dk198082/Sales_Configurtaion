import type { PartSummary } from "@workspace/api-client-react";
import { isImpactFamily, PLAS_IMPAC } from "./plas-impac";

const SYSTEM_TYPE_ORDER = [
  "SL-Series", "ST-Series", "MFI", "L-Series", "Met-Impact", PLAS_IMPAC,
  "HDT", "Horizontal", "Torsion", "Hardness", "Retrofit",
];

export function systemTypeLabel(classification1: string): string {
  return classification1 === PLAS_IMPAC ? "Plas-Impact" : classification1;
}

export function sortSystemTypeOptions<T extends { label: string }>(options: readonly T[]): T[] {
  const rank = (value: string) => {
    const index = SYSTEM_TYPE_ORDER.indexOf(value);
    return index < 0 ? SYSTEM_TYPE_ORDER.length : index;
  };
  return [...options].sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label));
}

export function machineSelectionTitle(classification1: string | null): string {
  if (classification1 === PLAS_IMPAC) return "Select Impact Tester";
  const name = classification1 === "MFI" ? "Melt Flow Indexer" : classification1 || "System";
  return `Select ${name}`;
}

const SERIES_ORDERS = new Map<string, string[]>([
  ["MFI", ["MP1200MAN", "MP1200MWLD", "MP1200ETO", "MP1500"]],
  ["SL-Series", ["300SL", "600SL", "1000SL", "2000SL", "3000SL"]],
  ["L-Series", ["5KL", "10KL", "25KL", "50KL"]],
  ["ST-Series", ["1ST", "5ST", "10ST", "25ST", "50ST", "100ST", "150ST", "300ST"]],
]);

export function sortMachineClassification3Options(options: string[], classification1: string): string[] {
  const order = SERIES_ORDERS.get(classification1) ?? [];
  const rank = (value: string) => {
    const index = order.indexOf(value);
    return index < 0 ? order.length : index;
  };
  return [...options].sort((a, b) =>
    rank(a) - rank(b) || a.localeCompare(b),
  );
}

export function machineClassification3Choices(options: string[], classification1: string): string[] {
  return sortMachineClassification3Options(classification1 === PLAS_IMPAC ? options.filter(isImpactFamily) : options, classification1);
}

export function machinePartFilters(classification1: string, classification3?: string | null): Record<string, string> {
  return {
    salesClassification1: `=${classification1}`,
    salesClassification2: "=Machine",
    ...(classification3 != null ? { salesClassification3: `=${classification3}` } : {}),
  };
}

export function machineClassification3Options(parts: PartSummary[], classification1: string): string[] {
  return machineClassification3Choices([...new Set(parts
    .filter((part) => part.salesClassification1 === classification1 && part.salesClassification2 === "Machine")
    .map((part) => part.salesClassification3)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0),
  )], classification1);
}
