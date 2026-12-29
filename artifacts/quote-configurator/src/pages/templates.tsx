import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ChevronDown, ChevronRight, Plus } from "lucide-react";
import {
  getGetTemplateQueryKey, getListTemplatesQueryKey, useDeleteTemplate, useGetTemplate, useListTemplates,
  useSetTemplateShares, useUpdateTemplate, type AppUser, type TemplateLine, type TemplateSummary,
} from "@workspace/api-client-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkingAs } from "@/hooks/use-working-as";
import { templateCounts, templateGroups } from "@/components/quote-template-select-step";
import { serviceTitle, templateLineLabel } from "@/lib/quote-templates";
import { quoteSystemColor } from "@/lib/quote-systems";
import { TemplatePriceListEditor } from "@/components/template-price-lists";
import { templatePriceListLabels } from "@/lib/template-price-lists";
import { TemplatePartAdder } from "@/components/template-part-adder";
import { appendTemplatePart, templateDraftInputs, templateDraftChanged, moveTemplateLine } from "@/lib/template-line-editing";
import { TemplateLineOrderControls } from "@/components/template-line-order-controls";
import { QUOTE_FLOW_KEY } from "@/lib/quote-flow";
import { SYSTEM_STORAGE_KEY } from "@/lib/quote-systems";
import { CLASSIFICATION3_KEY, CLASSIFICATION_KEY, QUOTE_TYPE_KEY, STORAGE_KEY } from "@/pages/quote";

const errorText = (error: unknown, fallback: string) =>
  (error as { data?: { error?: string } })?.data?.error ?? fallback;

const buttonClass = "cursor-pointer rounded-sm border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";

function useRefreshTemplates() {
  const queryClient = useQueryClient();
  return (id?: number) => Promise.all([
    queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey().slice(0, 1) }),
    ...(id ? [queryClient.invalidateQueries({ queryKey: getGetTemplateQueryKey(id) })] : []),
  ]);
}

