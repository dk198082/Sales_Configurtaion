import { useState, type ReactNode } from "react";
import { Link, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { format, isValid, parseISO } from "date-fns";
import { AlertTriangle, ArrowLeft, Clock, Download, ExternalLink, Loader2, MessageSquare, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StagePill, stageLabels } from "@/components/eto/stage-pill";
import { useWorkingAs } from "@/hooks/use-working-as";
import {
  ETO_READ_KEY,
  etoLabel,
  etoRead,
  type EtoArtFinalOutput,
  type EtoAttachment,
  type EtoComment,
  type EtoDetailChange,
  type EtoRequest,
  type EtoTransition,
} from "@/lib/eto-api";

/**
 * One ETO request, read-only, as a Sales user sees it in the ETO Request app: request details,
 * ART review, ART final output (once ART has quoted), comments, attachments and the audit trail.
 * Engineering and production outputs are hidden from Sales there, so they are not shown here either.
 * Actions (comments, Won/Lost, uploads) are done in the ETO app: "Open in ETO app".
 */
const STAGE_ORDER = ["draft", "art-review", "engineering-review", "production-review", "art-final-review", "quoted", "won", "declined", "lost"];
const isPastStage = (current: string, check: string) => STAGE_ORDER.indexOf(current) > STAGE_ORDER.indexOf(check);
const SYMBOLS: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", CNY: "¥" };

function money(value: string | null | undefined, currency = "USD") {
  if (!value?.trim()) return null;
  return `${SYMBOLS[currency] ?? `${currency} `}${value.trim().replace(/^[£€¥$]\s*/, "")}`;
}
function when(value: string | null | undefined, withTime = false) {
  if (!value) return null;
  const date = parseISO(value);
  return isValid(date) ? format(date, withTime ? "MMM d, yyyy HH:mm" : "MMM d, yyyy") : null;
}
function dayOnly(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
const withUnit = (value: string | null | undefined, unit?: string) => (value?.trim() ? `${value.trim()}${unit ? ` ${unit}` : ""}` : null);

export default function EtoRequestDetailPage() {
  const [, params] = useRoute("/eto-requests/:id");
  const id = Number(params?.id);
  const recordKey = new URLSearchParams(window.location.search).get("recordKey") ?? undefined;
  const { user } = useWorkingAs();
  const userId = user?.id ?? null;
  const enabled = Boolean(userId) && Number.isInteger(id) && id > 0;
  const read = <T,>(suffix: string, extra: Record<string, string | undefined> = {}) => () =>
    etoRead<T>(`/eto-requests/${id}${suffix}`, userId, { recordKey, ...extra });

  const eto = useQuery({ queryKey: [...ETO_READ_KEY, "detail", userId, id, recordKey], queryFn: read<EtoRequest>(""), enabled, refetchInterval: 30_000 });
  const transitions = useQuery({ queryKey: [...ETO_READ_KEY, "transitions", userId, id], queryFn: read<EtoTransition[]>("/transitions"), enabled });
  const comments = useQuery({ queryKey: [...ETO_READ_KEY, "comments", userId, id], queryFn: read<EtoComment[]>("/comments"), enabled });
  const attachments = useQuery({ queryKey: [...ETO_READ_KEY, "attachments", userId, id], queryFn: read<EtoAttachment[]>("/attachments"), enabled });
  const changes = useQuery({ queryKey: [...ETO_READ_KEY, "changes", userId, id], queryFn: read<EtoDetailChange[]>("/detail-changes"), enabled });
  const showArtFinal = Boolean(eto.data && (eto.data.archived
    || transitions.data?.some((t) => t.decision === "art-final-quote")
    || isPastStage(eto.data.stage, "art-final-review")));
  const artFinal = useQuery({
    queryKey: [...ETO_READ_KEY, "art-final", userId, id],
    queryFn: read<EtoArtFinalOutput>("/art-final-output"),
    enabled: enabled && showArtFinal,
    retry: false,
  });
  const etoAppUrl = useQuery({
    queryKey: ["eto", "form"],
    queryFn: async () => {
      const res = await fetch(`${(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}/api/eto/form`);
      return res.ok ? ((await res.json()) as { etoAppUrl?: string }).etoAppUrl ?? null : null;
    },
    staleTime: 10 * 60_000,
  });
  const openInEtoApp = etoAppUrl.data ? `${etoAppUrl.data}/eto-requests/${id}?source=quote-configurator` : null;

  if (!userId) return <Page><p className="text-sm text-muted-foreground">Choose who you are working as to see ETO requests.</p></Page>;
  if (eto.isLoading) return <Page><Skeleton className="h-10 w-72" /><Skeleton className="mt-6 h-64 w-full" /></Page>;
  if (eto.isError || !eto.data) {
    return (
      <Page>
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-6 text-center" data-testid="eto-detail-error">
          <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-destructive" />
          <p className="font-semibold">Could not load this ETO request</p>
          <p className="mt-1 text-sm text-muted-foreground">{(eto.error as Error)?.message ?? "Not found"}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => eto.refetch()}>Retry</Button>
        </div>
      </Page>
    );
  }
  const e = eto.data;

  return (
    <Page>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" data-testid="text-eto-detail-number">{etoLabel(e)}</h1>
            <StagePill stage={e.stage} />
            {e.overdue && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">Overdue</span>}
            {e.archived && <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">Archived</span>}
          </div>
          <p className="text-sm text-muted-foreground">
            {e.customerName} · Quote {e.quoteNumber}{e.quoteRevision ? ` Rev ${e.quoteRevision}` : ""} · Created {when(e.createdAt)}
            {e.dueDate ? ` · Due ${dayOnly(e.dueDate)}` : ""}
          </p>
          {(e.parentEtoRequestId || (e.splitChildren?.length ?? 0) > 0) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {e.parentEtoRequestId && <>Split from <Link href={`/eto-requests/${e.parentEtoRequestId}`} className="font-medium text-primary hover:underline">{e.parentEtoNumber}</Link></>}
              {e.splitChildren?.map((child) => (
                <Link key={child.id} href={`/eto-requests/${child.id}${child.recordKey ? `?recordKey=${encodeURIComponent(child.recordKey)}` : ""}`}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-primary hover:bg-muted">
                  {etoLabel(child)} <StagePill stage={child.stage} className="!px-1.5 !py-0 text-[10px]" />
                </Link>
              ))}
            </div>
          )}
        </div>
        {openInEtoApp && (
          <Button variant="outline" asChild>
            <a href={openInEtoApp} target="_blank" rel="noopener noreferrer" data-testid="link-open-in-eto-app">
              Open in ETO app <ExternalLink className="ml-2 h-4 w-4" />
            </a>
          </Button>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Panel title="Request Details" note={`Sales entered by ${e.submittedByName ?? "—"} · ${when(e.createdAt, true) ?? ""}`}>
            <Fields>
              <Field label="Customer" value={e.customerName} />
              <Field label="Quote Number" value={e.quoteNumber} />
              <Field label="Distributor" value={e.distributor} />
              <Field label="Request Type" value={e.requestType} />
              <Field label="System Type" value={e.machineType} />
              <Field label="Specimen Dimensions" value={e.specimenDimensions} />
              <Field label="Expected Force Range" value={withUnit(e.expectedForceRange, e.expectedForceUnit)} />
              <Field label="Expected Displacement" value={withUnit(e.expectedDisplacement, e.expectedDisplacementUnit)} />
              <Field label="Materials to be Tested" value={e.materials} />
              <Field label="Results Required" value={e.resultsRequired} />
              <Field label="Relevant Standard" value={e.relevantStandards} />
              <Field label="Custom Requests" value={e.customDetails} wide />
              <Field label="Customer Budget" value={money(e.budgetRange, e.budgetCurrency)} />
              <Field label="Customer Lead Time" value={e.acceptableLeadTime} />
              <Field label="Similar Parts / Machines" value={e.similarParts} />
              <Field label="Sales / Submitted By" value={e.submittedByName} />
              <Field label="Submitted On" value={when(e.createdAt, true)} />
              {(e.stage === "lost" || e.stage === "closed") && <Field label="Loss Reason" value={e.declineReason} />}
            </Fields>
          </Panel>

          <Panel title="ART Review">
            <Fields>
              <Field label="Entity" value={e.entity} />
              <Field label="ART Review Completed By" value={e.artReviewEnteredByName ?? "Not recorded"} />
              <Field label="ART Review Accepted On" value={dayOnly(e.artReviewAcceptedDate)} />
              <Field label="Current Assignee" value={e.assigneeName} />
              <Field label="Engineering Review Included" value={e.includeEngineeringReview ? "Yes" : "No"} />
              <Field label="Production Review Included" value={e.includeProductionReview ? "Yes" : "No"} />
              <Field label="Engineering Assignee" value={e.stickyEngineerName} />
              <Field label="Engineering Review Duration (weeks)" value={e.engineeringReviewDurationWeeks?.toString()} />
              <Field label="Production Review Duration (weeks)" value={e.productionReviewDurationWeeks?.toString()} />
              <Field label="ART Final Review Duration (weeks)" value={e.artFinalReviewDurationWeeks?.toString()} />
              <Field label="Due Date" value={dayOnly(e.dueDate) ?? "Set when ART accepts the review schedule"} />
              {e.stage === "declined" && <Field label="Decline Reason" value={e.declineReason} />}
            </Fields>
          </Panel>

          {showArtFinal && artFinal.data && (
            <Panel title="ART Final Output" note={e.artFinalEnteredByName ? `Entered by ${e.artFinalEnteredByName} · ${when(e.artFinalEnteredAt, true) ?? ""}` : undefined}>
              <Fields>
                <Field label="Market Price" value={money(artFinal.data.marketPrice, artFinal.data.marketPriceCurrency)} />
                <Field label="Market Lead Time (weeks)" value={artFinal.data.marketLeadtime} />
                <Field label="Quote Description" value={artFinal.data.quoteDescription} wide />
                <Field label="Notes" value={artFinal.data.notes} wide />
              </Fields>
            </Panel>
          )}

          <Panel title={`Comments${comments.data?.length ? ` (${comments.data.length})` : ""}`} icon={<MessageSquare className="h-4 w-4" />}>
            {comments.isLoading ? <Skeleton className="h-16 w-full" /> : !comments.data?.length ? (
              <p className="text-sm text-muted-foreground">No comments yet.</p>
            ) : (
              <ul className="space-y-3" data-testid="eto-comments">
                {comments.data.map((c) => (
                  <li key={c.id} className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">{c.authorName} · {c.authorRole} · {when(c.createdAt, true)}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title={`Attachments${attachments.data?.length ? ` (${attachments.data.length})` : ""}`} icon={<Paperclip className="h-4 w-4" />}>
            {attachments.isLoading ? <Skeleton className="h-12 w-full" /> : !attachments.data?.length ? (
              <p className="text-sm text-muted-foreground">No attachments.</p>
            ) : (
              <ul className="space-y-2">
                {attachments.data.map((a) => <AttachmentRow key={a.id} etoId={id} attachment={a} userId={userId} recordKey={recordKey} />)}
              </ul>
            )}
          </Panel>

          <Panel title="Audit Trail" icon={<Clock className="h-4 w-4" />}>
            <Tabs defaultValue="stage">
              <TabsList className="mb-3 w-full">
                <TabsTrigger value="stage" className="flex-1">Stage history</TabsTrigger>
                <TabsTrigger value="changes" className="flex-1">Detail changes</TabsTrigger>
              </TabsList>
              <TabsContent value="stage">
                {!transitions.data?.length ? <p className="text-sm text-muted-foreground">No stage changes yet.</p> : (
                  <ol className="space-y-3" data-testid="eto-stage-history">
                    {transitions.data.map((t) => (
                      <li key={t.id} className="border-l-2 border-border pl-3 text-sm">
                        <p className="font-medium">{stageLabels[t.fromStage] ?? t.fromStage} → {stageLabels[t.toStage] ?? t.toStage}</p>
                        <p className="text-xs text-muted-foreground">{t.actorName} · {t.actorRole} · {when(t.createdAt, true)}</p>
                        {t.reason && <p className="mt-1 text-xs">{t.reason}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </TabsContent>
              <TabsContent value="changes">
                {!changes.data?.length ? <p className="text-sm text-muted-foreground">No detail changes.</p> : (
                  <ol className="space-y-3">
                    {changes.data.map((c) => (
                      <li key={c.id} className="border-l-2 border-border pl-3 text-sm">
                        <p className="font-medium capitalize">{c.section}</p>
                        <p className="text-xs text-muted-foreground">{c.changedByName} · {c.changedByRole} · {when(c.changedAt, true)}</p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {c.changes.map((f, i) => <li key={i}><span className="font-medium">{f.field}:</span> {f.oldValue ?? "—"} → {f.newValue ?? "—"}</li>)}
                        </ul>
                      </li>
                    ))}
                  </ol>
                )}
              </TabsContent>
            </Tabs>
          </Panel>
        </div>
      </div>
    </Page>
  );
}

function AttachmentRow({ etoId, attachment, userId, recordKey }: { etoId: number; attachment: EtoAttachment; userId: number; recordKey?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function download() {
    setBusy(true);
    setError(null);
    const tab = window.open("", "_blank");
    try {
      const { url } = await etoRead<{ url: string }>(`/eto-requests/${etoId}/attachments/${attachment.id}/download`, userId, { recordKey });
      if (tab) { tab.opener = null; tab.location.href = url; } else window.location.href = url;
    } catch (err) {
      tab?.close();
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium" title={attachment.filename}>{attachment.filename}</p>
        <p className="text-xs text-muted-foreground">{attachment.uploaderName} · {when(attachment.createdAt)}</p>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <Button variant="ghost" size="sm" onClick={download} disabled={busy} aria-label={`Download ${attachment.filename}`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      </Button>
    </li>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 sm:px-6 py-5 sm:py-6 max-w-[1400px]">
      <Link href="/eto-requests" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back-eto-requests">
        <ArrowLeft className="h-4 w-4" /> ETO Requests
      </Link>
      {children}
    </div>
  );
}

function Panel({ title, note, icon, children }: { title: string; note?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-md border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</h2>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>;
}

function Field({ label, value, wide }: { label: string; value: string | null | undefined; wide?: boolean }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="mb-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-sm">{value?.toString().trim() ? value : <span className="text-muted-foreground">Not recorded</span>}</dd>
    </div>
  );
}
