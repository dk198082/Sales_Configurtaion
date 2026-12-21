import { parseQuoteItems, quoteItemKey, type QuoteItem } from "./quote-items";
import { groupQuoteItems, isSystemNumber, quoteItemSystemNumber } from "./quote-systems";

export type QuoteReviewLayout = { id: string; systemNumber: number | null; lineIds: string[] }[];

export function getReviewGroups(items: QuoteItem[], layout?: QuoteReviewLayout | null) {
  if (!layout) return groupQuoteItems(items).map((group) => ({ ...group, id: `system-${group.systemNumber ?? "other"}` }));
  const byId = new Map(items.map((item) => [quoteItemKey(item), item]));
  return layout.map((group) => ({ id: group.id, systemNumber: group.systemNumber,
    items: group.lineIds.map((id) => byId.get(id)!).filter(Boolean) }));
}

/** Reject malformed layouts instead of silently dropping saved quote lines. */
export function readReviewLayout(raw: string | null, items: QuoteItem[]): QuoteReviewLayout | null {
  if (raw === null) return null;
  const value = JSON.parse(raw);
  const layout: unknown = value?.reviewLayout;
  if (layout === undefined || layout === null) return null;
  if (!Array.isArray(layout)) throw new Error("Invalid saved quote layout.");
  const keys = new Map(items.map((item) => [quoteItemKey(item), quoteItemSystemNumber(item)]));
  const seen = new Set<string>(), groups = new Set<string>(), numbers = new Set<number>();
  for (const group of layout) {
    if (!group || typeof group.id !== "string" || !group.id || groups.has(group.id) ||
        (group.systemNumber !== null && (!isSystemNumber(group.systemNumber) || numbers.has(group.systemNumber))) ||
        !Array.isArray(group.lineIds)) throw new Error("Invalid saved System layout.");
    groups.add(group.id);
    if (group.systemNumber !== null) numbers.add(group.systemNumber);
    for (const id of group.lineIds) {
      if (typeof id !== "string" || !keys.has(id) || seen.has(id) || keys.get(id) !== group.systemNumber) {
        throw new Error("Saved quote layout does not match its lines.");
      }
      seen.add(id);
    }
  }
  if (seen.size !== items.length) throw new Error("Saved quote layout is missing lines.");
  return layout as QuoteReviewLayout;
}

/** Preserve all IDs, empty Systems and edited order during subsequent quote edits. */
export function syncReviewLayout(items: QuoteItem[], layout: QuoteReviewLayout) {
  const identified = items.map((item) => item.lineId ? item : { ...item, lineId: crypto.randomUUID() });
  const byId = new Map(identified.map((item) => [quoteItemKey(item), item]));
  const placed = new Set<string>();
  const next = layout.map((group) => ({ ...group, lineIds: group.lineIds.filter((id) => {
    const item = byId.get(id);
    if (!item || placed.has(id) || quoteItemSystemNumber(item) !== group.systemNumber) return false;
    placed.add(id); return true;
  }) }));
  for (const item of identified) {
    const id = quoteItemKey(item);
    if (placed.has(id)) continue;
    const number = quoteItemSystemNumber(item);
    let group = number === null ? (next.at(-1)?.systemNumber === null ? next.at(-1) : undefined)
      : next.find((group) => group.systemNumber === number);
    if (!group) {
      group = { id: crypto.randomUUID(), systemNumber: number, lineIds: [] };
      next.push(group);
    }
    group.lineIds.push(id); placed.add(id);
  }
  const cleaned: QuoteReviewLayout = [];
  for (const group of next) {
    if (group.systemNumber === null && !group.lineIds.length) continue;
    if (group.systemNumber === null && cleaned.at(-1)?.systemNumber === null) cleaned.at(-1)!.lineIds.push(...group.lineIds);
    else cleaned.push(group);
  }
  return { items: cleaned.flatMap((group) => group.lineIds.map((id) => byId.get(id)!)), layout: cleaned };
}

function prepare(items: QuoteItem[], layout: QuoteReviewLayout | null) {
  if (layout) return { items: getReviewGroups(items, layout).flatMap((group) => group.items.map((item) => ({ ...item }))),
    layout: layout.map((group) => ({ ...group, lineIds: [...group.lineIds] })) };
  const groups = getReviewGroups(items);
  const identified = items.map((item) => item.lineId ? { ...item } : { ...item, lineId: crypto.randomUUID() });
  const mapped = new Map(items.map((item, index) => [quoteItemKey(item), identified[index]!]));
  const next = groups.map((group) => ({ id: group.id, systemNumber: group.systemNumber,
    lineIds: group.items.map((item) => quoteItemKey(mapped.get(quoteItemKey(item))!)) }));
  return { items: next.flatMap((group) => group.lineIds.map((id) => identified.find((item) => quoteItemKey(item) === id)!)), layout: next };
}

