import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { FileSpreadsheet, Plus } from "lucide-react";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { isTemplateQuote } from "@/lib/quote-flow";
import type { PriceListId } from "@/lib/quote-items";
import { readActiveDraftDetails } from "@/lib/proposal-draft-session";
import { isAgentSellingEntity } from "@/lib/proposal-email-helpers";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteReviewEditor } from "@/components/quote-review-editor";
import { QuoteSaveTemplate } from "@/components/quote-save-template";
import { QuoteManualLines } from "@/components/quote-manual-lines";
import { QuoteReviewTotals } from "@/components/quote-review-totals";
import { QuoteDocumentGenerator } from "@/components/quote-document-generator";
import { OrderAgencySheetViewer } from "@/components/order-agency-sheet";

export function QuoteReviewStep({ priceList, priceListId, storageError, step, backHref, quoteType }: {
  priceList: string;
  priceListId: PriceListId;
  storageError: boolean;
  step?: number | null;
  backHref: string;
  quoteType?: string;
}) {
  const { quote, flow } = useQuoteDraft();
  const locationSearch = useSearch();
  const focusItem = new URLSearchParams(locationSearch).get("item");
  const [addLineOpen, setAddLineOpen] = useState(!!focusItem);
  const [agencySheetOpen, setAgencySheetOpen] = useState(false);
  const [proposalNumber, setProposalNumber] = useState(() => readActiveDraftDetails(priceListId).quoteNumber.trim());
  // Order Agency Sheet only when the opportunity's Selling Entity is Agent.
  const [isAgent, setIsAgent] = useState(() => isAgentSellingEntity(readActiveDraftDetails(priceListId).sellingEntity));
  useEffect(() => {
    if (focusItem) setAddLineOpen(true);
  }, [focusItem]);
  useEffect(() => {
    const syncNumber = () => {
      const draft = readActiveDraftDetails(priceListId);
      setProposalNumber(draft.quoteNumber.trim());
      setIsAgent(isAgentSellingEntity(draft.sellingEntity));
    };
    syncNumber();
    window.addEventListener("storage", syncNumber);
    window.addEventListener("to-quote:document-updated", syncNumber);
    return () => {
      window.removeEventListener("storage", syncNumber);
      window.removeEventListener("to-quote:document-updated", syncNumber);
    };
  }, [priceListId]);

  return (
    <QuoteStepLayout
      step={step}
      title="Review Proposal"
      subtitle={!isTemplateQuote(flow) && proposalNumber ? (
        <p className="mt-1 font-mono text-lg sm:text-xl font-semibold tracking-tight text-foreground" data-testid="text-review-proposal-number">
          {proposalNumber}
        </p>
      ) : undefined}
      backHref={backHref}
      storageError={storageError}
      showPreview={false}
      headerActions={
        <>
          <button type="button" aria-expanded={addLineOpen} aria-controls="review-part-search" data-testid="button-review-add-line"
            onClick={() => setAddLineOpen((v) => !v)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-transparent bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus aria-hidden="true" className="h-4 w-4" /> Add Line
          </button>
          <QuoteSaveTemplate items={quote.items} mode="button" />
          {!isTemplateQuote(flow) && (
            <>
              {isAgent && <button
                type="button"
                disabled={!quote.items.length}
                onClick={() => setAgencySheetOpen(true)}
                data-testid="button-review-order-agency-sheet"
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm border border-border bg-card px-4 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FileSpreadsheet aria-hidden="true" className="h-4 w-4" /> Order Agency Sheet
              </button>}
              <QuoteDocumentGenerator items={quote.items} layout={quote.reviewLayout} priceListId={priceListId} priceListLabel={priceList} quoteType={quoteType} />
            </>
          )}
        </>
      }
      context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" },
        ...(quoteType ? [{ label: "Proposal Type", value: quoteType, testId: "text-quote-type" }] : []),
        ...(flow.kind === "template-load" ? [{ label: "Template", value: flow.templateName, testId: "text-quote-template" }] : [])]}>
      <QuoteManualLines priceListId={priceListId} quoteType={quoteType} open={addLineOpen} onOpenChange={setAddLineOpen} hideTrigger />
      <QuoteReviewEditor priceListId={priceListId} />
      <QuoteReviewTotals items={quote.items} priceListId={priceListId} />
      {isTemplateQuote(flow) && (
        <p data-testid="status-template-flow-end" className="mt-6 text-sm text-muted-foreground">Use Save as Template at the top right to save this template to Template Proposals.</p>
      )}
      {isAgent && agencySheetOpen && (
        <OrderAgencySheetViewer
          open={agencySheetOpen}
          onClose={() => setAgencySheetOpen(false)}
          items={quote.items}
          priceListId={priceListId}
          priceListLabel={priceList}
          details={readActiveDraftDetails(priceListId)}
          proposalNumber={proposalNumber}
        />
      )}
    </QuoteStepLayout>
  );
}
