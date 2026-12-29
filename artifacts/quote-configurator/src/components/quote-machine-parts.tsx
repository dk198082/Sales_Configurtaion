import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useListParts, type PartSummary } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteManualPartRow } from "@/components/quote-manual-part-row";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { type MachineQuoteType, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { machinePartFilters } from "@/lib/machine-classifications";

import { MACHINE_PAGE_SIZE as PAGE_SIZE } from "@/lib/quote-line-source";
import type { ImpactFamily } from "@/lib/plas-impac";
import { listNotcherParts } from "@/lib/quote-notcher-parts";
import { HARDNESS_SYSTEM, isHardnessSubclass } from "@/lib/quote-hardness";

export function QuoteMachineParts({ classification, classification3, quoteTypeId, priceListId, quoteItems, onAdd, systemNumber, impactFamily, onAdded, notchersOnly = false }: {
  classification: string;
  classification3?: string | null;
  quoteTypeId: MachineQuoteType;
  systemNumber?: number | null;
  impactFamily?: ImpactFamily;
  notchersOnly?: boolean;
  onAdded?: () => void;
  priceListId: PriceListId;
  quoteItems: QuoteItem[];
  onAdd: (item: QuoteItem) => boolean;
}) {
  const searchText = useSearch();
  const search = new URLSearchParams(searchText);
  const focusItem = search.get("item");
  const requestedPage = Number(search.get("page") ?? 1);
  const sourcePage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [page, setPage] = useState(sourcePage);
  const focusRow = useRef<HTMLTableRowElement>(null);
  const [activePart, setActivePart] = useState<PartSummary | null>(null);
  const hardnessSubclass = classification === HARDNESS_SYSTEM && isHardnessSubclass(classification3) ? classification3 : undefined;
  const machines = useListParts(
    hardnessSubclass
      ? { toolingGroup: "hardness-machine", hardnessSubclass, page, pageSize: PAGE_SIZE }
      : {
          columnFilters: JSON.stringify(machinePartFilters(classification, classification3)),
          page,
          pageSize: PAGE_SIZE,
        },
    { query: { enabled: !notchersOnly } },
  );
  const notchers = useQuery({
    queryKey: ["quote-notcher-parts"], enabled: notchersOnly, staleTime: 60_000,
    queryFn: ({ signal }) => listNotcherParts(signal),
  });
  const parts = notchersOnly ? {
    ...notchers,
    data: notchers.data ? {
      items: notchers.data.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      total: notchers.data.length, page, pageSize: PAGE_SIZE,
    } : undefined,
  } : machines;
  const total = parts.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => { setPage(sourcePage); }, [sourcePage, focusItem]);
  useEffect(() => {
    if (parts.data && focusItem) {
      focusRow.current?.scrollIntoView({ block: "nearest" });
      focusRow.current?.focus({ preventScroll: true });
    }
  }, [parts.data, focusItem, searchText]);

  return (
    <section aria-label="Machine parts" className="mt-8">
      {parts.isLoading ? (
        <div aria-label="Loading machine parts" className="space-y-2">
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      ) : parts.isError ? (
        <div role="alert" className="border border-destructive/40 bg-card rounded-md p-5">
          <p className="text-sm text-destructive">Could not load Machine item numbers.</p>
          <button type="button" data-testid="button-retry-machine-parts" onClick={() => parts.refetch()} className="mt-3 px-3 py-2 border border-border rounded-sm hover:bg-muted">Retry</button>
        </div>
      ) : total === 0 ? (
        <p data-testid="status-no-machine-parts" className="p-5 border border-border rounded-md bg-card text-sm text-muted-foreground">No Machine item numbers are available for this classification.</p>
      ) : (
        <div className="border border-border rounded-md bg-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 min-w-[12rem] w-48 font-semibold whitespace-nowrap">Item Number</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Description</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Price</th>
                  <th scope="col" className="px-4 py-3 font-semibold"><span className="sr-only">Configurations</span></th>
                  <th scope="col" className="px-4 py-3 font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {parts.data?.items.map((part) => (
                  <QuoteManualPartRow key={part.itemNumber} variant="machine" part={part} priceListId={priceListId} quoteItems={quoteItems}
                    rowRef={part.itemNumber === focusItem ? focusRow : undefined} focused={part.itemNumber === focusItem}
                    onAdd={() => setActivePart(part)} />
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="border-t border-border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Previous page" data-testid="button-machine-prev" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded-sm hover:bg-muted disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
                <span>Page {page} / {pages}</span>
                <button type="button" aria-label="Next page" data-testid="button-machine-next" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="p-1 rounded-sm hover:bg-muted disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          )}
        </div>
      )}
      {activePart && <QuoteAddItemDialog key={activePart.itemNumber} part={activePart} priceListId={priceListId} onClose={() => setActivePart(null)} onAdd={(item) => {
        const line: QuoteItem = { ...item, ...(systemNumber ? { systemNumber } : {}), source: { kind: "machine", quoteType: quoteTypeId, classification1: classification, classification3: notchersOnly ? activePart.salesClassification3 : classification3 ?? null, ...(impactFamily ? { impactFamily } : {}) } };
        const added = onAdd(line);
        if (added) {
          onAdded?.();
        }
        return added;
      }} />}
    </section>
  );
}
