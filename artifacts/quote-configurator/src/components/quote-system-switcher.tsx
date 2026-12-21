import { useState } from "react";
import { Plus, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { quoteItemSystemNumber, quoteSystemColor, quoteSystemNumbers } from "@/lib/quote-systems";

export function QuoteSystemSwitcher() {
  const { quote, priceListId, switchSystem, addSystem, deleteSystem, systemSwitchingEnabled = false } = useQuoteDraft();
  const [pending, setPending] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ number: number; lineCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!systemSwitchingEnabled || !priceListId || quote.activeSystemNumber == null) return null;
  const numbers = quote.systemNumbers ?? quoteSystemNumbers(quote.items, quote.activeSystemNumber, quote.reviewLayout);
  async function select(number: number) {
    setPending(number); setError(null);
    try {
      if (switchSystem) await switchSystem(number);
      else if (!quote.activateSystem(number)) throw new Error("This System could not be selected.");
    } catch (error) { setError(error instanceof Error ? error.message : "This System could not be selected."); }
    finally { setPending(null); }
  }
  function handleAddSystem() {
    setError(null);
    try {
      if (addSystem) addSystem();
      else if (!quote.startAnotherSystem()) throw new Error("Another System could not be started.");
    } catch (error) { setError(error instanceof Error ? error.message : "Another System could not be started."); }
  }
  function performDelete(number: number): boolean {
    setError(null);
    const ok = deleteSystem ? deleteSystem(number) : quote.deleteSystem(number);
    if (!ok) setError(`System ${number} could not be deleted. Your quote has not changed.`);
    return ok;
  }
  function requestDelete(number: number, lineCount: number) {
    setError(null);
    if (lineCount > 0) {
      setConfirmDelete({ number, lineCount });
      return;
    }
    performDelete(number);
  }
  return <div className="ml-auto">
    <nav aria-label="Quote Systems" data-testid="quote-system-switcher" className="flex flex-wrap items-center justify-end gap-2">
      <span className="mr-1 text-xs text-muted-foreground">Working on</span>
      {numbers.map((number) => {
        const active = number === quote.activeSystemNumber;
        const color = quoteSystemColor(number);
        const lineCount = quote.items.filter((item) => quoteItemSystemNumber(item) === number).length;
        const canDelete = numbers.length > 1 || lineCount > 0;
        return <div key={number}
          style={{ borderColor: color, color, backgroundColor: active ? `${color}18` : undefined }}
          className={`inline-flex items-stretch rounded-sm border ${active ? "ring-1 ring-current" : "bg-card"}`}>
          <button type="button" data-testid={`button-switch-system-${number}`}
            aria-pressed={active} disabled={pending !== null || active} onClick={() => select(number)}
            className={`cursor-pointer whitespace-nowrap py-1.5 pl-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${canDelete ? "pr-2" : "pr-3"} ${active ? "font-bold" : "font-medium hover:bg-muted"}`}>
            System {number}{active && <span className="sr-only"> (current)</span>}
          </button>
          {canDelete && (
            <button type="button" data-testid={`button-delete-system-${number}`}
              aria-label={`Delete System ${number}`} title={`Delete System ${number}`}
              disabled={pending !== null} onClick={() => requestDelete(number, lineCount)}
              style={{ borderColor: `${color}40` }}
              className="inline-flex cursor-pointer items-center justify-center border-l px-1.5 opacity-70 hover:bg-destructive/10 hover:text-destructive hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
              <X aria-hidden="true" className="h-3 w-3" />
            </button>
          )}
        </div>;
      })}
      <button type="button" data-testid="button-add-system" aria-label="Add another System" title="Add another System"
        disabled={pending !== null} onClick={handleAddSystem}
        className="inline-flex h-[30px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-sm border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </nav>
    {error && <p role="alert" className="mt-2 text-right text-xs text-destructive">{error}</p>}
    <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete System {confirmDelete?.number}?</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure? You are about to delete System {confirmDelete?.number} and all {confirmDelete?.lineCount} {confirmDelete?.lineCount === 1 ? "line" : "lines"} in it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(event) => {
              if (!confirmDelete) return;
              if (!performDelete(confirmDelete.number)) {
                event.preventDefault();
                return;
              }
              setConfirmDelete(null);
            }}>
            Delete System
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
