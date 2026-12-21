import { useMemo, useState } from "react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import { AlertTriangle, Search } from "lucide-react";
import { ApiError, getPart, getTemplate, useListTemplates, getListTemplatesQueryKey, type PartDetail, type TemplateSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkingAs } from "@/hooks/use-working-as";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { QuoteItems } from "@/components/quote-items";
import { QuoteSaveTemplate } from "@/components/quote-save-template";
import { QuoteOrderDetails } from "@/components/quote-order-details";
import { isTemplateQuote } from "@/lib/quote-flow";
import type { PriceListId, QuoteItem } from "@/lib/quote-items";
import { isTemplateService, quoteItemsFromTemplate } from "@/lib/quote-templates";
import { templateMatchesPriceList } from "@/lib/template-price-lists";
import { QuoteTemplatePreview } from "@/components/quote-template-preview";

export function templateGroups(templates: TemplateSummary[], userId: number | null, priceListId?: PriceListId) {
  return [
    { id: "system", title: "System Templates", items: templates.filter((t) => t.scope === "system" && (!priceListId || templateMatchesPriceList(t, priceListId))) },
    { id: "mine", title: "My Templates", items: templates.filter((t) => t.scope === "user" && t.ownerUserId === userId) },
    { id: "shared", title: "Shared With Me", items: templates.filter((t) => t.scope === "user" && t.ownerUserId !== userId) },
  ];
}

export const templateCounts = (t: TemplateSummary) =>
  `${t.lineCount} ${t.lineCount === 1 ? "line" : "lines"}${t.systemCount ? ` · ${t.systemCount} ${t.systemCount === 1 ? "System" : "Systems"}` : ""}`;

async function loadParts(itemNumbers: string[]) {
  const parts: Record<string, PartDetail | null> = {};
  await Promise.all(itemNumbers.map(async (itemNumber) => {
    try { parts[itemNumber] = await getPart(itemNumber); }
    catch (error) {
      if (error instanceof ApiError && error.status === 404) parts[itemNumber] = null;
      else throw error;
    }
  }));
  return parts;
}

