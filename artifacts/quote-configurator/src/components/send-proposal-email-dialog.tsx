import { useState, type FormEvent } from "react";
import { AlertTriangle, FileText, Info, Mail, Paperclip, Send } from "lucide-react";
import { sendProposalEmail, type ProposalDetail } from "@/lib/proposals-api";
import type { QuoteDocumentDetails } from "@/lib/quote-document";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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

function buildDefaultBody(proposal: ProposalDetail, details: QuoteDocumentDetails, senderName: string | null): string {
  const greeting = details.contactName.trim() ? `Hello ${details.contactName.trim()},` : "Hello,";
  const signoff = senderName?.trim() || details.preparedBy.trim() || "Tinius Olsen Sales Team";
  const validLine = details.validUntil.trim() ? `\nThis proposal is valid until ${details.validUntil.trim()}.` : "";
  return [
    greeting,
    "",
    `Please find attached Tinius Olsen Proposal ${proposal.proposalNumber} (Rev ${proposal.revisionId}) prepared for ${details.customerCompany}.${validLine}`,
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
  onClose,
  onSent,
}: {
  proposal: ProposalDetail;
  details: QuoteDocumentDetails;
  senderName: string | null;
  onClose: () => void;
  onSent: (updated: ProposalDetail, recipientCount: number) => void;
}) {
  const [toInput, setToInput] = useState(details.contactEmail.trim());
  const [ccInput, setCcInput] = useState(details.preparedByEmail.trim());
  const [subject, setSubject] = useState(
    `Tinius Olsen Proposal ${proposal.proposalNumber} (Rev ${proposal.revisionId}) — ${details.customerCompany}`,
  );
  const [body, setBody] = useState(() => buildDefaultBody(proposal, details, senderName));
  const [includeProposalPdf, setIncludeProposalPdf] = useState(true);
  const [selectedAttachmentIds, setSelectedAttachmentIds] = useState<number[]>(() =>
    proposal.attachments.map((att) => att.id),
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
      const result = await sendProposalEmail(proposal.id, {
        to,
        cc,
        subject: subject.trim(),
        body: body.trim(),
        includeProposalPdf,
        attachmentIds: selectedAttachmentIds,
        sentBy: senderName ?? details.preparedBy ?? null,
      });
      onSent(result.proposal, to.length);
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
          </DialogDescription>
        </DialogHeader>

        <div
          data-testid="send-email-test-mode-notice"
          className="flex items-start gap-2 rounded-sm border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900"
        >
          <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
          <span>
            <strong>Test mode:</strong> No live email provider is connected yet. Clicking <strong>Send Email</strong> simulates delivery and updates the Proposal status from <strong>Draft</strong> to <strong>Active</strong>.
          </span>
        </div>

        {error && (
          <div role="alert" data-testid="send-email-error" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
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
                onChange={(e) => { setToInput(e.target.value); setError(null); }}
                className={inputClass}
              />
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
              rows={7}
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
              <span>{proposal.proposalNumber}-Rev{proposal.revisionId}.pdf</span>
              <span className="text-[11px] text-muted-foreground">(Proposal document)</span>
            </label>
            {proposal.attachments.map((att) => (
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
