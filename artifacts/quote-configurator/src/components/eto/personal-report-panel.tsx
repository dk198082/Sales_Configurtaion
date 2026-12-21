import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { format, isBefore, isValid, parseISO, startOfDay } from "date-fns";
import { AlertTriangle, ArrowRight, RotateCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { StagePill } from "@/components/eto/stage-pill";
import { ETO_READ_KEY, etoLabel, etoRead, type EtoList, type EtoRequest, type PersonalView } from "@/lib/eto-api";

/**
 * Same cards as the ETO Request app's User Dashboard (components/dashboard/PersonalReportPanel.tsx there),
 * read through this app's server as the Working-as user.
 */
export function requestHref(eto: Pick<EtoRequest, "id" | "recordKey">) {
  return `/eto-requests/${eto.id}${eto.recordKey ? `?recordKey=${encodeURIComponent(eto.recordKey)}` : ""}`;
}

export function usePersonalReport(view: PersonalView, limit: number, userId: number | null, overdue?: boolean) {
  const params = { personalView: view, archive: "active", columnFilters: "{}", page: 1, limit, ...(overdue ? { overdue: true } : {}) };
  return useQuery({
    queryKey: [...ETO_READ_KEY, "personal", userId, params],
    queryFn: () => etoRead<EtoList>("/eto-requests", userId, params),
    enabled: Boolean(userId),
    staleTime: 0,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function PersonalReportPanel({ view, title, description, limit, userId, emptyText, dense }: {
  view: PersonalView;
  title: string;
  description: string;
  limit: number;
  userId: number | null;
  emptyText: string;
  dense?: boolean;
}) {
  const q = usePersonalReport(view, limit, userId);
  const items = q.data?.items ?? [];
  const total = q.data?.total;
  const reportHref = `/eto-requests?view=${view}`;

  return (
    <section className="flex flex-col rounded-md border border-border bg-card" data-testid={`panel-report-${view}`}>
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">{title}</h2>
            <span
              className="rounded-md bg-primary/[0.08] px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-primary"
              data-testid={`text-total-${view}`}
              aria-label={q.isError ? "Count unavailable" : total === undefined ? "Loading count" : `${total} requests`}
            >
              {q.isLoading ? "..." : q.isError ? "--" : total}
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
        <Link href={reportHref} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-muted" data-testid={`link-report-${view}`}>
          Open report <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </header>

      <div className="flex-1">
        {q.isLoading || (!userId && !q.data) ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: Math.min(limit, 4) }).map((_, i) => <Skeleton key={i} className="h-9 w-full rounded" />)}
          </div>
        ) : q.isError ? (
          <div className="flex flex-col items-start gap-2 p-4" role="alert">
            <p className="flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Could not load this report.
            </p>
            <p className="text-xs text-muted-foreground">The count shown is unknown, not zero.</p>
            <button type="button" onClick={() => q.refetch()} data-testid={`button-retry-${view}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted">
              <RotateCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-sm text-muted-foreground">{emptyText}</p>
            <p className="mt-1 text-xs text-muted-foreground/70">Archived requests are excluded. Use archive visibility in the full report to include them.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((eto) => <ReportRow key={eto.recordKey ?? eto.id} eto={eto} dense={dense} />)}
          </ul>
        )}
      </div>

      {q.data && total !== undefined && total > items.length && (
        <footer className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Showing {items.length} of {total}.{" "}
          <Link href={reportHref} className="font-medium text-primary hover:underline">See all</Link>
        </footer>
      )}
    </section>
  );
}

function ReportRow({ eto, dense }: { eto: EtoRequest; dense?: boolean }) {
  const parsedDue = eto.dueDate ? parseISO(eto.dueDate) : null;
  const due = parsedDue && isValid(parsedDue) ? parsedDue : null;
  const terminal = ["won", "declined", "lost", "abandoned", "closed"].includes(eto.stage);
  const late = !!due && !terminal && isBefore(due, startOfDay(new Date()));
  return (
    <li>
      <Link
        href={requestHref(eto)}
        className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 ${dense ? "py-2" : "py-2.5 2xl:grid-cols-[8.5rem_minmax(0,1fr)_auto_5.5rem]"} hover:bg-muted/40`}
        data-testid={`link-request-${eto.id}`}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-xs font-semibold text-primary">
          {etoLabel(eto)}
          {eto.entity && <span className="rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground">{eto.entity}</span>}
          {eto.overdue && <span className="h-1.5 w-1.5 rounded-full bg-red-500" title="Overdue (inactive)" aria-label="Overdue" />}
        </span>
        <span className={`col-span-2 min-w-0 truncate text-sm ${dense ? "" : "2xl:col-span-1"}`}>
          {eto.customerName}
          {eto.machineType && <span className="text-muted-foreground"> · {eto.machineType}</span>}
        </span>
        <span className={`row-start-1 col-start-2 ${dense ? "" : "2xl:row-auto 2xl:col-auto"}`}><StagePill stage={eto.stage} /></span>
        <span className={`col-span-2 text-xs tabular-nums ${dense ? "" : "2xl:col-span-1 2xl:text-right"} ${late ? "font-semibold text-red-600" : "text-muted-foreground"}`}>
          {due ? `Due ${format(due, "MMM d")}` : format(new Date(eto.updatedAt), "MMM d")}
        </span>
      </Link>
    </li>
  );
}
