import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Paperclip, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWorkingAs } from "@/hooks/use-working-as";
import { getOpportunity, OPPORTUNITIES_QUERY_KEY } from "@/lib/opportunities-api";
import { readActiveDraftDetails, saveActiveProposalAsDraft } from "@/lib/proposal-draft-session";
import { PROPOSALS_QUERY_KEY } from "@/lib/proposals-api";
import { isDraftNumber } from "@/lib/quote-document";
import type { PriceListId, QuoteItem } from "@/lib/quote-items";
import type { QuoteReviewLayout } from "@/lib/quote-review-layout";
import {
  createEtoRequest,
  distributorFromCustomerGroup,
  ETO_QUERY_KEY,
  ETO_STAGE_LABELS,
  EtoRequestError,
  getEtoForm,
  initialEtoValues,
  listMyEtoRequests,
  validateEtoForm,
  type CreatedEtoRequest,
  type EtoFormValues,
  type EtoRequestSummary,
  type ExistingEtoRequest,
} from "@/lib/eto-request";

type Errors = Partial<Record<keyof EtoFormValues, string>>;

/**
 * "Create a New ETO Request": the ETO app's New ETO Request form, inside the Quote Configurator.
 * Save stores this proposal as a Draft (so it has its number), then the ETO app creates the request
 * for the proposal's creator and submits it to ART. Nobody signs in to the ETO app for this.
 */
