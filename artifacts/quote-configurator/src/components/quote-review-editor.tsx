import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { PriceCell } from "@/components/price";
import { QuoteRemoveButton } from "@/components/quote-remove-button";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { QuoteConfigurationEditor } from "@/components/quote-configuration-editor";
import { PRICE_LIST_REGION, quoteItemKey, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { effectiveUnitPrice, quoteLinePricing } from "@/lib/quote-discounts";
import { money } from "@/lib/format";
import { quoteSystemColor } from "@/lib/quote-systems";
import { getReviewGroups } from "@/lib/quote-review-layout";
import { ReviewQuantityField, ReviewDiscountField } from "@/components/quote-review-line-fields";
import { isServiceItemNumber } from "@/lib/quote-services";
import { isCustomItem } from "@/lib/quote-custom-items";
import { QuoteServicePriceEditor } from "@/components/quote-service-price-editor";
import { QuoteOptionalField } from "@/components/quote-optional-field";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resolvePartImageUrl, usePrimaryPartImages, type PartImageItem } from "@/lib/part-images";

/** Target id used for the always-present standalone drop area when no trailing standalone segment exists. */
export const STANDALONE_DROP_GROUP_ID = "standalone";

type Group = { id: string; systemNumber: number | null; items: QuoteItem[] };
type RowDrop = { groupId: string; key: string | null; after: boolean };
type EdgeDrag = { groupId: string; edge: "start" | "end"; gap: number; pointerId: number };

const ROW_MARK = "inset 0 3px 0 hsl(var(--primary))";
const ROW_MARK_AFTER = "inset 0 -3px 0 hsl(var(--primary))";

