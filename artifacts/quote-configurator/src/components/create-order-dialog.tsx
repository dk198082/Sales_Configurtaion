import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, PackageCheck } from "lucide-react";
import {
  missingShippingAddressFields, ProposalValidationError, updateProposal,
  type ProposalDetail, type ShippingAddress,
} from "@/lib/proposals-api";
import type { AccountAddress, ProspectTermOption } from "@/lib/opportunities-api";
import {
  DELIVERY_TERMS_OPTIONS, SHIP_METHOD_OPTIONS, type QuoteDocumentDetails,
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
  const parts = [
    addr.street1,
    addr.street2,
    addr.street3,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country,
  ].filter(Boolean);
  return `[${addr.addressType}] ${parts.join(", ")}`;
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
  const [namedPlace, setNamedPlace] = useState(details.namedPlace ?? "");
  const [shippingLocationId, setShippingLocationId] = useState(details.shippingLocationId ?? "");
  const [shippingMappedToAx, setShippingMappedToAx] = useState<boolean | null>(details.shippingMappedToAx ?? null);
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
    setMissingFields([]);
    setFormError(null);
  }

  async function handleConfirmCreateOrder() {
    if (submitting) return;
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
      const mergedDetails: QuoteDocumentDetails = {
        ...details,
        quoteNumber: proposal.proposalNumber,
        shipMethod,
        deliveryTerms,
        namedPlace,
        shippingLocationId,
        shippingMappedToAx,
      };
      const updated = await updateProposal(proposal.id, {
        status: "ordered",
        customerCompany: mergedDetails.customerCompany,
        endUser: mergedDetails.endUser,
        preparedBy: mergedDetails.preparedBy,
        quoteDate: mergedDetails.quoteDate,
        validUntil: mergedDetails.validUntil,
        details: mergedDetails,
        shippingAddress: draftShipping,
      });
      onCompleted(updated);
    } catch (err) {
      if (err instanceof ProposalValidationError) {
        setFormError(err.message);
        setMissingFields(err.missingShippingFields);
      } else {
        setFormError(err instanceof Error ? err.message : "Could not create order for this proposal.");
      }
    } finally {
      setSubmitting(false);
    }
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
          <div className="rounded-sm border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            Verify the customer&apos;s Delivery address and shipping terms below. Confirming marks this proposal as <strong className="text-foreground">Ordered</strong> to prepare it for ERP Sales Order entry.
          </div>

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
              {submitting ? "Creating Order…" : "Confirm & Create Order"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