export function EtoRequestDialog({ open, onOpenChange, priceListId, items, layout, quoteType, onAddToProposal }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  priceListId: PriceListId;
  items: QuoteItem[];
  layout: QuoteReviewLayout | null | undefined;
  quoteType?: string | null;
  /** When launched from Review Proposal → Add Line, lets the user insert a newly submitted or existing ETO as a line on the current proposal. */
  onAddToProposal?: (selected: Pick<CreatedEtoRequest, "id" | "etoNumber">) => void;
}) {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const { user } = useWorkingAs();
  const [tab, setTab] = useState<"new" | "existing">("new");
  const [existingSearch, setExistingSearch] = useState("");
  const [details, setDetails] = useState(() => readActiveDraftDetails(priceListId));
  const [values, setValues] = useState<EtoFormValues | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<{ existing: EtoRequestSummary[] } | null>(null);
  const [created, setCreated] = useState<(CreatedEtoRequest & { proposalId: number; proposalNumber: string }) | null>(null);

  const opportunityId = details.opportunityId?.trim() || "";
  const form = useQuery({ queryKey: [...ETO_QUERY_KEY, "form"], queryFn: getEtoForm, enabled: open && tab === "new", staleTime: 10 * 60_000, retry: 1 });
  const myRequests = useQuery({
    queryKey: [...ETO_QUERY_KEY, "mine", user?.id ?? 0],
    queryFn: () => listMyEtoRequests(user?.id),
    enabled: open && Boolean(onAddToProposal) && tab === "existing",
    staleTime: 30_000,
  });
  const opportunity = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "eto-customer-group", opportunityId],
    queryFn: () => getOpportunity(opportunityId),
    enabled: open && Boolean(opportunityId),
    staleTime: 60_000,
  });
  const opportunityDone = !opportunityId || !opportunity.isLoading;
  const customerGroup = opportunity.data?.customerGroup?.trim() || "";

  // Fresh form each time it opens, defaulting to the New ETO Request form.
  useEffect(() => {
    if (!open) return;
    setTab("new");
    setExistingSearch("");
    setDetails(readActiveDraftDetails(priceListId));
    setValues(null);
    setErrors({});
    setFailure(null);
    setDuplicates(null);
    setCreated(null);
  }, [open, priceListId]);
  useEffect(() => {
    if (!open || values || !form.data || !opportunityDone) return;
    setValues(initialEtoValues({
      customerName: details.customerCompany.trim(),
      distributor: opportunity.data ? distributorFromCustomerGroup(customerGroup) : null,
    }, form.data.defaults));
  }, [open, values, form.data, opportunityDone, opportunity.data, customerGroup, details.customerCompany]);

  const existingNumber = details.quoteNumber.trim() && !isDraftNumber(details.quoteNumber) ? details.quoteNumber.trim() : "";
  const today = useMemo(() => new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }), []);
  const set = (key: keyof EtoFormValues) => (value: string) => {
    setValues((v) => (v ? { ...v, [key]: value } : v));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function submit(allowDuplicate = false) {
    if (!values) return;
    const found = validateEtoForm(values);
    setErrors(found);
    if (Object.keys(found).length) {
      setFailure("Fill in the required fields marked below.");
      return;
    }
    setBusy(true);
    setFailure(null);
    let proposal: { id: number; number: string } | null = null;
    try {
      // Saving again only updates the same Draft, so a retry never makes a second proposal.
      const saved = await saveActiveProposalAsDraft({ items, layout, priceListId, quoteType: quoteType ?? "eto", user: user ?? null });
      proposal = { id: saved.id, number: saved.proposalNumber };
      await queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setDetails(readActiveDraftDetails(priceListId));
      const result = await createEtoRequest({ proposalId: saved.id, userId: user?.id ?? null, allowDuplicate, values });
      await queryClient.invalidateQueries({ queryKey: ETO_QUERY_KEY });
      setDuplicates(null);
      setCreated({ ...result, proposalId: saved.id, proposalNumber: result.quoteNumber || saved.proposalNumber });
    } catch (err) {
      if (err instanceof EtoRequestError && err.code === "DUPLICATE_QUOTE_NUMBER" && err.existing) {
        setDuplicates({ existing: err.existing });
      } else {
        setFailure(`${err instanceof Error ? err.message : "Could not create the ETO request."}${proposal ? ` Proposal ${proposal.number} is saved as a Draft.` : ""}`);
      }
    } finally {
      setBusy(false);
    }
  }

  const filteredExisting = useMemo(() => {
    const list = myRequests.data?.items ?? [];
    const q = existingSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) =>
      [item.etoNumber, item.customerName, item.quoteNumber, item.requestType, item.machineType, item.stage, item.customDetails]
        .some((field) => (field ?? "").toLowerCase().includes(q)),
    );
  }, [myRequests.data?.items, existingSearch]);

  const close = () => !busy && onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto" data-testid="dialog-eto-request">
        <DialogHeader>
          <DialogTitle>
            {created ? "ETO request submitted to ART" : tab === "existing" ? "Select an Existing ETO Request" : "New ETO Request"}
          </DialogTitle>
          {!created && (
            <DialogDescription>
              {tab === "existing"
                ? "Choose an ETO Request you previously submitted to add it as a line on this proposal."
                : "Saving stores this proposal as a Draft and submits the request to ART in the ETO Request app. ART is notified and the ETO number is assigned."}
            </DialogDescription>
          )}
        </DialogHeader>

        {!created && onAddToProposal && (
          <div role="tablist" aria-label="ETO Request mode" className="flex gap-1 rounded-sm border border-border bg-muted/40 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "new"}
              data-testid="tab-eto-new"
              onClick={() => setTab("new")}
              className={`flex-1 cursor-pointer rounded-sm px-3 py-1.5 text-sm font-medium transition-colors ${
                tab === "new" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              New ETO Request
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "existing"}
              data-testid="tab-eto-existing"
              onClick={() => setTab("existing")}
              className={`flex-1 cursor-pointer rounded-sm px-3 py-1.5 text-sm font-medium transition-colors ${
                tab === "existing" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Select Existing ETO Request
            </button>
          </div>
        )}

        {created ? (
          <div className="space-y-4" data-testid="eto-request-created">
            <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="space-y-1">
                <p className="text-base font-semibold" data-testid="text-eto-number">{created.etoNumber ?? `ETO request #${created.id}`}</p>
                <p>Created for {created.customerName}, quote {created.proposalNumber}, by {created.submittedBy.name}. It is now in ART Review.</p>
              </div>
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Paperclip className="mt-0.5 h-4 w-4 shrink-0" />
              To add drawings or other files, open the request in the ETO Request app (this asks you to sign in there).
            </p>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="outline" asChild>
                <a href={created.url} target="_blank" rel="noopener noreferrer" data-testid="link-open-eto">
                  Open in ETO app <ExternalLink className="ml-2 h-4 w-4" />
                </a>
              </Button>
              {onAddToProposal ? (
                <>
                  <Button variant="outline" onClick={() => onOpenChange(false)}>
                    Close
                  </Button>
                  <Button onClick={() => onAddToProposal(created)} data-testid="button-eto-add-line">
                    Add Line to Proposal
                  </Button>
                </>
              ) : (
                <Button onClick={() => { onOpenChange(false); navigate(`/proposals/${created.proposalId}`); }} data-testid="button-go-to-proposal">
                  Go to proposal {created.proposalNumber}
                </Button>
              )}
            </DialogFooter>
          </div>
        ) : tab === "existing" && onAddToProposal ? (
          <div className="space-y-4" data-testid="eto-existing-list">
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={existingSearch}
                onChange={(e) => setExistingSearch(e.target.value)}
                placeholder="Filter by ETO #, customer, quote #, request type, or system type…"
                data-testid="input-search-existing-eto"
                className="pl-9"
              />
            </div>

            {myRequests.isLoading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading your ETO requests…
              </div>
            ) : myRequests.isError ? (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm">
                <p className="font-medium">Could not load your ETO requests.</p>
                <p className="mt-1 text-muted-foreground">{myRequests.error instanceof Error ? myRequests.error.message : "Unknown error"}</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => myRequests.refetch()}>Try again</Button>
              </div>
            ) : myRequests.data?.noEmail ? (
              <p className="rounded-md border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                The current user ({user?.name ?? "Unknown"}) has no email address configured, so submitted ETO requests cannot be looked up.
              </p>
            ) : filteredExisting.length === 0 ? (
              <p className="rounded-md border border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                {myRequests.data?.items.length ? "No matching ETO requests found." : `No ETO requests submitted by ${user?.name ?? "you"} yet.`}
              </p>
            ) : (
              <ul className="max-h-[380px] divide-y divide-border overflow-y-auto rounded-md border border-border">
                {filteredExisting.map((item: ExistingEtoRequest) => (
                  <li key={item.id} data-testid={`existing-eto-row-${item.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground">
                          {item.etoNumber ?? `ETO #${item.id}`}
                        </span>
                        <span className="rounded-sm border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {ETO_STAGE_LABELS[item.stage] ?? item.stage}
                        </span>
                        {item.requestType && (
                          <span className="text-xs text-muted-foreground">
                            {item.requestType}{item.machineType ? ` · ${item.machineType}` : ""}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-foreground">
                        {item.customerName || "—"}
                        {item.quoteNumber ? <span className="ml-2 font-mono text-muted-foreground">Quote: {item.quoteNumber}</span> : null}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Submitted {new Date(item.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.etoNumber ?? `ETO ${item.id}`} in ETO app`}>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        data-testid={`button-select-existing-eto-${item.id}`}
                        onClick={() => onAddToProposal({ id: item.id, etoNumber: item.etoNumber })}
                      >
                        Add to Proposal
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            </DialogFooter>
          </div>
        ) : form.isError ? (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm">
            <p className="font-medium">The ETO request form could not be loaded.</p>
            <p className="mt-1 text-muted-foreground">{form.error instanceof Error ? form.error.message : "Unknown error"}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => form.refetch()}>Try again</Button>
          </div>
        ) : !values || !form.data ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading the form…</div>
        ) : (
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
            <Section title="Customer & Quote Information">
              <Field id="eto-customerName" label="Customer Name" required error={errors.customerName}>
                <Input id="eto-customerName" value={values.customerName} onChange={(e) => set("customerName")(e.target.value)} maxLength={300} />
              </Field>
              <Field id="eto-quoteNumber" label="Quote Number">
                <Input id="eto-quoteNumber" value={existingNumber || "Proposal number (assigned when saved)"} readOnly className="bg-muted text-muted-foreground" />
              </Field>
              <Field id="eto-rfq" label="RFQ Date">
                <Input id="eto-rfq" value={today} readOnly className="bg-muted text-muted-foreground" />
              </Field>
              <Field id="eto-sales" label="Sales Person">
                <Input id="eto-sales" value={user ? `${user.name}${user.email ? ` · ${user.email}` : ""}` : "—"} readOnly className="bg-muted text-muted-foreground" />
              </Field>
              <Field id="eto-distributor" label="Distributor" required error={errors.distributor}
                hint={opportunity.data ? `Customer group: ${customerGroup || "blank"}` : opportunityId ? "Could not read the opportunity; choose Yes or No." : undefined}>
                <Choice id="eto-distributor" value={values.distributor} onChange={set("distributor")} options={form.data.options.distributor} placeholder="Select…" />
              </Field>
            </Section>

            <Section title="Request Classification">
              <Field id="eto-requestType" label="Request Type" required error={errors.requestType}>
                <Choice id="eto-requestType" value={values.requestType} onChange={set("requestType")} options={form.data.options.requestType} placeholder="Select type…" />
              </Field>
              <Field id="eto-machineType" label="System Type" required error={errors.machineType}>
                <Choice id="eto-machineType" value={values.machineType} onChange={set("machineType")} options={form.data.options.machineType} placeholder="Select system type…" />
              </Field>
            </Section>

            <Section title="Test Requirements">
              <Field id="eto-force" label="Expected Force Range" required error={errors.expectedForceRange}>
                <div className="flex gap-2">
                  <Input id="eto-force" value={values.expectedForceRange} onChange={(e) => set("expectedForceRange")(e.target.value)} />
                  <Choice id="eto-forceUnit" value={values.expectedForceUnit} onChange={set("expectedForceUnit")} options={form.data.options.expectedForceUnit} className="w-24" label="Force unit" />
                </div>
              </Field>
              <Field id="eto-displacement" label="Expected Displacement" required error={errors.expectedDisplacement}>
                <div className="flex gap-2">
                  <Input id="eto-displacement" value={values.expectedDisplacement} onChange={(e) => set("expectedDisplacement")(e.target.value)} />
                  <Choice id="eto-displacementUnit" value={values.expectedDisplacementUnit} onChange={set("expectedDisplacementUnit")} options={form.data.options.expectedDisplacementUnit} className="w-24" label="Displacement unit" />
                </div>
              </Field>
              <Field id="eto-materials" label="Materials to be Tested" required error={errors.materials} wide>
                <Textarea id="eto-materials" rows={2} value={values.materials} onChange={(e) => set("materials")(e.target.value)} />
              </Field>
              <Field id="eto-specimen" label="Specimen Dimensions" required error={errors.specimenDimensions} wide>
                <Textarea id="eto-specimen" rows={2} value={values.specimenDimensions} onChange={(e) => set("specimenDimensions")(e.target.value)} />
              </Field>
              <Field id="eto-results" label="Results Required" required error={errors.resultsRequired} wide>
                <Textarea id="eto-results" rows={2} value={values.resultsRequired} onChange={(e) => set("resultsRequired")(e.target.value)} />
              </Field>
              <Field id="eto-standards" label="Relevant Standard" wide>
                <Input id="eto-standards" value={values.relevantStandards} onChange={(e) => set("relevantStandards")(e.target.value)} />
              </Field>
            </Section>

            <Section title="Additional Details">
              <Field id="eto-custom" label="Custom Requests" required error={errors.customDetails} wide>
                <Textarea id="eto-custom" rows={4} value={values.customDetails} onChange={(e) => set("customDetails")(e.target.value)} />
              </Field>
              <Field id="eto-budget" label="Customer Budget" error={errors.budgetRange}>
                <div className="flex gap-2">
                  <Input id="eto-budget" placeholder="e.g. 10000 - 20000" value={values.budgetRange} onChange={(e) => set("budgetRange")(e.target.value)} />
                  <Choice id="eto-currency" value={values.budgetCurrency} onChange={set("budgetCurrency")} options={form.data.options.budgetCurrency} className="w-24" label="Currency" />
                </div>
              </Field>
              <Field id="eto-leadTime" label="Customer Lead Time (weeks)">
                <Input id="eto-leadTime" value={values.acceptableLeadTime} onChange={(e) => set("acceptableLeadTime")(e.target.value)} />
              </Field>
              <Field id="eto-similar" label="Similar Parts or Machines" wide>
                <Input id="eto-similar" value={values.similarParts} onChange={(e) => set("similarParts")(e.target.value)} />
              </Field>
            </Section>

            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Attachments are added in the ETO Request app after the request is created.
            </p>

            {duplicates && (
              <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="eto-duplicate">
                <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" /> This quote already has an ETO request:</p>
                <ul className="mt-1 list-disc pl-6">
                  {duplicates.existing.map((e) => (
                    <li key={e.id}>
                      <a href={e.url} target="_blank" rel="noopener noreferrer" className="underline">{e.etoNumber ?? `Draft #${e.id}`}</a>
                    </li>
                  ))}
                </ul>
                <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy}
                  onClick={() => void submit(true)} data-testid="button-eto-create-anyway">
                  Create another ETO request anyway
                </Button>
              </div>
            )}
            {failure && <p role="alert" className="text-sm text-destructive" data-testid="eto-error">{failure}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy} data-testid="button-submit-eto-request">
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save &amp; submit to ART
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-md border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({ id, label, required, error, hint, wide, children }: {
  id: string; label: string; required?: boolean; error?: string; hint?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className={wide ? "space-y-1.5 md:col-span-2" : "space-y-1.5"}>
      <Label htmlFor={id}>{label}{required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive" data-testid={`error-${id}`}>{error}</p>}
    </div>
  );
}

function Choice({ id, value, onChange, options, placeholder, className, label }: {
  id: string; value: string; onChange: (v: string) => void; options: string[]; placeholder?: string; className?: string; label?: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className={className} aria-label={label} data-testid={`select-${id}`}>
        <SelectValue placeholder={placeholder ?? "Select…"} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
