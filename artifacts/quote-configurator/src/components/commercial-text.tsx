import { Expand } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function CommercialText({ itemNumber, text }: { itemNumber: string; text: string | null }) {
  const hasText = !!text?.trim();
  return (
    <section aria-label="Commercial Text" data-testid="commercial-text-section" className="border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Commercial Text</h3>
        {hasText && <Dialog>
          <DialogTrigger asChild>
            <button type="button" data-testid="button-full-commercial-text" className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-accent hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Expand className="h-3.5 w-3.5" aria-hidden="true" />View full text
            </button>
          </DialogTrigger>
          <DialogContent className="w-[calc(100%_-_2rem)] max-w-3xl">
            <DialogHeader>
              <DialogTitle>Commercial Text</DialogTitle>
              <DialogDescription>Item {itemNumber}</DialogDescription>
            </DialogHeader>
            <div data-testid="full-commercial-text" className="whitespace-pre-wrap break-words text-sm leading-relaxed [overflow-wrap:anywhere]">{text}</div>
          </DialogContent>
        </Dialog>}
      </div>
      {hasText
        ? <p data-testid="commercial-text-preview" className="line-clamp-4 whitespace-pre-wrap break-words text-[13px] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
        : <p className="text-[13px] text-muted-foreground">No commercial text available.</p>}
    </section>
  );
}
