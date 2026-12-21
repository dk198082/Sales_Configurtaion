import { useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { QuoteItem } from "@/lib/quote-items";
import { quoteDiscountLabel } from "@/lib/quote-discounts";
import { quoteItemSystemNumber } from "@/lib/quote-systems";

export function QuoteRemoveButton({ item, onRemove, className, disabled, children = "Remove" }: {
  item: QuoteItem;
  onRemove: (item: QuoteItem) => boolean;
  className?: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const number = quoteItemSystemNumber(item);
  const label = `${item.itemNumber}${item.configurationCode ? ` configuration ${item.configurationCode}` : ""}${number ? ` in System ${number}` : ""}`;
  return (
    <AlertDialog onOpenChange={() => setError(null)}>
      <AlertDialogTrigger asChild>
        <button type="button" disabled={disabled} aria-label={`Remove ${label}`} className={className}>{children}</button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you sure you want to Remove?</AlertDialogTitle>
          <AlertDialogDescription>
            Remove {label} from this quote? Quantity: {item.quantity}. Discount: {quoteDiscountLabel(item.discount)}. Optional: {item.optional ? "Yes" : "No"}.
            Other quote lines will not be changed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(event) => {
              if (!onRemove(item)) {
                event.preventDefault();
                setError("This line could not be removed. Your quote has not changed. Please check browser storage and try again.");
              }
            }}>Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
