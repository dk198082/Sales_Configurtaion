import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, CircleAlert, FileText, Loader2, PackageCheck, RefreshCw, XCircle } from "lucide-react";
import { attachEtoSummaries, etoLineSyncMessage, etoSummaryMessage, syncEtoLines, type EtoSummaryResult } from "@/lib/eto-request";
import {
  getProposal, missingShippingAddressFields, ProposalValidationError, updateProposal,
  type ProposalDetail, type ShippingAddress,
} from "@/lib/proposals-api";
import {
  createFoOrder, getFoOrderStatus, progressText, sortChecks, type FoCheck, type FoOrderRecord, type FoOrderStatus,
} from "@/lib/fo-order-api";
import type { AccountAddress, ProspectTermOption } from "@/lib/opportunities-api";
import {
  DELIVERY_TERMS_OPTIONS, formatNamedPlaceFromAddress, SHIP_METHOD_OPTIONS, type QuoteDocumentDetails,
} from "@/lib/quote-document";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const SHIPPING_FIELDS: { key: keyof ShippingAddress; label: string; required: boolean; span?: boolean }[] = [
  { key: "street1", label: "Street 1", required: true, span: true },
  { key: "street2", label: "Street 2", required: false, span: true },
  { key: "street3", label: "Street 3", required: false, span: true },
  { key: "city", label: "City", required: true },
  { key: "state", label: "State / Province", required: true },
  { key: "postalCode", label: "Postal Code", required: true },
  { key: "country", label: "Country", required: true },
];

const inputClass =
  "w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

function formatAddressOption(addr: AccountAddress): string {
  const name = addr.addressName?.trim() || addr.street1?.trim() || "Address";
  const mappedLabel =
    addr.mappedToAx === true
      ? "Mapped to AX - Yes"
      : addr.mappedToAx === false
        ? "Mapped to AX - No"
        : "Mapped to AX - No";
  const parts = [
    addr.street1,
    addr.street2,
    addr.street3,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country,
  ].filter(Boolean);
  return `${name} (${mappedLabel})${parts.length > 0 ? ` — ${parts.join(", ")}` : ""}`;
}

