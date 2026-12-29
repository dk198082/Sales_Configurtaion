import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { money } from "@/lib/format";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import type { QuoteDocumentDetails } from "@/lib/quote-document";
import { fetchAgencySheetRates } from "@/lib/sales-groups-api";
import { buildOrderAgencySheet, type OrderAgencySheetModel } from "@/lib/order-agency-sheet";
import { QuoteDocumentViewer } from "@/components/quote-document-generator";
import { orderAgencySheetBaseName } from "@/lib/quote-document-pdf";

function formatMoneyCell(value: number | null, currency: string): string {
  if (value === null) return "—";
  return money(value, currency) ?? "—";
}

function formatDiffCell(value: number | null, currency: string): string {
  if (value === null) return "—";
  const formatted = money(value, currency) ?? "—";
  if (value > 0) return `+${formatted}`;
  return formatted;
}

function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function OrderAgencySheetDocument({
  model,
  details,
  priceListLabel,
  displayProposalNumber,
  revisionNumber,
  salesGroup,
  salesGroupName,
  isLoadingRates = false,
  isRatesError = false,
  onDownloadCsv,
}: {
  model: OrderAgencySheetModel;
  details: QuoteDocumentDetails;
  priceListLabel: string;
  displayProposalNumber: string;
  revisionNumber?: number;
  salesGroup: string;
  salesGroupName: string;
  isLoadingRates?: boolean;
  isRatesError?: boolean;
  onDownloadCsv?: () => void;
}) {
  return (
    <article
      data-testid="order-agency-sheet-document"
      className="oas-sheet mx-auto my-6 w-full max-w-[1120px] rounded-md border border-border bg-white p-8 text-[#0f241d] shadow-sm print:my-0 print:max-w-none print:rounded-none print:border-none print:p-4 print:shadow-none"
    >
      {/* Top Banner */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#003628] pb-5">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#003628]">
            Tinius Olsen · Internal Commission Report
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#003628]">
            Order Agency Sheet
          </h1>
          <p className="mt-1 text-xs text-neutral-600">
            Proposal <span className="font-mono font-semibold text-neutral-900">{displayProposalNumber}</span>
            {revisionNumber ? ` · Rev ${revisionNumber}` : ""}
            {details.quoteDate ? ` · Date ${details.quoteDate}` : ""}
          </p>
        </div>
        {onDownloadCsv && (
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={onDownloadCsv}
              data-testid="button-download-agency-sheet-csv"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        )}
      </header>

      {/* Proposal & Sales Group Metadata */}
      <section className="mt-5 grid grid-cols-2 gap-4 rounded-sm border border-neutral-200 bg-neutral-50/70 p-4 text-xs sm:grid-cols-4">
        <div>
          <div className="font-semibold uppercase tracking-wide text-neutral-500">Customer</div>
          <div className="mt-0.5 font-medium text-neutral-900">{details.customerCompany || "—"}</div>
        </div>
        <div>
          <div className="font-semibold uppercase tracking-wide text-neutral-500">Sales Group</div>
          <div className="mt-0.5 font-mono font-medium text-neutral-900">
            {salesGroup ? `${salesGroup}${salesGroupName ? ` — ${salesGroupName}` : ""}` : "—"}
          </div>
        </div>
        <div>
          <div className="font-semibold uppercase tracking-wide text-neutral-500">Selling Entity</div>
          <div className="mt-0.5 font-medium text-neutral-900">{details.sellingEntity || "—"}</div>
        </div>
        <div>
          <div className="font-semibold uppercase tracking-wide text-neutral-500">Price List</div>
          <div className="mt-0.5 font-medium text-neutral-900">{priceListLabel}</div>
        </div>
      </section>

      {/* Total Agency Commission Summary Strip */}
      {model.totals.length > 0 && (
        <section
          data-testid="agency-sheet-summary"
          className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-5"
        >
          {model.totals.map((t) => (
            <div key={t.currency} className="contents">
              <div className="rounded-sm border border-neutral-200 bg-white p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Gross Amount</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-neutral-900">
                  {formatMoneyCell(t.grossAmount, t.currency)}
                </div>
              </div>
              <div className="rounded-sm border border-neutral-200 bg-white p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Agency Net</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-neutral-900">
                  {formatMoneyCell(t.agencyNet, t.currency)}
                </div>
              </div>
              <div className="rounded-sm border border-neutral-200 bg-white p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Commission Discount</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-neutral-900">
                  {formatMoneyCell(t.discountAmount, t.currency)}
                </div>
              </div>
              <div className="rounded-sm border border-neutral-200 bg-white p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Diff</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-neutral-900">
                  {formatDiffCell(t.diff, t.currency)}
                </div>
              </div>
              <div className="rounded-sm border-2 border-[#003628] bg-[#003628]/5 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#003628]">
                  Total Agency Commission
                </div>
                <div
                  data-testid="total-agency-commission"
                  className="mt-1 font-mono text-lg font-bold tabular-nums text-[#003628]"
                >
                  {formatMoneyCell(t.totalAgencyCommission, t.currency)}
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {isLoadingRates && (
        <p className="mt-4 text-xs text-neutral-500">Loading Sales Group commission rates…</p>
      )}
      {isRatesError && (
        <p role="alert" className="mt-4 rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          Could not load Sales Group commission rates. Showing stored line rates where available.
        </p>
      )}

      {/* Line Items Table */}
      <div className="mt-5 overflow-x-auto rounded-sm border border-neutral-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="bg-[#003628] text-white">
              <th scope="col" className="px-3 py-2.5 font-semibold">Item Number</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Qty</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Actual Price</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Gross Amount</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Agency Sales Price</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Agency Net</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Discount (Comm %)</th>
              <th scope="col" className="px-2.5 py-2.5 text-right font-semibold">Diff</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Agency Commission</th>
            </tr>
          </thead>
          <tbody>
            {model.lines.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-neutral-500">
                  No items on this proposal.
                </td>
              </tr>
            ) : (
              model.lines.map((line) => (
                <tr
                  key={line.key}
                  data-testid={`agency-sheet-row-${line.itemNumber}`}
                  className={`border-t border-neutral-200 ${line.optional ? "bg-neutral-50/80 text-neutral-500" : "bg-white"}`}
                >
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-mono font-semibold text-neutral-900">
                      {line.itemNumber}
                      {line.optional && (
                        <span className="ml-1.5 rounded-sm bg-neutral-200 px-1 py-0.5 font-sans text-[10px] font-semibold uppercase text-neutral-700">
                          Optional
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-600 line-clamp-2">{line.description}</div>
                    {line.itemCommGroup && (
                      <div className="mt-0.5 text-[10px] text-neutral-500">{line.itemCommGroup}</div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top">{line.qty}</td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    {formatMoneyCell(line.actualPrice, line.currency)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    {formatMoneyCell(line.grossAmount, line.currency)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    {formatMoneyCell(line.agencySalesPrice, line.currency)}
                    {!line.hasExplicitAgencyPrice && line.agencySalesPrice !== null && (
                      <div className="text-[10px] font-sans text-neutral-400">(list)</div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    {formatMoneyCell(line.agencyNet, line.currency)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    <div>{formatMoneyCell(line.discountAmount, line.currency)}</div>
                    <div className="text-[10px] text-neutral-500">{line.discountPercent}%</div>
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums align-top whitespace-nowrap">
                    {formatDiffCell(line.diff, line.currency)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums align-top whitespace-nowrap text-[#003628]">
                    {formatMoneyCell(line.agencyCommission, line.currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {model.totals.length > 0 && (
            <tfoot>
              {model.totals.map((t) => (
                <tr key={t.currency} className="border-t-2 border-[#003628] bg-[#003628]/5 font-semibold text-neutral-900">
                  <td colSpan={3} className="px-3 py-3 text-right uppercase tracking-wide text-[11px] text-[#003628]">
                    Total Agency Commission ({t.currency})
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoneyCell(t.grossAmount, t.currency)}
                  </td>
                  <td className="px-2.5 py-3" />
                  <td className="px-2.5 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoneyCell(t.agencyNet, t.currency)}
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoneyCell(t.discountAmount, t.currency)}
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatDiffCell(t.diff, t.currency)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-sm font-bold tabular-nums whitespace-nowrap text-[#003628]">
                    {formatMoneyCell(t.totalAgencyCommission, t.currency)}
                  </td>
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </div>

      <footer className="mt-4 text-[11px] text-neutral-500">
        Formulas: Gross Amount = Qty × Actual Price · Agency Net = Agency Sales Price × Qty · Discount Amount = (Commission % × Actual Price) × Qty · Diff = Agency Net − Gross Amount · Agency Commission = Discount Amount + Diff. Optional items are shown for reference and excluded from totals.
      </footer>
    </article>
  );
}

export function OrderAgencySheetViewer({
  open,
  onClose,
  items,
  priceListId,
  priceListLabel,
  details,
  proposalNumber,
  revisionNumber,
}: {
  open: boolean;
  onClose: () => void;
  items: QuoteItem[];
  priceListId: PriceListId;
  priceListLabel: string;
  details: QuoteDocumentDetails;
  proposalNumber?: string;
  revisionNumber?: number;
}) {
  const region = PRICE_LIST_REGION[priceListId];
  const salesGroup = (details.salesGroup ?? "").trim();
  const itemNumbers = useMemo(
    () => [...new Set(items.map((i) => i.itemNumber).filter(Boolean))].sort(),
    [items],
  );

  const ratesQuery = useQuery({
    queryKey: ["agency-sheet-rates", salesGroup, itemNumbers],
    queryFn: () => fetchAgencySheetRates(salesGroup, itemNumbers),
    enabled: open && itemNumbers.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const model = useMemo(
    () =>
      buildOrderAgencySheet({
        items,
        region,
        ratesByItemNumber: ratesQuery.data?.ratesByItemNumber,
      }),
    [items, region, ratesQuery.data?.ratesByItemNumber],
  );

  if (!open) return null;

  const displayProposalNumber = (proposalNumber ?? details.quoteNumber ?? "").trim() || "Draft";
  const salesGroupName = ratesQuery.data?.salesGroupName || "";

  function downloadCsv() {
    const header = [
      "Item Number",
      "Description",
      "Qty",
      "Currency",
      "Actual Price",
      "Gross Amount",
      "Agency Sales Price",
      "Agency Net",
      "Commission Group",
      "Discount %",
      "Discount Amount",
      "Diff",
      "Agency Commission",
      "Optional",
    ];
    const rows = model.lines.map((line) => [
      line.itemNumber,
      line.description,
      line.qty,
      line.currency,
      line.actualPrice !== null ? formatMoneyCell(line.actualPrice, line.currency) : "",
      line.grossAmount !== null ? formatMoneyCell(line.grossAmount, line.currency) : "",
      line.agencySalesPrice !== null ? formatMoneyCell(line.agencySalesPrice, line.currency) : "",
      line.agencyNet !== null ? formatMoneyCell(line.agencyNet, line.currency) : "",
      line.itemCommGroup ?? "",
      `${line.discountPercent}%`,
      line.discountAmount !== null ? formatMoneyCell(line.discountAmount, line.currency) : "",
      line.diff !== null ? formatDiffCell(line.diff, line.currency) : "",
      line.agencyCommission !== null ? formatMoneyCell(line.agencyCommission, line.currency) : "",
      line.optional ? "Yes" : "No",
    ]);
    for (const t of model.totals) {
      rows.push([
        `TOTAL (${t.currency})`,
        "",
        "",
        t.currency,
        "",
        formatMoneyCell(t.grossAmount, t.currency),
        "",
        formatMoneyCell(t.agencyNet, t.currency),
        "",
        "",
        formatMoneyCell(t.discountAmount, t.currency),
        formatDiffCell(t.diff, t.currency),
        formatMoneyCell(t.totalAgencyCommission, t.currency),
        "",
      ]);
    }
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${orderAgencySheetBaseName(displayProposalNumber, revisionNumber ?? 1)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <QuoteDocumentViewer
      title={`Order Agency Sheet — ${displayProposalNumber}`}
      documentTitle={orderAgencySheetBaseName(displayProposalNumber, revisionNumber ?? 1)}
      onClose={onClose}
    >
      <OrderAgencySheetDocument
        model={model}
        details={details}
        priceListLabel={priceListLabel}
        displayProposalNumber={displayProposalNumber}
        revisionNumber={revisionNumber}
        salesGroup={salesGroup}
        salesGroupName={salesGroupName}
        isLoadingRates={ratesQuery.isLoading}
        isRatesError={ratesQuery.isError}
        onDownloadCsv={downloadCsv}
      />
    </QuoteDocumentViewer>
  );
}
