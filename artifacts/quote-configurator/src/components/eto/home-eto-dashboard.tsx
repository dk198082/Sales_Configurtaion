import { Link } from "wouter";
import { AlertTriangle, ClipboardList, Info } from "lucide-react";
import { useWorkingAs } from "@/hooks/use-working-as";
import { EtoReadError } from "@/lib/eto-api";
import { PersonalReportPanel, usePersonalReport } from "@/components/eto/personal-report-panel";

/** Answers meaning "this person has no ETO view here", shown as one note instead of card errors. */
const SETUP_CODES = new Set(["NO_USER", "NO_SALES_EMAIL", "NOT_AN_ETO_USER", "NOT_SALES"]);

/**
 * The ETO Request app's User Dashboard (Assigned to me, Submitted by me), on the home page, in the same
 * format, for the Working-as user. Data and counts come live from the ETO app.
 */
export function HomeEtoDashboard() {
  const { user } = useWorkingAs();
  const userId = user?.id ?? null;
  const overdue = usePersonalReport("assigned", 1, userId, true);
  const overdueCount = overdue.data?.total;
  const setupError = overdue.error instanceof EtoReadError && (SETUP_CODES.has(overdue.error.code ?? "") || overdue.error.status === 503)
    ? overdue.error
    : null;

  return (
    <section aria-label="My ETO work" className="space-y-4" data-testid="home-eto-dashboard">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">ETO Requests</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Your own ETO work, across every stage.</p>
        </div>
        <Link href="/eto-requests" data-testid="link-all-eto-requests"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted">
          <ClipboardList className="h-4 w-4" aria-hidden="true" /> All ETO requests
        </Link>
      </div>

      {setupError ? (
        <p className="flex items-start gap-2 rounded-md border border-border bg-card px-4 py-3 text-sm text-muted-foreground" data-testid="home-eto-setup">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {setupError.message}
        </p>
      ) : (
        <>
          {overdue.isSuccess && (overdueCount ?? 0) > 0 && (
            <Link href="/eto-requests?view=assigned&overdue=true" data-testid="link-overdue-assigned"
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 hover:bg-red-100">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <span><strong>{overdueCount}</strong> of your assigned requests {overdueCount === 1 ? "is" : "are"} overdue for activity.</span>
            </Link>
          )}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <PersonalReportPanel view="assigned" title="Assigned to me"
              description="Open requests currently waiting on you (excludes won, declined, lost and abandoned)."
              limit={8} userId={userId} emptyText="Nothing is assigned to you right now." />
            <PersonalReportPanel view="submitted" title="Submitted by me" description="Requests you created, including drafts."
              limit={5} userId={userId} dense emptyText="You have no submitted requests to show." />
          </div>
        </>
      )}
    </section>
  );
}
