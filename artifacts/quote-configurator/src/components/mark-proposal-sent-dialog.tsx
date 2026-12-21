import { useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { markProposalAsSent, type ProposalDetail } from "@/lib/proposals-api";

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function MarkProposalSentDialog({
  open,
  onOpenChange,
  proposal,
  sentBy,
  onMarkedSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposal: ProposalDetail;
  sentBy: string | null;
  onMarkedSent: (updated: ProposalDetail) => void;
}) {
  const [sentTo, setSentTo] = useState("");
  const [sentDate, setSentDate] = useState(todayIsoDate);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultRecipient =
      proposal.details.contactEmail?.trim() ||
      proposal.details.contactName?.trim() ||
      "";
    setSentTo(defaultRecipient);
    setSentDate(todayIsoDate());
    setError(null);
    setSubmitting(false);
  }, [open, proposal.id, proposal.details.contactEmail, proposal.details.contactName]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedTo = sentTo.trim();
    if (!trimmedTo) {
      setError("Enter who the proposal was sent to.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sentDate)) {
      setError("Enter the date the proposal was sent.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await markProposalAsSent(proposal.id, {
        sentTo: trimmedTo,
        sentDate,
        sentBy,
      });
      onMarkedSent(updated);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark proposal as sent.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MailCheck aria-hidden="true" className="h-4 w-4 text-primary" />
            Activate Proposal
          </DialogTitle>
          <DialogDescription>
            Record who received {proposal.proposalNumber} and the date it was sent. This moves the proposal from <strong>Draft</strong> to <strong>Active</strong>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="mark-sent-to" className="block text-xs font-medium text-foreground mb-1">
              Sent To <span className="text-destructive">*</span>
            </label>
            <input
              id="mark-sent-to"
              type="text"
              required
              autoFocus
              value={sentTo}
              onChange={(e) => setSentTo(e.target.value)}
              placeholder="Recipient name or email address"
              data-testid="input-mark-sent-to"
              className="h-9 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div>
            <label htmlFor="mark-sent-date" className="block text-xs font-medium text-foreground mb-1">
              Sent Date <span className="text-destructive">*</span>
            </label>
            <input
              id="mark-sent-date"
              type="date"
              required
              value={sentDate}
              onChange={(e) => setSentDate(e.target.value)}
              data-testid="input-mark-sent-date"
              className="h-9 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <DialogFooter>
            <button
              type="button"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="button-confirm-mark-sent"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <MailCheck aria-hidden="true" className="h-3.5 w-3.5" />
              {submitting ? "Activating…" : "Activate"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
