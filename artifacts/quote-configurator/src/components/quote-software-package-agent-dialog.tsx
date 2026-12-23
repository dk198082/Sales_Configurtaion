import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { SoftwarePackage } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PriceCell } from "@/components/price";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { currencyFor, money } from "@/lib/format";
import { fetchAgencySheetRates } from "@/lib/sales-groups-api";
import { calculateAgencyFee, getActiveProposalSellingContext } from "@/lib/quote-selling-entity";
import {
  softwarePackageHeading,
  softwarePackageLineKey,
  type SoftwarePackageLineAgentPricing,
} from "@/lib/quote-recommended-software";

const secondaryButton = "rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted disabled:opacity-40";

function parseNonNegativeMoney(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

export function QuoteSoftwarePackageAgentDialog({
  pkg,
  linesToPrice,
  libraryLinesCount,
  priceListId,
  busy = false,
  error = null,
  onClose,
  onConfirm,
}: {
  pkg: SoftwarePackage;
  linesToPrice: QuoteItem[];
  libraryLinesCount: number;
  priceListId: PriceListId;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (pricingByLineKey: Record<string, SoftwarePackageLineAgentPricing>) => void;
}) {
  const region = PRICE_LIST_REGION[priceListId];
  const sellingCtx = useMemo(() => getActiveProposalSellingContext(), []);
  const { salesGroup } = sellingCtx;
  const itemNumbers = useMemo(
    () => [...new Set(linesToPrice.map((line) => line.itemNumber))].sort(),
    [linesToPrice],
  );

  const ratesQuery = useQuery({
    queryKey: ["software-package-agent-rates", salesGroup, itemNumbers.join(",")],
    queryFn: () => fetchAgencySheetRates(salesGroup, itemNumbers),
    enabled: itemNumbers.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const [priceTextByKey, setPriceTextByKey] = useState<Record<string, string>>(() =>
    Object.fromEntries(linesToPrice.map((line) => [softwarePackageLineKey(line), "0"])),
  );
  const [warningLineKey, setWarningLineKey] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    const firstLine = linesToPrice[0];
    if (!firstLine) return;
    const firstKey = softwarePackageLineKey(firstLine);
    const timer = window.setTimeout(() => {
      inputRefs.current[firstKey]?.focus();
      inputRefs.current[firstKey]?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [linesToPrice]);

  const waitingForRates = ratesQuery.isLoading;
  const ratesByItemNumber = ratesQuery.data?.ratesByItemNumber ?? {};

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || waitingForRates) return;

    const result: Record<string, SoftwarePackageLineAgentPricing> = {};
    for (const line of linesToPrice) {
      const key = softwarePackageLineKey(line);
      const parsedAgencySalesPrice = parseNonNegativeMoney(priceTextByKey[key] ?? "0");
      if (parsedAgencySalesPrice <= 0) {
        setWarningLineKey(key);
        return;
      }
      const rate = ratesByItemNumber[line.itemNumber];
      const commissionDiscount = rate?.discountPercent ?? 0;
      const agencyFee = calculateAgencyFee({
        actualSalesPrice: line.prices[region],
        agencySalesPrice: parsedAgencySalesPrice,
        discountPercent: commissionDiscount,
        quantity: line.quantity,
      });
      result[key] = {
        itemCommGroup: rate?.itemCommGroup ?? null,
        agencySalesPrice: parsedAgencySalesPrice,
        agencyFee,
        agencyCommissionDiscount: commissionDiscount,
      };
    }

    onConfirm(result);
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent data-testid="dialog-package-agent-pricing" className="quote-flow overflow-x-hidden sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Agency Sales Price — {softwarePackageHeading(pkg)}</DialogTitle>
          <DialogDescription>
            Enter the Agency Sales Price to calculate the Agency Fee before adding this software package to the proposal.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
            {linesToPrice.map((line) => {
              const key = softwarePackageLineKey(line);
              const priceText = priceTextByKey[key] ?? "0";
              const parsedAgencySalesPrice = parseNonNegativeMoney(priceText);
              const actualSalesPrice = line.prices[region];
              const currency = currencyFor(region, line.prices);
              const rate = ratesByItemNumber[line.itemNumber];
              const commissionDiscount = rate?.discountPercent ?? 0;
              const itemCommGroup = rate?.itemCommGroup ?? null;
              const calculatedAgencyFee = calculateAgencyFee({
                actualSalesPrice,
                agencySalesPrice: parsedAgencySalesPrice,
                discountPercent: commissionDiscount,
                quantity: line.quantity,
              });

              return (
                <div
                  key={key}
                  data-testid={`package-agent-line-${line.itemNumber}`}
                  className="rounded-md border border-border bg-muted/25 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold font-mono">
                        {line.itemNumber}
                        {line.configurationCode ? ` / ${line.configurationCode}` : ""}
                      </p>
                      <p className="text-sm text-foreground">{line.configurationName || line.description}</p>
                    </div>
                    <div className="text-right text-xs text-muted-foreground space-y-0.5">
                      <p>Qty <b className="text-foreground">{line.quantity}</b></p>
                      <p>Unit Price: <PriceCell prices={line.prices} region={region} /></p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        className="block text-xs font-semibold uppercase tracking-wide text-foreground"
                        htmlFor={`pkg-agency-price-${key}`}
                      >
                        Agency Sales Price ({currency})
                      </label>
                      <input
                        ref={(el) => { inputRefs.current[key] = el; }}
                        id={`pkg-agency-price-${key}`}
                        data-testid={`input-agency-sales-price-${line.itemNumber}`}
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        value={priceText}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setPriceTextByKey((prev) => ({ ...prev, [key]: nextVal }));
                        }}
                        className="w-full rounded-sm border border-input bg-background px-3 py-2 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="block text-xs font-semibold uppercase tracking-wide text-foreground"
                        htmlFor={`pkg-agency-fee-${key}`}
                      >
                        Agency Fee ({currency})
                      </label>
                      <input
                        id={`pkg-agency-fee-${key}`}
                        data-testid={`input-agency-fee-${line.itemNumber}`}
                        type="text"
                        readOnly
                        value={parsedAgencySalesPrice > 0 ? calculatedAgencyFee.toFixed(2) : "0"}
                        className="w-full rounded-sm border border-input bg-muted/50 px-3 py-2 text-sm font-mono tabular-nums text-foreground"
                      />
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground" data-testid={`agent-commission-summary-${line.itemNumber}`}>
                    {waitingForRates
                      ? "Looking up Sales Group commission discount…"
                      : salesGroup
                        ? `Sales Group ${salesGroup} · ${itemCommGroup || "No commission group"} · ${commissionDiscount}% commission · Net Amount: ${money(parsedAgencySalesPrice * line.quantity, currency)}`
                        : `No Sales Group on Opportunity · 0% commission · Net Amount: ${money(parsedAgencySalesPrice * line.quantity, currency)}`}
                  </p>
                </div>
              );
            })}

            {libraryLinesCount > 0 && (
              <p className="text-xs text-muted-foreground" data-testid="package-agent-library-note">
                {libraryLinesCount === 1
                  ? "1 Horizon Library line will be added automatically with its package discount (no Agency Sales Price required)."
                  : `${libraryLinesCount} Horizon Library lines will be added automatically with their package discounts (no Agency Sales Price required).`}
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>
              Cancel
            </button>
            <button
              type="submit"
              data-testid="button-package-agent-add-to-proposal"
              disabled={busy || waitingForRates}
              className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {busy ? "Adding…" : "Add to Proposal"}
            </button>
          </div>
        </form>
      </DialogContent>

      {warningLineKey !== null && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              const focusKey = warningLineKey;
              setWarningLineKey(null);
              window.setTimeout(() => {
                inputRefs.current[focusKey]?.focus();
                inputRefs.current[focusKey]?.select();
              }, 0);
            }
          }}
        >
          <DialogContent role="alertdialog" data-testid="dialog-agency-price-warning" className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" />
                Agency Sales Price Required
              </DialogTitle>
              <DialogDescription className="pt-1 text-foreground">
                Agency Sales Price should not be zero. Please enter a value greater than 0 before adding this item to the proposal.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                data-testid="button-agency-warning-ok"
                onClick={() => {
                  const focusKey = warningLineKey;
                  setWarningLineKey(null);
                  window.setTimeout(() => {
                    inputRefs.current[focusKey]?.focus();
                    inputRefs.current[focusKey]?.select();
                  }, 0);
                }}
                className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                OK
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}
