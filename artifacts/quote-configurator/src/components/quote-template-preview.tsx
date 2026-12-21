import { useState } from "react";
import { Eye } from "lucide-react";
import { useGetTemplate, type TemplateLine, type TemplateSummary } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { PriceListId } from "@/lib/quote-items";
import { serviceTitle } from "@/lib/quote-templates";
import { templateMatchesPriceList } from "@/lib/template-price-lists";
import { quoteSystemColor } from "@/lib/quote-systems";

export function TemplatePreviewLines({ lines }: { lines: TemplateLine[] }) {
  if (!lines.length) return <p className="text-sm text-muted-foreground">This template has no lines.</p>;
  return <div className="max-h-[50dvh] overflow-auto rounded-sm border border-border">
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Template line details</caption>
      <thead className="sticky top-0 bg-muted text-xs text-muted-foreground"><tr>
        <th scope="col" className="px-3 py-2">System</th>
        <th scope="col" className="px-3 py-2">Item Number / Description / Configuration</th>
        <th scope="col" className="px-3 py-2 text-right">Quantity</th>
      </tr></thead>
      <tbody>{lines.map((line, index) => <tr key={index} data-testid="template-preview-line" className="border-t border-border">
        <td className="whitespace-nowrap px-3 py-3 align-top text-xs font-semibold"
          style={line.systemNumber ? { color: quoteSystemColor(line.systemNumber), boxShadow: `inset 3px 0 0 ${quoteSystemColor(line.systemNumber)}` } : undefined}>
          {line.systemNumber ? `System ${line.systemNumber}` : "Standalone"}
        </td>
        <td className="px-3 py-3">
          <b>{line.itemNumber}</b>
          <p className="mt-1 text-xs text-muted-foreground">{line.description ?? serviceTitle(line.itemNumber) ?? "Not in catalog"}</p>
          {line.configurationCode && <p className="mt-1 text-xs">Configuration: {line.configurationCode}{line.configurationName ? ` — ${line.configurationName}` : ""}</p>}
        </td>
        <td className="px-3 py-3 text-right align-top tabular-nums">{line.quantity}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function QuoteTemplatePreview({ template, priceListId, busy, adding, addError, onOpen, onAdd, inline = false }: {
  template: TemplateSummary;
  priceListId: PriceListId | null;
  busy: boolean;
  adding: boolean;
  addError: string | null;
  onOpen: () => void;
  onAdd: (template: TemplateSummary) => void;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={(value) => { if (!adding) { setOpen(value); if (value) onOpen(); } }}>
    <DialogTrigger asChild>
      <button type="button" data-testid={`button-preview-template-${template.id}`} disabled={busy}
        aria-label={`View line details for ${template.name}`}
        onClick={(e) => e.stopPropagation()}
        className={inline
          ? "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          : "flex w-full cursor-pointer items-center justify-center gap-2 border-t border-border px-4 py-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"}>
        <Eye aria-hidden="true" className="h-3.5 w-3.5" />View line details
      </button>
    </DialogTrigger>
    {open && <TemplatePreviewContent template={template} priceListId={priceListId} adding={adding} addError={addError}
      onAdd={onAdd} onClose={() => setOpen(false)} />}
  </Dialog>;
}

function TemplatePreviewContent({ template, priceListId, adding, addError, onAdd, onClose }: {
  template: TemplateSummary;
  priceListId: PriceListId | null;
  adding: boolean;
  addError: string | null;
  onAdd: (template: TemplateSummary) => void;
  onClose: () => void;
}) {
  const detail = useGetTemplate(template.id, { query: { staleTime: 0, refetchOnMount: "always" } });
  const waiting = detail.isLoading || detail.isFetching;
  const available = !!priceListId && !!detail.data && templateMatchesPriceList(detail.data, priceListId);
  return <DialogContent className="sm:max-w-3xl" onEscapeKeyDown={(event) => { if (adding) event.preventDefault(); }}
    onPointerDownOutside={(event) => { if (adding) event.preventDefault(); }}>
    <DialogHeader>
      <DialogTitle>{detail.data?.name ?? template.name}</DialogTitle>
      <DialogDescription>Template line details. Viewing does not change your proposal. Prices are applied from the selected Price List when added.</DialogDescription>
    </DialogHeader>
    {waiting ? <p role="status" className="text-sm">Loading template details…</p> :
      detail.isError ? <div role="alert" className="text-sm text-destructive">
        Could not load this template. Your quote has not changed.
        <button type="button" className="ml-2 cursor-pointer underline" onClick={() => detail.refetch()}>Retry</button>
      </div> : detail.data ? <>
        <p className="text-xs text-muted-foreground">{detail.data.lines.length} {detail.data.lines.length === 1 ? "line" : "lines"}</p>
        <TemplatePreviewLines lines={detail.data.lines} />
        {!available && <p role="alert" className="text-sm text-destructive">This template is not available for the selected Price List.</p>}
      </> : null}
    {addError && <p role="alert" className="text-sm text-destructive">{addError}</p>}
    <DialogFooter>
      <button type="button" disabled={adding} onClick={onClose} className="cursor-pointer rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50">Close</button>
      <button type="button" data-testid="button-add-previewed-template"
        disabled={adding || waiting || detail.isError || !available || !detail.data?.lines.length}
        onClick={() => { if (detail.data) onAdd(detail.data); }}
        className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
        {adding ? "Adding…" : "Add Template to Proposal"}
      </button>
    </DialogFooter>
  </DialogContent>;
}