export function QuoteTemplateSelectStep({ priceList, storageError, onLoaded }: {
  priceList: string;
  storageError: boolean;
  onLoaded: (template: TemplateSummary, items: QuoteItem[]) => void;
}) {
  const { user } = useWorkingAs();
  const { quote, priceListId } = useQuoteDraft();
  const params = { ...(user ? { userId: user.id } : {}), ...(priceListId ? { priceListId } : {}) };
  const templates = useListTemplates(params, { query: { queryKey: getListTemplatesQueryKey(params), enabled: !!priceListId } });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(template: TemplateSummary) {
    if (loading !== null) return;
    setLoading(template.id);
    setError(null);
    try {
      const detail = await getTemplate(template.id);
      if (!priceListId || !templateMatchesPriceList(detail, priceListId)) {
        throw new Error("This System template is not available for the selected Price List. Your quote has not changed.");
      }
      const itemNumbers = [...new Set(detail.lines.map((line) => line.itemNumber).filter((itemNumber) => !isTemplateService(itemNumber)))];
      const items = quoteItemsFromTemplate(detail.lines, await loadParts(itemNumbers));
      if (!quote.addTemplate(items)) throw new Error("The template could not be added to your quote. Your quote has not changed. Please check browser storage and try again.");
      onLoaded(detail, items);
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof ApiError) ? failure.message : "The template could not be loaded. Your quote has not changed. Please try again.");
      setLoading(null);
    }
  }

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return templateGroups(templates.data ?? [], user?.id ?? null, priceListId ?? undefined)
      .map((group) => ({
        ...group,
        items: term
          ? group.items.filter((t) =>
              [t.name, t.ownerName].some((v) => String(v ?? "").toLowerCase().includes(term)),
            )
          : group.items,
      }))
      .filter((group) => group.items.length > 0);
  }, [templates.data, user?.id, priceListId, search]);

  return (
    <QuoteStepLayout step={1} title="Select From Existing Template" backHref="/quote/source"
      context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" }]} storageError={storageError}>
      <div className="mt-6 relative max-w-md">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          data-testid="input-search-templates"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search templates by name or owner…"
          className="h-9 w-full rounded-sm border border-input bg-card pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      {error && <p role="alert" data-testid="status-template-load-error" className="mt-5 text-sm text-destructive">{error}</p>}
      {templates.isLoading ? (
        <div className="mt-6 space-y-2.5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : templates.isError ? (
        <div role="alert" className="mt-6 p-5 rounded-md border border-destructive/40 bg-card">
          <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4" /> Could not load templates.</p>
          <button type="button" onClick={() => templates.refetch()} className="mt-3 cursor-pointer px-3 py-2 border border-border rounded-sm hover:bg-muted">Retry</button>
        </div>
      ) : groups.length === 0 ? (
        <p data-testid="status-no-templates" className="mt-6 p-6 rounded-md border border-border bg-card text-sm text-muted-foreground">
          {search.trim() ? `No templates match "${search.trim()}".` : "No templates are available for this Price List."}
        </p>
      ) : groups.map((group) => (
        <section key={group.id} aria-label={group.title} className="mt-6">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{group.title}</h2>
          <ul className="mt-2.5 rounded-md border border-border bg-card divide-y divide-border overflow-hidden">
            {alphabetizeTextOptions(group.items, (template) => template.name).map((template) => (
              <li
                key={template.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/25"
              >
                <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-[minmax(220px,1.5fr)_minmax(150px,1fr)] items-center gap-x-4 gap-y-0.5">
                  <span className="text-sm font-bold text-foreground truncate">
                    {template.name}
                  </span>
                  <span className="text-xs text-muted-foreground truncate">
                    {templateCounts(template)}
                    {group.id === "shared" && template.ownerName ? ` · ${template.ownerName}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <QuoteTemplatePreview
                    template={template}
                    priceListId={priceListId}
                    busy={loading !== null}
                    adding={loading === template.id}
                    addError={error}
                    onOpen={() => setError(null)}
                    onAdd={choose}
                    inline
                  />
                  <button
                    type="button"
                    data-testid={`option-template-${template.id}`}
                    disabled={loading !== null}
                    onClick={() => choose(template)}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {loading === template.id ? "Adding…" : "Add to Proposal"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </QuoteStepLayout>
  );
}

export function QuoteTemplateLoadedStep({ step, templateName, priceList, priceListId, storageError }: {
  step: "order-details" | "review";
  templateName: string;
  priceList: string;
  priceListId: PriceListId;
  storageError: boolean;
}) {
  const { quote, flow } = useQuoteDraft();
  const review = step === "review";
  const hasSystems = quote.items.some((item) => item.systemNumber !== null);
  return (
    <QuoteStepLayout step={review ? (hasSystems ? 8 : 3) : (hasSystems ? 7 : 2)} title={review ? "Review Proposal" : "Order Details"}
      backHref={review ? "/quote/order-details" : hasSystems ? "/quote/another-system" : "/quote/template"}
      nextAction={review ? undefined : { href: "/quote/review", title: "Review Proposal" }}
      context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" },
        { label: "Template", value: templateName, testId: "text-quote-template" }]} storageError={storageError}>
      {review ? <>
        <QuoteItems items={quote.items} priceListId={priceListId} error={quote.error} onRemove={quote.remove} />
        <QuoteSaveTemplate items={quote.items} />
        {!isTemplateQuote(flow) && <p data-testid="status-quote-flow-end" className="mt-6 text-sm text-muted-foreground">This is the final step. Quote creation is not available yet.</p>}
      </> : <QuoteOrderDetails />}
    </QuoteStepLayout>
  );
}
