import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Plus } from "lucide-react";
import {
  getGetSoftwarePackageQueryKey, getListSoftwarePackagesQueryKey, useCreateSoftwarePackage, useDeleteSoftwarePackage,
  useGetQuoteClassifications, useListSoftwarePackages, useUpdateSoftwarePackage, type SoftwarePackage, type SoftwarePackageInput,
} from "@workspace/api-client-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { SoftwarePackageEditor, pkgButton } from "@/components/software-package-editor";
import { useWorkingAs } from "@/hooks/use-working-as";

const errorText = (error: unknown, fallback: string) => (error as { data?: { error?: string } })?.data?.error ?? fallback;

function useRefresh() {
  const qc = useQueryClient();
  return (id?: number) => Promise.all([
    qc.invalidateQueries({ queryKey: getListSoftwarePackagesQueryKey().slice(0, 1) }),
    ...(id ? [qc.invalidateQueries({ queryKey: getGetSoftwarePackageQueryKey(id) })] : []),
  ]);
}

export default function SoftwarePackagesPage() {
  const { isAdmin } = useWorkingAs();
  const packages = useListSoftwarePackages(undefined, { query: { queryKey: getListSoftwarePackagesQueryKey(), staleTime: 30_000, refetchInterval: 60_000, refetchOnWindowFocus: true } });
  const classes = useGetQuoteClassifications({ query: { staleTime: 300_000, enabled: isAdmin } });
  const sc1Options = (classes.data ?? []).filter((c) => c.count > 0).map((c) => c.label);
  const create = useCreateSoftwarePackage();
  const refresh = useRefresh();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setCreating(false);
      setEditing(null);
    }
  }, [isAdmin]);

  return (
    <div className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Software Packages</h1>
        {isAdmin && !creating && (
          <button
            type="button"
            data-testid="button-new-package"
            disabled={!classes.isSuccess}
            onClick={() => { setCreating(true); setEditing(null); }}
            className="inline-flex h-9 w-[140px] cursor-pointer items-center justify-center gap-1.5 rounded-sm border border-transparent bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Package
          </button>
        )}
      </header>
      {isAdmin && classes.isError && <p role="alert" className="mb-4 text-sm text-destructive">Could not load System Types.
        <button type="button" className="ml-2 cursor-pointer underline" onClick={() => { void classes.refetch(); }}>Retry</button>
      </p>}

      {isAdmin && creating && (
        <div className="mb-6 rounded-md border border-border overflow-hidden">
          <SoftwarePackageEditor initial={null} sc1Options={sc1Options} saving={create.isPending} onCancel={() => setCreating(false)}
            onSave={async (data: SoftwarePackageInput) => {
              try { const pkg = await create.mutateAsync({ data }); await refresh(pkg.id); setCreating(false); setOpen(pkg.id); return null; }
              catch (e) { return errorText(e, "The package could not be created. Please try again."); }
            }} />
        </div>
      )}

      {packages.isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : packages.isError ? (
        <div role="alert" className="p-5 rounded-md border border-destructive/40 bg-card">
          <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4" /> Could not load software packages.</p>
          <button type="button" onClick={() => packages.refetch()} className={`mt-3 ${pkgButton}`}>Retry</button>
        </div>
      ) : (packages.data ?? []).length === 0 ? (
        <p className="rounded-md border border-border bg-card px-4 py-5 text-sm text-muted-foreground">No software packages yet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {packages.data!.map((pkg) => (
            <PackageRow key={pkg.id} pkg={pkg} canManage={isAdmin} sc1Options={sc1Options} classesReady={classes.isSuccess} open={open === pkg.id || (isAdmin && editing === pkg.id)}
              editing={isAdmin && editing === pkg.id} onToggle={() => setOpen(open === pkg.id ? null : pkg.id)}
              onEdit={(on) => { if (!isAdmin) return; setEditing(on ? pkg.id : null); if (on) setCreating(false); }} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PackageRow({ pkg, canManage, sc1Options, classesReady, open, editing, onToggle, onEdit }: {
  pkg: SoftwarePackage; canManage: boolean; sc1Options: string[]; classesReady: boolean; open: boolean; editing: boolean; onToggle: () => void; onEdit: (on: boolean) => void;
}) {
  const update = useUpdateSoftwarePackage();
  const remove = useDeleteSoftwarePackage();
  const refresh = useRefresh();
  const [delError, setDelError] = useState<string | null>(null);
  const unavailable = pkg.lines.filter((l) => !l.available).length;

  return (
    <li data-testid={`row-package-${pkg.id}`} className="group">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40">
        <button type="button" onClick={onToggle} aria-expanded={open} data-testid={`button-toggle-package-${pkg.id}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          <span className="font-semibold break-words" data-testid={`text-package-name-${pkg.id}`}>{pkg.name}</span>
          <span className="rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-primary-foreground">{pkg.sc1}</span>
        </button>
        <span className="text-xs text-muted-foreground">{pkg.lines.length} {pkg.lines.length === 1 ? "line" : "lines"}
          {unavailable > 0 && <span className="text-destructive"> · {unavailable} unavailable</span>}</span>
        {canManage && !editing && <div className="flex items-center gap-2">
          <button type="button" data-testid={`button-edit-package-${pkg.id}`} disabled={!classesReady} onClick={() => onEdit(true)} className={pkgButton}>Edit</button>
          <AlertDialog onOpenChange={() => setDelError(null)}>
            <AlertDialogTrigger asChild>
              <button type="button" data-testid={`button-delete-package-${pkg.id}`} className={`${pkgButton} text-destructive`}>Delete</button>
            </AlertDialogTrigger>
            <AlertDialogContent onEscapeKeyDown={(event) => { if (remove.isPending) event.preventDefault(); }}>
              <AlertDialogHeader>
                <AlertDialogTitle>Are you sure you want to Delete?</AlertDialogTitle>
                <AlertDialogDescription>Delete the software package “{pkg.name}”? Existing quotes are not changed.</AlertDialogDescription>
              </AlertDialogHeader>
              {delError && <p role="alert" className="text-sm text-destructive">{delError}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
                <AlertDialogAction data-testid="button-confirm-delete-package" disabled={remove.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async (e) => {
                  e.preventDefault();
                  try { await remove.mutateAsync({ packageId: pkg.id }); await refresh(pkg.id); }
                  catch (failure) { setDelError(errorText(failure, "The package could not be deleted. Please try again.")); }
                }}>{remove.isPending ? "Deleting…" : "Delete"}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>}
      </div>
      {canManage && editing ? (
        <SoftwarePackageEditor initial={pkg} sc1Options={sc1Options} saving={update.isPending} onCancel={() => onEdit(false)}
          onSave={async (data) => {
            try { await update.mutateAsync({ packageId: pkg.id, data }); await refresh(pkg.id); onEdit(false); return null; }
            catch (e) { return errorText(e, "Changes could not be saved. Please try again."); }
          }} />
      ) : open && <PackageLines pkg={pkg} />}
    </li>
  );
}

function PackageLines({ pkg }: { pkg: SoftwarePackage }) {
  return (
    <div className="px-4 pb-4 slidein">
      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60 text-[11px] uppercase tracking-[0.1em] text-muted-foreground"><tr>
            <th className="w-10 px-3 py-1.5" scope="col">#</th>
            <th className="px-3 py-1.5" scope="col">P/N</th>
            <th className="px-3 py-1.5" scope="col">Configuration</th>
            <th className="w-16 px-3 py-1.5 text-right" scope="col">Qty</th>
            <th className="px-3 py-1.5 text-right" scope="col">Discount</th>
            <th className="w-40 px-3 py-1.5" scope="col">Status</th>
          </tr></thead>
          <tbody>
            {pkg.lines.map((l, i) => (
              <tr key={l.id} data-testid={`row-package-line-${l.id}`} className={`border-t border-border transition-colors hover:bg-muted/40 ${l.available ? "" : "bg-destructive/5"}`}>
                <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</td>
                <td className="px-3 py-1.5"><b className="font-mono">{l.itemNumber}</b><p className="text-xs text-muted-foreground">{l.description || "Not in catalog"}</p></td>
                <td className="px-3 py-1.5 text-xs">{l.configurationCode ? <><span className="font-mono">{l.configurationCode}</span>{l.configurationName ? <span className="text-muted-foreground"> — {l.configurationName}</span> : null}</> : <span className="text-muted-foreground">None</span>}</td>
                <td className="px-3 py-1.5 text-right">{l.quantity}</td>
                <td className="px-3 py-1.5 text-right">{l.discountPercent}%</td>
                <td className="px-3 py-1.5 text-xs">
                  {l.available ? <span className="text-muted-foreground">{l.horizonLibrary ? "Horizon Library" : "Available"}</span>
                    : <span className="flex items-center gap-1 text-destructive" data-testid={`status-line-unavailable-${l.id}`}><AlertTriangle className="h-3 w-3 shrink-0" />{l.validationError ?? "Unavailable"}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
