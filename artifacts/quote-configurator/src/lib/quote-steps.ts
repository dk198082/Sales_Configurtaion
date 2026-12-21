import { SOFTWARE_CATALOG_STEPS, SOFTWARE_STEPS } from "./quote-software";
import type { MachineQuoteType } from "./quote-items";

const PRE_SETTINGS_STEPS = new Set(["source", "template", "previous", "type", "line-options", "eto"]);

export function canSwitchQuoteSystems(quoteType: string | null, step: string | undefined, _lineOptionsComplete: boolean, _templateLoad = false) {
  return quoteType === "new-system" && !!step && !PRE_SETTINGS_STEPS.has(step);
}

export function canShowQuoteSettings(quoteType: string | null, step: string | undefined, templateLoad = false) {
  if (!step || PRE_SETTINGS_STEPS.has(step)) return false;
  return templateLoad || quoteType === "new-system" || quoteType === "tooling-accessories" || quoteType === "software";
}

export function quoteTypeStartHref(type: MachineQuoteType | "software") {
  return type === "software" ? "/quote/software-license" : type === "tooling-accessories" ? "/quote/tooling-accessories" : type === "eto" ? "/quote/eto" : "/quote/classification";
}

export const QUOTE_SOURCES = [
  { id: "new", title: "Create a New Proposal", href: "/quote/type", disabled: false },
  { id: "template", title: "Select From Existing Template", href: "/quote/template", disabled: false },
  { id: "previous", title: "Select From Previous Proposal", href: "/quote/previous", disabled: false },
] as const;

export const QUOTE_LATER_STEPS = [
  { id: "tooling-accessories", title: "Select Tooling/Accessories" },
  { id: "software", title: "Include Software?" },
  ...SOFTWARE_CATALOG_STEPS,
  { id: "service-calibration", title: "Include Service Calibration?" },
  { id: "another-system", title: "Add Another System?" },
  { id: "order-details", title: "Order Details" },
  { id: "review", title: "Review Proposal" },
] as const;

export type LaterQuoteStep = typeof QUOTE_LATER_STEPS[number];

const LATER_EXTENSION_STEPS = new Set<string>(["software-libraries", "software-afms"]);

export function quoteStepNavigation(
  step?: LaterQuoteStep,
  offset = 0,
  firstBack = "/quote/next",
  includeContinueStep = true,
  includeOrderDetails = true,
) {
  const steps = QUOTE_LATER_STEPS.filter((entry) =>
    (includeContinueStep || entry.id !== "another-system") &&
    (includeOrderDetails || entry.id !== "order-details"),
  );
  const index = steps.findIndex((entry) => entry.id === step?.id);
  let nonExtensionBefore = 0;
  for (let i = 0; i <= index; i++) {
    if (!LATER_EXTENSION_STEPS.has(steps[i]!.id)) nonExtensionBefore++;
  }
  const number = index < 0 ? 2 + offset : nonExtensionBefore + 2 + offset;
  return {
    number,
    back: index <= 0 ? firstBack : `/quote/${steps[index - 1]!.id}`,
    next: index >= 0 && index < steps.length - 1 ? `/quote/${steps[index + 1]!.id}` : null,
    nextTitle: index >= 0 ? (steps[index + 1]?.title ?? null) : null,
  };
}

