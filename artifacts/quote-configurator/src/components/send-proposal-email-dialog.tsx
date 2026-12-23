import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { AlertTriangle, FileSpreadsheet, FileText, Mail, Paperclip, Plus, Send, X } from "lucide-react";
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
const MAX_MANUAL_FILE_BYTES = 25 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const inputClass =
  "w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

function parseEmails(raw: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(/[;,\s]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(trimmed);
  }
  return list;
}

function mergeEmailLists(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((e) => e.toLowerCase()));
  const next = [...existing];
  for (const email of incoming) {
    const trimmed = email.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(trimmed);
  }
  return next;
}

function EmailChipInput({
  id,
  testId,
  emails,
  draft,
  placeholder,
  datalistId,
  disabled,
  onEmailsChange,
  onDraftChange,
}: {
  id: string;
  testId: string;
  emails: string[];
  draft: string;
  placeholder: string;
  datalistId?: string;
  disabled?: boolean;
  onEmailsChange: (next: string[]) => void;
  onDraftChange: (next: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function commitRaw(raw: string) {
    const parsed = parseEmails(raw);
    if (parsed.length > 0) {
      onEmailsChange(mergeEmailLists(emails, parsed));
    }
    onDraftChange("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === "," || e.key === ";") {
      if (draft.trim()) {
        e.preventDefault();
        commitRaw(draft);
      } else if (e.key === "," || e.key === ";") {
        e.preventDefault();
      }
    } else if (e.key === "Tab" && draft.trim()) {
      commitRaw(draft);
    } else if (e.key === "Backspace" && !draft && emails.length > 0) {
      onEmailsChange(emails.slice(0, -1));
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text");
    if (/[;,\s]/.test(pasted)) {
      e.preventDefault();
      commitRaw(`${draft} ${pasted}`);
    }
  }

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className="flex min-h-[38px] w-full flex-wrap items-center gap-1.5 rounded-sm border border-input bg-background px-2 py-1.5 text-sm focus-within:ring-2 focus-within:ring-ring"
    >
      {emails.map((email) => {
        const valid = SIMPLE_EMAIL_RE.test(email);
        return (
          <span
            key={email.toLowerCase()}
            className={
              valid
                ? "inline-flex max-w-full items-center gap-1 rounded-sm border border-border bg-muted/70 px-2 py-0.5 text-xs font-medium text-foreground"
                : "inline-flex max-w-full items-center gap-1 rounded-sm border border-destructive/50 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
            }
          >
            <span className="truncate">{email}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${email}`}
              onClick={(e) => {
                e.stopPropagation();
                onEmailsChange(emails.filter((item) => item.toLowerCase() !== email.toLowerCase()));
              }}
              className="ml-0.5 inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
            >
              <X aria-hidden="true" className="h-3 w-3" />
            </button>
          </span>
        );
      })}
      <input
        ref={inputRef}
        id={id}
        data-testid={testId}
        type="text"
        list={datalistId}
        autoComplete="off"
        disabled={disabled}
        placeholder={emails.length === 0 ? placeholder : "Add another email (Enter or ;)"}
        value={draft}
        onChange={(e) => {
          const val = e.target.value;
          if (/[;,]/.test(val)) {
            commitRaw(val);
          } else {
            onDraftChange(val);
          }
        }}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={() => {
          if (draft.trim()) commitRaw(draft);
        }}
        className="min-w-[180px] flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted-foreground/70"
      />
    </div>
  );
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

  const [toEmails, setToEmails] = useState<string[]>(() => parseEmails(resolvedRecipient.email));
  const [toDraft, setToDraft] = useState("");
  const userEditedToRef = useRef(false);
  useEffect(() => {
    if (!userEditedToRef.current && toEmails.length === 0 && !toDraft.trim() && resolvedRecipient.email) {
      setToEmails(parseEmails(resolvedRecipient.email));
    }
  }, [resolvedRecipient.email, toEmails.length, toDraft]);

  const [ccEmails, setCcEmails] = useState<string[]>(() => {
    const prep = details.preparedByEmail.trim();
    if (!prep) return [];
    if (senderEmail && prep.toLowerCase() === senderEmail.trim().toLowerCase()) return [];
    return parseEmails(prep);
  });
  const [ccDraft, setCcDraft] = useState("");

  const suggestedEmails = useMemo(() => {
    const raw: { email: string; label?: string }[] = [];
    const seen = new Set<string>();
    const add = (email: string | null | undefined, label?: string) => {
      const trimmed = (email ?? "").trim();
      if (!trimmed || !SIMPLE_EMAIL_RE.test(trimmed)) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      raw.push({ email: trimmed, label });
    };
    add(details.contactEmail, details.contactName || undefined);
    for (const c of accountContacts ?? []) {
      add(c.email, c.fullName || undefined);
    }
    add(accountEmail, details.customerCompany || undefined);
    add(details.preparedByEmail, details.preparedBy || undefined);
    return raw;
  }, [details.contactEmail, details.contactName, details.customerCompany, details.preparedByEmail, details.preparedBy, accountContacts, accountEmail]);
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
  const [manualFiles, setManualFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAttachment(id: number) {
    setSelectedAttachmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleAddManualFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const oversized = picked.find((f) => f.size > MAX_MANUAL_FILE_BYTES);
    if (oversized) {
      setError(`"${oversized.name}" exceeds the 25 MB attachment limit.`);
      return;
    }
    setError(null);
    setManualFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name.toLowerCase()}::${f.size}`));
      const next = [...prev];
      for (const file of picked) {
        const key = `${file.name.toLowerCase()}::${file.size}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          next.push(file);
        }
      }
      return next;
    });
  }

  function removeManualFile(index: number) {
    setManualFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const to = mergeEmailLists(toEmails, parseEmails(toDraft));
    const cc = mergeEmailLists(ccEmails, parseEmails(ccDraft));
    if (toDraft.trim()) {
      setToEmails(to);
      setToDraft("");
    }
    if (ccDraft.trim()) {
      setCcEmails(cc);
      setCcDraft("");
    }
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

      for (const file of manualFiles) {
        generatedAttachments.push({
          fileName: file.name,
          contentType: file.type || "application/octet-stream",
          contentBase64: await fileToBase64(file),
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

          {suggestedEmails.length > 0 && (
            <datalist id="send-email-suggestions">
              {suggestedEmails.map((item) => (
                <option key={item.email.toLowerCase()} value={item.email}>
                  {item.label ? `${item.label} (${item.email})` : item.email}
                </option>
              ))}
            </datalist>
          )}

          <div>
            <label htmlFor="send-email-to" className="mb-1 block text-xs font-medium">
              To <span className="text-destructive">*</span>
            </label>
            <EmailChipInput
              id="send-email-to"
              testId="input-send-email-to"
              emails={toEmails}
              draft={toDraft}
              placeholder="Enter email address and press Enter"
              datalistId={suggestedEmails.length > 0 ? "send-email-suggestions" : undefined}
              disabled={submitting}
              onEmailsChange={(next) => {
                userEditedToRef.current = true;
                setToEmails(next);
                setError(null);
              }}
              onDraftChange={(next) => {
                userEditedToRef.current = true;
                setToDraft(next);
                setError(null);
              }}
            />
          </div>

          <div>
            <label htmlFor="send-email-cc" className="mb-1 block text-xs font-medium">CC (optional)</label>
            <EmailChipInput
              id="send-email-cc"
              testId="input-send-email-cc"
              emails={ccEmails}
              draft={ccDraft}
              placeholder="Add CC email address and press Enter"
              datalistId={suggestedEmails.length > 0 ? "send-email-suggestions" : undefined}
              disabled={submitting}
              onEmailsChange={(next) => {
                setCcEmails(next);
                setError(null);
              }}
              onDraftChange={(next) => {
                setCcDraft(next);
                setError(null);
              }}
            />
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
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Paperclip aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                Attachments
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                disabled={submitting}
                onChange={handleAddManualFiles}
                data-testid="input-send-email-manual-files"
                className="hidden"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => fileInputRef.current?.click()}
                data-testid="button-send-email-add-files"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
              >
                <Plus aria-hidden="true" className="h-3 w-3" />
                Add files
              </button>
            </div>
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
            {manualFiles.map((file, idx) => (
              <div
                key={`${file.name}-${file.size}-${idx}`}
                data-testid={`send-email-manual-file-${idx}`}
                className="flex items-center justify-between gap-2 text-xs text-foreground"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">({formatFileSize(file.size)})</span>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => removeManualFile(idx)}
                  className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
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
