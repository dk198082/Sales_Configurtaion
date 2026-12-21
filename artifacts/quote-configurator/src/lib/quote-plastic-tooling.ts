export const PLASTIC_TOOLING_OPTIONS = [
  { id: "tup", label: "Tup" }, { id: "weight", label: "Weight" },
  { id: "anvils", label: "Anvils" }, { id: "tool", label: "Tool" },
  { id: "accessory", label: "Accessory" }, { id: "cutter", label: "Cutter" },
] as const;
export type PlasticToolingOption = typeof PLASTIC_TOOLING_OPTIONS[number]["id"];
export const isPlasticToolingOption = (value: unknown): value is PlasticToolingOption =>
  PLASTIC_TOOLING_OPTIONS.some((option) => option.id === value);
export const plasticToolingLabel = (option: PlasticToolingOption) => PLASTIC_TOOLING_OPTIONS.find((entry) => entry.id === option)!.label;
export const plasticToolingHref = (option: PlasticToolingOption) => `/quote/tooling-accessories?section=${option}`;
