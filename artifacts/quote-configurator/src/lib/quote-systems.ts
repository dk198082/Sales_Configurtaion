import type { QuoteItem } from "./quote-items";
import type { QuoteReviewLayout } from "./quote-review-layout";

export type QuoteSystemState = { active: number | null; next: number; numbers?: number[] };
export const SYSTEM_STORAGE_KEY = "to-quote:systems:v1";
export const isSystemNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function quoteItemSystemNumber(item: QuoteItem): number | null {
  if (item.systemNumber !== undefined) return item.systemNumber;
  const context = item.source?.kind === "machine" ? item.source : item.source?.system;
  // Older drafts have no loop identifiers; keep known New System lines together.
  return context?.quoteType === "new-system" ? 1 : null;
}

export function formatQuoteSystemType(type: string): string {
  return type === "Plas-Impac" ? "Plas-Impact" : type;
}

export function quoteSystemType(items: QuoteItem[], systemNumber: number): string | null {
  for (const item of items) {
    if (quoteItemSystemNumber(item) !== systemNumber) continue;
    const source = item.source;
    const context = source?.kind === "machine" ? source : source && "system" in source ? source.system : undefined;
    if (context?.quoteType === "new-system" && context.classification1) {
      return formatQuoteSystemType(context.classification1);
    }
  }
  return null;
}

export function readQuoteSystemState(raw: string | null, items: QuoteItem[]): QuoteSystemState {
  const highest = items.reduce((max, item) => Math.max(max, quoteItemSystemNumber(item) ?? 0), 0);
  let state: QuoteSystemState = { active: highest || null, next: highest + 1 };
  if (raw !== null) {
    const value = JSON.parse(raw);
    if (!value || (value.active !== null && !isSystemNumber(value.active)) || !isSystemNumber(value.next)) {
      throw new Error("Invalid saved system information.");
    }
    if (value.numbers !== undefined && (!Array.isArray(value.numbers) || !value.numbers.every(isSystemNumber) ||
        new Set(value.numbers).size !== value.numbers.length)) throw new Error("Invalid saved System list.");
    const highestReserved = (value.numbers ?? []).reduce((max: number, number: number) => Math.max(max, number), 0);
    state = { active: value.active ?? (highest || null), next: Math.max(value.next, highest + 1, highestReserved + 1, (value.active ?? 0) + 1),
      ...(value.numbers ? { numbers: value.numbers } : {}) };
  }
  if (!isSystemNumber(state.next)) throw new Error("System numbering limit reached.");
  return state;
}

export function nextQuoteSystem(state: QuoteSystemState): QuoteSystemState {
  if (!isSystemNumber(state.next + 1)) throw new Error("System numbering limit reached.");
  return { active: state.next, next: state.next + 1, ...(state.numbers ? { numbers: [...state.numbers, state.next] } : {}) };
}

export function selectQuoteSystem(state: QuoteSystemState, number: number): QuoteSystemState {
  if (!isSystemNumber(number) || !isSystemNumber(number + 1)) throw new Error("Invalid system number.");
  return { active: number, next: Math.max(state.next, number + 1),
    ...(state.numbers ? { numbers: [...new Set([...state.numbers, number])].sort((a, b) => a - b) } : {}) };
}

export function quoteSystemNumbers(items: QuoteItem[], active: number | null, layout?: QuoteReviewLayout | null, reserved: number[] = []) {
  const numbers = new Set<number>(reserved);
  for (const item of items) {
    const number = quoteItemSystemNumber(item);
    if (number !== null) numbers.add(number);
  }
  for (const group of layout ?? []) if (group.systemNumber !== null) numbers.add(group.systemNumber);
  if (active !== null) numbers.add(active);
  return [...numbers].sort((a, b) => a - b);
}

/** A last-line deletion removes that System; retain other empty drag targets and the new active System. */
export function compactQuoteSystems(items: QuoteItem[], systems: QuoteSystemState, layout: QuoteReviewLayout | null, removedSystem?: number) {
  const retainedLayout = layout?.filter((group) => group.systemNumber !== removedSystem) ?? null;
  const retainedActive = systems.active === removedSystem ? null : systems.active;
  const numbers = quoteSystemNumbers(items, retainedActive, retainedLayout, systems.numbers?.filter((number) => number !== removedSystem));
  if (!numbers.length && systems.active !== null) numbers.push(1);
  const mapping = new Map(numbers.map((number, index) => [number, index + 1]));
  const active = retainedActive !== null ? mapping.get(retainedActive)! :
    systems.active !== null ? (numbers.length ? Math.min(systems.active, numbers.length) : 1) : null;
  return {
    items: items.map((item) => {
      const number = quoteItemSystemNumber(item);
      return number === null || mapping.get(number) === number ? item : { ...item, systemNumber: mapping.get(number)! };
    }),
    layout: retainedLayout?.map((group) => ({ ...group,
      systemNumber: group.systemNumber === null ? null : mapping.get(group.systemNumber)! })) ?? null,
    systems: { active, next: numbers.length + 1, numbers: numbers.map((_, index) => index + 1) },
  };
}

const SYSTEM_COLORS = ["#00543F", "#001980", "#00281D", "#C25400", "#CC2629", "#3B6E5C", "#33418F", "#6B3A5E"];
export const quoteSystemColor = (number: number) => SYSTEM_COLORS[(number - 1) % SYSTEM_COLORS.length]!;

export function groupQuoteItems(items: QuoteItem[], activeSystemNumber?: number | null) {
  const groups = new Map<number | null, QuoteItem[]>();
  for (const item of items) {
    const number = quoteItemSystemNumber(item);
    const group = groups.get(number) ?? [];
    group.push(item);
    groups.set(number, group);
  }
  if (activeSystemNumber && !groups.has(activeSystemNumber)) groups.set(activeSystemNumber, []);
  return [...groups].map(([systemNumber, group]) => ({ systemNumber, items: group }))
    .sort((a, b) => a.systemNumber === b.systemNumber ? 0 : a.systemNumber === null ? 1 : b.systemNumber === null ? -1 : a.systemNumber - b.systemNumber);
}
