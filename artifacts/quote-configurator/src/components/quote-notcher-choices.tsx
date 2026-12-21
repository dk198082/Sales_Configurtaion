import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";

type Props = {
  onInclude: (value: boolean) => void;
};

type Choice = { id: string; title: string; caption?: string; onSelect: () => void };

const cardClass = "group text-left rounded-md border border-border bg-card p-6 min-h-[150px] flex flex-col justify-between gap-4 cursor-pointer transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function QuoteNotcherChoices({ onInclude }: Props) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);

  const choices: Choice[] = [
    { id: "option-include-notcher-yes", title: "Yes", caption: "Choose a Notcher to add", onSelect: () => onInclude(true) },
    { id: "option-include-notcher-no", title: "No", caption: "Continue to Tooling/Accessories", onSelect: () => onInclude(false) },
  ];

  return (
    <div role="group" aria-label="Include Notcher"
      className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
      {choices.map((choice, index) => (
        <button key={choice.id} ref={index === 0 ? firstRef : undefined} type="button"
          data-testid={choice.id} onClick={choice.onSelect} className={cardClass}>
          <span className="flex items-center justify-between gap-3">
            <span className="text-xl font-bold">{choice.title}</span>
            <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
          </span>
          {choice.caption && <span className="text-xs text-muted-foreground">{choice.caption}</span>}
        </button>
      ))}
    </div>
  );
}
