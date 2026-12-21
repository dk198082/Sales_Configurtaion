import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { getListUsersQueryKey, type AppUser } from "@workspace/api-client-react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowLeft, ArrowRight, LogOut, Save } from "lucide-react";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { PROPOSALS_QUERY_KEY } from "@/lib/proposals-api";
import { QuoteSummaryPanel } from "@/components/quote-summary-panel";
import { QuoteSystemSwitcher } from "@/components/quote-system-switcher";
import { QuoteSettingsBar } from "@/components/quote-settings-bar";
import { QuoteTimeline } from "@/components/quote-timeline";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  clearActiveDraftStorage,
  getConfiguratorReturnHref,
  hasUnsavedDraftChanges,
  isEditingExistingDraft,
  saveActiveProposalAsDraft,
} from "@/lib/proposal-draft-session";

type ContextItem = { label: string; value: string; testId?: string };

export function QuoteStepLayout({ step, title, subtitle, backHref, backLabel = "Back", hideReturnToStart = false, storageError, children, nextAction, systemNumber, showPreview = true, headerActions }: {
  step?: number | null;
  title: string;
  subtitle?: ReactNode;
  backHref?: string;
  backLabel?: string;
  hideReturnToStart?: boolean;
  context?: ContextItem[];
  storageError: boolean;
  children: ReactNode;
  nextAction?: { href: string; title: string; onProceed?: () => boolean };
  systemNumber?: number | null;
  showPreview?: boolean;
  headerActions?: ReactNode;
}) {
  const { quote, priceListId, quoteType, openSource, systemSwitchingEnabled, settingsBarEnabled, flow } = useQuoteDraft();
  const queryClient = useContext(QueryClientContext);
  const [, navigate] = useLocation();
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savingAndReviewing, setSavingAndReviewing] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const showSettings = (settingsBarEnabled ?? !!systemSwitchingEnabled) && !!priceListId;
  const showDraftActions = flow.kind !== "template-create" && Boolean(priceListId);
  const existingDraft = isEditingExistingDraft();
  const saveActionLabel = existingDraft ? "Save Changes" : "Save as a Draft";
  const isSaveAndReviewNext = nextAction?.href === "/quote/review" && showDraftActions;
  const sourceItem = new URLSearchParams(useSearch()).get("item");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (sourceItem) return; // The source screen focuses and scrolls to the requested line.
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step, sourceItem]);

  function resolveActiveUser(): AppUser | null {
    const users = queryClient?.getQueryData<AppUser[]>(getListUsersQueryKey()) ?? [];
    let activeUser: AppUser | null = null;
    try {
      const storedId = Number(window.localStorage.getItem("to-quote:working-as:v1"));
      if (Number.isSafeInteger(storedId) && storedId > 0) {
        activeUser = users.find((u) => u.id === storedId) ?? null;
      }
    } catch { /* ignore */ }
    if (!activeUser) {
      activeUser = users.find((u) => u.name.trim().toLowerCase() !== "admin") ?? users[0] ?? null;
    }
    return activeUser;
  }

  async function handleSaveDraftAndReturn() {
    if (!priceListId) return;
    setSavingDraft(true);
    setDraftError(null);
    try {
      await saveActiveProposalAsDraft({
        items: quote.items,
        layout: quote.reviewLayout,
        priceListId,
        quoteType: quoteType ?? null,
        user: resolveActiveUser(),
      });
      await queryClient?.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      const returnHref = getConfiguratorReturnHref();
      setExitDialogOpen(false);
      navigate(returnHref);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : "Could not save draft.");
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSaveAndReview() {
    if (!nextAction || !priceListId) return;
    if (nextAction.onProceed && !nextAction.onProceed()) return;
    setSavingAndReviewing(true);
    setDraftError(null);
    try {
      await saveActiveProposalAsDraft({
        items: quote.items,
        layout: quote.reviewLayout,
        priceListId,
        quoteType: quoteType ?? null,
        user: resolveActiveUser(),
      });
      await queryClient?.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      navigate(nextAction.href);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : "Could not save proposal.");
    } finally {
      setSavingAndReviewing(false);
    }
  }

  function handleExitClick() {
    setDraftError(null);
    if (!priceListId || !hasUnsavedDraftChanges({ items: quote.items, layout: quote.reviewLayout, priceListId })) {
      handleDiscardAndExit();
      return;
    }
    setExitDialogOpen(true);
  }

  function handleDiscardAndExit() {
    const returnHref = getConfiguratorReturnHref();
    clearActiveDraftStorage();
    setExitDialogOpen(false);
    navigate(returnHref);
  }

  return (
    <div className="quote-flow flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div data-testid="quote-top-bar" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-5">
        {showSettings ? (
          <div className="flex-1 min-w-[280px] max-w-3xl">
            <QuoteSettingsBar />
          </div>
        ) : <span aria-hidden="true" />}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!showPreview && <QuoteSystemSwitcher />}
          {showDraftActions && (
            <>
              <button
                type="button"
                data-testid="button-save-as-draft"
                disabled={savingDraft}
                onClick={() => void handleSaveDraftAndReturn()}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Save aria-hidden="true" className="h-3.5 w-3.5" />
                {savingDraft ? "Saving…" : saveActionLabel}
              </button>
              <button
                type="button"
                data-testid="button-exit-proposal"
                disabled={savingDraft}
                onClick={handleExitClick}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                Exit
              </button>
            </>
          )}
        </div>
      </div>

      {draftError && (
        <div role="alert" className="mb-4 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {draftError}
        </div>
      )}

      <QuoteTimeline />

      <div className={`grid grid-cols-1 ${showPreview ? "lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]" : ""} gap-6 xl:gap-8 items-start`}>
        <div className="min-w-0">
          <header data-testid="quote-step-heading" className="min-h-[88px] sm:min-h-[64px] flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              {step != null && <p className="text-[10px] uppercase tracking-[0.2em] text-accent">Step {String(step).padStart(2, "0")}</p>}
              <h1 ref={heading} tabIndex={-1} className={`${step != null ? "mt-3" : ""} text-2xl sm:text-3xl font-bold tracking-tight outline-none`}>{title}</h1>
              {subtitle}
            </div>
            <div className="flex flex-wrap self-end items-center gap-2">
              {backHref && (
                <Link href={backHref} data-testid="button-quote-back"
                  className="self-end shrink-0 inline-flex h-10 items-center gap-2 border border-border bg-card text-foreground px-4 text-sm font-medium rounded-sm hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" /> {backLabel}
                </Link>
              )}
              {headerActions}
              {nextAction && (
                isSaveAndReviewNext ? (
                  <button
                    type="button"
                    data-testid="button-quote-next"
                    disabled={savingAndReviewing || savingDraft}
                    onClick={() => void handleSaveAndReview()}
                    className="self-end shrink-0 inline-flex h-10 cursor-pointer items-center gap-2 border border-transparent bg-primary text-primary-foreground px-4 text-sm font-medium rounded-sm hover:bg-primary/90 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {savingAndReviewing ? "Saving…" : "Save and Review Proposal"} <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </button>
                ) : (
                  <Link href={nextAction.href} data-testid="button-quote-next"
                    onClick={(event) => { if (nextAction.onProceed && !nextAction.onProceed()) event.preventDefault(); }}
                    className="self-end shrink-0 inline-flex h-10 items-center gap-2 border border-transparent bg-primary text-primary-foreground px-4 text-sm font-medium rounded-sm hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                    Next: {nextAction.title} <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                )
              )}
            </div>
          </header>
          {children}
          {storageError && <p role="alert" data-testid="status-storage-error" className="mt-5 text-sm text-destructive">This browser could not save your selections. They will be lost if you reload or leave this page.</p>}
        </div>
        {showPreview && (
          <div className="min-w-0 lg:sticky lg:top-6">
            {showSettings && <div className="mb-2"><QuoteSystemSwitcher /></div>}
            <QuoteSummaryPanel showPriceList={!showSettings} reviewLayout={quote.reviewLayout} discountEditable={!quote.linePolicy || quote.linePolicy.discount.mode === "line"} activeSystemNumber={systemNumber} items={quote.items} priceListId={priceListId} error={quote.error} onRemove={quote.remove} onMove={quote.move} onOpenSource={openSource} onSetQuantity={quote.setQuantity} onSetDiscount={quote.setDiscount} onSetPrice={quote.setPrice} onSetConfiguration={quote.setConfiguration} onSetOptional={quote.setOptional} />
          </div>
        )}
      </div>

      <Dialog open={exitDialogOpen} onOpenChange={setExitDialogOpen}>
        <DialogContent className="max-w-md" data-testid="dialog-exit-draft">
          <DialogHeader>
            <DialogTitle>{existingDraft ? "Would you like to save your changes?" : "Would you like to save as a Draft?"}</DialogTitle>
            <DialogDescription>
              {existingDraft
                ? "You have unsaved changes. Would you like to save them before exiting?"
                : "You have unsaved changes. Would you like to save them as a Draft before exiting so you can resume later?"}
            </DialogDescription>
          </DialogHeader>
          {draftError && (
            <p role="alert" className="text-xs text-destructive">{draftError}</p>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              data-testid="button-exit-cancel"
              disabled={savingDraft}
              onClick={() => setExitDialogOpen(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="button-exit-discard"
              disabled={savingDraft}
              onClick={handleDiscardAndExit}
              className="h-9 cursor-pointer rounded-sm border border-destructive/40 bg-card px-3 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
            >
              Exit without Saving
            </button>
            <button
              type="button"
              data-testid="button-exit-save-draft"
              disabled={savingDraft}
              onClick={() => void handleSaveDraftAndReturn()}
              className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {savingDraft ? "Saving…" : saveActionLabel}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
