export const CHAMBER_CATEGORIES = [
  { id: "machines", label: "Machines" },
  { id: "accessories", label: "Tooling / Accessory" },
] as const;
export type ChamberCategory = typeof CHAMBER_CATEGORIES[number]["id"];
export const isChamberCategory = (value: unknown): value is ChamberCategory =>
  CHAMBER_CATEGORIES.some((entry) => entry.id === value);
export const chamberCategoryLabel = (value: ChamberCategory) => CHAMBER_CATEGORIES.find((entry) => entry.id === value)!.label;
export const chamberSelectionHref = (category: ChamberCategory) =>
  `/quote/tooling-accessories?group=chambers-furnaces&category=${category}`;

export const EXTENSOMETER_PAGES = [
  { id: "vector", label: "Vector" },
  { id: "clip-on", label: "Clip-On" },
  { id: "laser", label: "Laser" },
  { id: "long-travel", label: "LongTravel" },
  { id: "other-extensometers", label: "Other Extensometers" },
  { id: "misc-accs", label: "Misc Accs" },
] as const;
export type ExtensometerPage = typeof EXTENSOMETER_PAGES[number]["id"];
export const isExtensometerPage = (value: unknown): value is ExtensometerPage =>
  EXTENSOMETER_PAGES.some((entry) => entry.id === value);
export const extensometerPageLabel = (value: ExtensometerPage) => EXTENSOMETER_PAGES.find((entry) => entry.id === value)!.label;
export const VECTOR_SC3_ORDER = ["B080", "U070", "U200", "UVX3D", "Bracket", "Misc"] as const;
export const VECTOR_TWO_STAGE_SC3 = new Set<string>(["B080", "U070", "U200", "UVX3D"]);
export type VectorStage = "optical" | "accessories";
export const isVectorStage = (value: unknown): value is VectorStage => value === "optical" || value === "accessories";
export const isTwoStageVectorSc3 = (sc3: string | null | undefined): sc3 is string => !!sc3 && VECTOR_TWO_STAGE_SC3.has(sc3);
export function orderVectorSc3Options(values: readonly string[]): string[] {
  const rank = new Map<string, number>(VECTOR_SC3_ORDER.map((value, index) => [value, index]));
  return [...values].sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });
}
export function vectorSc3Filters(sc3: string, stage?: VectorStage): Record<string, string> {
  if (!isTwoStageVectorSc3(sc3)) return { salesClassification3: `=${sc3}` };
  return {
    salesClassification3: `=${sc3}`,
    salesClassification2: stage === "accessories" ? "!=OpticalExt" : "=OpticalExt",
  };
}
export const extensometerSelectionHref = (page: ExtensometerPage, sc3?: string, stage?: VectorStage) =>
  `/quote/tooling-accessories?group=extensometers&section=${page}${sc3 ? `&sc3=${encodeURIComponent(sc3)}` : ""}${stage ? `&stage=${stage}` : ""}`;

export const HDT_TOOLING_PAGES = [
  { id: "weight", label: "Weight" },
  { id: "accessory", label: "Accessory" },
] as const;
export type HdtToolingPage = typeof HDT_TOOLING_PAGES[number]["id"];
export const isHdtToolingPage = (value: unknown): value is HdtToolingPage =>
  HDT_TOOLING_PAGES.some((entry) => entry.id === value);
export const hdtToolingLabel = (page: HdtToolingPage) => HDT_TOOLING_PAGES.find((entry) => entry.id === page)!.label;
// The supplied HDT Page assignments exactly match SC2, under SC1 HDT.
export const hdtToolingFilters = (page: HdtToolingPage) => ({
  salesClassification1: "=HDT", salesClassification2: `=${hdtToolingLabel(page)}`,
});
export const hdtToolingHref = (page: HdtToolingPage) => `/quote/tooling-accessories?section=${page}`;

export const horizontalToolingFilters = () => ({
  salesClassification1: "=Horizontal", itemCategory: "=Tooling / Accessory",
});
export const torsionToolingFilters = () => ({
  salesClassification1: "=Torsion", itemCategory: "=Tooling / Accessory",
});
