import { ClipboardList } from "lucide-react";

export function QuoteStepPlaceholder({ step }: { step: { id: string; title: string } }) {
  return (
    <section aria-label={`${step.title} placeholder`} data-testid={`placeholder-${step.id}`} className="mt-8 rounded-md border border-dashed border-input bg-card px-6 py-10 sm:px-10 text-center">
      <ClipboardList aria-hidden="true" className="h-7 w-7 mx-auto text-accent mb-4" />
      <p className="text-[10px] uppercase tracking-[0.16em] text-accent">Details to be defined</p>
      <h2 className="mt-2 text-lg font-semibold">{step.title}</h2>
    </section>
  );
}
