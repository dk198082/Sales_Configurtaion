import { useListSoftwarePackages } from "@workspace/api-client-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import type { PriceListId, QuoteSystemContext } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";
import { QuoteSoftwarePackageCard } from "@/components/quote-software-package-card";

type Props = { priceListId: PriceListId; quote: ReturnType<typeof useQuoteItems>; systemContext?: QuoteSystemContext };

export function QuoteRecommendedSoftware(props: Props) {
  if (props.systemContext?.quoteType !== "new-system") return null;
  return <section aria-labelledby="recommended-software-heading" data-testid="recommended-software" className="mt-8 rounded-md border border-border bg-card p-5">
    <h2 id="recommended-software-heading" className="text-lg font-bold">Recommended Software</h2>
    {props.systemContext.classification1 && props.quote.activeSystemNumber
      ? <RecommendedPackages {...props} system={props.systemContext} systemNumber={props.quote.activeSystemNumber} />
      : <p className="mt-3 text-sm text-muted-foreground">Choose a System Type to see its software packages.</p>}
  </section>;
}

function RecommendedPackages({ priceListId, quote, system, systemNumber }: Props & { system: QuoteSystemContext; systemNumber: number }) {
  const packages = useListSoftwarePackages({ sc1: system.classification1! }, {
    query: { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true, refetchInterval: 30_000 },
  });
  if (packages.isLoading) return <p role="status" className="mt-3 text-sm text-muted-foreground">Loading recommended software…</p>;
  if (packages.isError) return <p role="alert" className="mt-3 text-sm text-destructive">Could not load software packages.
    <button type="button" className="ml-2 cursor-pointer underline" onClick={() => { void packages.refetch(); }}>Retry</button>
  </p>;
  if (!packages.data?.length) return <p className="mt-3 text-sm text-muted-foreground">No recommended software is configured for this System Type.</p>;
  return <div className="mt-3 space-y-5">{alphabetizeTextOptions(packages.data, (pkg) => pkg.name).map((pkg) =>
    <QuoteSoftwarePackageCard key={`${pkg.id}:${systemNumber}`} pkg={pkg} priceListId={priceListId} quote={quote} system={system}
      systemNumber={systemNumber} onRefresh={() => { void packages.refetch(); }} />)}</div>;
}
