import { Link, useLocation } from "wouter";
import { Check } from "lucide-react";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { getQuoteTimeline, isTimelineStepSelectable, routeStepFromPath } from "@/lib/quote-timeline";

export function QuoteTimeline() {
  const { quote, quoteType, flow, classification, classification3 } = useQuoteDraft();
  const [location] = useLocation();
  const hasSystems = quote.items.some((item) => item.systemNumber !== null);
  const hasActiveSystem = quote.activeSystemNumber != null
    ? quote.items.some((item) => item.systemNumber === quote.activeSystemNumber)
    : hasSystems;
  const timeline = getQuoteTimeline(quoteType, flow, routeStepFromPath(location), hasSystems);
  if (!timeline) return null;

  const { steps, activeIndex, pathLabel } = timeline;

  return (
    <nav
      aria-label={`${pathLabel} progress`}
      data-testid="quote-path-timeline"
      className="mb-6 w-full rounded-md border border-border bg-card px-4 py-3 overflow-x-auto"
    >
      <ol className="flex items-start min-w-max lg:min-w-0 lg:w-full">
        {steps.map((step, index) => {
          const completed = index < activeIndex;
          const current = index === activeIndex;
          const isFirst = index === 0;
          const isLast = index === steps.length - 1;
          const leftDone = index <= activeIndex;
          const rightDone = index < activeIndex;
          const selectable = isTimelineStepSelectable(step, index, activeIndex, quoteType, flow, classification, classification3, hasSystems, hasActiveSystem);
          const href = `/quote/${step.id}`;

          const content = (
            <>
              <div className="relative flex w-full items-center justify-center h-6">
                {!isFirst && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 right-1/2 top-1/2 -translate-y-1/2 h-[2px] ${leftDone ? "bg-primary" : "bg-border"}`}
                  />
                )}
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-1/2 right-0 top-1/2 -translate-y-1/2 h-[2px] ${rightDone ? "bg-primary" : "bg-border"}`}
                  />
                )}
                <span
                  className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold transition-colors ${
                    completed
                      ? "bg-primary text-primary-foreground group-hover:bg-primary/90"
                      : current
                        ? "border-2 border-accent bg-card text-accent ring-2 ring-accent/20"
                        : selectable
                          ? "border border-border bg-card text-muted-foreground group-hover:border-primary/60 group-hover:text-foreground"
                          : "border border-border/70 bg-muted/40 text-muted-foreground/60"
                  }`}
                >
                  {completed ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : String(step.stepNumber).padStart(2, "0")}
                </span>
              </div>
              <span
                className={`mt-1.5 text-[11px] leading-tight transition-colors ${
                  current
                    ? "font-semibold text-foreground"
                    : completed
                      ? "font-medium text-foreground/80 group-hover:text-foreground"
                      : selectable
                        ? "text-muted-foreground group-hover:text-foreground"
                        : "text-muted-foreground/60"
                }`}
              >
                {step.label}
              </span>
            </>
          );

          return (
            <li
              key={step.id}
              data-testid={`timeline-step-${step.id}`}
              aria-current={current ? "step" : undefined}
              className="relative flex flex-1 min-w-[84px] lg:min-w-0 flex-col items-center text-center"
            >
              {selectable ? (
                <Link
                  href={href}
                  data-testid={`timeline-link-${step.id}`}
                  aria-current={current ? "step" : undefined}
                  className="group flex w-full flex-col items-center px-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {content}
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  title="Select a system first"
                  className="flex w-full cursor-not-allowed flex-col items-center px-1"
                >
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
