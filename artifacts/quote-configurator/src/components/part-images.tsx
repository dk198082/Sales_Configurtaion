import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useWorkingAs } from "@/hooks/use-working-as";
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  deletePartImage,
  reorderPartImages,
  resolvePartImageUrl,
  uploadPartImage,
  usePartImages,
  type PartImageItem,
} from "@/lib/part-images";

export function PartImages({ itemNumber }: { itemNumber: string }) {
  // Adding, ordering and deleting pictures is Admin only (checked on the server too).
  const { isAdmin } = useWorkingAs();
  const { images, loading, error: loadError } = usePartImages(itemNumber);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<number | string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [preview, setPreview] = useState<PartImageItem | null>(null);

  const localImages = images.filter((img): img is PartImageItem & { id: number } => typeof img.id === "number");

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    setUploading(true);
    setActionError(null);
    try {
      for (const file of files) {
        await uploadPartImage(itemNumber, file);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not upload picture.");
    } finally {
      setUploading(false);
    }
  }

  async function moveImage(index: number, direction: -1 | 1) {
    const img = images[index];
    if (!img || typeof img.id !== "number") return;
    const localIndex = localImages.findIndex((entry) => entry.id === img.id);
    const target = localIndex + direction;
    if (localIndex < 0 || target < 0 || target >= localImages.length) return;
    const next = [...localImages];
    const [moved] = next.splice(localIndex, 1);
    next.splice(target, 0, moved!);
    setBusyId(moved!.id);
    setActionError(null);
    try {
      await reorderPartImages(itemNumber, next.map((entry) => entry.id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not reorder pictures.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDrop(targetId: number | string, event: DragEvent) {
    event.preventDefault();
    const sourceId = dragId;
    setDragId(null);
    if (sourceId === null || typeof targetId !== "number" || sourceId === targetId) return;
    const fromIndex = localImages.findIndex((img) => img.id === sourceId);
    const toIndex = localImages.findIndex((img) => img.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const next = [...localImages];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved!);
    setBusyId(sourceId);
    setActionError(null);
    try {
      await reorderPartImages(itemNumber, next.map((img) => img.id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not reorder pictures.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(img: PartImageItem) {
    if (typeof img.id !== "number") return;
    setBusyId(img.id);
    setActionError(null);
    try {
      await deletePartImage(img.id, itemNumber);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete picture.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Product Pictures" data-testid="part-images-section" className="border-t border-border pt-5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div>
          <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Product Pictures {images.length > 0 && <span className="text-foreground">{images.length}</span>}
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            First picture (#1) is shown on the Quote Review page.
          </p>
        </div>
        {isAdmin && <button
          type="button"
          data-testid="button-attach-part-image"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
        >
          <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />
          {uploading ? "Uploading…" : "Attach Pictures"}
        </button>}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          onChange={handleFiles}
          className="hidden"
          data-testid="input-part-image-file"
        />
      </div>

      {(loadError || actionError) && (
        <p role="alert" className="mb-2 text-xs text-destructive">{actionError ?? loadError}</p>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading pictures…</p>
      ) : images.length === 0 ? (
        <p data-testid="text-no-part-images" className="rounded-sm border border-dashed border-border bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
          No pictures attached yet. Attach one or more images to show them on Select Quantity and Quote Review.
        </p>
      ) : (
        <ul className="space-y-2" data-testid="part-images-list">
          {images.map((img, index) => {
            const isFirst = index === 0;
            const isSharePoint = img.source === "sharepoint" || typeof img.id !== "number";
            const localIndex = isSharePoint ? -1 : localImages.findIndex((entry) => entry.id === img.id);
            const busy = busyId === img.id;
            return (
              <li
                key={img.id}
                data-testid={`part-image-row-${img.id}`}
                draggable={!isSharePoint && isAdmin}
                onDragStart={() => { if (typeof img.id === "number") setDragId(img.id); }}
                onDragOver={(e) => { if (!isSharePoint && isAdmin) e.preventDefault(); }}
                onDrop={(e) => { if (!isSharePoint && isAdmin) void handleDrop(img.id, e); }}
                onDragEnd={() => setDragId(null)}
                className={`flex items-center gap-2.5 rounded-sm border p-2 bg-background transition-opacity ${
                  isFirst ? "border-accent/60 bg-accent/[0.04]" : "border-border"
                } ${dragId === img.id ? "opacity-40" : ""}`}
              >
                {!isSharePoint && (
                  <span aria-hidden="true" className="cursor-grab text-muted-foreground hover:text-foreground">
                    <GripVertical className="h-4 w-4" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setPreview(img)}
                  title={`Preview ${img.fileName}`}
                  className="h-12 w-14 shrink-0 overflow-hidden rounded-sm border border-border bg-muted/30 flex items-center justify-center cursor-pointer hover:border-primary/60"
                >
                  <img
                    src={resolvePartImageUrl(img.url, "thumb")}
                    alt={img.fileName}
                    loading="lazy"
                    decoding="async"
                    className="max-h-full max-w-full object-contain"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-sm ${
                      isFirst ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"
                    }`}>
                      {isFirst ? "#1 · Proposal Review" : `#${index + 1}`}
                    </span>
                    {isSharePoint && (
                      <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded-sm border border-blue-500/30 bg-blue-500/10 text-blue-700">
                        SharePoint
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-foreground" title={img.fileName}>{img.fileName}</p>
                </div>
                {!isSharePoint && isAdmin && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`button-image-up-${img.id}`}
                      aria-label={`Move ${img.fileName} up`}
                      title="Move up"
                      disabled={localIndex <= 0 || busy}
                      onClick={() => moveImage(index, -1)}
                      className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid={`button-image-down-${img.id}`}
                      aria-label={`Move ${img.fileName} down`}
                      title="Move down"
                      disabled={localIndex < 0 || localIndex >= localImages.length - 1 || busy}
                      onClick={() => moveImage(index, 1)}
                      className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid={`button-image-delete-${img.id}`}
                      aria-label={`Delete ${img.fileName}`}
                      title="Delete picture"
                      disabled={busy}
                      onClick={() => handleDelete(img)}
                      className="rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <Dialog open onOpenChange={(open) => { if (!open) setPreview(null); }}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="truncate pr-6 text-sm">{preview.fileName}</DialogTitle>
            </DialogHeader>
            <div className="flex max-h-[70vh] items-center justify-center rounded-sm border border-border bg-muted/20 p-2">
              <img
                src={resolvePartImageUrl(preview.url, "view")}
                alt={preview.fileName}
                className="max-h-[65vh] max-w-full object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