export default function TemplatesPage() {
  const { user, users, isAdmin } = useWorkingAs();
  const params = user ? { userId: user.id } : undefined;
  const templates = useListTemplates(params, { query: { queryKey: getListTemplatesQueryKey(params) } });
  const [open, setOpen] = useState<number | null>(null);
  const groups = templateGroups(templates.data ?? [], user?.id ?? null);

  function startNewTemplate() {
    try {
      window.localStorage.removeItem("to-quote:items:v1");
      window.localStorage.removeItem(SYSTEM_STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(QUOTE_TYPE_KEY);
      window.localStorage.removeItem(CLASSIFICATION_KEY);
      window.localStorage.removeItem(CLASSIFICATION3_KEY);
      window.localStorage.setItem(QUOTE_FLOW_KEY, JSON.stringify({ kind: "template-create" }));
    } catch {
      // Proceed even if storage is restricted.
    }
  }

  return (
    <div className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Template Proposals</h1>
        <Link
          href="/quote"
          data-testid="button-new-template"
          onClick={startNewTemplate}
          className="inline-flex h-9 w-[140px] cursor-pointer items-center justify-center gap-1.5 rounded-sm border border-transparent bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-3.5 w-3.5" />
          New Template
        </Link>
      </header>
      {templates.isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : templates.isError ? (
        <div role="alert" className="p-5 rounded-md border border-destructive/40 bg-card">
          <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4" /> Could not load templates.</p>
          <button type="button" onClick={() => templates.refetch()} className={`mt-3 ${buttonClass}`}>Retry</button>
        </div>
      ) : groups.map((group) => (
        <section key={group.id} aria-label={group.title} data-testid={`templates-group-${group.id}`} className="mb-8">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{group.title}</h2>
          {group.items.length === 0 ? (
            <p className="rounded-md border border-border bg-card px-4 py-5 text-sm text-muted-foreground">
              {group.id === "system" ? "No System templates yet." : group.id === "mine" ? (user ? "You have no templates yet." : "Select Working as to see your templates.") : (user ? "Nothing has been shared with you yet." : "Select Working as to see templates shared with you.")}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border bg-card">
              {group.items.map((template) => (
                <TemplateRow key={template.id} template={template} user={user} users={users} isAdmin={isAdmin}
                  open={open === template.id} onToggle={() => setOpen(open === template.id ? null : template.id)} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function TemplateRow({ template, user, users, isAdmin, open, onToggle }: {
  template: TemplateSummary;
  user: AppUser | null;
  users: AppUser[];
  isAdmin: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { canEditTemplates } = useWorkingAs();
  const editable = canEditTemplates &&
    ((template.scope === "system" && isAdmin) || (template.scope === "user" && template.ownerUserId === user?.id));
  const actingUserId = user?.id ?? null;
  const refresh = useRefreshTemplates();
  const update = useUpdateTemplate();
  const remove = useDeleteTemplate();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(template.name);
  const [error, setError] = useState<string | null>(null);
  const [addingParts, setAddingParts] = useState(false);

  async function rename(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) { setError("Enter a template name."); return; }
    try {
      await update.mutateAsync({ templateId: template.id, data: { name: name.trim(), actingUserId } });
      await refresh(template.id);
      setRenaming(false);
    } catch (failure) { setError(errorText(failure, "The template could not be renamed. Please try again.")); }
  }

  return (
    <li data-testid={`template-row-${template.id}`}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button type="button" onClick={onToggle} aria-expanded={open} data-testid={`button-template-toggle-${template.id}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left">
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          {renaming ? null : <span className="font-semibold break-words">{template.name}</span>}
        </button>
        {renaming && (
          <form onSubmit={rename} className="flex flex-1 items-center gap-2">
            <input autoFocus data-testid={`input-rename-template-${template.id}`} value={name} maxLength={200} onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") { setRenaming(false); setName(template.name); setError(null); } }}
              className="h-8 min-w-0 flex-1 rounded-sm border border-input bg-background px-2 text-sm" />
            <button type="submit" disabled={update.isPending} className={buttonClass}>Save</button>
            <button type="button" onClick={() => { setRenaming(false); setName(template.name); setError(null); }} className={buttonClass}>Cancel</button>
          </form>
        )}
        <span className="text-xs text-muted-foreground">
          {template.scope === "system" ? "System" : `User · ${template.ownerName ?? "Unknown owner"}`} · {templateCounts(template)}
          {template.scope === "user" && template.sharedWithUserIds.length > 0 ? ` · Shared with ${template.sharedWithUserIds.length}` : ""}
          {template.scope === "system" && <span className="block mt-1">Price Lists: {templatePriceListLabels(template.priceListIds ?? [])}</span>}
        </span>
        {editable && !renaming && <div className="flex items-center gap-2">
          {template.scope === "system" && <button type="button" data-testid={`button-add-template-parts-${template.id}`}
            onClick={() => { setAddingParts(true); if (!open) onToggle(); }} className={buttonClass}>Add parts</button>}
          <button type="button" data-testid={`button-rename-template-${template.id}`} onClick={() => { setName(template.name); setRenaming(true); }} className={buttonClass}>Rename</button>
          {template.scope === "system" && <TemplatePriceListEditor template={template} />}
          {template.scope === "user" && <ShareButton template={template} users={users} actingUserId={actingUserId!} />}
          <AlertDialog onOpenChange={() => setError(null)}>
            <AlertDialogTrigger asChild>
              <button type="button" data-testid={`button-delete-template-${template.id}`} className={`${buttonClass} text-destructive`}>Delete</button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Are you sure you want to Delete?</AlertDialogTitle>
                <AlertDialogDescription>Delete the template “{template.name}”? Existing quotes are not changed.</AlertDialogDescription>
              </AlertDialogHeader>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async (event) => {
                  event.preventDefault();
                  try { await remove.mutateAsync({ templateId: template.id, data: { actingUserId } }); await refresh(); }
                  catch (failure) { setError(errorText(failure, "The template could not be deleted. Please try again.")); }
                }}>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>}
      </div>
      {error && !open && <p role="alert" className="px-4 pb-3 text-sm text-destructive">{error}</p>}
      {open && <TemplateLines template={template} editable={editable} actingUserId={actingUserId}
        addingParts={addingParts} onAddingPartsChange={setAddingParts} />}
    </li>
  );
}

function ShareButton({ template, users, actingUserId }: { template: TemplateSummary; users: AppUser[]; actingUserId: number }) {
  const share = useSetTemplateShares();
  const refresh = useRefreshTemplates();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>(template.sharedWithUserIds);
  const [error, setError] = useState<string | null>(null);
  const others = users.filter((entry) => entry.id !== template.ownerUserId);
  useEffect(() => { if (open) { setSelected(template.sharedWithUserIds); setError(null); } }, [open, template.sharedWithUserIds]);
  return (
    <>
      <button type="button" data-testid={`button-share-template-${template.id}`} onClick={() => setOpen(true)} className={buttonClass}>Share</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Share “{template.name}”</DialogTitle></DialogHeader>
          {others.length === 0 ? <p className="text-sm text-muted-foreground">No other users are available.</p> : (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {others.map((entry) => (
                <li key={entry.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted">
                    <input type="checkbox" data-testid={`checkbox-share-user-${entry.id}`} checked={selected.includes(entry.id)} className="cursor-pointer"
                      onChange={(event) => setSelected(event.target.checked ? [...selected, entry.id] : selected.filter((id) => id !== entry.id))} />
                    {entry.name}{entry.email ? <span className="text-xs text-muted-foreground">{entry.email}</span> : null}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <button type="button" onClick={() => setOpen(false)} className={buttonClass}>Cancel</button>
            <button type="button" data-testid="button-save-shares" disabled={share.isPending} className={`${buttonClass} bg-primary text-primary-foreground hover:bg-primary/90`}
              onClick={async () => {
                try {
                  await share.mutateAsync({ templateId: template.id, data: { actingUserId, userIds: selected } });
                  await refresh(template.id);
                  setOpen(false);
                } catch (failure) { setError(errorText(failure, "Sharing could not be saved. Please try again.")); }
              }}>Save</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TemplateLines({ template, editable, actingUserId, addingParts, onAddingPartsChange }: {
  template: TemplateSummary; editable: boolean; actingUserId: number | null;
  addingParts: boolean; onAddingPartsChange: (open: boolean) => void;
}) {
  const detail = useGetTemplate(template.id, { query: { queryKey: getGetTemplateQueryKey(template.id) } });
  const update = useUpdateTemplate();
  const refresh = useRefreshTemplates();
  const [draft, setDraft] = useState<(TemplateLine & { text: string })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savedLines = detail.data?.lines;
  const previousLines = useRef<TemplateLine[] | undefined>(undefined);
  // Background refreshes (including metadata edits) must not erase unsaved additions or edits.
  useEffect(() => {
    if (!savedLines) return;
    const previous = previousLines.current;
    previousLines.current = savedLines;
    setDraft((current) => current && templateDraftChanged(current, previous ?? [])
      ? current : savedLines.map((line) => ({ ...line, text: String(line.quantity) })));
  }, [savedLines]);

  if (detail.isError && !detail.data) return <p role="alert" className="px-4 pb-4 text-sm text-destructive">Could not load this template. <button type="button" className="cursor-pointer underline" onClick={() => detail.refetch()}>Retry</button></p>;
  if (!detail.data || !draft) return <div className="px-4 pb-4"><Skeleton className="h-20 w-full" /></div>;
  const original = detail.data!.lines;
  const dirty = templateDraftChanged(draft, original);

  async function save() {
    if (saving) return;
    setError(null);
    try {
      const lines = templateDraftInputs(draft!);
      setSaving(true);
      const saved = await update.mutateAsync({ templateId: template.id, data: { actingUserId, lines } });
      setDraft(saved.lines.map((line) => ({ ...line, text: String(line.quantity) })));
      await refresh(template.id);
    } catch (failure) { setError(failure instanceof Error && !("status" in failure) ? failure.message : errorText(failure, "Changes could not be saved. Please try again.")); }
    finally { setSaving(false); }
  }

  return (
    <fieldset disabled={saving} className="min-w-0 px-4 pb-4">
      {editable && template.scope === "system" && addingParts && <>
        <TemplatePartAdder lines={draft} onAdd={(part, quantity, systemNumber) => {
          try { setDraft(appendTemplatePart(draft, part, quantity, systemNumber)); setError(null); return true; }
          catch (failure) { setError((failure as Error).message); return false; }
        }} />
        <button type="button" onClick={() => onAddingPartsChange(false)} className={`mb-3 ${buttonClass}`}>Close search</button>
      </>}
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
            <th className="px-3 py-2" scope="col">System</th>
            <th className="px-3 py-2" scope="col">Item Number / Configuration</th>
            <th className="px-3 py-2" scope="col">Quantity</th>
            {editable && <th className="px-3 py-2" scope="col"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          <tbody>
            {draft.map((line, index) => (
              <tr key={index} data-testid="template-line" className="border-t border-border">
                <td className="px-3 py-2 text-xs font-semibold" style={line.systemNumber ? { boxShadow: `inset 4px 0 0 ${quoteSystemColor(line.systemNumber)}`, color: quoteSystemColor(line.systemNumber) } : undefined}>
                  {line.systemNumber ? `System ${line.systemNumber}` : "—"}
                </td>
                <td className="px-3 py-2">
                  <b>{line.itemNumber}</b>
                  <p className="text-xs text-muted-foreground">{line.description ?? serviceTitle(line.itemNumber) ?? "Not in catalog"}</p>
                  {line.configurationCode && <p className="text-xs">Configuration: {line.configurationCode}{line.configurationName ? ` — ${line.configurationName}` : ""}</p>}
                </td>
                <td className="px-3 py-2">
                  {editable ? <input aria-label={`Quantity for ${templateLineLabel(line)}`} data-testid="input-template-line-quantity" type="text" inputMode="numeric" value={line.text}
                    onChange={(event) => setDraft(draft.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry))}
                    onKeyDown={(event) => { if (event.key === "Enter") save(); }}
                    className="h-8 w-20 rounded-sm border border-input bg-background px-2 text-sm" /> : line.quantity}
                </td>
                {editable && <td className="px-3 py-2 text-right">
                  <div className="flex items-center justify-end gap-3">
                    <TemplateLineOrderControls index={index} count={draft.length} label={templateLineLabel(line)}
                      onMove={(direction) => setDraft((current) => current ? moveTemplateLine(current, index, direction) : current)} />
                    <button type="button" data-testid="button-remove-template-line" onClick={() => setDraft(draft.filter((_, i) => i !== index))}
                      className="cursor-pointer text-xs text-destructive hover:underline">Remove</button>
                  </div>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && dirty && <div className="mt-3 flex items-center gap-2">
        <span className="text-xs text-muted-foreground" role="status">Unsaved changes</span>
        <button type="button" data-testid="button-save-template-lines" disabled={saving} onClick={save} className={`${buttonClass} bg-primary text-primary-foreground hover:bg-primary/90`}>{saving ? "Saving…" : "Save changes"}</button>
        <button type="button" onClick={() => { setError(null); setDraft(original.map((line) => ({ ...line, text: String(line.quantity) }))); onAddingPartsChange(false); }} className={buttonClass}>Discard</button>
      </div>}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