export function CreateOrderDialog({
  proposal,
  details,
  shipping,
  isProspect,
  accountAddresses,
  modeOfDeliveryOptions,
  deliveryTermsOptions,
  onClose,
  onCompleted,
}: {
  proposal: ProposalDetail;
  details: QuoteDocumentDetails;
  shipping: ShippingAddress;
  isProspect: boolean;
  accountAddresses: AccountAddress[];
  modeOfDeliveryOptions: ProspectTermOption[];
  deliveryTermsOptions: ProspectTermOption[];
  onClose: () => void;
  onCompleted: (updated: ProposalDetail) => void;
}) {
  const deliveryAddresses = useMemo(
    () => accountAddresses.filter((addr) => addr.addressType === "Delivery"),
    [accountAddresses],
  );

  const initialDeliveryIdx = useMemo(() => {
    const locId = (details.shippingLocationId ?? "").trim();
    if (locId) {
      const byLoc = deliveryAddresses.findIndex((a) => (a.locationId ?? "").trim() === locId);
      if (byLoc >= 0) return String(byLoc);
    }
    if (shipping.street1.trim()) {
      const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
      const byFields = deliveryAddresses.findIndex(
        (a) =>
          norm(a.street1) === norm(shipping.street1) &&
          norm(a.city) === norm(shipping.city) &&
          norm(a.postalCode) === norm(shipping.postalCode),
      );
      if (byFields >= 0) return String(byFields);
    }
    return "";
  }, [deliveryAddresses, details.shippingLocationId, shipping.street1, shipping.city, shipping.postalCode]);

  const [selectedDeliveryIdx, setSelectedDeliveryIdx] = useState<string>(initialDeliveryIdx);
  const [draftShipping, setDraftShipping] = useState<ShippingAddress>(() => {
    if (initialDeliveryIdx !== "") {
      const picked = deliveryAddresses[Number(initialDeliveryIdx)];
      if (picked) {
        return {
          street1: picked.street1 ?? "",
          street2: picked.street2 ?? "",
          street3: picked.street3 ?? "",
          city: picked.city ?? "",
          state: picked.state ?? "",
          postalCode: picked.postalCode ?? "",
          country: picked.country ?? "",
        };
      }
    }
    return { ...shipping };
  });
  const [shipMethod, setShipMethod] = useState(details.shipMethod ?? "");
  const [deliveryTerms, setDeliveryTerms] = useState(details.deliveryTerms ?? "");
  const [namedPlace, setNamedPlace] = useState(() => {
    const existing = (details.namedPlace ?? "").trim();
    if (existing) return existing;
    if (initialDeliveryIdx !== "") {
      const picked = deliveryAddresses[Number(initialDeliveryIdx)];
      if (picked) return formatNamedPlaceFromAddress(picked);
    }
    return "";
  });
  const [shippingLocationId, setShippingLocationId] = useState(details.shippingLocationId ?? "");
  const [shippingMappedToAx, setShippingMappedToAx] = useState<boolean | null>(details.shippingMappedToAx ?? null);
  const [shippingAddressName, setShippingAddressName] = useState<string>(
    () => (initialDeliveryIdx !== "" ? deliveryAddresses[Number(initialDeliveryIdx)]?.addressName : null) ?? (details as { shippingAddressName?: string }).shippingAddressName ?? "",
  );
  // Step 2: the order in Dynamics 365 F&O.
  const [step, setStep] = useState<"address" | "fo">("address");
  const [foStatus, setFoStatus] = useState<FoOrderStatus | null>(null);
  const [foChecks, setFoChecks] = useState<FoCheck[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [foError, setFoError] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [etoNotice, setEtoNotice] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<FoOrderRecord | null>(null);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function applyAccountDeliveryAddress(idxStr: string) {
    setSelectedDeliveryIdx(idxStr);
    const picked = idxStr === "" ? undefined : deliveryAddresses[Number(idxStr)];
    if (!picked) {
      setDraftShipping({
        street1: "",
        street2: "",
        street3: "",
        city: "",
        state: "",
        postalCode: "",
        country: "",
      });
      setShippingLocationId("");
      setShippingMappedToAx(null);
      setShippingAddressName("");
      setNamedPlace("");
      return;
    }
    setDraftShipping({
      street1: picked.street1 ?? "",
      street2: picked.street2 ?? "",
      street3: picked.street3 ?? "",
      city: picked.city ?? "",
      state: picked.state ?? "",
      postalCode: picked.postalCode ?? "",
      country: picked.country ?? "",
    });
    setShippingLocationId(picked.locationId ?? "");
    setShippingMappedToAx(picked.mappedToAx ?? null);
    setShippingAddressName(picked.addressName ?? "");
    setNamedPlace(formatNamedPlaceFromAddress(picked));
    setMissingFields([]);
    setFormError(null);
  }

  async function handleConfirmCreateOrder() {
    if (submitting) return;
    const existingFoSo = (details as { foSalesOrder?: { salesOrderNumber?: string } }).foSalesOrder?.salesOrderNumber?.trim();
    if (proposal.status === "ordered" || existingFoSo) {
      setFormError(
        existingFoSo
          ? `This proposal is already linked to F&O Sales Order ${existingFoSo}. A new order cannot be created.`
          : "This proposal already has status Ordered. A new order cannot be created.",
      );
      return;
    }
    if (selectedDeliveryIdx === "" || !deliveryAddresses[Number(selectedDeliveryIdx)]) {
      setFormError(
        deliveryAddresses.length === 0
          ? "No Delivery addresses are on file for this customer. A Delivery address must be selected before creating an order."
          : "Please select a Delivery address from the dropdown before creating the order.",
      );
      document.getElementById("order-delivery-address-select")?.focus();
      return;
    }
    const missing = missingShippingAddressFields(draftShipping);
    if (missing.length > 0) {
      setMissingFields(missing);
      setFormError("The selected Delivery address is missing required fields (Street 1, City, State/Province, Postal Code, and Country).");
      return;
    }

    setMissingFields([]);
    setFormError(null);
    setSubmitting(true);
    try {
      const mergedDetails = {
        ...details,
        quoteNumber: proposal.proposalNumber,
        shipMethod,
        deliveryTerms,
        namedPlace,
        shippingLocationId,
        shippingMappedToAx,
        shippingAddressName,
      } as QuoteDocumentDetails;
      const fields = {
        customerCompany: mergedDetails.customerCompany,
        endUser: mergedDetails.endUser,
        preparedBy: mergedDetails.preparedBy,
        quoteDate: mergedDetails.quoteDate,
        validUntil: mergedDetails.validUntil,
        details: mergedDetails,
        shippingAddress: draftShipping,
      };
      // Save the delivery address and terms first (status unchanged), then check the order for F&O.
      await updateProposal(proposal.id, fields);
      // The ETO Request summaries are attached (or refreshed) first, so they go to the sales order with the
      // other attachments. A problem here never stops the order; it is shown in the next step.
      // ETO lines first take ART's final price, lead time and description (an Accepted proposal too), so the
      // checks below see them. Then the summaries and the F&O checks run at the same time.
      const lines = await syncEtoLines(proposal.id).catch(() => null);
      const [eto, status] = await Promise.all([
        attachEtoSummaries(proposal.id, { syncLines: false }).catch((err: unknown): EtoSummaryResult => ({
          configured: true, attached: [], skipped: [], error: err instanceof Error ? err.message : "ETO summaries could not be attached.",
        })),
        getFoOrderStatus(proposal.id),
      ]);
      setEtoNotice([lines ? etoLineSyncMessage(lines) : null, etoSummaryMessage(eto)].filter(Boolean).join(" · ") || null);
      // A summary attached just now is not in this preview yet: refresh the preview in the background.
      const newFiles = eto.attached.filter((a) => !a.unchanged).map((a) => a.fileName);
      if (status.configured && newFiles.some((f) => !(status.preview?.files ?? []).some((x) => x.fileName === f))) {
        void getFoOrderStatus(proposal.id).then((fresh) => { setFoStatus(fresh); setFoChecks(fresh.checks); }).catch(() => undefined);
      }
      if (!status.configured) {
        // No F&O connection set up yet: mark Ordered as before.
        const updated = await updateProposal(proposal.id, { ...fields, status: "ordered" });
        onCompleted(updated);
        return;
      }
      setFoStatus(status);
      setFoChecks(status.checks);
      setFoError(null);
      setStep("fo");
    } catch (err) {
      if (err instanceof ProposalValidationError) {
        setFormError(err.message);
        setMissingFields(err.missingShippingFields);
      } else {
        setFormError(err instanceof Error ? err.message : "Could not save the delivery address for this order.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  /** Runs every check again against CRM and F&O (after fixing data there), without closing the dialog. */
  async function recheck() {
    if (creating || rechecking) return;
    setRechecking(true);
    try {
      const status = await getFoOrderStatus(proposal.id);
      setFoStatus(status);
      setFoChecks(status.checks);
      setFoError(null);
    } catch (err) {
      setFoError(err instanceof Error ? err.message : "The checks could not be run again.");
    } finally {
      setRechecking(false);
    }
  }

  async function handleCreateInFo() {
    if (creating) return;
    setCreating(true);
    setFoError(null);
    try {
      const result = await createFoOrder(proposal.id, (order) => setProgress(progressText(order)));
      if (result.ok) {
        setCreatedOrder(result.order);
        return;
      }
      setFoError(result.error);
      if (result.checks) setFoChecks(result.checks);
      if (result.order && foStatus) setFoStatus({ ...foStatus, order: result.order });
      // Refresh the checks so they show the state after this attempt (the error stays until the next action).
      if (!result.checks) {
        getFoOrderStatus(proposal.id).then((st) => { setFoStatus(st); setFoChecks(st.checks); }).catch(() => undefined);
      }
    } catch (err) {
      setFoError(err instanceof Error ? err.message : "The order could not be created in F&O.");
    } finally {
      setCreating(false);
      setProgress(null);
    }
  }

  async function finish() {
    try {
      onCompleted(await getProposal(proposal.id));
    } catch {
      onClose();
    }
  }

  if (step === "fo" && foStatus) {
    return (
      <FoOrderStep
        proposal={proposal}
        status={foStatus}
        checks={foChecks ?? foStatus.checks}
        creating={creating}
        progress={progress}
        error={foError}
        created={createdOrder}
        onBack={() => { setStep("address"); setFoError(null); }}
        rechecking={rechecking}
        onRecheck={recheck}
        etoNotice={etoNotice}
        onCreate={() => void handleCreateInFo()}
        onClose={onClose}
        onFinish={() => void finish()}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent
        data-testid="create-order-dialog"
        className="overflow-x-hidden sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck aria-hidden="true" className="h-4 w-4 text-primary" />
            Create Order — Confirm Shipping Information
          </DialogTitle>
          <DialogDescription>
            {proposal.proposalNumber} · Rev {proposal.revisionId} · {details.customerCompany}
          </DialogDescription>
        </DialogHeader>

        {formError && (
          <div role="alert" data-testid="create-order-error" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="space-y-4">
          <div className="space-y-3">
            <div>
              <label htmlFor="order-delivery-address-select" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Ship To Address (Delivery) <span className="text-destructive">*</span>
              </label>
              <select
                id="order-delivery-address-select"
                data-testid="select-order-delivery-address"
                disabled={deliveryAddresses.length === 0 || submitting}
                value={selectedDeliveryIdx}
                onChange={(e) => applyAccountDeliveryAddress(e.target.value)}
                className={`${inputClass} cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <option value="">
                  {deliveryAddresses.length === 0
                    ? "No Delivery addresses on file for this customer"
                    : "Select a Delivery address…"}
                </option>
                {deliveryAddresses.map((addr, idx) => (
                  <option key={`${addr.addressType}-${addr.locationId ?? idx}`} value={String(idx)}>
                    {formatAddressOption(addr)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SHIPPING_FIELDS.map((field) => {
                const isMissing = missingFields.includes(field.key);
                return (
                  <div key={field.key} className={field.span ? "sm:col-span-2" : undefined}>
                    <label htmlFor={`order-shipping-${field.key}`} className="mb-1 block text-xs font-medium">
                      {field.label}
                      {field.required && <span className="text-destructive"> *</span>}
                    </label>
                    <input
                      id={`order-shipping-${field.key}`}
                      data-testid={`input-order-shipping-${field.key}`}
                      readOnly
                      aria-invalid={isMissing}
                      placeholder={selectedDeliveryIdx === "" ? "Select a Delivery address above" : ""}
                      value={selectedDeliveryIdx === "" ? "" : draftShipping[field.key]}
                      className={`${inputClass} bg-muted/30 text-muted-foreground`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shipping Terms</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="order-shipMethod" className="mb-1 block text-xs font-medium">Ship Method</label>
                {isProspect && modeOfDeliveryOptions.length > 0 ? (
                  <select
                    id="order-shipMethod"
                    data-testid="input-order-shipMethod"
                    value={shipMethod}
                    onChange={(e) => setShipMethod(e.target.value)}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Select ship method</option>
                    {shipMethod && !modeOfDeliveryOptions.some((o) => o.value === shipMethod) && (
                      <option value={shipMethod}>{shipMethod}</option>
                    )}
                    {modeOfDeliveryOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                ) : (
                  <select
                    id="order-shipMethod"
                    data-testid="input-order-shipMethod"
                    value={shipMethod}
                    onChange={(e) => setShipMethod(e.target.value)}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Select ship method</option>
                    {(shipMethod && !(SHIP_METHOD_OPTIONS as readonly string[]).includes(shipMethod)
                      ? [shipMethod, ...SHIP_METHOD_OPTIONS]
                      : SHIP_METHOD_OPTIONS
                    ).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label htmlFor="order-deliveryTerms" className="mb-1 block text-xs font-medium">Delivery Terms</label>
                {isProspect && deliveryTermsOptions.length > 0 ? (
                  <select
                    id="order-deliveryTerms"
                    data-testid="input-order-deliveryTerms"
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Select delivery terms</option>
                    {deliveryTerms && !deliveryTermsOptions.some((o) => o.value === deliveryTerms) && (
                      <option value={deliveryTerms}>{deliveryTerms}</option>
                    )}
                    {deliveryTermsOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                ) : (
                  <select
                    id="order-deliveryTerms"
                    data-testid="input-order-deliveryTerms"
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Select delivery terms</option>
                    {(deliveryTerms && !(DELIVERY_TERMS_OPTIONS as readonly string[]).includes(deliveryTerms)
                      ? [deliveryTerms, ...DELIVERY_TERMS_OPTIONS]
                      : DELIVERY_TERMS_OPTIONS
                    ).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label htmlFor="order-namedPlace" className="mb-1 block text-xs font-medium">Named Place</label>
                <input
                  id="order-namedPlace"
                  data-testid="input-order-namedPlace"
                  value={namedPlace}
                  onChange={(e) => setNamedPlace(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              data-testid="button-confirm-create-order"
              onClick={() => void handleConfirmCreateOrder()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
              {submitting ? "Checking…" : "Next: Check Order for F&O"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const money2 = (v: unknown) =>
  typeof v === "number" ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
const shortDate = (v: unknown) => (typeof v === "string" ? v.slice(0, 10) : "—");

/** Step 2: readiness checks, what will be sent, and the button that creates the order in F&O. */
function FoOrderStep({
  proposal, status, checks, creating, progress, error, created, onBack, onCreate, onClose, onFinish, rechecking, onRecheck, etoNotice,
}: {
  proposal: ProposalDetail;
  status: FoOrderStatus;
  checks: FoCheck[];
  creating: boolean;
  progress: string | null;
  error: string | null;
  created: FoOrderRecord | null;
  onBack: () => void;
  onCreate: () => void;
  onClose: () => void;
  onFinish: () => void;
  rechecking: boolean;
  onRecheck: () => void;
  etoNotice: string | null;
}) {
  const blocking = checks.filter((c) => !c.ok && c.severity === "error");
  const warnings = checks.filter((c) => !c.ok && c.severity === "warning");
  const h = status.preview.header;
  const partial = status.order && status.order.status !== "completed" && status.order.salesOrderNumber ? status.order : null;
  const env = status.environment;
  const isProd = /prod/i.test(env);
  const [prodConfirmed, setProdConfirmed] = useState(false);
  const done = created ?? (status.order?.status === "completed" ? status.order : null);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !creating) (done ? onFinish() : onClose()); }}>
      <DialogContent data-testid="fo-order-dialog" className="max-h-[90vh] overflow-y-auto overflow-x-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck aria-hidden="true" className="h-4 w-4 text-primary" />
            Create Sales Order in Dynamics 365 F&amp;O
            <span data-testid="fo-environment" className={`rounded-sm px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${/prod/i.test(env) ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>{env}</span>
          </DialogTitle>
          <DialogDescription>
            {proposal.proposalNumber} · {String(h.SalesOrderName ?? "")} · {status.preview.dataAreaId ?? "company unknown"} · {status.preview.currency ?? "currency unknown"}
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <div data-testid="fo-order-created" className="space-y-3">
            <div className="flex items-start gap-2 rounded-sm border border-emerald-300 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                Sales order <strong data-testid="fo-sales-order-number">{done.salesOrderNumber}</strong> was created in F&amp;O {done.environment} ({done.dataAreaId})
                with {done.done.lines.length} line{done.done.lines.length === 1 ? "" : "s"}
                {done.done.notes.length ? `, ${done.done.notes.length} note${done.done.notes.length === 1 ? "" : "s"}` : ""}
                {done.done.charges.length ? `, ${done.done.charges.length} charge${done.done.charges.length === 1 ? "" : "s"}` : ""}
                {done.done.files?.length ? `, ${done.done.files.length} attached file${done.done.files.length === 1 ? "" : "s"}` : ""}.
                The proposal is now <strong>Ordered</strong>. The order is <strong>In Review</strong> in F&amp;O.
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" data-testid="button-fo-done" onClick={onFinish}
                className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90">Done</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {error && (
              <div role="alert" data-testid="fo-order-error" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {partial && (
              <div data-testid="fo-order-partial" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Sales order <strong>{partial.salesOrderNumber}</strong> was started in F&amp;O {partial.environment} but not finished
                ({partial.done.lines.length} of {status.preview.lines.length} lines sent). Creating it again continues the same order; nothing is sent twice.
              </div>
            )}
            {status.otherOrders.length > 0 && (
              <div className="rounded-sm border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                Also created in: {status.otherOrders.map((o) => `${o.environment} ${o.salesOrderNumber ?? ""} (${o.status})`).join(", ")}
              </div>
            )}

            {etoNotice && (
              <div data-testid="fo-eto-summary" className="flex items-start gap-2 rounded-sm border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                <FileText aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{etoNotice}</span>
              </div>
            )}

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Checks {blocking.length ? `· ${blocking.length} to fix` : "· ready"}{warnings.length ? ` · ${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : ""}
                </h3>
                {!done && (
                  <button type="button" data-testid="button-fo-recheck" disabled={creating || rechecking} onClick={onRecheck}
                    className="inline-flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50">
                    <RefreshCw aria-hidden="true" className={`h-3 w-3${rechecking ? " animate-spin" : ""}`} />
                    {rechecking ? "Checking…" : "Check again"}
                  </button>
                )}
              </div>
              <ul data-testid="fo-checks" className="space-y-1">
                {sortChecks(checks).map((c) => (
                  <li key={c.id} data-testid={`fo-check-${c.id}`} data-ok={c.ok} className="flex items-start gap-2 text-xs">
                    {c.ok ? <CheckCircle2 aria-label="Passed" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      : c.severity === "error" ? <XCircle aria-label="Must be fixed" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                        : <CircleAlert aria-label="Warning" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />}
                    <span>
                      <span className={c.ok ? "text-foreground" : c.severity === "error" ? "font-medium text-destructive" : "font-medium text-amber-800"}>{c.label}</span>
                      {c.detail && <span className="block text-muted-foreground">{c.detail}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="border-t border-border pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sales order header</h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                {([
                  ["Company", h.dataAreaId], ["Customer account", h.OrderingCustomerAccountNumber], ["Currency", h.CurrencyCode],
                  ["Customer PO", h.PurchOrderFormNum], ["Delivery location", h.DeliveryAddressLocationId], ["Delivery terms", h.DeliveryTermsCode],
                  ["Requested ship", shortDate(h.RequestedShippingDate)], ["Confirmed ship", shortDate(h.ConfirmedShippingDate)], ["Sales pool", h.SalesOrderPoolId],
                  ["Sales group", h.CommissionSalesRepresentativeGroupId], ["Responsible", h.OrderResponsiblePersonnelNumber], ["Agency order", h.AgencyOrder],
                  ["Contact", h.DelContactName], ["Machine type", h.TOMachineType], ["Additional support", h.TOAdditionalSupport],
                ] as [string, unknown][]).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="truncate font-medium" title={value == null ? "" : String(value)}>{value === undefined || value === null || value === "" ? "—" : String(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="border-t border-border pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Lines ({status.preview.lines.length}){status.preview.notes.length ? ` · Notes (${status.preview.notes.length})` : ""}{status.preview.charges.length ? ` · Charges (${status.preview.charges.length})` : ""}
              </h3>
              <div className="overflow-x-auto">
                <table data-testid="fo-lines" className="w-full text-xs">
                  <thead className="text-left text-muted-foreground">
                    <tr><th className="py-1 pr-2">#</th><th className="pr-2">F&amp;O item</th><th className="pr-2">Description</th><th className="pr-2 text-right">Qty</th><th className="pr-2 text-right">Price</th><th className="text-right">Disc./unit</th></tr>
                  </thead>
                  <tbody>
                    {status.preview.lines.map((l) => (
                      <tr key={l.position} className="border-t border-border/60">
                        <td className="py-1 pr-2">{l.position}</td>
                        <td className="pr-2 font-mono">{l.itemNumber}{l.itemNumber !== l.proposalItem ? <span className="block text-[10px] text-muted-foreground">from {l.proposalItem}</span> : null}{l.configuration ? <span className="block text-[10px] text-muted-foreground">config {l.configuration}</span> : null}</td>
                        <td className="max-w-[16rem] truncate pr-2" title={l.description}>{l.description}</td>
                        <td className="pr-2 text-right">{l.quantity}</td>
                        <td className="pr-2 text-right">{money2(l.salesPrice)}</td>
                        <td className="text-right">{money2(l.discountPerUnit)}</td>
                      </tr>
                    ))}
                    {status.preview.charges.map((c, i) => (
                      <tr key={`c${i}`} className="border-t border-border/60 text-muted-foreground">
                        <td className="py-1 pr-2">C{i + 1}</td><td className="pr-2 font-mono">{c.code}</td><td className="pr-2">{c.description} (charge)</td><td /><td className="pr-2 text-right">{money2(c.amount)}</td><td />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="border-t border-border pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Files attached to the sales order ({status.preview.files.length})
              </h3>
              {status.preview.files.length === 0 ? (
                <p className="text-xs text-muted-foreground">The proposal has no attachments.</p>
              ) : (
                <ul data-testid="fo-files" className="space-y-0.5 text-xs">
                  {status.preview.files.map((f) => (
                    <li key={f.fileName + f.sizeBytes} className="flex justify-between gap-2">
                      <span className="truncate" title={f.fileName}>{f.fileName}</span>
                      <span className="shrink-0 text-muted-foreground">{(f.sizeBytes / 1024 / 1024).toFixed(f.sizeBytes < 1024 * 1024 ? 2 : 1)} MB</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <button type="button" disabled={creating} onClick={onBack}
                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-sm border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50">
                <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to address
              </button>
              <div className="flex items-stretch gap-2">
                <button type="button" disabled={creating} onClick={onClose}
                  className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted disabled:opacity-50">Cancel</button>
                {isProd && !partial && (
                  <label data-testid="fo-prod-confirm" className="flex cursor-pointer items-center gap-2 rounded-sm border border-red-200 bg-red-50 px-2 text-xs font-medium text-red-800">
                    <input type="checkbox" data-testid="checkbox-fo-prod-confirm" checked={prodConfirmed} disabled={creating}
                      onChange={(e) => setProdConfirmed(e.target.checked)} className="h-3.5 w-3.5 accent-red-700" />
                    This creates a real sales order in F&amp;O {env}
                  </label>
                )}
                <button type="button" data-testid="button-create-fo-order" disabled={creating || blocking.length > 0 || (isProd && !partial && !prodConfirmed)} onClick={onCreate}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60">
                  {creating ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />}
                  {creating ? `Creating in F&O…${progress ? ` ${progress}` : ""}` : partial ? `Continue order ${partial.salesOrderNumber}` : `Create Order in F&O ${env}`}
                </button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
