import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, FileText, Wrench } from "lucide-react";
import { attachEtoSummaries, ETO_QUERY_KEY, ETO_STAGE_LABELS, etoSummaryMessage, listEtoRequestsForQuote } from "@/lib/eto-request";

/** ETO requests made for this proposal number, read live from the ETO Request app. */
export function ProposalEtoRequests({ proposalNumber, proposalId, canAttach = true, onAttached }: {
  proposalNumber: string;
  /** With a proposal id, the box offers "Attach summaries" (a PDF per request, kept as proposal attachments). */
  proposalId?: number;
  canAttach?: boolean;
  onAttached?: () => void;
}) {
  const [attaching, setAttaching] = useState(false);
  const [attachMessage, setAttachMessage] = useState<string | null>(null);
  async function attach() {
    if (!proposalId || attaching) return;
    setAttaching(true);
    setAttachMessage(null);
    try {
      const r = await attachEtoSummaries(proposalId);
      setAttachMessage(etoSummaryMessage(r) ?? "No ETO summary to attach.");
      if (r.attached.length) onAttached?.();
    } catch (err) {
      setAttachMessage(err instanceof Error ? err.message : "Could not attach the ETO summaries.");
    } finally {
      setAttaching(false);
    }
  }
  const query = useQuery({
    queryKey: [...ETO_QUERY_KEY, "for-quote", proposalNumber],
    queryFn: () => listEtoRequestsForQuote(proposalNumber),
    staleTime: 60_000,
    retry: 1,
  });
  // Nothing to show: no ETO requests, or the ETO connection is not set up. Keep the page quiet.
  if (query.isLoading || (query.data && (!query.data.configured || query.data.items.length === 0))) return null;
  return (
    <section data-testid="proposal-eto-requests-section" className="rounded-md border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Wrench aria-hidden="true" className="h-4 w-4 text-sidebar-primary" />
          ETO Requests{query.data ? ` (${query.data.items.length})` : ""}
        </h2>
        {proposalId && canAttach && (
          <button type="button" data-testid="button-attach-eto-summaries" disabled={attaching} onClick={attach}
            title="Attach a PDF summary of each ETO request to this proposal (sent to the F&O sales order with the other attachments)"
            className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50">
            <FileText aria-hidden="true" className="h-3.5 w-3.5" />
            {attaching ? "Attaching…" : "Attach summaries"}
          </button>
        )}
      </div>
      {attachMessage && (
        <p data-testid="eto-summary-message" className="border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">{attachMessage}</p>
      )}
      {query.isError ? (
        <p className="px-4 py-4 text-xs text-muted-foreground">ETO requests could not be loaded from the ETO Request app.</p>
      ) : (
        <ul className="divide-y divide-border">
          {query.data!.items.map((eto) => (
            <li key={eto.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`proposal-eto-${eto.id}`}>
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold">{eto.etoNumber ?? `Draft #${eto.id}`}</p>
                <p className="text-[11px] text-muted-foreground">
                  {ETO_STAGE_LABELS[eto.stage] ?? eto.stage} · {new Date(eto.createdAt).toLocaleDateString()}
                </p>
              </div>
              <Link href={`/eto-requests/${eto.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Open <ArrowRight aria-hidden="true" className="h-3 w-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