/** Insert a distinct line at a display position, inheriting the destination's membership. */
export function insertReviewLine(items: QuoteItem[], layout: QuoteReviewLayout | null, item: QuoteItem, beforeLineKey: string | null) {
  const originalGroups = getReviewGroups(items, layout);
  const originalDisplay = originalGroups.flatMap((group) => group.items);
  const targetIndex = beforeLineKey === null ? -1 : originalDisplay.findIndex((entry) => quoteItemKey(entry) === beforeLineKey);
  if (beforeLineKey !== null && targetIndex < 0) throw new Error("The destination line is no longer available. Choose another line number.");
  const prepared = prepare(items, layout);
  const targetGroupId = beforeLineKey === null ? null : originalGroups.find((group) =>
    group.items.some((entry) => quoteItemKey(entry) === beforeLineKey))!.id;
  let destination = targetGroupId === null
    ? (prepared.layout.at(-1)?.systemNumber === null ? prepared.layout.at(-1) : undefined)
    : prepared.layout.find((group) => group.id === targetGroupId);
  if (!destination) {
    destination = { id: crypto.randomUUID(), systemNumber: null, lineIds: [] };
    prepared.layout.push(destination);
  }
  const line: QuoteItem = { ...item, lineId: crypto.randomUUID(), systemNumber: destination.systemNumber };
  const targetId = targetIndex < 0 ? null : quoteItemKey(prepared.items[targetIndex]!);
  const index = targetId === null ? destination.lineIds.length : destination.lineIds.indexOf(targetId);
  destination.lineIds.splice(index, 0, quoteItemKey(line));
  const result = syncReviewLayout([...prepared.items, line], prepared.layout);
  parseQuoteItems(JSON.stringify(result.items));
  return result;
}

export function reorderReviewLine(items: QuoteItem[], layout: QuoteReviewLayout | null, item: QuoteItem, targetGroupId: string, beforeItem: QuoteItem | null) {
  const sourceIndex = items.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(item));
  const beforeIndex = beforeItem ? items.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(beforeItem)) : -1;
  if (sourceIndex < 0 || (beforeItem && beforeIndex < 0)) throw new Error("This quote line is no longer available.");
  const prepared = prepare(items, layout);
  // Compare through the legacy display positions, not part numbers (variants may repeat).
  const originalDisplay = getReviewGroups(items, layout).flatMap((group) => group.items);
  const sourcePosition = originalDisplay.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(item));
  const moving = prepared.items[sourcePosition]!;
  const target = prepared.layout.find((group) => group.id === targetGroupId);
  if (!target && targetGroupId !== "standalone") throw new Error("This System is no longer available.");
  const destination = target ?? { id: crypto.randomUUID(), systemNumber: null, lineIds: [] };
  if (!target) prepared.layout.push(destination);
  const beforePosition = beforeItem ? originalDisplay.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(beforeItem)) : -1;
  const beforeId = beforePosition < 0 ? null : quoteItemKey(prepared.items[beforePosition]!);
  const id = quoteItemKey(moving);
  if (beforeId === id) return prepared;
  if (beforeId !== null && !destination.lineIds.includes(beforeId)) throw new Error("Choose a line within the destination System.");
  for (const group of prepared.layout) group.lineIds = group.lineIds.filter((key) => key !== id);
  const index = beforeId === null ? destination.lineIds.length : destination.lineIds.indexOf(beforeId);
  destination.lineIds.splice(index, 0, id);
  moving.systemNumber = destination.systemNumber;
  return syncReviewLayout(prepared.items, prepared.layout);
}

export function resizeReviewSystem(items: QuoteItem[], layout: QuoteReviewLayout | null, groupId: string, edge: "start" | "end", boundary: number) {
  const prepared = prepare(items, layout);
  const groupIndex = prepared.layout.findIndex((group) => group.id === groupId);
  const group = prepared.layout[groupIndex];
  if (!group || group.systemNumber === null) throw new Error("Choose a valid System boundary.");
  if (!Number.isSafeInteger(boundary) || boundary < 0 || boundary > items.length) throw new Error("Choose a valid quote line boundary.");
  const ordered = prepared.layout.flatMap((entry) => entry.lineIds);
  const start = prepared.layout.slice(0, groupIndex).reduce((sum, entry) => sum + entry.lineIds.length, 0);
  const end = start + group.lineIds.length;
  const nextStart = edge === "start" ? Math.min(boundary, end) : start;
  const nextEnd = edge === "end" ? Math.max(boundary, start) : end;
  const capturing = new Set(ordered.slice(nextStart, nextEnd));
  const releasing = new Set(group.lineIds.filter((id) => !capturing.has(id)));
  const beforeRelease = ordered.slice(start, Math.min(nextStart, end)).filter((id) => releasing.has(id));
  const afterRelease = ordered.slice(Math.max(nextEnd, start), end).filter((id) => releasing.has(id));
  for (const entry of prepared.layout) entry.lineIds = entry.lineIds.filter((id) => !capturing.has(id) && !releasing.has(id));
  group.lineIds = ordered.slice(nextStart, nextEnd);
  if (beforeRelease.length) prepared.layout.splice(prepared.layout.indexOf(group), 0,
    { id: crypto.randomUUID(), systemNumber: null, lineIds: beforeRelease });
  if (afterRelease.length) prepared.layout.splice(prepared.layout.indexOf(group) + 1, 0,
    { id: crypto.randomUUID(), systemNumber: null, lineIds: afterRelease });
  for (const item of prepared.items) {
    const id = quoteItemKey(item);
    if (capturing.has(id)) item.systemNumber = group.systemNumber;
    else if (releasing.has(id)) item.systemNumber = null;
  }
  return syncReviewLayout(prepared.items, prepared.layout);
}
