import { ArrowDown, ArrowUp } from "lucide-react";

export function TemplateLineOrderControls({ index, count, label, onMove }: {
  index: number; count: number; label: string; onMove: (direction: -1 | 1) => void;
}) {
  const buttonClass = "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm border border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30";
  return <div className="inline-flex shrink-0 gap-1">
    <button type="button" data-testid="button-template-line-up" aria-label={`Move line ${index + 1}: ${label} up`}
      title="Move line up" disabled={index === 0} onClick={() => onMove(-1)} className={buttonClass}>
      <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
    <button type="button" data-testid="button-template-line-down" aria-label={`Move line ${index + 1}: ${label} down`}
      title="Move line down" disabled={index === count - 1} onClick={() => onMove(1)} className={buttonClass}>
      <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  </div>;
}
