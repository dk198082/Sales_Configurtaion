import { Link } from "wouter";
import { ArrowRight } from "lucide-react";

export function QuoteContinueStep({ addAnotherHref, onAddAnother, nextSystemNumber, skipOrderDetails = false }: {
  addAnotherHref: "/quote/classification" | "/quote/software-license" | "/quote/tooling-accessories";
  onAddAnother?: () => boolean;
  nextSystemNumber?: number;
  skipOrderDetails?: boolean;
}) {
  const options = [
    {
      id: "add-another-system",
      title: "Yes",
      subtitle: nextSystemNumber ? `Add System ${nextSystemNumber}` : "Add another system",
      href: addAnotherHref,
    },
    {
      id: "proceed-order-details",
      title: "No",
      subtitle: skipOrderDetails ? "Proceed to Review Proposal" : "Proceed to Order Details",
      href: skipOrderDetails ? "/quote/review" : "/quote/order-details",
    },
  ];
  return (
    <div aria-label="Add another system options" className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
      {options.map((option) => (
        <Link key={option.id} href={option.href} data-testid={`option-${option.id}`}
          onClick={(event) => { if (option.id === "add-another-system" && onAddAnother && !onAddAnother()) event.preventDefault(); }}
          className="group text-left rounded-md border border-border bg-card p-6 min-h-[150px] flex items-center justify-between gap-4 transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <div>
            <span className="block text-xl font-bold">{option.title}</span>
            <span className="mt-1.5 block text-sm text-muted-foreground">{option.subtitle}</span>
          </div>
          <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
        </Link>
      ))}
    </div>
  );
}
