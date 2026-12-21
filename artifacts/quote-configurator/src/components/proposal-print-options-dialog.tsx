import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ProposalPrintOptions = {
  showNetOnly: boolean;
  printDiscount: boolean;
  printCommercialText: boolean;
  printOptionalItems: boolean;
};

function YesNoToggle({
  label,
  value,
  onChange,
  testIdPrefix,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  testIdPrefix: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-sm border border-border bg-muted/20 px-3.5 py-2.5">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-sm border border-border bg-background p-0.5">
        <button
          type="button"
          role="radio"
          aria-checked={value}
          data-testid={`${testIdPrefix}-yes`}
          onClick={() => onChange(true)}
          className={`h-7 min-w-[52px] cursor-pointer rounded-sm px-3 text-xs font-medium transition-colors ${
            value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Yes
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!value}
          data-testid={`${testIdPrefix}-no`}
          onClick={() => onChange(false)}
          className={`h-7 min-w-[52px] cursor-pointer rounded-sm px-3 text-xs font-medium transition-colors ${
            !value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          No
        </button>
      </div>
    </div>
  );
}

export function ProposalPrintOptionsDialog({
  open,
  initialOptions,
  confirmLabel = "Generate Proposal",
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  initialOptions: ProposalPrintOptions;
  confirmLabel?: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: (options: ProposalPrintOptions) => void;
}) {
  const [options, setOptions] = useState<ProposalPrintOptions>(initialOptions);

  useEffect(() => {
    if (open) {
      setOptions(initialOptions);
    }
  }, [open, initialOptions.showNetOnly, initialOptions.printDiscount, initialOptions.printCommercialText, initialOptions.printOptionalItems]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-proposal-print-options">
        <DialogHeader>
          <DialogTitle>Proposal Print Options</DialogTitle>
          <DialogDescription>
            Choose what to include in the proposal report before printing.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 py-1">
          <YesNoToggle
            label="Show Net Only"
            value={options.showNetOnly}
            onChange={(next) =>
              setOptions((prev) => ({
                ...prev,
                showNetOnly: next,
                printDiscount: next ? false : prev.printDiscount,
              }))
            }
            testIdPrefix="option-show-net-only"
          />
          <YesNoToggle
            label="Print Discount"
            value={options.printDiscount}
            onChange={(next) =>
              setOptions((prev) => ({
                ...prev,
                printDiscount: next,
                showNetOnly: next ? false : prev.showNetOnly,
              }))
            }
            testIdPrefix="option-print-discount"
          />
          <YesNoToggle
            label="Print Commercial Text"
            value={options.printCommercialText}
            onChange={(next) => setOptions((prev) => ({ ...prev, printCommercialText: next }))}
            testIdPrefix="option-print-commercial-text"
          />
          <YesNoToggle
            label="Print Optional Item"
            value={options.printOptionalItems}
            onChange={(next) => setOptions((prev) => ({ ...prev, printOptionalItems: next }))}
            testIdPrefix="option-print-optional"
          />
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-9 cursor-pointer items-center rounded-sm border border-border px-4 text-sm font-medium text-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="button-confirm-print-options"
            onClick={() => onConfirm(options)}
            className="inline-flex h-9 cursor-pointer items-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {confirmLabel}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
