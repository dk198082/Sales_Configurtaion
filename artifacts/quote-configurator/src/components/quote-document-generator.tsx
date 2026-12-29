import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Check, FileText, Pencil, Printer, RefreshCw, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProposalPrintOptionsDialog, type ProposalPrintOptions } from "@/components/proposal-print-options-dialog";
import { QuoteDocument } from "@/components/quote-document";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import type { QuoteReviewLayout } from "@/lib/quote-review-layout";
import {
  buildQuoteDocument, defaultQuoteDocumentDetails, DRAFT_PROPOSAL_ID_STORAGE_KEY, generateQuoteNumber, isDraftNumber, QUOTE_DOCUMENT_STORAGE_KEY, quoteDocumentDetailsErrors, readQuoteDocumentDetails,
  type QuoteDocumentDetails,
} from "@/lib/quote-document";
import { PROPOSALS_QUERY_KEY, saveProposal } from "@/lib/proposals-api";
import { setConfiguratorReturnHref } from "@/lib/proposal-draft-session";
import { proposalPdfBaseName } from "@/lib/quote-document-pdf";
import { useWorkingAs } from "@/hooks/use-working-as";

function loadDetails(priceListId: PriceListId): QuoteDocumentDetails {
  const fallback = defaultQuoteDocumentDetails(new Date(), priceListId === "us" ? "letter" : "a4");
  try { return readQuoteDocumentDetails(window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY), fallback); } catch { return fallback; }
}

const inputClass = "w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";
const orderFields = new Set<keyof QuoteDocumentDetails>(["quoteNumber", "customerCompany", "contactName", "contactEmail", "contactPhone", "preparedBy",
  "billToAddress", "addressStreet1", "addressStreet2", "addressStreet3", "addressCity", "addressState", "addressPostalCode", "addressCountry",
  "shipMethod", "namedPlace", "paymentTerms", "deliveryTerms", "endUser"]);