export function QuoteReviewEditor({ priceListId }: { priceListId: PriceListId }) {
  const { quote } = useQuoteDraft();
  const region = PRICE_LIST_REGION[priceListId];
  const groups: Group[] = getReviewGroups(quote.items, quote.reviewLayout);
  const flat = groups.flatMap((g) => g.items);
  const flatIndex = new Map(flat.map((item, i) => [quoteItemKey(item), i]));
  const groupStart = new Map<string, number>();
  { let n = 0; for (const g of groups) { groupStart.set(g.id, n); n += g.items.length; } }
  const last = groups[groups.length - 1];
  const standaloneTargetId = last && last.systemNumber === null ? last.id : STANDALONE_DROP_GROUP_ID;

  const [dragKey, setDragKey] = useState<string | null>(null);
  const [rowDrop, setRowDrop] = useState<RowDrop | null>(null);
  const [edge, setEdge] = useState<EdgeDrag | null>(null);
  const [announce, setAnnounce] = useState("");
  const [previewImage, setPreviewImage] = useState<PartImageItem | null>(null);
  const primaryImages = usePrimaryPartImages(flat.map((item) => item.itemNumber));
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>());
  const pointerY = useRef(0);

  const dragItem = dragKey ? flat.find((i) => quoteItemKey(i) === dragKey) ?? null : null;
  const label = (g: Group) => g.systemNumber === null ? "Standalone" : `System ${g.systemNumber}`;

  const endRowDrag = () => { setDragKey(null); setRowDrop(null); };

  const commitRow = (item: QuoteItem, groupId: string, before: QuoteItem | null, msg: string) => {
    if (before && quoteItemKey(before) === quoteItemKey(item)) return;
    if (quote.reorderLine(item, groupId, before)) setAnnounce(msg);
  };

  const onRowDragOver = (e: DragEvent, group: Group, item: QuoteItem) => {
    if (!dragKey) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    const key = quoteItemKey(item);
    if (rowDrop?.groupId !== group.id || rowDrop.key !== key || rowDrop.after !== after) setRowDrop({ groupId: group.id, key, after });
  };
  const onBoxDragOver = (e: DragEvent, groupId: string) => {
    if (!dragKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (rowDrop?.groupId !== groupId || rowDrop.key !== null) setRowDrop({ groupId, key: null, after: true });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const drop = rowDrop; const item = dragItem;
    endRowDrag();
    if (!drop || !item) return;
    const group = groups.find((g) => g.id === drop.groupId);
    let before: QuoteItem | null = null;
    if (group && drop.key !== null) {
      const i = group.items.findIndex((x) => quoteItemKey(x) === drop.key);
      before = drop.after ? group.items[i + 1] ?? null : group.items[i] ?? null;
    }
    if (before && quoteItemKey(before) === quoteItemKey(item)) return;
    commitRow(item, drop.groupId, before, `${item.itemNumber} moved to ${group ? label(group) : "Standalone"}`);
  };

  const moveByKey = (group: Group, item: QuoteItem, dir: -1 | 1) => {
    const gi = groups.indexOf(group);
    const i = group.items.indexOf(item);
    if (dir === -1) {
      if (i > 0) return commitRow(item, group.id, group.items[i - 1]!, `${item.itemNumber} moved up`);
      const prev = groups[gi - 1];
      if (prev) commitRow(item, prev.id, null, `${item.itemNumber} moved to ${label(prev)}`);
    } else {
      if (i < group.items.length - 1) return commitRow(item, group.id, group.items[i + 2] ?? null, `${item.itemNumber} moved down`);
      const next = groups[gi + 1];
      if (next) commitRow(item, next.id, next.items[0] ?? null, `${item.itemNumber} moved to ${label(next)}`);
      else if (group.systemNumber !== null) commitRow(item, STANDALONE_DROP_GROUP_ID, null, `${item.itemNumber} moved to Standalone`);
    }
  };

  // ---- System edge resizing ----
  const boundaryOf = (g: Group, e: "start" | "end") => (groupStart.get(g.id) ?? 0) + (e === "end" ? g.items.length : 0);
  const gapAt = (y: number) => {
    let gap = 0;
    for (let i = 0; i < flat.length; i++) {
      const el = rowRefs.current.get(i);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (y > r.top + r.height / 2) gap = i + 1;
    }
    return gap;
  };
  const resize = (g: Group, e: "start" | "end", boundary: number) => {
    const clamped = Math.max(0, Math.min(flat.length, boundary));
    if (clamped === boundaryOf(g, e)) return;
    if (quote.resizeSystem(g.id, e, clamped)) setAnnounce(`${label(g)} ${e === "start" ? "top" : "bottom"} edge moved`);
  };
  const onEdgeDown = (ev: PointerEvent<HTMLElement>, g: Group, e: "start" | "end") => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    pointerY.current = ev.clientY;
    setEdge({ groupId: g.id, edge: e, gap: boundaryOf(g, e), pointerId: ev.pointerId });
  };
  const onEdgeMove = (ev: PointerEvent<HTMLElement>) => {
    if (!edge || ev.pointerId !== edge.pointerId) return;
    pointerY.current = ev.clientY;
    const gap = gapAt(ev.clientY);
    if (gap !== edge.gap) setEdge({ ...edge, gap });
  };
  const onEdgeUp = (ev: PointerEvent<HTMLElement>, g: Group) => {
    if (!edge || ev.pointerId !== edge.pointerId) return;
    const { edge: e } = edge;
    const gap = gapAt(ev.clientY);
    setEdge(null);
    resize(g, e, gap);
  };
  const onEdgeKey = (ev: KeyboardEvent, g: Group, e: "start" | "end") => {
    if (ev.key === "Escape" && edge) { ev.preventDefault(); setEdge(null); return; }
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    resize(g, e, boundaryOf(g, e) + (ev.key === "ArrowUp" ? -1 : 1));
  };
  useEffect(() => {
    if (!edge) return;
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setEdge(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [edge]);
  const edgeGroup = edge?.groupId;
  const edgeSide = edge?.edge;
  useEffect(() => {
    if (!edgeGroup) return;
    let frame: number;
    const scroll = () => {
      const y = pointerY.current;
      const speed = y < 64 ? -Math.min(20, (64 - y) / 3) : y > window.innerHeight - 64 ? Math.min(20, (y - window.innerHeight + 64) / 3) : 0;
      if (speed) {
        window.scrollBy(0, speed);
        const gap = gapAt(y);
        setEdge((current) => current && current.gap !== gap ? { ...current, gap } : current);
      }
      frame = window.requestAnimationFrame(scroll);
    };
    frame = window.requestAnimationFrame(scroll);
    return () => window.cancelAnimationFrame(frame);
  }, [edgeGroup, edgeSide, flat.length]);

  const edgeMarkShadow = (index: number): string | undefined => {
    if (!edge) return undefined;
    if (edge.gap === index) return ROW_MARK;
    if (edge.gap === flat.length && index === flat.length - 1) return ROW_MARK_AFTER;
    return undefined;
  };

  const renderHandle = (g: Group, e: "start" | "end", color: string) => {
    const active = edge?.groupId === g.id && edge.edge === e;
    const name = `${label(g)} ${e === "start" ? "top" : "bottom"} edge`;
    return <tr aria-hidden={false}><td colSpan={8} className="p-0">
      <div role="slider" tabIndex={0} aria-label={name} aria-valuemin={0} aria-valuemax={flat.length} aria-valuenow={active ? edge.gap : boundaryOf(g, e)}
        aria-valuetext={`Gap ${active ? edge.gap : boundaryOf(g, e)} of ${flat.length}`}
        data-testid={`review-system-edge-${e === "start" ? "top" : "bottom"}-${g.id}`}
        onPointerDown={(ev) => onEdgeDown(ev, g, e)} onPointerMove={onEdgeMove} onPointerUp={(ev) => onEdgeUp(ev, g)}
        onPointerCancel={() => setEdge(null)} onLostPointerCapture={() => setEdge(null)} onKeyDown={(ev) => onEdgeKey(ev, g, e)}
        className="group flex h-2.5 cursor-row-resize touch-none select-none items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ backgroundColor: active ? color : undefined }}>
        <span className="h-1 w-10 rounded-full opacity-60 group-hover:opacity-100" style={{ backgroundColor: active ? "#fff" : color }} />
      </div>
    </td></tr>;
  };

  const renderRow = (group: Group, item: QuoteItem, color: string | null) => {
    const key = quoteItemKey(item);
    const index = flatIndex.get(key) ?? 0;
    const pricing = quoteLinePricing(item, region);
    const marked = rowDrop?.groupId === group.id && rowDrop.key === key ? (rowDrop.after ? ROW_MARK_AFTER : ROW_MARK) : edgeMarkShadow(index);
    const pos = group.items.indexOf(item);
    const atTop = index === 0; const atBottom = index === flat.length - 1 && group.systemNumber === null;
    return <tr key={key} ref={(el) => { if (el) rowRefs.current.set(index, el); else rowRefs.current.delete(index); }}
      data-testid="quote-item" data-line-key={key} data-group-id={group.id}
      onDragOver={(e) => onRowDragOver(e, group, item)} onDrop={onDrop}
      className={`border-t border-border ${dragKey === key ? "opacity-40" : ""}`} style={marked ? { boxShadow: marked } : undefined}>
      <td className="w-8 py-3 pl-2 pr-0 align-top" style={color ? { boxShadow: `inset 4px 0 0 ${color}` } : undefined}>
        <div className="flex flex-col items-center gap-0.5">
          <span data-testid="quote-line-number" className="text-xs font-semibold text-muted-foreground">{index + 1}</span>
          <span draggable role="button" tabIndex={-1} aria-hidden="true" data-testid={`drag-line-${key}`}
            onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", key); const row = (e.currentTarget as HTMLElement).closest("tr"); if (row) e.dataTransfer.setDragImage(row, 16, 16); setDragKey(key); }}
            onDragEnd={endRowDrag} className="cursor-grab rounded p-0.5 text-muted-foreground hover:bg-muted active:cursor-grabbing">
            <GripVertical className="h-4 w-4" />
          </span>
          <button type="button" disabled={atTop && pos === 0} aria-label={`Move ${item.itemNumber} up`} data-testid={`button-line-up-${key}`}
            onClick={() => moveByKey(group, item, -1)} className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
          <button type="button" disabled={atBottom} aria-label={`Move ${item.itemNumber} down`} data-testid={`button-line-down-${key}`}
            onClick={() => moveByKey(group, item, 1)} className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowDown className="h-3 w-3" /></button>
        </div>
      </td>
      <td className="px-4 py-3.5">
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(9rem,1fr)] items-center gap-4">
          <div className="min-w-0">
            <b className="text-base">{item.itemNumber}</b>{item.optional && <span data-testid="review-line-optional" className="ml-2 inline-block rounded-sm border border-border bg-muted px-1.5 py-px align-middle text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Optional</span>}<p className="text-sm text-muted-foreground mt-1">{item.description}</p>
            {item.displayItemNumber && item.displayItemNumber !== item.etoRequestNumber && (
              <p className="mt-1 text-xs text-muted-foreground" data-testid="review-line-display-item-number">
                Document Item #: <span className="font-mono font-medium text-foreground">{item.displayItemNumber}</span>
              </p>
            )}
            {item.etoRequestNumber && (
              <p className="mt-0.5 text-xs text-muted-foreground" data-testid="review-line-eto-request-number">
                ETO Request #: <span className="font-mono font-medium text-foreground">{item.etoRequestNumber}</span>
              </p>
            )}
            {item.leadTime?.trim() && (
              <p className="mt-0.5 text-xs text-muted-foreground" data-testid="review-line-lead-time">
                Lead time: <span className="font-medium text-foreground">{item.leadTime}</span>
              </p>
            )}
            <QuoteConfigurationEditor item={item} priceListId={priceListId} onSave={quote.setConfiguration} prefix="Configuration:" size="md" />
          </div>
          <div className="flex items-center justify-center">
            {primaryImages[item.itemNumber] && (
              <button
                type="button"
                data-testid={`review-item-image-${item.itemNumber}`}
                onClick={() => setPreviewImage(primaryImages[item.itemNumber]!)}
                title={`View ${primaryImages[item.itemNumber]!.fileName}`}
                className="h-24 w-32 shrink-0 cursor-pointer overflow-hidden rounded-sm border border-border bg-muted/20 p-1 flex items-center justify-center hover:border-primary/60"
              >
                <img
                  src={resolvePartImageUrl(primaryImages[item.itemNumber]!.url, "thumb")}
                  alt={item.description}
                  loading="lazy"
                  decoding="async"
                  className="max-h-full max-w-full object-contain"
                />
              </button>
            )}
          </div>
        </div>
      </td>
      <td className="w-px whitespace-nowrap px-2.5 py-3" data-testid="review-line-optional-field"><QuoteOptionalField item={item} onSave={quote.setOptional} /></td>
      <td className="w-px whitespace-nowrap px-2.5 py-3" data-testid="quote-item-quantity"><ReviewQuantityField item={item} onSave={quote.setQuantity} /></td>
      <td className="w-px whitespace-nowrap px-2.5 py-3">{(isServiceItemNumber(item.itemNumber) && item.source?.kind === "service") || isCustomItem(item) ? (
        <QuoteServicePriceEditor key={`${key}:${region}`} item={item} region={region} disabled={false} onSave={quote.setPrice}>
          <PriceCell prices={item.prices} region={region} showCurrencyCode={false} />
        </QuoteServicePriceEditor>
      ) : (
        <div>
          <PriceCell prices={{ ...item.prices, [region]: effectiveUnitPrice(item, region) }} region={region} showCurrencyCode={false} />
          {typeof item.agencySalesPrice === "number" && item.agencySalesPrice > 0 && (
            <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="review-line-agency-fee">
              Agency Fee: <span className="font-mono font-medium text-foreground">{money(item.agencyFee ?? 0, pricing.currency)}</span>
            </p>
          )}
        </div>
      )}</td>
      <td className="w-px whitespace-nowrap px-2.5 py-3"><ReviewDiscountField key={`${key}:${region}`} item={item} region={region}
        onSave={quote.setReviewDiscount} />
        {pricing.problem && <p className="mt-1 text-xs text-destructive whitespace-normal">{pricing.problem}</p>}</td>
      <td className="w-px whitespace-nowrap px-2.5 py-3">{pricing.problem ? <span className="text-destructive">Review discount</span> : <PriceCell prices={{ ...item.prices, [region]: pricing.lineTotal }} region={region} showCurrencyCode={false} />}</td>
      <td className="w-px whitespace-nowrap pl-1.5 pr-3 py-3 text-right">
        <QuoteRemoveButton
          item={item}
          onRemove={quote.remove}
          className="inline-flex cursor-pointer items-center justify-center rounded-sm p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        </QuoteRemoveButton>
      </td>
    </tr>;
  };

  const boxActive = (id: string) => rowDrop?.groupId === id && rowDrop.key === null;

  return (
    <section aria-label="Quote items" className="mt-5">
      {quote.error && <p role="alert" className="mb-3 text-sm text-destructive">{quote.error}</p>}
      <p className="sr-only" aria-live="polite" data-testid="status-review-reorder">{announce}</p>
      {quote.items.length === 0 && groups.length === 0 ? <p className="text-sm text-muted-foreground">No items added yet.</p> : (
        <div className={`overflow-x-auto border border-border rounded-md bg-card ${edge ? "cursor-row-resize select-none" : ""}`}>
          <table className="w-full text-[15px] text-left">
            <thead className="bg-muted/50 text-[13px] text-muted-foreground"><tr>
              <th className="w-8 py-3 pl-2" scope="col">Line<span className="sr-only"> and arrange controls</span></th>
              <th className="px-4 py-3" scope="col">Item Number / Configuration</th>
              <th className="w-px whitespace-nowrap px-2.5 py-3" scope="col">Optional</th>
              <th className="w-px whitespace-nowrap px-2.5 py-3" scope="col">Quantity</th>
              <th className="w-px whitespace-nowrap px-2.5 py-3" scope="col">Unit Price</th>
              <th className="w-px whitespace-nowrap px-2.5 py-3" scope="col">Discount</th>
              <th className="w-px whitespace-nowrap px-2.5 py-3" scope="col">Line Total</th>
              <th className="w-px whitespace-nowrap pl-1.5 pr-3 py-3" scope="col"><span className="sr-only">Actions</span></th>
            </tr></thead>
            {groups.map((group) => {
              const n = group.systemNumber;
              if (n === null) {
                return <tbody key={group.id} data-testid="review-system-other" data-group-id={group.id}
                  onDragOver={(e) => onBoxDragOver(e, group.id)} onDrop={onDrop}
                  style={boxActive(group.id) ? { outline: "2px dashed hsl(var(--primary))", outlineOffset: "-2px" } : undefined}>
                  {group.items.map((item) => renderRow(group, item, null))}
                </tbody>;
              }
              const color = quoteSystemColor(n);
              const empty = group.items.length === 0;
              return <tbody key={group.id} data-testid={`review-system-${n}`} data-group-id={group.id}
                onDragOver={(e) => onBoxDragOver(e, group.id)} onDrop={onDrop}
                style={{ outline: `2px ${boxActive(group.id) ? "dashed" : "solid"} ${color}`, outlineOffset: "-2px" }}>
                {renderHandle(group, "start", color)}
                <tr><th colSpan={8} scope="rowgroup" className="px-4 py-2 text-sm font-semibold text-left" style={{ backgroundColor: color, color: "#fff" }}>
                  {`System ${n}`}
                  <span className="ml-2 font-normal">{group.items.length} {group.items.length === 1 ? "line" : "lines"}</span>
                </th></tr>
                {group.items.map((item) => renderRow(group, item, color))}
                {empty && <tr data-testid={`review-system-empty-${n}`}><td colSpan={8} className="px-4 py-4 text-center text-xs text-muted-foreground"
                  style={{ backgroundColor: boxActive(group.id) ? `${color}14` : undefined }}>No lines in System {n}</td></tr>}
                {renderHandle(group, "end", color)}
              </tbody>;
            })}
            {groups.some((group) => group.systemNumber !== null) && (
              <tbody data-testid="review-standalone-drop" data-group-id={standaloneTargetId}
                onDragOver={(e) => onBoxDragOver(e, standaloneTargetId)} onDrop={onDrop}>
                <tr><td colSpan={8} className={`px-4 py-2 text-center text-[11px] uppercase tracking-wide transition-opacity ${dragKey ? "opacity-100" : "opacity-60"}`}
                  style={{ outline: boxActive(standaloneTargetId) ? "2px dashed hsl(var(--primary))" : "1px dashed hsl(var(--border))", outlineOffset: "-4px" }}>
                  <span className="text-muted-foreground">Standalone lines</span>
                </td></tr>
              </tbody>
            )}
          </table>
        </div>
      )}
      {previewImage && (
        <Dialog open onOpenChange={(open) => { if (!open) setPreviewImage(null); }}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="truncate pr-6 text-sm">{previewImage.fileName}</DialogTitle>
            </DialogHeader>
            <div className="flex max-h-[70vh] items-center justify-center rounded-sm border border-border bg-muted/20 p-2">
              <img
                src={resolvePartImageUrl(previewImage.url, "view")}
                alt={previewImage.fileName}
                className="max-h-[65vh] max-w-full object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
