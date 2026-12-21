import { useMemo, useState } from "react";
import { useWorkingAs } from "@/hooks/use-working-as";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  getListPartPlacementsQueryKey, getListPartsQueryKey, useCreatePartPlacement, useDeletePartPlacement, useGetQuoteClassifications,
  useListPartPlacements, useUpdatePartPlacement, type PartPlacement, type PartPlacementInput,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useMachineClassification3 } from "@/hooks/use-machine-classification3";
import { PLACEMENT_PATHS, PLACEMENT_STEPS, comparePlacements, pathLabel, stepLabel, type PlacementPath, type PlacementStep } from "@/lib/part-placements";

const errorText = (error: unknown, fallback: string) => (error as { data?: { error?: string } })?.data?.error ?? fallback;
const th = "px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground font-medium text-left";
const selectClass = "mt-1 h-9 w-full rounded-sm border border-input bg-background px-2 text-sm outline-none focus:border-accent disabled:opacity-50";

function PlacementForm({ itemNumber, placement, onClose }: { itemNumber: string; placement: PartPlacement | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PartPlacementInput>(placement
    ? { quotePath: placement.quotePath, step: placement.step, systemType: placement.systemType, modelType: placement.modelType }
    : { quotePath: "new-system", step: "machine", systemType: null, modelType: null });
  const [error, setError] = useState<string | null>(null);
  const isMachine = form.step === "machine";
  const systemTypes = useGetQuoteClassifications({ query: { enabled: isMachine, queryKey: ["quote-classifications"] } });
  const modelTypes = useMachineClassification3(form.systemType, isMachine);
  const modelOptions = useMemo(() => {
    const options = modelTypes.data ?? [];
    return form.modelType && !options.includes(form.modelType) ? [form.modelType, ...options] : options;
  }, [modelTypes.data, form.modelType]);
  const systemOptions = useMemo(() => {
    const options = (systemTypes.data ?? []).map((c) => c.label);
    return form.systemType && !options.includes(form.systemType) ? [form.systemType, ...options] : options;
  }, [systemTypes.data, form.systemType]);
  const done = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListPartPlacementsQueryKey(itemNumber) }),
      queryClient.invalidateQueries({ queryKey: getListPartsQueryKey().slice(0, 1) }),
    ]);
    onClose();
  };
  const onError = (e: unknown) => setError(errorText(e, "The location could not be saved. Nothing was changed."));
  const create = useCreatePartPlacement({ mutation: { onSuccess: done, onError } });
  const update = useUpdatePartPlacement({ mutation: { onSuccess: done, onError } });
  const saving = create.isPending || update.isPending;
  const steps = PLACEMENT_STEPS[form.quotePath];
  const valid = !isMachine || (!!form.systemType && !!form.modelType);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setError(null);
    const data = isMachine ? form : { ...form, systemType: null, modelType: null };
    if (placement) update.mutate({ itemNumber, placementId: placement.id, data });
    else create.mutate({ itemNumber, data });
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-xs font-medium">Quote path
        <select data-testid="select-placement-path" className={selectClass} value={form.quotePath} onChange={(e) => {
          const quotePath = e.target.value as PlacementPath;
          const keep = PLACEMENT_STEPS[quotePath].some((s) => s.id === form.step);
          setForm({ ...form, quotePath, step: keep ? form.step : PLACEMENT_STEPS[quotePath][0]!.id });
        }}>
          {PLACEMENT_PATHS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <label className="block text-xs font-medium">Step
        <select data-testid="select-placement-step" className={selectClass} value={form.step}
          onChange={(e) => setForm({ ...form, step: e.target.value as PlacementStep })}>
          {steps.map((s) => <option key={s.id} value={s.id}>Step {String(s.number).padStart(2, "0")} · {s.label}</option>)}
        </select>
      </label>
      {isMachine && <>
        <label className="block text-xs font-medium">System Type (SC1)
          <select data-testid="select-placement-system-type" className={selectClass} value={form.systemType ?? ""} disabled={systemTypes.isLoading}
            onChange={(e) => setForm({ ...form, systemType: e.target.value || null, modelType: null })}>
            <option value="">{systemTypes.isLoading ? "Loading…" : "Choose a System Type"}</option>
            {systemOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium">Model Type (SC3)
          <select data-testid="select-placement-model-type" className={selectClass} value={form.modelType ?? ""} disabled={!form.systemType || modelTypes.isLoading}
            onChange={(e) => setForm({ ...form, modelType: e.target.value || null })}>
            <option value="">{modelTypes.isLoading ? "Loading…" : "Choose a Model Type"}</option>
            {modelOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        {(systemTypes.isError || modelTypes.isError) && <p className="text-xs text-destructive">Could not load the System/Model Type choices.</p>}
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <button type="button" onClick={onClose} className="px-3 py-2 text-sm border border-border rounded-sm hover:bg-muted">Cancel</button>
        <button type="submit" data-testid="button-save-placement" disabled={!valid || saving}
          className="px-3 py-2 text-sm rounded-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {saving ? "Saving…" : placement ? "Save changes" : "Add location"}
        </button>
      </DialogFooter>
    </form>
  );
}

function RemovePlacement({ itemNumber, placement }: { itemNumber: string; placement: PartPlacement }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = useDeletePartPlacement({ mutation: {
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListPartPlacementsQueryKey(itemNumber) }),
        queryClient.invalidateQueries({ queryKey: getListPartsQueryKey().slice(0, 1) }),
      ]);
      setOpen(false);
    },
    onError: (e) => setError(errorText(e, "The location could not be removed. Nothing was changed.")),
  } });
  return (
    <AlertDialog open={open} onOpenChange={(next) => { setOpen(next); setError(null); }}>
      <AlertDialogTrigger asChild>
        <button type="button" aria-label="Remove location" data-testid={`button-remove-placement-${placement.id}`} className="p-1.5 rounded-sm text-muted-foreground hover:text-destructive hover:bg-muted"><Trash2 className="h-3.5 w-3.5" /></button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you sure you want to Remove?</AlertDialogTitle>
          <AlertDialogDescription>
            Remove {itemNumber} from {pathLabel(placement.quotePath)} — {stepLabel(placement.quotePath, placement.step, placement.systemType)}
            {placement.modelType ? ` (${placement.modelType})` : ""}? Other locations are not changed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={remove.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(event) => { event.preventDefault(); setError(null); remove.mutate({ itemNumber, placementId: placement.id }); }}>
            {remove.isPending ? "Removing…" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function PartPlacements({ itemNumber }: { itemNumber: string }) {
  // Adding, editing and removing locations is Admin only (checked on the server too).
  const { isAdmin } = useWorkingAs();
  const placements = useListPartPlacements(itemNumber);
  const [editing, setEditing] = useState<PartPlacement | "new" | null>(null);
  const rows = useMemo(() => [...(placements.data ?? [])].sort(comparePlacements), [placements.data]);
  return (
    <section aria-label="Sales Configurator Locations" data-testid="part-placements-section" className="border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Sales Configurator Locations</h3>
        {isAdmin && <button type="button" data-testid="button-add-placement" onClick={() => setEditing("new")}
          className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs text-accent hover:bg-muted"><Plus className="h-3.5 w-3.5" />Add location</button>}
      </div>
      {placements.isLoading ? <Skeleton className="h-16 w-full" /> : placements.isError ? (
        <div role="alert" className="text-[13px] text-destructive">Could not load locations.
          <button type="button" onClick={() => placements.refetch()} className="ml-2 underline">Retry</button></div>
      ) : rows.length === 0 ? (
        <p data-testid="status-no-placements" className="text-[13px] text-muted-foreground">This item is not listed in any Sales Configurator step.</p>
      ) : (
        <div className="border border-border rounded-md overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-muted/60"><tr>
              <th className={th}>Proposal path</th><th className={th}>Step</th><th className={th}>System Type</th><th className={th}>Model Type</th>
              <th className={th}><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} data-testid={`row-placement-${p.id}`} className="border-t border-border/70">
                  <td className="px-2.5 py-1.5 whitespace-nowrap">{pathLabel(p.quotePath)}</td>
                  <td className="px-2.5 py-1.5">{stepLabel(p.quotePath, p.step, p.systemType)}</td>
                  <td className="px-2.5 py-1.5">{p.step === "notcher" ? "Plas-Impac" : p.systemType ?? <span className="text-muted-foreground/50">—</span>}</td>
                  <td className="px-2.5 py-1.5">{p.step === "notcher" ? "799 / 899" : p.modelType ?? <span className="text-muted-foreground/50">—</span>}</td>
                  <td className="px-1.5 py-1 text-right whitespace-nowrap">
                    {isAdmin && <>
                    <button type="button" aria-label="Edit location" data-testid={`button-edit-placement-${p.id}`} onClick={() => setEditing(p)} className="p-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted"><Pencil className="h-3.5 w-3.5" /></button>
                    <RemovePlacement itemNumber={itemNumber} placement={p} />
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add location" : "Edit location"}</DialogTitle>
            <DialogDescription>Item {itemNumber}</DialogDescription>
          </DialogHeader>
          {editing !== null && <PlacementForm key={editing === "new" ? "new" : editing.id} itemNumber={itemNumber}
            placement={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