function Field({ label, name, details, errors, onChange, type = "text", multiline = false, required = false, placeholder, span = false }: {
  label: string; name: keyof QuoteDocumentDetails; details: QuoteDocumentDetails; errors: Partial<Record<keyof QuoteDocumentDetails, string>>;
  onChange: (name: keyof QuoteDocumentDetails, value: string) => void; type?: string; multiline?: boolean; required?: boolean; placeholder?: string; span?: boolean;
}) {
  const id = `quote-document-${name}`;
  const error = errors[name];
  const common = { id, name, value: details[name] as string, placeholder, "aria-invalid": !!error, "aria-describedby": error ? `${id}-error` : undefined,
    "data-testid": `input-document-${name}`, readOnly: orderFields.has(name),
    onChange: (event: { target: { value: string } }) => onChange(name, event.target.value), className: inputClass };
  return (
    <div className={span ? "sm:col-span-2" : undefined}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium">{label}{required && <span className="text-destructive"> *</span>}</label>
      {multiline ? <textarea rows={3} {...common} /> : <input type={type} required={required} {...common} />}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="rounded-sm border border-border p-3">
    <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</legend>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </fieldset>;
}

export function QuoteDocumentGenerator({ items, layout, priceListId, priceListLabel, quoteType }: {
  items: QuoteItem[]; layout: QuoteReviewLayout | null | undefined; priceListId: PriceListId; priceListLabel: string; quoteType?: string;
}) {
  const queryClient = useQueryClient();
  const { user } = useWorkingAs();
  const [formOpen, setFormOpen] = useState(false);
  const [printOptionsOpen, setPrintOptionsOpen] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [details, setDetails] = useState<QuoteDocumentDetails | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof QuoteDocumentDetails, string>>>({});
  const [saveWarning, setSaveWarning] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedRevisionId, setSavedRevisionId] = useState<number>(1);
  const region = PRICE_LIST_REGION[priceListId];
  const model = useMemo(() => details ? buildQuoteDocument(items, layout, region, { includeOptional: details.includeOptional }) : null,
    [items, layout, region, details]);
  const unpriced = useMemo(() => buildQuoteDocument(items, layout, region), [items, layout, region]);

  async function persistProposal(nextDetails: QuoteDocumentDetails) {
    const built = buildQuoteDocument(items, layout, region, { includeOptional: nextDetails.includeOptional });
    const systemNumbers = new Set(items.map((item) => item.systemNumber).filter((n): n is number => n != null));
    let draftId: number | null = null;
    try {
      const rawDraftId = window.localStorage.getItem(DRAFT_PROPOSAL_ID_STORAGE_KEY);
      if (rawDraftId && /^\d+$/.test(rawDraftId)) draftId = Number(rawDraftId);
    } catch { /* ignore */ }

    const resolvedNumber = nextDetails.quoteNumber.trim() && !isDraftNumber(nextDetails.quoteNumber)
      ? nextDetails.quoteNumber.trim()
      : generateQuoteNumber();
    const detailsWithNumber: QuoteDocumentDetails = { ...nextDetails, quoteNumber: resolvedNumber };

    setSaveState("saving");
    setSaveError(null);
    try {
      const saved = await saveProposal({
        draftId,
        status: "draft",
        proposalNumber: resolvedNumber,
        customerCompany: detailsWithNumber.customerCompany.trim(),
        endUser: detailsWithNumber.endUser.trim() || null,
        preparedBy: detailsWithNumber.preparedBy.trim() || null,
        quoteDate: detailsWithNumber.quoteDate,
        validUntil: detailsWithNumber.validUntil || null,
        priceListId,
        priceListLabel,
        quoteType: quoteType ?? null,
        lineCount: items.length,
        systemCount: systemNumbers.size,
        totals: built.totals.map((entry) => ({ currency: entry.currency, net: entry.netCents / 100, list: entry.listCents / 100 })),
        details: detailsWithNumber,
        items,
        layout: layout ?? null,
        createdByUserId: user?.id ?? null,
      });
      setDetails({ ...detailsWithNumber, quoteNumber: saved.proposalNumber });
      setSavedRevisionId(saved.revisionId);
      try {
        window.localStorage.setItem(DRAFT_PROPOSAL_ID_STORAGE_KEY, String(saved.id));
        setConfiguratorReturnHref(`/proposals/${saved.id}`);
        window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify({ ...detailsWithNumber, quoteNumber: saved.proposalNumber }));
        window.dispatchEvent(new Event("to-quote:document-updated"));
      } catch { /* ignore */ }
      setSaveState("saved");
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
    } catch (err) {
      setSaveState("error");
      setSaveError(err instanceof Error ? err.message : "Could not save proposal.");
    }
  }

  function openForm() {
    const loaded = details ?? loadDetails(priceListId);
    const num = loaded.quoteNumber.trim() && !isDraftNumber(loaded.quoteNumber) ? loaded.quoteNumber.trim() : generateQuoteNumber();
    setDetails({ ...loaded, quoteNumber: num });
    setErrors({});
    setFormOpen(true);
  }

  function change(name: keyof QuoteDocumentDetails, value: string | boolean) {
    setDetails((current) => current && { ...current, [name]: value });
    setErrors((current) => { const next = { ...current }; delete next[name]; return next; });
  }

  function generate() {
    const loaded = loadDetails(priceListId);
    const num = loaded.quoteNumber.trim() && !isDraftNumber(loaded.quoteNumber) ? loaded.quoteNumber.trim() : generateQuoteNumber();
    const next = { ...loaded, quoteNumber: num };
    setDetails(next);
    const found = quoteDocumentDetailsErrors(next);
    setErrors(found);
    if (Object.keys(found).length) {
      // Incomplete/invalid details need intervention before printing.
      setFormOpen(true);
      return;
    }
    setPrintOptionsOpen(true);
  }

  function confirmPrintOptions(options: ProposalPrintOptions) {
    if (!details) return;
    const next: QuoteDocumentDetails = {
      ...details,
      showNetOnly: options.showNetOnly,
      showDiscounts: options.showNetOnly ? false : options.printDiscount,
      includeCommercialText: options.printCommercialText,
      includeOptional: options.printOptionalItems,
    };
    setDetails(next);
    try { window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify(next)); setSaveWarning(false); }
    catch { setSaveWarning(true); }
    setPrintOptionsOpen(false);
    setViewing(true);
    void persistProposal(next);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!details) return;
    const found = quoteDocumentDetailsErrors(details);
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`quote-document-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    try { window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify(details)); setSaveWarning(false); }
    catch { setSaveWarning(true); }
    setFormOpen(false);
    setViewing(true);
    void persistProposal(details);
  }

  return (
    <div>
      <button type="button" data-testid="button-generate-quote-document" onClick={generate} disabled={!items.length}
        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-transparent bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40">
        <FileText aria-hidden="true" className="h-4 w-4" /> Generate Proposal
      </button>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        {details && <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Proposal Document Details</DialogTitle>
            <DialogDescription>Customer, shipping and commercial details come from Order Details and are read-only here. Return to Order Details to change them. Dates, contact details and document options can be edited below.</DialogDescription>
          </DialogHeader>
          <form id="quote-document-form" noValidate onSubmit={submit} className="space-y-4">
            <Group title="Proposal">
              <Field label="Proposal Number" name="quoteNumber" details={details} errors={errors} onChange={change} />
              <Field label="Customer Reference / RFQ" name="customerReference" details={details} errors={errors} onChange={change} />
              <Field label="Proposal Date" name="quoteDate" type="date" required details={details} errors={errors} onChange={change} />
              <Field label="Valid Until" name="validUntil" type="date" details={details} errors={errors} onChange={change} />
            </Group>
            <Group title="Customer">
              <Field label="Customer Name" name="customerCompany" required details={details} errors={errors} onChange={change} />
              <Field label="Contact Name" name="contactName" details={details} errors={errors} onChange={change} />
              <Field label="Email" name="contactEmail" type="email" details={details} errors={errors} onChange={change} />
              <Field label="Phone" name="contactPhone" type="tel" details={details} errors={errors} onChange={change} />
              <Field label="Street 1" name="addressStreet1" span details={details} errors={errors} onChange={change} />
              <Field label="Street 2" name="addressStreet2" span details={details} errors={errors} onChange={change} />
              <Field label="Street 3" name="addressStreet3" span details={details} errors={errors} onChange={change} />
              <Field label="City" name="addressCity" details={details} errors={errors} onChange={change} />
              <Field label="State/Province" name="addressState" details={details} errors={errors} onChange={change} />
              <Field label="Zip/Postal Code" name="addressPostalCode" details={details} errors={errors} onChange={change} />
              <Field label="Country/Region" name="addressCountry" details={details} errors={errors} onChange={change} />
              <Field label="End User" name="endUser" span details={details} errors={errors} onChange={change} />
            </Group>
            <Group title="Prepared by">
              <Field label="Name" name="preparedBy" details={details} errors={errors} onChange={change} />
              <Field label="Email" name="preparedByEmail" type="email" details={details} errors={errors} onChange={change} />
              <Field label="Phone" name="preparedByPhone" type="tel" details={details} errors={errors} onChange={change} />
            </Group>
            <Group title="Terms & Notes">
              <Field label="Payment Terms" name="paymentTerms" details={details} errors={errors} onChange={change} />
              <Field label="Delivery Terms" name="deliveryTerms" details={details} errors={errors} onChange={change} />
              <Field label="Ship Method" name="shipMethod" details={details} errors={errors} onChange={change} />
              <Field label="Named Place" name="namedPlace" details={details} errors={errors} onChange={change} />
              <Field label="Lead Time" name="leadTime" details={details} errors={errors} onChange={change} />
              <Field label="Notes" name="notes" multiline span details={details} errors={errors} onChange={change} />
            </Group>
            <Group title="Document Options">
              <div>
                <label htmlFor="quote-document-paper" className="mb-1 block text-xs font-medium">Paper Size</label>
                <select id="quote-document-paper" data-testid="select-document-paper" value={details.paperSize}
                  onChange={(event) => change("paperSize", event.target.value)} className={inputClass}>
                  <option value="letter">US Letter</option>
                  <option value="a4">A4</option>
                </select>
              </div>
              <div className="flex flex-col justify-end gap-2 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" data-testid="checkbox-document-net-only" checked={details.showNetOnly === true}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      change("showNetOnly", checked);
                      if (checked) change("showDiscounts", false);
                    }} /> Show Net Only
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" data-testid="checkbox-document-discounts" checked={details.showDiscounts && details.showNetOnly !== true}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      change("showDiscounts", checked);
                      if (checked) change("showNetOnly", false);
                    }} /> Print Discount
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" data-testid="checkbox-document-optional" checked={details.includeOptional}
                    onChange={(event) => change("includeOptional", event.target.checked)} /> Include Optional items
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" data-testid="checkbox-document-images" checked={details.includeImages !== false}
                    onChange={(event) => change("includeImages", event.target.checked)} /> Include product images
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" data-testid="checkbox-document-commercial-text" checked={details.includeCommercialText !== false}
                    onChange={(event) => change("includeCommercialText", event.target.checked)} /> Print Commercial Text
                </label>
              </div>
            </Group>
            {(unpriced.unpricedLines + unpriced.unpricedOptionalLines) > 0 && <p role="status" className="text-xs text-destructive">
              {unpriced.unpricedLines + unpriced.unpricedOptionalLines} {unpriced.unpricedLines + unpriced.unpricedOptionalLines === 1 ? "line has" : "lines have"} missing pricing or a discount requiring review. They will show “Price to be confirmed” and be excluded from totals.
            </p>}
          </form>
          <DialogFooter>
            <button type="button" onClick={() => setFormOpen(false)} className="rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted">Cancel</button>
            <button type="submit" form="quote-document-form" data-testid="button-create-quote-document"
              className="rounded-sm bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90">Generate Document</button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      {details && (
        <ProposalPrintOptionsDialog
          open={printOptionsOpen}
          initialOptions={{
            showNetOnly: details.showNetOnly === true,
            printDiscount: details.showNetOnly === true ? false : details.showDiscounts,
            printCommercialText: details.includeCommercialText !== false,
            printOptionalItems: details.includeOptional !== false,
          }}
          confirmLabel="Generate Proposal"
          onOpenChange={setPrintOptionsOpen}
          onConfirm={confirmPrintOptions}
        />
      )}

      {viewing && details && model && <QuoteDocumentViewer
        title="Proposal Document"
        documentTitle={proposalPdfBaseName(details.quoteNumber, savedRevisionId)}
        onClose={() => setViewing(false)}
        onEdit={() => { setViewing(false); openForm(); }}
        saveWarning={saveWarning}
        saveStatus={saveState === "saving" ? "Saving to Proposals…" : saveState === "saved" ? "Saved to Proposals" : saveState === "error" ? (saveError ?? "Could not save proposal.") : undefined}
        saveStatusKind={saveState === "error" ? "error" : saveState === "saved" ? "saved" : "saving"}
        onRetrySave={saveState === "error" ? () => void persistProposal(details) : undefined}>
        <QuoteDocument model={model} details={details} priceListLabel={priceListLabel} revisionNumber={savedRevisionId} />
        <style>{`@page { size: ${details.paperSize === "a4" ? "A4" : "letter"}; margin: 14mm 13mm 16mm;
          @bottom-left { content: "tiniusolsen.com"; color: #ff2f33; font: 7.5pt Inter, Arial, sans-serif; }
          @bottom-center { content: ${JSON.stringify(details.quoteNumber.trim() ? `Proposal ${details.quoteNumber.trim()}` : "Draft Proposal")}; color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; }
          @bottom-right { content: "Page " counter(page) " of " counter(pages); color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; } }`}</style>
      </QuoteDocumentViewer>}
    </div>
  );
}

export function QuoteDocumentViewer({ children, onClose, onEdit, saveWarning = false, title = "Proposal Document", documentTitle, saveStatus, saveStatusKind, onRetrySave }: {
  children: ReactNode;
  onClose: () => void;
  onEdit?: () => void;
  saveWarning?: boolean;
  title?: string;
  documentTitle?: string;
  saveStatus?: string;
  saveStatusKind?: "saving" | "saved" | "error";
  onRetrySave?: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [printing, setPrinting] = useState(false);
  const resolvedDocumentTitle = documentTitle?.trim().replace(/\.pdf$/i, "") || undefined;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousTitle = document.title;
    if (resolvedDocumentTitle) document.title = resolvedDocumentTitle;
    document.body.classList.add("qd-printing");
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.title = previousTitle;
      document.body.classList.remove("qd-printing");
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [resolvedDocumentTitle]);

  async function print() {
    setPrinting(true);
    try { await document.fonts?.ready; } catch { /* Print with fallback fonts. */ }
    try {
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".qd-sheet img"));
      await Promise.all(
        imgs.map((img) => {
          if (img.complete) return img.decode?.().catch(() => {});
          return new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 4000);
          });
        }),
      );
    } catch { /* Proceed to print even if an image fails to decode. */ }
    if (resolvedDocumentTitle) document.title = resolvedDocumentTitle;
    setPrinting(false);
    window.print();
  }

  return createPortal(
    <div className="qd-viewer" role="dialog" aria-modal="true" aria-label="Proposal document preview" data-testid="quote-document-viewer">
      <div className="qd-toolbar">
        <h2>{title}</h2>
        {saveStatus && (
          <span
            data-testid="status-proposal-saved"
            className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium ${
              saveStatusKind === "saved" ? "bg-emerald-500/15 text-emerald-300" : saveStatusKind === "error" ? "bg-red-500/20 text-red-200" : "bg-white/10 text-white/80"
            }`}
          >
            {saveStatusKind === "saved" && <Check aria-hidden="true" size={12} />}
            {saveStatus}
          </span>
        )}
        {onRetrySave && (
          <button type="button" onClick={onRetrySave}>
            <RefreshCw aria-hidden="true" size={14} /> Retry Save
          </button>
        )}
        {onEdit && <button type="button" onClick={onEdit} data-testid="button-edit-quote-document"><Pencil aria-hidden="true" size={14} /> Edit details</button>}
        <button type="button" className="qd-primary" onClick={print} disabled={printing} data-testid="button-print-quote-document">
          <Printer aria-hidden="true" size={14} /> Print / Save as PDF
        </button>
        <button type="button" ref={closeButton} onClick={onClose} aria-label="Close proposal document" data-testid="button-close-quote-document"><X aria-hidden="true" size={14} /> Close</button>
      </div>
      <div className="qd-scroll">
        <p className="qd-hint">To download a PDF, choose <strong>Print / Save as PDF</strong>, then select “Save as PDF” as the destination.
          {saveWarning && " These details could not be saved in this browser and will need to be re-entered next time."}</p>
        {children}
      </div>
    </div>,
    document.body,
  );
}
