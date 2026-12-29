import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, Wrench } from "lucide-react";
import { ETO_QUERY_KEY, ETO_STAGE_LABELS, listEtoRequestsForQuote } from "@/lib/eto-request";

/** ETO requests made for this proposal number, read live from the ETO Request app. */
export function ProposalEtoRequests({ proposalNumber }: { proposalNumber: string }) {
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
      </div>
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
