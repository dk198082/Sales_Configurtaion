import type { QuoteFlowState } from "./quote-flow";

export type TimelineStep = {
  id: string;
  label: string;
  stepNumber: number;
  matches?: readonly string[];
};

export type QuoteTimelineModel = {
  pathLabel: string;
  steps: readonly TimelineStep[];
  activeIndex: number;
};

const NEW_SYSTEM_STEPS: readonly TimelineStep[] = [
  { id: "classification", label: "Select System", stepNumber: 1, matches: ["classification", "classification3", "next", "notcher", "notcher-items", "concrete-base"] },
  { id: "tooling-accessories", label: "Tooling / Accessories", stepNumber: 2 },
  { id: "software", label: "Software", stepNumber: 3, matches: ["software", "software-libraries", "software-afms"] },
  { id: "computer-system", label: "Computer System", stepNumber: 4 },
  { id: "service-calibration", label: "Service Calibration", stepNumber: 5 },
  { id: "another-system", label: "Add Another System", stepNumber: 6 },
  { id: "order-details", label: "Order Details", stepNumber: 7 },
  { id: "review", label: "Review Proposal", stepNumber: 8 },
];

const TOOLING_ONLY_STEPS: readonly TimelineStep[] = [
  { id: "tooling-accessories", label: "Tooling / Accessories", stepNumber: 1 },
  { id: "software", label: "Software", stepNumber: 2, matches: ["software", "software-libraries", "software-afms"] },
  { id: "computer-system", label: "Computer System", stepNumber: 3 },
  { id: "service-calibration", label: "Service Calibration", stepNumber: 4 },
  { id: "order-details", label: "Order Details", stepNumber: 5 },
  { id: "review", label: "Review Proposal", stepNumber: 6 },
];

const SOFTWARE_ONLY_STEPS: readonly TimelineStep[] = [
  { id: "software-license", label: "Software", stepNumber: 1, matches: ["software-license", "software-libraries", "software-afms"] },
  { id: "computer-system", label: "Computer System", stepNumber: 2 },
  { id: "service-calibration", label: "Service Calibration", stepNumber: 3 },
  { id: "order-details", label: "Order Details", stepNumber: 4 },
  { id: "review", label: "Review Proposal", stepNumber: 5 },
];

const TEMPLATE_LOAD_STEPS: readonly TimelineStep[] = [
  { id: "template", label: "Select Template", stepNumber: 1 },
  { id: "order-details", label: "Order Details", stepNumber: 2 },
  { id: "review", label: "Review Proposal", stepNumber: 3 },
];

export function routeStepFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith("/quote/")) return undefined;
  const segment = pathname.slice("/quote/".length).split("/")[0]?.split("?")[0];
  return segment || undefined;
}

export function getQuoteTimeline(
  quoteType: string | null | undefined,
  flow: QuoteFlowState,
  routeStep: string | undefined,
  hasSystems = false,
): QuoteTimelineModel | null {
  if (!routeStep) return null;

  let pathLabel: string;
  let steps: readonly TimelineStep[];

  if (flow.kind === "template-load" && !(hasSystems && routeStep !== "template")) {
    pathLabel = "Template Proposal";
    steps = TEMPLATE_LOAD_STEPS;
  } else if (quoteType === "new-system" || (flow.kind === "template-load" && hasSystems)) {
    pathLabel = "New System";
    steps = NEW_SYSTEM_STEPS;
  } else if (quoteType === "tooling-accessories") {
    pathLabel = "Tooling / Accessories Only";
    steps = TOOLING_ONLY_STEPS;
  } else if (quoteType === "software") {
    pathLabel = "Software Only";
    steps = SOFTWARE_ONLY_STEPS;
  } else {
    return null;
  }

  if (flow.kind === "template-create") {
    steps = steps
      .filter((step) => step.id !== "order-details")
      .map((step, index) => ({ ...step, stepNumber: index + 1 }));
  }

  const activeIndex = steps.findIndex((step) =>
    step.matches ? step.matches.includes(routeStep) : step.id === routeStep,
  );
  if (activeIndex === -1) return null;

  return { pathLabel, steps, activeIndex };
}

export function isTimelineStepSelectable(
  step: TimelineStep,
  index: number,
  activeIndex: number,
  quoteType: string | null | undefined,
  flow: QuoteFlowState,
  classification: string | null | undefined,
  classification3: string | null | undefined,
  hasSystems = false,
  hasActiveSystem = hasSystems,
): boolean {
  if (index <= activeIndex) return true;
  const usesNewSystem = quoteType === "new-system" || (flow.kind === "template-load" && hasSystems);
  if (!usesNewSystem) return true;
  if (step.id === "classification") return true;
  if (step.id === "order-details" || step.id === "review") return hasSystems;
  return hasActiveSystem && (flow.kind === "template-load" || (!!classification && !!classification3));
}
