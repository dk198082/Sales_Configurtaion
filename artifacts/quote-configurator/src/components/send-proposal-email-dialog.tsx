import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, FileSpreadsheet, FileText, Info, Mail, Paperclip, Send } from "lucide-react";
import {
  sendProposalEmail,
  type ProposalDetail,
  type SendProposalEmailResponse,
} from "@/lib/proposals-api";
import type { AccountContact } from "@/lib/opportunities-api";
import { buildQuoteDocument, type QuoteDocumentDetails } from "@/lib/quote-document";
import { PRICE_LIST_REGION } from "@/lib/quote-items";
import { buildOrderAgencySheet } from "@/lib/order-agency-sheet";
import { fetchAgencySheetRates } from "@/lib/sales-groups-api";
import {
  acceptedProposalPdfFileName,
  generateOrderAgencySheetPdfFile,
  generateProposalPdfFile,
  orderAgencySheetPdfFileName,
} from "@/lib/quote-document-pdf";
import { isAgentSellingEntity, resolveDefaultRecipientEmail } from "@/lib/proposal-email-helpers";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inputClass =
  "w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

function parseEmails(raw: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(/[;,]/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(trimmed);
  }
  return list;
}

function buildDefaultBody(
  proposal: ProposalDetail,
  details: QuoteDocumentDetails,
  senderName: string | null,
  includeAgencySheet: boolean,
): string {
  const greeting = details.contactName.trim() ? `Hello ${details.contactName.trim()},` : "Hello,";
  const signoff = senderName?.trim() || details.preparedBy.trim() || "Tinius Olsen Sales Team";
  const validLine = details.validUntil.trim() ? `\nThis proposal is valid until ${details.validUntil.trim()}.` : "";
  const docSummary = includeAgencySheet
    ? `Tinius Olsen Proposal ${proposal.proposalNumber} (Rev ${proposal.revisionId}) and the Order Agency Sheet prepared for ${details.customerCompany}`
    : `Tinius Olsen Proposal ${proposal.proposalNumber} (Rev ${proposal.revisionId}) prepared for ${details.customerCompany}`;
  return [
    greeting,
    "",
    `Please find attached ${docSummary}.${validLine}`,
    "",
    "Please let me know if you have any questions or would like to review any details.",
    "",
    "Best regards,",
    signoff,
    "Tinius Olsen",
  ].join("\n");
}

