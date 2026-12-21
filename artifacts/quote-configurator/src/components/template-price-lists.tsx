import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetTemplateQueryKey, getListTemplatesQueryKey, useUpdateTemplate, type TemplateSummary } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TEMPLATE_PRICE_LISTS } from "@/lib/template-price-lists";
import type { PriceListId } from "@/lib/quote-items";

export function TemplatePriceLists({ selected, onChange, disabled = false }: {
  selected: readonly PriceListId[];
  onChange: (ids: PriceListId[]) => void;
  disabled?: boolean;
}) {
  return <fieldset disabled={disabled} className="w-full">
    <legend className="mb-2 text-xs font-medium">Price Lists</legend>
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {TEMPLATE_PRICE_LISTS.map((list) => <label key={list.id} className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" data-testid={`checkbox-template-price-list-${list.id}`} checked={selected.includes(list.id)}
          onChange={(event) => onChange(event.target.checked ? [...selected, list.id] : selected.filter((id) => id !== list.id))}
          className="cursor-pointer" />
        {list.label}
      </label>)}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">Select one or more Price Lists where this System template should be available.</p>
  </fieldset>;
}

export function TemplatePriceListEditor({ template }: { template: TemplateSummary }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<PriceListId[]>([]);
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateTemplate();
  const queryClient = useQueryClient();
  return <>
    <button type="button" data-testid={`button-template-price-lists-${template.id}`}
      onClick={() => { setSelected([...template.priceListIds]); setError(null); setOpen(true); }}
      className="cursor-pointer rounded-sm border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted">Price Lists</button>
    <Dialog open={open} onOpenChange={(value) => { if (!update.isPending) setOpen(value); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Price Lists for “{template.name}”</DialogTitle>
          <DialogDescription>This changes availability only. Template lines and existing quotes are unchanged.</DialogDescription>
        </DialogHeader>
        <form onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          if (!selected.length) { setError("Select at least one Price List."); return; }
          try {
            await update.mutateAsync({ templateId: template.id, data: { priceListIds: selected } });
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey().slice(0, 1) }),
              queryClient.invalidateQueries({ queryKey: getGetTemplateQueryKey(template.id) }),
            ]);
            setOpen(false);
          } catch (failure) {
            setError((failure as { data?: { error?: string } })?.data?.error ?? "The Price Lists could not be saved. Please try again.");
          }
        }} className="space-y-5">
          <TemplatePriceLists selected={selected} onChange={setSelected} disabled={update.isPending} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <button type="button" disabled={update.isPending} onClick={() => setOpen(false)} className="rounded-sm border border-border px-3 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={update.isPending || !selected.length}
              className="rounded-sm bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
              {update.isPending ? "Saving…" : "Save Price Lists"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
