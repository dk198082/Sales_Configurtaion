export const SOFTWARE_OPTIONS = [
  { id: "single-machine", title: "Single Machine", itemNumber: "21001197" },
  { id: "multiple-machine", title: "Multiple Machine", itemNumber: "21001199" },
  { id: "add-on", title: "Add-On for Existing", itemNumber: "21001198" },
] as const;

export const SOFTWARE_LICENSE_ITEMS = SOFTWARE_OPTIONS.map((option) => option.itemNumber);

export function hasQuotedSoftwareLicense(
  items: readonly { itemNumber: string; systemNumber?: number | null }[],
  systemNumber?: number | null,
): boolean {
  return items.some((item) =>
    (SOFTWARE_LICENSE_ITEMS as readonly string[]).includes(item.itemNumber) &&
    (systemNumber != null ? item.systemNumber === systemNumber : true),
  );
}

export const COMPUTER_SYSTEM_ITEMS = ["21001205", "21001207", "21001206", "21001201", "21001202"] as const;

export const SOFTWARE_CATALOG_CLASSIFICATIONS = {
  "software-libraries": "Horiz-LIB",
  "software-afms": "Horiz-AFM",
  "computer-system": "CPTRHardw",
} as const;
export type SoftwareCatalogStepId = keyof typeof SOFTWARE_CATALOG_CLASSIFICATIONS;
export const isSoftwareCatalogStep = (step: unknown): step is SoftwareCatalogStepId =>
  typeof step === "string" && Object.hasOwn(SOFTWARE_CATALOG_CLASSIFICATIONS, step);
export const softwareCatalogFilters = (step: SoftwareCatalogStepId): Record<string, string> => step === "computer-system"
  ? { salesClassification2: "=CPTRHardw" }
  : { salesClassification3: `=${SOFTWARE_CATALOG_CLASSIFICATIONS[step]}` };

export const SOFTWARE_STEPS = [
  { id: "software-license", title: "Select Software" },
  { id: "software-libraries", title: "Add Libraries" },
  { id: "software-afms", title: "Add AFMs" },
  { id: "computer-system", title: "Include Computer System?" },
  { id: "service-calibration", title: "Include Service Calibration?" },
  { id: "order-details", title: "Order Details" },
  { id: "review", title: "Review Proposal" },
] as const;

// Both quote paths derive their software catalog stages from this same sequence.
export const SOFTWARE_CATALOG_STEPS = SOFTWARE_STEPS.filter(
  (step): step is Extract<typeof SOFTWARE_STEPS[number], { id: SoftwareCatalogStepId }> => isSoftwareCatalogStep(step.id),
);

export type SoftwareStepId = typeof SOFTWARE_STEPS[number]["id"];
export const isSoftwareStep = (step: unknown): step is SoftwareStepId =>
  SOFTWARE_STEPS.some((entry) => entry.id === step);

const SOFTWARE_EXTENSION_STEPS = new Set<string>(["software-libraries", "software-afms"]);

export function softwareStepNavigation(step: SoftwareStepId, includeOrderDetails = true) {
  const steps = includeOrderDetails ? SOFTWARE_STEPS : SOFTWARE_STEPS.filter((entry) => entry.id !== "order-details");
  const index = steps.findIndex((entry) => entry.id === step);
  let number = 0;
  for (let i = 0; i <= index; i++) {
    if (!SOFTWARE_EXTENSION_STEPS.has(steps[i]!.id)) number++;
  }
  return {
    number,
    title: steps[index]!.title,
    back: index === 0 ? "/quote/type" : `/quote/${steps[index - 1]!.id}`,
    next: index < steps.length - 1 ? `/quote/${steps[index + 1]!.id}` : null,
    nextTitle: steps[index + 1]?.title,
  };
}