export function SendProposalEmailDialog({
  proposal,
  details,
  senderName,
  senderEmail,
  accountEmail,
  accountContacts,
  onClose,
  onSent,
}: {
  proposal: ProposalDetail;
  details: QuoteDocumentDetails;
  senderName: string | null;
  senderEmail: string | null;
  accountEmail?: string | null;
  accountContacts?: AccountContact[];
  onClose: () => void;
  onSent: (updated: ProposalDetail, email: SendProposalEmailResponse["email"]) => void;
}) {
  const isAgent = isAgentSellingEntity(details.sellingEntity);
  const isFinalized = proposal.status === "accepted";
  const canAttachAgencySheet = isAgent && isFinalized;

  const proposalReportFileName = isFinalized
    ? acceptedProposalPdfFileName(proposal.proposalNumber, proposal.revisionId)
    : `${proposal.proposalNumber}-Rev${proposal.revisionId}.pdf`;
  const agencySheetFileName = orderAgencySheetPdfFileName(proposal.proposalNumber, proposal.revisionId);

  const resolvedRecipient = useMemo(
    () =>
      resolveDefaultRecipientEmail({
        contactEmail: details.contactEmail,
        contactName: details.contactName,
        accountContacts,
        accountEmail,
      }),
    [details.contactEmail, details.contactName, accountContacts, accountEmail],
  );

  const [toInput, setToInput] = useState(resolvedRecipient.email);
  const userEditedToRef = useRef(false);
  useEffect(() => {
    if (!userEditedToRef.current && !toInput.trim() && resolvedRecipient.email) {
      setToInput(resolvedRecipient.email);
    }
  }, [resolvedRecipient.email, toInput]);

  const [ccInput, setCcInput] = useState(() => {
    const prep = details.preparedByEmail.trim();
    if (!prep) return "";
    if (senderEmail && prep.toLowerCase() === senderEmail.trim().toLowerCase()) return "";
    return prep;
  });
  const [subject, setSubject] = useState(
    `Tinius Olsen Proposal ${proposal.proposalNumber} (Rev ${proposal.revisionId}) — ${details.customerCompany}`,
  );
  const [body, setBody] = useState(() =>
    buildDefaultBody(proposal, details, senderName, canAttachAgencySheet),
  );
  const [includeProposalPdf, setIncludeProposalPdf] = useState(true);
  const [includeOrderAgencySheet, setIncludeOrderAgencySheet] = useState(canAttachAgencySheet);

  // Filter out duplicate uploaded copies of the auto-generated Proposal PDF / Order Agency Sheet PDF,
  // and hide any Order Agency Sheet upload when selling entity is not Agent or proposal is not finalized.
  const extraAttachments = useMemo(() => {
    const generatedNames = new Set([
      proposalReportFileName.toLowerCase(),
      agencySheetFileName.toLowerCase(),
    ]);
    return proposal.attachments.filter((att) => {
      const lower = att.fileName.trim().toLowerCase();
      if (generatedNames.has(lower)) return false;
      if (!canAttachAgencySheet && /order-agency-sheet/i.test(lower)) return false;
      return true;
    });
  }, [proposal.attachments, proposalReportFileName, agencySheetFileName, canAttachAgencySheet]);

  const [selectedAttachmentIds, setSelectedAttachmentIds] = useState<number[]>(() =>
    extraAttachments.map((att) => att.id),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAttachment(id: number) {
    setSelectedAttachmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const to = parseEmails(toInput);
    const cc = parseEmails(ccInput);
    if (to.length === 0) {
      setError("Enter at least one recipient email address in the To field.");
      return;
    }
    const invalidTo = to.find((addr) => !SIMPLE_EMAIL_RE.test(addr));
    if (invalidTo) {
      setError(`Invalid recipient email address: ${invalidTo}`);
      return;
    }
    const invalidCc = cc.find((addr) => !SIMPLE_EMAIL_RE.test(addr));
    if (invalidCc) {
      setError(`Invalid CC email address: ${invalidCc}`);
      return;
    }
    if (!subject.trim()) {
      setError("Email subject is required.");
      return;
    }
    if (!body.trim()) {
      setError("Email message cannot be empty.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const generatedAttachments: { fileName: string; contentType: string; contentBase64: string }[] = [];
      const storedNames = new Set(proposal.attachments.map((a) => a.fileName.trim().toLowerCase()));
      const region = PRICE_LIST_REGION[proposal.priceListId];

      if (includeProposalPdf && !storedNames.has(proposalReportFileName.toLowerCase())) {
        const docModel = buildQuoteDocument(proposal.items, proposal.layout, region, {
          includeOptional: details.includeOptional,
        });
        const pdfFile = await generateProposalPdfFile({
          model: docModel,
          details: { ...details, quoteNumber: proposal.proposalNumber },
          priceListLabel: proposal.priceListLabel,
          fileName: proposalReportFileName,
          accepted: isFinalized,
        });
        generatedAttachments.push({
          fileName: pdfFile.name,
          contentType: pdfFile.type || "application/pdf",
          contentBase64: await fileToBase64(pdfFile),
        });
      }

      if (canAttachAgencySheet && includeOrderAgencySheet && !storedNames.has(agencySheetFileName.toLowerCase())) {
        const salesGroup = (details.salesGroup ?? "").trim();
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
          details: { ...details, quoteNumber: proposal.proposalNumber },
          priceListLabel: proposal.priceListLabel,
          proposalNumber: proposal.proposalNumber,
          revisionNumber: proposal.revisionId,
          salesGroup,
          salesGroupName: ratesResponse.salesGroupName || "",
          fileName: agencySheetFileName,
        });
        generatedAttachments.push({
          fileName: agencyPdfFile.name,
          contentType: agencyPdfFile.type || "application/pdf",
          contentBase64: await fileToBase64(agencyPdfFile),
        });
      }

      const result = await sendProposalEmail(proposal.id, {
        from: senderEmail?.trim() || null,
        to,
        cc,
        subject: subject.trim(),
        body: body.trim(),
        includeProposalPdf,
        includeOrderAgencySheet: canAttachAgencySheet ? includeOrderAgencySheet : false,
        attachmentIds: selectedAttachmentIds.filter((id) => extraAttachments.some((a) => a.id === id)),
        generatedAttachments,
        sentBy: senderName ?? details.preparedBy ?? null,
      });
      onSent(result.proposal, result.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send proposal email.");
    } finally {
      setSubmitting(false);
    }
  }

  const recipientHint =
    resolvedRecipient.source === "proposal-contact"
      ? "Auto-populated from the contact on this proposal."
      : resolvedRecipient.source === "account-contact"
        ? "Auto-populated from the matching account contact."
        : resolvedRecipient.source === "account"
          ? "Auto-populated from the account email."
          : "No email found on the contact or account — enter recipient email address(es).";

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent data-testid="send-proposal-email-dialog" className="overflow-x-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail aria-hidden="true" className="h-4 w-4 text-primary" />
            Send Proposal Email
          </DialogTitle>
          <DialogDescription>
            {proposal.proposalNumber} · Rev {proposal.revisionId} · {details.customerCompany}
            {details.sellingEntity ? ` · ${details.sellingEntity}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div
          data-testid="send-email-graph-notice"
          className="flex items-start gap-2 rounded-sm border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-foreground"
        >
          <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            Sends via <strong>Microsoft Graph</strong> from your Microsoft 365 mailbox (saved to Sent Items)
            {proposal.status === "draft" ? (
              <> and activates the Proposal from <strong>Draft</strong> to <strong>Active</strong>.</>
            ) : (
              <> and records the sent details on this proposal.</>
            )}
          </span>
        </div>

        {error && (
          <div role="alert" data-testid="send-email-error" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
          <div>
            <label htmlFor="send-email-from" className="mb-1 block text-xs font-medium">
              From (Signed-in user)
            </label>
            <input
              id="send-email-from"
              data-testid="input-send-email-from"
              type="text"
              readOnly
              value={senderEmail?.trim() || "Signed-in user email not available"}
              className={`${inputClass} bg-muted/40 text-muted-foreground`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="send-email-to" className="mb-1 block text-xs font-medium">
                To <span className="text-destructive">*</span>
              </label>
              <input
                id="send-email-to"
                data-testid="input-send-email-to"
                type="text"
                autoComplete="off"
                placeholder="customer@example.com"
                value={toInput}
                onChange={(e) => {
                  userEditedToRef.current = true;
                  setToInput(e.target.value);
                  setError(null);
                }}
                className={inputClass}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">{recipientHint}</p>
            </div>
            <div>
              <label htmlFor="send-email-cc" className="mb-1 block text-xs font-medium">CC (optional)</label>
              <input
                id="send-email-cc"
                data-testid="input-send-email-cc"
                type="text"
                autoComplete="off"
                placeholder="colleague@tiniusolsen.com"
                value={ccInput}
                onChange={(e) => { setCcInput(e.target.value); setError(null); }}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label htmlFor="send-email-subject" className="mb-1 block text-xs font-medium">
              Subject <span className="text-destructive">*</span>
            </label>
            <input
              id="send-email-subject"
              data-testid="input-send-email-subject"
              type="text"
              value={subject}
              onChange={(e) => { setSubject(e.target.value); setError(null); }}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="send-email-body" className="mb-1 block text-xs font-medium">
              Message <span className="text-destructive">*</span>
            </label>
            <textarea
              id="send-email-body"
              data-testid="input-send-email-body"
              rows={6}
              value={body}
              onChange={(e) => { setBody(e.target.value); setError(null); }}
              className={inputClass}
            />
          </div>

          <div className="rounded-sm border border-border bg-muted/20 p-3 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Paperclip aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
              Attachments
            </p>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={includeProposalPdf}
                onChange={(e) => setIncludeProposalPdf(e.target.checked)}
                data-testid="checkbox-send-email-proposal-pdf"
                className="h-3.5 w-3.5 rounded border-input"
              />
              <FileText aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
              <span>{proposalReportFileName}</span>
              <span className="text-[11px] text-muted-foreground">(Proposal report)</span>
            </label>
            {canAttachAgencySheet && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={includeOrderAgencySheet}
                  onChange={(e) => setIncludeOrderAgencySheet(e.target.checked)}
                  data-testid="checkbox-send-email-agency-sheet"
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <FileSpreadsheet aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                <span>{agencySheetFileName}</span>
                <span className="text-[11px] text-muted-foreground">(Order Agency Sheet — Agent finalized)</span>
              </label>
            )}
            {isAgent && !isFinalized && (
              <p className="text-[11px] text-muted-foreground">
                Selling Entity is <strong>Agent</strong>: only the Proposal report is attached now. Once this proposal is activated and finalized, both the Proposal report and the Order Agency Sheet will be attached.
              </p>
            )}
            {!isAgent && (
              <p className="text-[11px] text-muted-foreground">
                Selling Entity is not Agent: only the Proposal report is attached.
              </p>
            )}
            {extraAttachments.map((att) => (
              <label key={att.id} className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={selectedAttachmentIds.includes(att.id)}
                  onChange={() => toggleAttachment(att.id)}
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span className="truncate">{att.fileName}</span>
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-9 cursor-pointer rounded-sm border border-border px-4 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="button-confirm-send-email"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send aria-hidden="true" className="h-3.5 w-3.5" />
              {submitting ? "Sending…" : "Send Email"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
