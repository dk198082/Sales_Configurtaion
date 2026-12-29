import type { PartPlacementInput } from "@workspace/api-client-react";
import { EXTENSOMETER_PAGES } from "./quote-tooling";

export type PlacementPath = PartPlacementInput["quotePath"];
export type PlacementStep = PartPlacementInput["step"];

export const PLACEMENT_PATHS: { id: PlacementPath; label: string }[] = [
  { id: "new-system", label: "New System" },
  { id: "tooling-only", label: "Tooling/Accessories Only" },
  { id: "software-only", label: "Software Only" },
];

/** Step numbers mirror each quoting path's on-screen numbering. */
export const PLACEMENT_STEPS: Record<PlacementPath, { id: PlacementStep; number: number; label: string }[]> = {
  "new-system": [
    { id: "machine", number: 1, label: "Select [System Type]" },
    { id: "notcher", number: 1, label: "Select Notcher" },
    { id: "tooling", number: 2, label: "Select Tooling/Accessories" },
    { id: "tooling-hdt-weight", number: 2, label: "HDT Tooling/Accessories · Weight" },
    { id: "tooling-hdt-accessory", number: 2, label: "HDT Tooling/Accessories · Accessory" },
    { id: "tooling-plastic-tup", number: 2, label: "Plastic Impact Tooling/Accessories · Tup" },
    { id: "tooling-plastic-weight", number: 2, label: "Plastic Impact Tooling/Accessories · Weight" },
    { id: "tooling-plastic-anvils", number: 2, label: "Plastic Impact Tooling/Accessories · Anvils" },
    { id: "tooling-plastic-tool", number: 2, label: "Plastic Impact Tooling/Accessories · Tool" },
    { id: "tooling-plastic-accessory", number: 2, label: "Plastic Impact Tooling/Accessories · Accessory" },
    { id: "tooling-plastic-cutter", number: 2, label: "Plastic Impact Tooling/Accessories · Cutter" },
    { id: "tooling-horizontal", number: 2, label: "Horizontal Tooling/Accessories" },
    { id: "tooling-torsion", number: 2, label: "Torsion Tooling/Accessories" },
    { id: "metals-impact-base", number: 1, label: "Metals Impact · Include Concrete Base" },
    { id: "tooling-metals-impact", number: 2, label: "Metals Impact Tooling/Accessories" },
    { id: "tooling-mfi-tooling-accessory-tool", number: 2, label: "MFI · Tooling/Accessory · Tool" },
    { id: "tooling-mfi-tooling-accessory-weight", number: 2, label: "MFI · Tooling/Accessory · Weight" },
    { id: "tooling-mfi-tooling-accessory-accessory", number: 2, label: "MFI · Tooling/Accessory · Accessory" },
    { id: "tooling-mfi-consumables-orifice", number: 2, label: "MFI · Consumables · Orifice" },
    { id: "tooling-mfi-consumables-tool", number: 2, label: "MFI · Consumables · Tool" },
    { id: "tooling-mfi-consumables-pistonfoot", number: 2, label: "MFI · Consumables · PistonFoot" },
    { id: "tooling-mfi-consumables-misc", number: 2, label: "MFI · Consumables · Misc" },
    { id: "tooling-mfi-consumables-accessory", number: 2, label: "MFI · Consumables · Accessory" },
    { id: "tooling-l-series", number: 2, label: "L-Series Tooling/Accessories" },
    { id: "tooling-sl-series", number: 2, label: "SL-Series Tooling/Accessories" },
    { id: "tooling-st-series", number: 2, label: "ST-Series Tooling/Accessories" },
    { id: "hardness-force-range", number: 1, label: "Hardness · Force Range Extension" },
    { id: "tooling-hardness-accessory", number: 2, label: "Hardness Tooling/Accessories · Accessory" },
    { id: "tooling-hardness-blocks", number: 2, label: "Hardness Tooling/Accessories · Blocks" },
    { id: "tooling-hardness-indenters", number: 2, label: "Hardness Tooling/Accessories · Indenters" },
    { id: "tooling-hardness-packing", number: 2, label: "Hardness Tooling/Accessories · Packing" },
    { id: "tooling-hardness-software", number: 2, label: "Hardness Tooling/Accessories · Software" },
    { id: "tooling-hardness-table", number: 2, label: "Hardness Tooling/Accessories · Table" },
    { id: "tooling-hardness-verification", number: 2, label: "Hardness Tooling/Accessories · Verification" },
    { id: "software-license", number: 3, label: "Select Software" },
    { id: "software-libraries", number: 3, label: "Add Libraries" },
    { id: "software-afms", number: 3, label: "Add AFMs" },
    { id: "computer-system", number: 4, label: "Select Computer System" },
  ],
  "tooling-only": [
    { id: "tooling", number: 1, label: "Select Tooling/Accessories" },
    { id: "tooling-misc", number: 1, label: "Tooling/Accessories · Misc" },
    { id: "tooling-only-sc2", number: 1, label: "Tooling/Accessories · Sub-Class" },
    { id: "tooling-chambers-machines", number: 1, label: "Chambers&Furnaces · Machines" },
    { id: "tooling-chambers-accessories", number: 1, label: "Chambers&Furnaces · Tooling / Accessory" },
    ...EXTENSOMETER_PAGES.map((page) => ({
      id: `tooling-extensometers-${page.id}` as const, number: 1, label: `Extensometers · ${page.label}`,
    })),
    { id: "software-license", number: 2, label: "Select Software" },
    { id: "software-libraries", number: 2, label: "Add Libraries" },
    { id: "software-afms", number: 2, label: "Add AFMs" },
    { id: "computer-system", number: 3, label: "Select Computer System" },
  ],
  "software-only": [
    { id: "software-license", number: 1, label: "Select Software" },
    { id: "software-libraries", number: 1, label: "Add Libraries" },
    { id: "software-afms", number: 1, label: "Add AFMs" },
    { id: "computer-system", number: 2, label: "Select Computer System" },
  ],
};

export const pathLabel = (path: PlacementPath) => PLACEMENT_PATHS.find((p) => p.id === path)?.label ?? path;

export function stepLabel(path: PlacementPath, step: PlacementStep, systemType?: string | null) {
  const entry = PLACEMENT_STEPS[path]?.find((s) => s.id === step);
  if (!entry) return step;
  const label = step === "machine" ? `Select ${systemType === "MFI" ? "Melt Flow Indexer" : systemType === "Plas-Impac" ? "Impact Tester" : systemType || "System"}` : entry.label;
  return `Step ${String(entry.number).padStart(2, "0")} · ${label}`;
}

const pathRank = (path: PlacementPath) => PLACEMENT_PATHS.findIndex((p) => p.id === path);
const stepRank = (path: PlacementPath, step: PlacementStep) => PLACEMENT_STEPS[path]?.findIndex((s) => s.id === step) ?? 99;
export function comparePlacements(a: PartPlacementInput, b: PartPlacementInput) {
  return pathRank(a.quotePath) - pathRank(b.quotePath) || stepRank(a.quotePath, a.step) - stepRank(b.quotePath, b.step)
    || (a.systemType ?? "").localeCompare(b.systemType ?? "") || (a.modelType ?? "").localeCompare(b.modelType ?? "");
}
