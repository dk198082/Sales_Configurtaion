import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus } from "lucide-react";
import { getListTemplatesQueryKey, useCreateTemplate, type TemplateScope } from "@workspace/api-client-react";
import { useWorkingAs } from "@/hooks/use-working-as";
import { templateLinesFromQuote } from "@/lib/quote-templates";
import type { QuoteItem } from "@/lib/quote-items";
import type { PriceListId } from "@/lib/quote-items";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { TEMPLATE_PRICE_LISTS } from "@/lib/template-price-lists";
import { TemplatePriceLists } from "@/components/template-price-lists";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function QuoteSaveTemplate({ items, mode = "inline" }: { items: QuoteItem[]; mode?: "inline" | "button" }) {
  const { user, isAdmin, canEditTemplates } = useWorkingAs();
  const { priceListId } = useQuoteDraft();
  const queryClient = useQueryClient();
  const create = useCreateTemplate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<TemplateScope | null>(null);
  const [selectedLists, setSelectedLists] = useState<PriceListId[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const activeScope: TemplateScope = isAdmin ? (scope ?? "system") : "user";
  const allowedScopes: readonly TemplateScope[] = isAdmin ? ["user", "system"] : ["user"];
  const priceListIds = selectedLists ?? (priceListId ? [priceListId] : TEMPLATE_PRICE_LISTS.map((list) => list.id));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(null);
    const trimmed = name.trim();
    if (!trimmed) { setError("Enter a template name."); return; }
    if (activeScope === "user" && !user) { setError("Choose who you are working as before saving a User template."); return; }
    if (activeScope === "system" && !priceListIds.length) { setError("Select at least one Price List."); return; }
    try {
      const template = await create.mutateAsync({ data: {
        name: trimmed, scope: activeScope, ownerUserId: activeScope === "user" ? user!.id : null, lines: templateLinesFromQuote(items),
        ...(activeScope === "system" ? { priceListIds } : {}),
      } });
      await queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey().slice(0, 1) });
      setSaved(`Saved as ${template.scope === "system" ? "System" : "User"} template “${template.name}”.`);
      setName("");
      setSelectedLists(null);
      if (mode === "button") setOpen(false);
    } catch (failure) {
      const message = (failure as { data?: { error?: string } })?.data?.error;
      setError(message ?? "The template could not be saved. Your quote has not changed. Please try again.");
    }
  }

  const formContent = (
    <>
      <form onSubmit={submit} className={mode === "button" ? "mt-2 space-y-4" : "mt-3 flex flex-wrap items-end gap-3"}>
        <label className={mode === "button" ? "flex flex-col gap-1 text-xs font-medium" : "flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-medium"}>
          Template name
          <input data-testid="input-template-name" value={name} maxLength={200} onChange={(event) => setName(event.target.value)}
            autoFocus={mode === "button"}
            placeholder="e.g. 1000SL Standard Tensile Setup"
            className="h-9 rounded-sm border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <fieldset className="flex items-center gap-1.5 text-sm">
          <legend className="sr-only">Template type</legend>
          {allowedScopes.map((value) => {
            const disabled = value === "user" && !user;
            return <label key={value} title={disabled ? "Select Working as to save a User template" : undefined} className={`flex items-center gap-1.5 rounded-sm border px-3 h-9 ${activeScope === value ? "border-primary bg-primary/5" : "border-border"} ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
              <input type="radio" name="template-scope" value={value} data-testid={`radio-template-scope-${value}`} checked={activeScope === value}
                disabled={disabled} onChange={() => setScope(value)} className="cursor-pointer" />
              {value === "user" ? "User" : "System"}
            </label>;
          })}
        </fieldset>
        {activeScope === "system" && <TemplatePriceLists selected={priceListIds} onChange={setSelectedLists} disabled={create.isPending} />}
        <div className={mode === "button" ? "flex items-center justify-end gap-2 pt-2" : ""}>
          {mode === "button" && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-3.5 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
          )}
          <button type="submit" data-testid="button-save-template" disabled={create.isPending || items.length === 0 || (activeScope === "system" && !priceListIds.length)}
            className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
            {create.isPending ? "Saving…" : "Save as Template"}
          </button>
        </div>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      {saved && <p role="status" data-testid="status-template-saved" className="mt-2 text-sm text-emerald-700">{saved}</p>}
    </>
  );

  // Coordinators cannot save Template Proposals.
  if (!canEditTemplates) return null;
  if (mode === "button") {
    return (
      <>
        <button
          type="button"
          data-testid="button-open-save-template"
          disabled={items.length === 0}
          onClick={() => {
            setError(null);
            setSaved(null);
            setOpen(true);
          }}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-transparent bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <BookmarkPlus aria-hidden="true" className="h-4 w-4" /> Save as Template
        </button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Save as Template</DialogTitle>
              <DialogDescription>
                Save the current proposal lines (parts, configurations, quantities, and Systems) as a reusable template.
              </DialogDescription>
            </DialogHeader>
            {formContent}
          </DialogContent>
        </Dialog>
        {saved && <p role="status" data-testid="status-template-saved" className="text-xs font-medium text-emerald-700">{saved}</p>}
      </>
    );
  }

  return (
    <section aria-label="Save as Template" data-testid="section-save-template" className="mt-6 rounded-md border border-border bg-card p-4">
      <h2 className="text-base font-semibold">Save as Template</h2>
      {formContent}
    </section>
  );
}
