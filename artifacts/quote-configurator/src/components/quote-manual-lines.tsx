import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { ChevronLeft, ChevronRight, FileQuestion, Plus, Search, Wrench } from "lucide-react";
import { useListParts, type PartSummary } from "@workspace/api-client-react";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { QuoteCustomItemDialog } from "@/components/quote-custom-item-dialog";
import { EtoRequestDialog } from "@/components/eto-request-dialog";
import { QuoteManualPartRow } from "@/components/quote-manual-part-row";
import { Skeleton } from "@/components/ui/skeleton";
import { type PriceListId } from "@/lib/quote-items";
import { getReviewGroups } from "@/lib/quote-review-layout";
import {
  countCustomItems,
  MAX_CUSTOM_ITEMS_PER_KIND,
  nextCustomItemNumber,
  type CustomItemKind,
} from "@/lib/quote-custom-items";

export const MANUAL_PARTS_PAGE_SIZE = 10;

/** Intentionally unrestricted: manual additions can use any Product Database P/N. */
export function manualPartsQuery(search: string, page: number) {
  return { ...(search.trim() ? { search: search.trim() } : {}), page, pageSize: MANUAL_PARTS_PAGE_SIZE };
}

export function QuoteManualLines({ priceListId, quoteType, open: controlledOpen, onOpenChange, hideTrigger = false }: {
  priceListId: PriceListId;
  quoteType?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const { quote } = useQuoteDraft();
  const locationSearch = useSearch();
  const focusItem = new URLSearchParams(locationSearch).get("item");
  const [internalOpen, setInternalOpen] = useState(!!focusItem);
  const open = controlledOpen ?? internalOpen;
  const [mode, setMode] = useState<"lookup" | null>(focusItem ? "lookup" : null);
  const [etoRequestOpen, setEtoRequestOpen] = useState(false);
  const [customDialog, setCustomDialog] = useState<{
    kind: CustomItemKind;
    itemNumber: string;
    initialEtoRequestNumber?: string;
    pendingCompletion?: boolean;
  } | null>(null);
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    if (!next) setMode(null);
    onOpenChange?.(next);
  };
  const [text, setText] = useState(focusItem ?? "");
  const [search, setSearch] = useState<string | null>(focusItem);
  const [page, setPage] = useState(1);
  const [activePart, setActivePart] = useState<PartSummary | null>(null);
  const insertionLines = getReviewGroups(quote.items, quote.reviewLayout).flatMap((group) => group.items);
  const params = manualPartsQuery(search ?? "", page);
  const waiting = search !== text.trim();
  const lookupOpen = open && mode === "lookup";
  const parts = useListParts(params, { query: { enabled: lookupOpen && !!search && !waiting } });
  const total = parts.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / MANUAL_PARTS_PAGE_SIZE));

  const nextTbc = nextCustomItemNumber(quote.items, "tbc");
  const nextEto = nextCustomItemNumber(quote.items, "eto");
  const tbcCount = countCustomItems(quote.items, "tbc");
  const etoCount = countCustomItems(quote.items, "eto");

  useEffect(() => {
    if (focusItem) {
      setOpen(true);
      setMode("lookup");
      setText(focusItem);
      setSearch(focusItem);
      setPage(1);
    }
  }, [locationSearch, focusItem]);

  useEffect(() => {
    if (!open) setMode(focusItem ? "lookup" : null);
  }, [open, focusItem]);

  useEffect(() => {
    if (!lookupOpen) return;
    const timer = window.setTimeout(() => { setSearch(text.trim() || null); setPage(1); }, 200);
    return () => window.clearTimeout(timer);
  }, [text, lookupOpen]);

  if (hideTrigger && !open && !activePart && !customDialog && !etoRequestOpen) return null;

  return (
    <section aria-label="Add quote lines" className={hideTrigger ? "mt-4" : "mt-6"} data-testid="review-add-lines">
      {!hideTrigger && (
        <button type="button" aria-expanded={open} aria-controls="review-part-search" data-testid="button-review-add-line"
          onClick={() => setOpen(!open)}
          className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Plus aria-hidden="true" className="h-4 w-4" /> Add Line
        </button>
      )}
      {open && (
        <div id="review-part-search" className={hideTrigger ? "rounded-md border border-border bg-card p-4" : "mt-3 rounded-md border border-border bg-card p-4"}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="group" aria-label="Add line type">
            <button
              type="button"
              data-testid="button-add-line-lookup"
              aria-pressed={mode === "lookup"}
              onClick={() => setMode("lookup")}
              className={`flex cursor-pointer flex-col items-start gap-1 rounded-md border p-4 text-left transition-colors hover:border-primary/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === "lookup" ? "border-primary bg-primary/5" : "border-border bg-background"}`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Search aria-hidden="true" className="h-4 w-4 text-primary" />
                Lookup Item
              </span>
              <span className="text-xs text-muted-foreground">Search Product Database by P/N or description</span>
            </button>

            <button
              type="button"
              data-testid="button-add-line-tbc"
              disabled={!nextTbc}
              onClick={() => { if (nextTbc) setCustomDialog({ kind: "tbc", itemNumber: nextTbc }); }}
              className="flex cursor-pointer flex-col items-start gap-1 rounded-md border border-border bg-background p-4 text-left transition-colors hover:border-primary/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <FileQuestion aria-hidden="true" className="h-4 w-4 text-primary" />
                TBC
              </span>
              <span className="text-xs text-muted-foreground">
                {nextTbc
                  ? `Add ${nextTbc} (${tbcCount}/${MAX_CUSTOM_ITEMS_PER_KIND} used)`
                  : `Maximum of ${MAX_CUSTOM_ITEMS_PER_KIND} TBC items reached`}
              </span>
            </button>

            <button
              type="button"
              data-testid="button-add-line-eto"
              disabled={!nextEto}
              onClick={() => { if (nextEto) setEtoRequestOpen(true); }}
              className="flex cursor-pointer flex-col items-start gap-1 rounded-md border border-border bg-background p-4 text-left transition-colors hover:border-primary/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Wrench aria-hidden="true" className="h-4 w-4 text-primary" />
                ETO
              </span>
              <span className="text-xs text-muted-foreground">
                {nextEto
                  ? `New or existing ETO request · ${nextEto} (${etoCount}/${MAX_CUSTOM_ITEMS_PER_KIND} used)`
                  : `Maximum of ${MAX_CUSTOM_ITEMS_PER_KIND} ETO items reached`}
              </span>
            </button>
          </div>

          {mode === "lookup" && (
            <div className="mt-4 border-t border-border pt-4">
              <form onSubmit={(event) => event.preventDefault()} className="flex flex-wrap items-end gap-3" role="search">
                <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs font-medium">
                  Search Product Database
                  <div className="relative">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <input value={text} onChange={(event) => { setText(event.target.value); setPage(1); }} data-testid="input-review-part-search"
                      placeholder="P/N or description" autoComplete="off" autoFocus
                      className="h-9 w-full rounded-sm border border-input bg-background pl-9 pr-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                  </div>
                </label>
              </form>
              {!!text.trim() && (waiting || parts.isLoading ? <div role="status" aria-label="Searching products"><Skeleton className="mt-4 h-24 w-full" /></div> : parts.isError ? <div role="alert" className="mt-4 text-sm text-destructive">
                Could not load products.
                <button type="button" onClick={() => parts.refetch()} className="ml-2 cursor-pointer underline">Retry</button>
              </div> : parts.data && total === 0 ? <p role="status" className="mt-4 text-sm text-muted-foreground">No matching parts.</p> : parts.data ? <>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
                      <th scope="col" className="px-3 py-2">P/N</th>
                      <th scope="col" className="px-3 py-2">Description</th>
                      <th scope="col" className="px-3 py-2">Price</th>
                      <th scope="col" className="px-3 py-2"><span className="sr-only">Configurations</span></th>
                      <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
                    </tr></thead>
                    <tbody>{parts.data.items.map((part) => <QuoteManualPartRow key={part.itemNumber} part={part} priceListId={priceListId} quoteItems={quote.items}
                      onAdd={() => setActivePart(part)} />)}</tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>{(page - 1) * MANUAL_PARTS_PAGE_SIZE + 1}–{Math.min(page * MANUAL_PARTS_PAGE_SIZE, total)} of {total}</span>
                  {pages > 1 && <div className="flex items-center gap-2">
                    <button type="button" aria-label="Previous results page" disabled={page <= 1} onClick={() => setPage(page - 1)} className="cursor-pointer rounded-sm border border-border p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                    <span>Page {page} / {pages}</span>
                    <button type="button" aria-label="Next results page" disabled={page >= pages} onClick={() => setPage(page + 1)} className="cursor-pointer rounded-sm border border-border p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                  </div>}
                </div>
              </> : null)}
            </div>
          )}
        </div>
      )}
      {activePart && <QuoteAddItemDialog key={activePart.itemNumber} part={activePart} priceListId={priceListId} insertionLines={insertionLines}
        onClose={() => setActivePart(null)} onAdd={(item, placement) => {
          if (!placement) return false;
          const added = quote.insertLine({ ...item, source: { kind: "catalog" } }, placement.beforeLineKey);
          if (added) {
            setText(""); setSearch(null); setPage(1);
          }
          return added;
        }} />}
      <EtoRequestDialog
        open={etoRequestOpen}
        onOpenChange={setEtoRequestOpen}
        priceListId={priceListId}
        items={quote.items}
        layout={quote.reviewLayout}
        quoteType={quoteType}
        onAddToProposal={(created) => {
          setEtoRequestOpen(false);
          const slot = nextCustomItemNumber(quote.items, "eto");
          if (slot) {
            setCustomDialog({
              kind: "eto",
              itemNumber: slot,
              initialEtoRequestNumber: created.etoNumber ?? String(created.id),
              pendingCompletion: true,
            });
          }
        }}
      />
      {customDialog && (
        <QuoteCustomItemDialog
          key={`${customDialog.kind}-${customDialog.itemNumber}-${customDialog.initialEtoRequestNumber ?? ""}`}
          kind={customDialog.kind}
          itemNumber={customDialog.itemNumber}
          priceListId={priceListId}
          insertionLines={insertionLines}
          initialEtoRequestNumber={customDialog.initialEtoRequestNumber}
          pendingCompletion={customDialog.pendingCompletion}
          onClose={() => setCustomDialog(null)}
          onAdd={(item, placement) => quote.insertLine(item, placement.beforeLineKey)}
        />
      )}
    </section>
  );
}
