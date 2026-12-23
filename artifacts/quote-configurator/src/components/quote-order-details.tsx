import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { useWorkingAs } from "@/hooks/use-working-as";
import {
  getOpportunityFilters,
  listAccountAddresses,
  listAccountContacts,
  OPPORTUNITIES_QUERY_KEY,
  type AccountAddress,
  type AccountContact,
} from "@/lib/opportunities-api";
import {
  BANK_DOCUMENT_DETAILS, BANK_DOCUMENT_OPTIONS, DEFAULT_BANK_DOCUMENT, DEFAULT_LETTER_OF_CREDIT,
  DEFAULT_WARRANTY_PERIOD, defaultQuoteDocumentDetails, DELIVERY_TERMS_OPTIONS, formatCustomerAddress,
  LETTER_OF_CREDIT_DETAILS, LETTER_OF_CREDIT_OPTIONS, letterOfCreditFromPaymentAndUsUkIn,
  normalizeShippingDocuments, PAYMENT_TERMS_OPTIONS, QUOTE_DOCUMENT_STORAGE_KEY, readQuoteDocumentDetails,
  SHIP_METHOD_OPTIONS, SHIPPING_DOCUMENT_OPTIONS, toggleShippingDocument, WARRANTY_PERIOD_OPTIONS,
  WARRANTY_TERMS_OPTIONS, warrantyTermsFromUsUkIn, type QuoteDocumentDetails,
} from "@/lib/quote-document";
import { getCustomerLockState } from "@/lib/quote-customer-lock";

type FieldSpec = {
  name: keyof QuoteDocumentDetails;
  label: string;
  kind?: "text" | "email" | "tel" | "date" | "select";
  options?: readonly string[];
  placeholder?: string;
  span?: boolean;
};

const topFields: readonly FieldSpec[] = [
  { name: "customerCompany", label: "Customer Name" },
  { name: "contactName", label: "Contact Name" },
  { name: "contactEmail", label: "Email", kind: "email" },
  { name: "contactPhone", label: "Phone Number", kind: "tel" },
  { name: "preparedBy", label: "Prepared by" },
  { name: "endUser", label: "End User" },
];

const addressFields: readonly FieldSpec[] = [
  { name: "addressStreet1", label: "Street 1", span: true },
  { name: "addressStreet2", label: "Street 2", span: true },
  { name: "addressStreet3", label: "Street 3", span: true },
  { name: "addressCity", label: "City" },
  { name: "addressState", label: "State/Province" },
  { name: "addressPostalCode", label: "Zip/Postal Code" },
  { name: "addressCountry", label: "Country/Region" },
];

const commercialFields: readonly FieldSpec[] = [
  { name: "shipMethod", label: "Ship Method", kind: "select", options: SHIP_METHOD_OPTIONS, placeholder: "Select ship method" },
  { name: "namedPlace", label: "Named Place" },
  { name: "paymentTerms", label: "Payment Terms", kind: "select", options: PAYMENT_TERMS_OPTIONS, placeholder: "Select payment terms" },
  { name: "deliveryTerms", label: "Delivery Terms", kind: "select", options: DELIVERY_TERMS_OPTIONS, placeholder: "Select delivery terms" },
  { name: "requestedShipDate", label: "Requested Ship Date", kind: "date" },
  { name: "confirmedShipDate", label: "Confirmed Ship Date", kind: "date" },
];

