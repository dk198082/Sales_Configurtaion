// Generated from L_SL_ST_Tooling_Models_withInclude_12_16_26 spreadsheet.
export type ModelToolingGroup = "l-series" | "sl-series" | "st-series" | "tooling-only-sc2";

export const MODEL_TOOLING_SC2: Record<ModelToolingGroup, readonly string[]> = {
  "l-series": ["Bollrd Gps", "Compress", "Flexure", "Friction", "Gen Grips", "LASER", "Load Cells", "LongTravel", "Peel Test", "Pneu Grips", "Pneumatic", "Ring", "Roller", "Vice Grips", "Wedge Grp"],
  "sl-series": ["Auto Ext", "AutoExtAcc", "Clam Shell", "Compress", "Config", "Controller", "FastTool", "Flexure", "Gen Grips", "Grip Adpt", "Grips", "HghTmpExt", "InHeadGrps", "Knife Edge", "LASER", "Load Cells", "LongTravel", "LVDT-Metrc", "Misc", "Protective", "Punch&Gage", "Shear", "SignalCond", "Sliding Bk", "Spher Assy", "SplitSpool", "Strain", "Strain Gag", "Strain_U", "StrainSTL", "StrnGgMisc", "Thd Hold", "Transverse", "Video", "Wedge Grp", "Wood"],
  "st-series": ["Accessory", "Adapter", "Auto Ext", "AutoExtAcc", "Bollrd Gps", "Cables", "Cal Equip", "Clam Shell", "Compress", "Comprsomtr", "Config", "Controller", "Cutter", "FastTool", "Flexure", "Friction", "Gauge", "Gen Grips", "Grip Adpt", "Grips", "HghTmpExt", "Hyd Grips", "HydGrpAcc", "InHeadGrps", "InstronCmp", "Knife Edge", "LASER", "Load Cells", "LongTravel", "LVDT", "LVDT's", "LVDT-Metrc", "Medical", "MFA", "Misc", "OpticalExt", "Peel", "Peel Test", "Pneu Grips", "Pneumatic", "Protective", "Punch&Gage", "Punct&Brst", "Ring", "Roller", "Shear", "SignalCond", "Software", "Soother", "Spher Assy", "SplitBolrd", "SplitSpool", "Strain", "Strain Gag", "Strain_U", "StrainSTL", "StrnGgMisc", "Test Piece", "Textiles", "Transverse", "Vice Grips", "Video", "Wedge Grp", "Wood", "Zip Test"],
  "tooling-only-sc2": ["Accessory", "Bollrd Gps", "Cables", "Cal Equip", "Clam Shell", "Compress", "Comprsomtr", "Config", "Controller", "Cutter", "FastTool", "Flexure", "Friction", "Gen Grips", "Grip Adpt", "Grips", "Hyd Grips", "HydGrpAcc", "InHeadGrps", "InstronCmp", "Load Cells", "Medical", "Peel", "Peel Test", "Pneu Grips", "Pneumatic", "Protective", "Punch&Gage", "Punct&Brst", "Ring", "Roller", "Shear", "Sliding Bk", "Soother", "Spher Assy", "SplitBolrd", "SplitSpool", "Test Piece", "Textiles", "Thd Hold", "Transverse", "Vice Grips", "Wedge Grp", "Wood", "Zip Test"],
};

export const SYSTEM_TO_TOOLING_GROUP = {
  "L-Series": "l-series",
  "SL-Series": "sl-series",
  "ST-Series": "st-series",
} as const;
export type ModelToolingSystem = keyof typeof SYSTEM_TO_TOOLING_GROUP;
export function isModelToolingSystem(value: string | null | undefined): value is ModelToolingSystem {
  return value === "L-Series" || value === "SL-Series" || value === "ST-Series";
}
export function isModelToolingSc2(group: ModelToolingGroup, sc2: unknown): sc2 is string {
  return typeof sc2 === "string" && MODEL_TOOLING_SC2[group].includes(sc2);
}
export const modelToolingHref = (sc2: string) => `/quote/tooling-accessories?sc2=${encodeURIComponent(sc2)}`;
export const toolingOnlySc2Href = (sc2: string) => `/quote/tooling-accessories?group=sc2&sc2=${encodeURIComponent(sc2)}`;
