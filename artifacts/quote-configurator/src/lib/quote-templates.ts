import type { PartDetail, TemplateLineInput } from "@workspace/api-client-react";
import { addQuoteItem, isQuoteItemSource, type QuoteItem } from "./quote-items";
import { quoteItemSystemNumber, type QuoteSystemState } from "./quote-systems";
import { createServiceQuoteItem, SERVICE_OPTIONS } from "./quote-services";

/**
 * Templates keep only part numbers, configurations, quantities, System
 * grouping and navigation context. Currency, prices, discounts and Optional
 * flags are intentionally dropped.
 */
export function templateLinesFromQuote(items: QuoteItem[]): TemplateLineInput[] {
  const systemMap = new Map<number, number>();
  const lines: TemplateLineInput[] = [];
  for (const item of items) {
    const original = quoteItemSystemNumber(item);
    let systemNumber: number | null = null;
    if (original !== null) {
      if (!systemMap.has(original)) systemMap.set(original, systemMap.size + 1);
      systemNumber = systemMap.get(original)!;
    }
    const existing = lines.find((line) => line.itemNumber === item.itemNumber &&
      line.configurationCode === item.configurationCode && line.systemNumber === systemNumber);
    if (existing) { existing.quantity += item.quantity; continue; }
    lines.push({
      itemNumber: item.itemNumber,
      configurationCode: item.configurationCode,
      quantity: item.quantity,
      systemNumber,
      source: item.source ? { ...item.source } as Record<string, unknown> : null,
    });
  }
  return lines;
}

export const templateLineLabel = (line: Pick<TemplateLineInput, "itemNumber" | "configurationCode">) =>
  line.configurationCode ? `${line.itemNumber} / ${line.configurationCode}` : line.itemNumber;

export const serviceTitle = (itemNumber: string) =>
  SERVICE_OPTIONS.find((option) => option.itemNumber === itemNumber)?.title ?? null;

export const isTemplateService = (itemNumber: string) => serviceTitle(itemNumber) !== null;

/** Builds draft lines priced from the current catalog, with no discounts and Optional = No. */
export function quoteItemsFromTemplate(lines: TemplateLineInput[], parts: Record<string, PartDetail | null>): QuoteItem[] {
  const missing: string[] = [];
  const items: QuoteItem[] = [];
  for (const line of lines) {
    const source = isQuoteItemSource(line.source) ? line.source : undefined;
    const systemNumber = line.systemNumber ?? null;
    const service = SERVICE_OPTIONS.find((option) => option.itemNumber === line.itemNumber);
    if (service) {
      const item = createServiceQuoteItem(service);
      items.push({ ...item, quantity: line.quantity, ...(source?.kind === "service" ? { source } : {}), systemNumber });
      continue;
    }
    const part = parts[line.itemNumber];
    const configuration = line.configurationCode === null ? null : part?.configurations.find((entry) => entry.code === line.configurationCode);
    const prices = line.configurationCode === null ? (part && part.configurationCount === 0 ? part.basePrices : null) : configuration?.prices;
    if (!part || !prices) { missing.push(templateLineLabel(line)); continue; }
    items.push({
      itemNumber: part.itemNumber,
      description: part.description,
      configurationCode: configuration?.code ?? null,
      configurationName: configuration?.name ?? null,
      quantity: line.quantity,
      prices,
      horizonLibrary: part.salesClassification3 === "Horiz-LIB",
      ...(source ? { source } : {}),
      systemNumber,
    });
  }
  if (missing.length) {
    throw new Error(`This template could not be loaded because these items are no longer in the catalog: ${missing.join(", ")}. Your quote has not changed.`);
  }
  return items;
}

/** Start an empty quote at System 1; otherwise append template Systems after existing ones. */
export function mergeTemplateIntoQuote(items: QuoteItem[], systems: QuoteSystemState, templateItems: QuoteItem[]) {
  const numbers = new Map<number, number>();
  // Entering New System can reserve System 1 before any lines are added.
  // That unused reservation must not make the first template start at System 2.
  const firstSystems = items.length === 0 && templateItems.some((item) => item.systemNumber != null);
  let next = firstSystems ? 1 : systems.next;
  let active = systems.active;
  let merged = items;
  for (const item of templateItems) {
    let line = item;
    if (item.systemNumber !== undefined && item.systemNumber !== null) {
      if (!numbers.has(item.systemNumber)) { numbers.set(item.systemNumber, next); active = next; next += 1; }
      line = { ...item, systemNumber: numbers.get(item.systemNumber)! };
    }
    merged = addQuoteItem(merged, line);
  }
  if (!Number.isSafeInteger(next)) throw new Error("System numbering limit reached.");
  return { items: merged, systems: { active, next } };
}