export function QuoteOrderDetails() {
  const { priceListId } = useQuoteDraft();
  const { user } = useWorkingAs();
  const opportunityFiltersQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "filters"],
    queryFn: getOpportunityFilters,
    staleTime: 5 * 60_000,
  });
  const ownerOptions = opportunityFiltersQuery.data?.owner ?? [];
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<QuoteDocumentDetails>(() => {
    const fallback = defaultQuoteDocumentDetails(new Date(), priceListId === "us" ? "letter" : "a4");
    try {
      return readQuoteDocumentDetails(window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY), fallback);
    } catch {
      return fallback;
    }
  });

  const accountContactsQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "account-contacts", details.customerId ?? "", details.customerCompany ?? ""],
    queryFn: () =>
      listAccountContacts({
        accountId: details.customerId,
        accountName: details.customerCompany,
      }),
    enabled: Boolean(details.customerId?.trim() || details.customerCompany?.trim()),
  });

  const accountAddressesQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "account-addresses", details.customerId ?? "", details.customerCompany ?? ""],
    queryFn: () =>
      listAccountAddresses({
        accountId: details.customerId,
        accountName: details.customerCompany,
      }),
    enabled: Boolean(details.customerId?.trim() || details.customerCompany?.trim()),
  });

  const lockState = useMemo(
    () =>
      getCustomerLockState({
        details,
        accountAddresses: accountAddressesQuery.data?.addresses,
      }),
    [details, accountAddressesQuery.data?.addresses],
  );

  function selectAccountContact(contact: AccountContact) {
    const fallbackAccountPhone =
      accountContactsQuery.data?.accountTelephone1 ?? details.accountTelephone1 ?? "";
    setDetails((current) => ({
      ...current,
      customerId: accountContactsQuery.data?.accountId ?? current.customerId,
      accountTelephone1: fallbackAccountPhone || current.accountTelephone1,
      contactName: contact.fullName,
      contactEmail: contact.email ?? "",
      contactPhone: contact.mobilePhone || fallbackAccountPhone || "",
    }));
  }

  function formatAccountAddressOption(addr: AccountAddress): string {
    const parts = [
      addr.addressName,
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

  function applyBillingAddress(addr: AccountAddress) {
    setDetails((current) => {
      const next: QuoteDocumentDetails = {
        ...current,
        addressStreet1: addr.street1 ?? "",
        addressStreet2: addr.street2 ?? "",
        addressStreet3: addr.street3 ?? "",
        addressCity: addr.city ?? "",
        addressState: addr.state ?? "",
        addressPostalCode: addr.postalCode ?? "",
        addressCountry: addr.country ?? "",
        billingLocationId: addr.locationId ?? "",
        billingMappedToAx: addr.mappedToAx ?? null,
      };
      next.billToAddress = formatCustomerAddress(next);
      return next;
    });
  }

  function isFieldReadOnly(name: keyof QuoteDocumentDetails): boolean {
    if (name === "customerCompany") return lockState.lockCustomerFields;
    if (name === "contactName" || name === "contactEmail" || name === "contactPhone") {
      return lockState.lockContactFields;
    }
    if (
      name === "addressStreet1" ||
      name === "addressStreet2" ||
      name === "addressStreet3" ||
      name === "addressCity" ||
      name === "addressState" ||
      name === "addressPostalCode" ||
      name === "addressCountry"
    ) {
      return lockState.lockBillingAddressFields;
    }
    return false;
  }

  function persist(next: QuoteDocumentDetails) {
    try {
      window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify(next));
      setError(null);
    } catch {
      setError("Order details could not be saved in this browser. Keep this page open and retry before continuing.");
    }
  }
  useEffect(() => { persist(details); }, [details]);
  useEffect(() => {
    if (user) setDetails((current) => current.preparedBy ? current : {
      ...current, preparedBy: user.name, preparedByEmail: current.preparedByEmail || user.email || "",
    });
  }, [user]);

  function renderField({ name, label, kind = "text", options, placeholder, span }: FieldSpec) {
    const effectiveKind = name === "preparedBy" ? "select" : kind;
    const effectiveOptions = name === "preparedBy" ? ownerOptions : options;
    const effectivePlaceholder = name === "preparedBy" ? "Select owner…" : placeholder;
    const value = (details[name] as string | undefined) ?? "";
    const readOnly = isFieldReadOnly(name);
    const emailInvalid = name === "contactEmail" && value.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
    const id = `order-${name}`;
    const className = `w-full rounded-sm border border-input px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive ${
      readOnly ? "bg-muted/30 text-muted-foreground" : "bg-background"
    }`;
    const onChange = (event: { target: { value: string } }) => {
      if (readOnly) return;
      setDetails((current) => {
        const nextVal = event.target.value;
        if (name === "paymentTerms") {
          return {
            ...current,
            paymentTerms: nextVal,
            letterOfCredit: letterOfCreditFromPaymentAndUsUkIn(nextVal, current.companyCode),
          };
        }
        return { ...current, [name]: nextVal };
      });
    };
    const selectOptions = effectiveOptions ? (value && !effectiveOptions.includes(value) ? [value, ...effectiveOptions] : effectiveOptions) : [];
    const contacts = accountContactsQuery.data?.contacts ?? [];
    return <div key={name} className={span ? "sm:col-span-2" : undefined}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-medium">{label}</label>
        {name === "contactName" && contacts.length > 0 && (
          <span className="text-[10px] font-medium text-muted-foreground">
            {contacts.length} account {contacts.length === 1 ? "contact" : "contacts"}
          </span>
        )}
      </div>
      {name === "contactName" && contacts.length > 0 && (
        <select
          aria-label="Select contact linked to account"
          data-testid="select-order-account-contact"
          value={
            contacts.find(
              (c) => c.fullName.toLowerCase() === (details.contactName ?? "").trim().toLowerCase(),
            )?.id ?? ""
          }
          onChange={(e) => {
            const picked = contacts.find((c) => c.id === e.target.value);
            if (picked) selectAccountContact(picked);
          }}
          className="mb-1.5 w-full cursor-pointer rounded-sm border border-input bg-muted/30 px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">Select contact from account…</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName}{c.email ? ` (${c.email})` : ""}
            </option>
          ))}
        </select>
      )}
      {effectiveKind === "select" ? (
        <select id={id} data-testid={`input-order-${name}`} value={value} onChange={onChange} className={className}>
          <option value="">{effectivePlaceholder ?? `Select ${label.toLowerCase()}`}</option>
          {selectOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      ) : (
        <input id={id} data-testid={`input-order-${name}`} type={effectiveKind} value={value} readOnly={readOnly}
          aria-invalid={emailInvalid || undefined} onChange={onChange} className={className} />
      )}
      {emailInvalid && <p role="alert" className="mt-1 text-xs text-destructive">Enter a valid email address.</p>}
    </div>;
  }

  return (
    <section className="mt-8">
      <div className="rounded-md border border-border bg-card p-4">
        <h2 className="text-base font-semibold">Order Details</h2>
        <p className="mt-1 text-xs text-muted-foreground">These fields appear on the printed proposal. Changes are saved automatically in this browser.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="order-quoteNumber" className="mb-1 block text-xs font-medium">Proposal Number</label>
            <input id="order-quoteNumber" data-testid="input-order-quoteNumber" readOnly value={details.quoteNumber}
              placeholder="Assigned when you click Save and Review Proposal"
              className="w-full rounded-sm border border-input bg-muted px-3 py-2 text-sm" />
            <p className="mt-1 text-xs text-muted-foreground">
              {details.quoteNumber.trim()
                ? "This Proposal Number is saved with your proposal."
                : "A Proposal Number is assigned when you click Save and Review Proposal."}
            </p>
          </div>
          {topFields.map(renderField)}
          <fieldset className="sm:col-span-2 rounded-sm border border-border p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Customer Address</legend>
            {(() => {
              const all = accountAddressesQuery.data?.addresses ?? [];
              const invoiceAddrs = all.filter((a) => a.addressType === "Invoice");
              const primaryAddrs = all.filter((a) => a.addressType === "Primary");
              const billingAddrs = [...invoiceAddrs, ...primaryAddrs];
              if (billingAddrs.length === 0) return null;
              return (
                <div className="mb-3 mt-1">
                  <label htmlFor="select-order-billing-address" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                    Billing Address Lookup (Invoice / Primary)
                  </label>
                  <select
                    id="select-order-billing-address"
                    data-testid="select-order-billing-address"
                    value=""
                    onChange={(e) => {
                      const picked = billingAddrs.find((a) => a.id === e.target.value);
                      if (picked) applyBillingAddress(picked);
                    }}
                    className="w-full cursor-pointer rounded-sm border border-input bg-muted/30 px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">Select Invoice / Primary address ({billingAddrs.length})…</option>
                    {invoiceAddrs.length > 0 && (
                      <optgroup label="Invoice">
                        {invoiceAddrs.map((a) => (
                          <option key={a.id} value={a.id}>{formatAccountAddressOption(a)}</option>
                        ))}
                      </optgroup>
                    )}
                    {primaryAddrs.length > 0 && (
                      <optgroup label="Primary">
                        {primaryAddrs.map((a) => (
                          <option key={a.id} value={a.id}>{formatAccountAddressOption(a)}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              );
            })()}
            <div className="mt-1 grid gap-3 sm:grid-cols-2">
              {addressFields.map(renderField)}
              {lockState.billingMappedToAx !== null && (
                <div>
                  <label htmlFor="order-billing-mapped-ax" className="mb-1 block text-xs font-medium">Mapped to AX</label>
                  <div
                    id="order-billing-mapped-ax"
                    data-testid="status-order-billing-mapped-ax"
                    className="flex h-[38px] items-center rounded-sm border border-input bg-muted/30 px-3 text-xs font-medium"
                  >
                    {lockState.billingMappedToAx === true ? (
                      <span className="text-emerald-700">Yes</span>
                    ) : (
                      <span className="text-amber-700">No</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </fieldset>
          {commercialFields.map(renderField)}
          <div className="sm:col-span-2">
            <label htmlFor="order-warrantyTerms" className="mb-1 block text-xs font-medium">Terms Warranty</label>
            <select
              id="order-warrantyTerms"
              data-testid="input-order-warrantyTerms"
              value={details.warrantyTerms?.trim() || warrantyTermsFromUsUkIn(details.companyCode)}
              onChange={(e) => setDetails((current) => ({ ...current, warrantyTerms: e.target.value }))}
              className="w-full rounded-sm border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Select terms warranty</option>
              {WARRANTY_TERMS_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 rounded-sm border border-border bg-muted/15 p-3.5" data-testid="section-order-warranty-period">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Warranty Period
            </p>
            <div role="radiogroup" aria-label="Warranty Period" className="space-y-3">
              {WARRANTY_PERIOD_OPTIONS.map((opt) => {
                const selected = (details.warrantyPeriod?.trim() || DEFAULT_WARRANTY_PERIOD) === opt.value;
                return (
                  <label key={opt.value} className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="radio"
                      name="order-warranty-period"
                      value={opt.value}
                      checked={selected}
                      onChange={() => setDetails((current) => ({ ...current, warrantyPeriod: opt.value }))}
                      data-testid={`radio-order-warranty-${opt.months}`}
                      className="mt-0.5 h-4 w-4 cursor-pointer accent-primary"
                    />
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold text-foreground">{opt.label}</span>
                      {opt.description && (
                        <span className="mt-0.5 text-xs text-muted-foreground">
                          Description &nbsp; {opt.description}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="sm:col-span-2 rounded-sm border border-border bg-muted/15 p-3.5" data-testid="section-order-shipping-documents">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Shipping Documents
            </p>
            <div role="group" aria-label="Shipping Documents" className="grid gap-2 sm:grid-cols-2">
              {SHIPPING_DOCUMENT_OPTIONS.map((doc) => {
                const selectedDocs = normalizeShippingDocuments(details.shippingDocuments);
                const checked = selectedDocs.includes(doc);
                return (
                  <label key={doc} className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setDetails((current) => ({
                          ...current,
                          shippingDocuments: toggleShippingDocument(current.shippingDocuments, doc),
                        }))
                      }
                      data-testid={`checkbox-order-shipdoc-${doc.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                      className="h-4 w-4 cursor-pointer accent-primary"
                    />
                    <span>{doc}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div>
            <label htmlFor="order-bankDocument" className="mb-1 block text-xs font-medium">Bank Document</label>
            <select
              id="order-bankDocument"
              data-testid="input-order-bankDocument"
              value={details.bankDocument?.trim() || DEFAULT_BANK_DOCUMENT}
              onChange={(e) => setDetails((current) => ({ ...current, bankDocument: e.target.value }))}
              className="w-full rounded-sm border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {BANK_DOCUMENT_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="order-letterOfCredit" className="mb-1 block text-xs font-medium">Letter of Credit</label>
            <select
              id="order-letterOfCredit"
              data-testid="input-order-letterOfCredit"
              value={details.letterOfCredit?.trim() || DEFAULT_LETTER_OF_CREDIT}
              onChange={(e) => setDetails((current) => ({ ...current, letterOfCredit: e.target.value }))}
              className="w-full rounded-sm border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {LETTER_OF_CREDIT_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          {BANK_DOCUMENT_DETAILS[details.bankDocument?.trim() || ""] && (
            <div className="sm:col-span-2 rounded-sm border border-border bg-muted/20 p-3.5" data-testid="preview-order-bank-details">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Bank Details ({details.bankDocument})
              </p>
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                {BANK_DOCUMENT_DETAILS[details.bankDocument?.trim() || ""]}
              </pre>
            </div>
          )}
          {LETTER_OF_CREDIT_DETAILS[details.letterOfCredit?.trim() || ""] && (
            <div className="sm:col-span-2 rounded-sm border border-border bg-muted/20 p-3.5" data-testid="preview-order-letter-of-credit">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Letter of Credit Procedures ({details.letterOfCredit})
              </p>
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                {LETTER_OF_CREDIT_DETAILS[details.letterOfCredit?.trim() || ""]}
              </pre>
            </div>
          )}
        </div>
      </div>
      {error && <div role="alert" className="mt-3 text-sm text-destructive">{error}
        <button type="button" onClick={() => persist(details)} className="ml-2 underline">Retry save</button>
      </div>}
    </section>
  );
}
