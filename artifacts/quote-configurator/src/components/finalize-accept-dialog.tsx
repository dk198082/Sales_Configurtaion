import { useMemo, useRef, useState, type DragEvent } from "react";
import { AlertTriangle, Check, CheckCircle2, FileText, Paperclip, Trash2, Upload } from "lucide-react";
import {
  ProposalValidationError, updateProposal, uploadProposalAttachment,
  type ProposalDetail,
} from "@/lib/proposals-api";
import { PRICE_LIST_REGION } from "@/lib/quote-items";
import { buildQuoteDocument, type QuoteDocumentDetails } from "@/lib/quote-document";
import { buildOrderAgencySheet } from "@/lib/order-agency-sheet";
import { fetchAgencySheetRates } from "@/lib/sales-groups-api";
import {
  acceptedProposalPdfFileName,
  generateOrderAgencySheetPdfFile,
  generateProposalPdfFile,
  orderAgencySheetPdfFileName,
} from "@/lib/quote-document-pdf";
import { QuoteDocument } from "@/components/quote-document";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type WizardStep = "po" | "preview";

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FinalizeAcceptDialog({
  proposal,
  details,
  uploadedBy,
  onClose,
  onCompleted,
}: {
  proposal: ProposalDetail;
  details: QuoteDocumentDetails;
  uploadedBy: string | null;
  onClose: () => void;
  onCompleted: (updated: ProposalDetail, poCount: number) => void;
}) {
  const [step, setStep] = useState<WizardStep>("po");
  const [stepError, setStepError] = useState<string | null>(null);
  const [poFiles, setPoFiles] = useState<File[]>([]);
  const [draggingOver, setDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);

  const mergedDetails: QuoteDocumentDetails = useMemo(
    () => ({
      ...details,
      quoteNumber: proposal.proposalNumber,
    }),
    [details, proposal.proposalNumber],
  );

  const docModel = useMemo(() => {
    const region = PRICE_LIST_REGION[proposal.priceListId];
    return buildQuoteDocument(proposal.items, proposal.layout, region, {
      includeOptional: mergedDetails.includeOptional,
    });
  }, [proposal.items, proposal.layout, proposal.priceListId, mergedDetails.includeOptional]);

  const acceptedFileName = acceptedProposalPdfFileName(proposal.proposalNumber, proposal.revisionId);
  const isAgent = (mergedDetails.sellingEntity ?? "").trim().toLowerCase() === "agent";
  const agencySheetFileName = orderAgencySheetPdfFileName(proposal.proposalNumber, proposal.revisionId);

  function addPoFiles(incoming: FileList | File[] | null) {
    if (!incoming) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;
    const oversized = list.find((f) => f.size > MAX_ATTACHMENT_BYTES);
    if (oversized) {
      setStepError(`"${oversized.name}" exceeds the 25 MB maximum file size.`);
      return;
    }
    const empty = list.find((f) => f.size === 0);
    if (empty) {
      setStepError(`"${empty.name}" is empty and cannot be attached.`);
      return;
    }
    setStepError(null);
    setPoFiles((prev) => [...prev, ...list]);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingOver(false);
    addPoFiles(event.dataTransfer.files);
  }

  async function handleConfirmAccept() {
    if (submitting) return;
    setSubmitting(true);
    setStepError(null);
    try {
      const pdfFile = await generateProposalPdfFile({
        model: docModel,
        details: mergedDetails,
        priceListLabel: proposal.priceListLabel,
        fileName: acceptedFileName,
        accepted: true,
      });

      for (const poFile of poFiles) {
        await uploadProposalAttachment(proposal.id, poFile, uploadedBy);
      }
      await uploadProposalAttachment(proposal.id, pdfFile, uploadedBy);

      if (isAgent) {
        const region = PRICE_LIST_REGION[proposal.priceListId];
        const salesGroup = (mergedDetails.salesGroup ?? "").trim();
        const itemNumbers = [...new Set(proposal.items.map((i) => i.itemNumber).filter(Boolean))];
        const ratesResponse = itemNumbers.length > 0
          ? await fetchAgencySheetRates(salesGroup, itemNumbers).catch(() => ({
              salesGroup,
              salesGroupName: "",
              ratesByItemNumber: {},
            }))
          : { salesGroup, salesGroupName: "", ratesByItemNumber: {} };
        const agencyModel = buildOrderAgencySheet({
          items: proposal.items,
          region,
          ratesByItemNumber: ratesResponse.ratesByItemNumber,
        });
        const agencyPdfFile = await generateOrderAgencySheetPdfFile({
          model: agencyModel,
          details: mergedDetails,
          priceListLabel: proposal.priceListLabel,
          proposalNumber: proposal.proposalNumber,
          revisionNumber: proposal.revisionId,
          salesGroup,
          salesGroupName: ratesResponse.salesGroupName || "",
          fileName: agencySheetFileName,
        });
        await uploadProposalAttachment(proposal.id, agencyPdfFile, uploadedBy);
      }

      const updated = await updateProposal(proposal.id, {
        status: "accepted",
        customerCompany: mergedDetails.customerCompany,
        endUser: mergedDetails.endUser,
        preparedBy: mergedDetails.preparedBy,
        quoteDate: mergedDetails.quoteDate,
        validUntil: mergedDetails.validUntil,
        details: mergedDetails,
      });

      onCompleted(updated, poFiles.length);
    } catch (err) {
      if (err instanceof ProposalValidationError) {
        setStepError(err.message);
      } else {
        setStepError(err instanceof Error ? err.message : "Could not finalize and accept this proposal.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const steps: { id: WizardStep; number: number; label: string }[] = [
    { id: "po", number: 1, label: "Attach PO" },
    { id: "preview", number: 2, label: "Preview & Accept" },
  ];
  const currentIdx = steps.findIndex((s) => s.id === step);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent
        data-testid="finalize-accept-dialog"
        className={`overflow-x-hidden ${step === "preview" ? "sm:max-w-5xl" : "sm:max-w-2xl"}`}
      >
        <DialogHeader>
          <DialogTitle>Finalize &amp; Accept Proposal</DialogTitle>
          <DialogDescription>
            {proposal.proposalNumber} · Rev {proposal.revisionId} · {mergedDetails.customerCompany}
          </DialogDescription>
        </DialogHeader>

        {/* Stepper */}
        <ol className="flex items-center gap-2 border-b border-border pb-3 text-xs">
          {steps.map((s, idx) => {
            const done = idx < currentIdx;
            const active = idx === currentIdx;
            return (
              <li key={s.id} className="flex items-center gap-2">
                {idx > 0 && <span aria-hidden="true" className="text-muted-foreground/50">→</span>}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 font-medium ${
                    active
                      ? "bg-primary/10 text-primary"
                      : done
                        ? "text-emerald-700"
                        : "text-muted-foreground"
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : done
                          ? "bg-emerald-700 text-white"
                          : "border border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    {done ? <Check aria-hidden="true" className="h-2.5 w-2.5" /> : s.number}
                  </span>
                  {s.label}
                </span>
              </li>
            );
          })}
        </ol>

        {stepError && (
          <div role="alert" data-testid="finalize-step-error" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{stepError}</span>
          </div>
        )}

        {/* STEP 1: Attach Purchase Order */}
        {step === "po" && (
          <div data-testid="finalize-step-po" className="space-y-4">
            <div
              onDragOver={(e) => { e.preventDefault(); setDraggingOver(true); }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-10 text-center transition-colors ${
                draggingOver
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted/20 hover:border-primary/50 hover:bg-muted/40"
              }`}
            >
              <Upload aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
              <p className="mt-3 text-sm font-medium text-foreground">
                Drag and drop the customer&apos;s Purchase Order here
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                or click to browse files (PDF, image, Word, etc. · max 25 MB each)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                data-testid="input-finalize-po-file"
                onChange={(e) => {
                  addPoFiles(e.target.files);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              />
            </div>

            {poFiles.length > 0 && (
              <div className="rounded-md border border-border bg-card">
                <div className="border-b border-border px-3.5 py-2 text-xs font-semibold text-foreground">
                  Purchase Order Files to Attach ({poFiles.length})
                </div>
                <ul className="divide-y divide-border">
                  {poFiles.map((file, idx) => (
                    <li key={`${file.name}-${file.size}-${idx}`} className="flex items-center justify-between gap-2 px-3.5 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate text-xs font-medium text-foreground">{file.name}</span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{formatBytes(file.size)}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${file.name}`}
                        onClick={() => setPoFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {proposal.attachments.length > 0 && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Paperclip aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                Already attached to this proposal: {proposal.attachments.map((a) => a.fileName).join(", ")}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <button
                type="button"
                onClick={onClose}
                className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="button-finalize-po-next"
                onClick={() => { setStepError(null); setStep("preview"); }}
                className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                {poFiles.length > 0 ? "Continue to Preview" : "Skip PO & Preview"}
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Preview Accepted Proposal & Confirm */}
        {step === "preview" && (
          <div data-testid="finalize-step-preview" className="min-w-0 space-y-3">
            <div className="rounded-md border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                <span>
                  <strong className="text-foreground">Will attach:</strong> {acceptedFileName}
                  {isAgent ? ` + ${agencySheetFileName}` : ""}
                  {poFiles.length > 0 ? ` + ${poFiles.map((f) => f.name).join(", ")}` : ""}
                </span>
                <span>·</span>
                <span>Status will change to <strong className="text-emerald-700">Accepted</strong></span>
              </div>
            </div>

            <div className="max-h-[56vh] overflow-y-auto overflow-x-auto rounded-md border border-border bg-muted/50 p-4">
              <QuoteDocument
                model={docModel}
                details={mergedDetails}
                priceListLabel={proposal.priceListLabel}
                revisionNumber={proposal.revisionId}
                accepted
              />
            </div>

            <div className="flex justify-between gap-2 border-t border-border pt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => { setStepError(null); setStep("po"); }}
                className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Back
              </button>
              <div className="flex gap-2">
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
                  data-testid="button-confirm-finalize-accept"
                  onClick={() => void handleConfirmAccept()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                  {submitting ? "Generating & Attaching…" : "Confirm & Accept Proposal"}
                </button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
