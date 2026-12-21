export const MFI_CATEGORIES = [
  { id: "tooling-accessory", label: "Tooling/Accessory", catalog: "Tooling / Accessory", options: ["Tool", "Weight", "Accessory"] },
  { id: "consumables", label: "Consumables", catalog: "Consumables", options: ["Orifice", "Tool", "PistonFoot", "Misc", "Accessory"] },
] as const;
export type MfiCategory = typeof MFI_CATEGORIES[number]["id"];
export type MfiSc2 = typeof MFI_CATEGORIES[number]["options"][number];
export const isMfiCategory = (value: unknown): value is MfiCategory => MFI_CATEGORIES.some((c) => c.id === value);
export const mfiCategory = (id: MfiCategory) => MFI_CATEGORIES.find((c) => c.id === id)!;
export const isMfiSc2 = (category: MfiCategory, value: unknown): value is MfiSc2 =>
  mfiCategory(category).options.some((option) => option === value);
export const mfiToolingHref = (category: MfiCategory, sc2?: MfiSc2) =>
  `/quote/tooling-accessories?category=${category}${sc2 ? `&section=${encodeURIComponent(sc2)}` : ""}`;
export const mfiToolingFilters = (category: MfiCategory, sc2: MfiSc2) => ({
  salesClassification1: "=MFI", itemCategory: `=${mfiCategory(category).catalog}`, salesClassification2: `=${sc2}`,
});
