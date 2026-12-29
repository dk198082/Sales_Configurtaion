import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useListParts, type PartSummary, type ListPartsParams } from "@workspace/api-client-react";
import { QuoteManualPartRow } from "@/components/quote-manual-part-row";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { type PriceListId } from "@/lib/quote-items";
import { MACHINE_PAGE_SIZE as PAGE_SIZE } from "@/lib/quote-line-source";
import { COMPUTER_SYSTEM_ITEMS, softwareCatalogFilters, type SoftwareCatalogStepId } from "@/lib/quote-software";

export function QuoteSoftwareParts({ step, priceListId, onChoose, computerSystemsOnly = false }: {
  step: SoftwareCatalogStepId;
  priceListId: PriceListId;
  onChoose: (part: PartSummary) => void;
  computerSystemsOnly?: boolean;
}) {
  return <QuoteCatalogParts id={step} label={step === "computer-system" ? computerSystemsOnly ? "Computer systems" : "Computer System Accessories" : step === "software-libraries" ? "Library parts" : "AFM parts"}
    filters={softwareCatalogFilters(step)} numericOrder={step === "software-afms"} priceListId={priceListId} onChoose={onChoose}
    query={step === "computer-system" ? { computerSystemStage: computerSystemsOnly ? "systems" : "accessories" } : undefined}
    itemOrder={step === "computer-system" ? COMPUTER_SYSTEM_ITEMS : undefined}
    onlyOrderedItems={step === "computer-system" && computerSystemsOnly} />;
}

export function QuoteCatalogParts({ id, label, priceListId, onChoose, filters = {}, query = {}, numericOrder = false, itemOrder, onlyOrderedItems = false }: {
  id: string;
  label: string;
  priceListId: PriceListId;
  onChoose: (part: PartSummary) => void;
  filters?: Record<string, string>;
  query?: Pick<ListPartsParams, "toolingGroup" | "toolingSc2" | "toolingPage" | "category" | "plasticToolingOption" | "hardnessSubclass" | "hardnessToolingOption" | "computerSystemStage">;
  numericOrder?: boolean;
  itemOrder?: readonly string[];
  onlyOrderedItems?: boolean;
}) {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const focusItem = params.get("item");
  const requestedPage = onlyOrderedItems ? 1 : Number(params.get("page") ?? 1);
  const sourcePage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [page, setPage] = useState(sourcePage);
  const focusRow = useRef<HTMLTableRowElement>(null);
  const { quote } = useQuoteDraft();
  const parts = useListParts({ columnFilters: JSON.stringify(filters), ...query, page, pageSize: PAGE_SIZE });
  let rows = numericOrder
    ? [...(parts.data?.items ?? [])].sort((a, b) => a.itemNumber.localeCompare(b.itemNumber, "en", { numeric: true }))
    : parts.data?.items ?? [];
  if (itemOrder) {
    const rank = (itemNumber: string) => {
      const index = itemOrder.indexOf(itemNumber);
      return index < 0 ? itemOrder.length : index;
    };
    rows = [...rows].sort((a, b) => rank(a.itemNumber) - rank(b.itemNumber));
    if (onlyOrderedItems) rows = rows.filter((part) => itemOrder.includes(part.itemNumber));
  }
  const total = onlyOrderedItems ? rows.length : parts.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => { setPage(sourcePage); }, [sourcePage, focusItem]);
  useEffect(() => {
    if (parts.data && focusItem) {
      focusRow.current?.scrollIntoView({ block: "nearest" });
      focusRow.current?.focus({ preventScroll: true });
    }
  }, [parts.data, focusItem, search]);

  return (
    <section aria-label={label} data-testid={`parts-${id}`} className="mt-8">
      {parts.isLoading ? (
        <div aria-label="Loading catalog items" className="space-y-2">
          {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
        </div>
      ) : parts.isError ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-card p-5">
          <p className="text-sm text-destructive">Could not load these items.</p>
          <button type="button" onClick={() => parts.refetch()} className="mt-3 rounded-sm border border-border px-3 py-2 hover:bg-muted">Retry</button>
        </div>
      ) : total === 0 ? (
        <p className="rounded-md border border-border bg-card p-5 text-sm text-muted-foreground">No matching items are available.</p>
      ) : (
        <div className="overflow-hidden rounded-md border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 min-w-[12rem] w-48 font-semibold whitespace-nowrap">Item Number</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Description</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Price</th>
                  <th scope="col" className="px-4 py-3 font-semibold"><span className="sr-only">Configurations</span></th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((part) => (
                  <QuoteManualPartRow key={part.itemNumber} variant="software" part={part} priceListId={priceListId}
                    quoteItems={quote.items}
                    rowRef={part.itemNumber === focusItem ? focusRow : undefined}
                    focused={part.itemNumber === focusItem}
                    onAdd={() => onChoose(part)} />
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-sm p-1 hover:bg-muted disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
              <span>Page {page} / {pages}</span>
              <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((value) => value + 1)} className="rounded-sm p-1 hover:bg-muted disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>}
        </div>
      )}
    </section>
  );
}
