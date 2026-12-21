import type { TemplateLine, TemplateLineInput } from "@workspace/api-client-react";

export type TemplateLineDraft = TemplateLine & { text: string };
export type TemplateCatalogPart = Pick<TemplateLine, "itemNumber" | "description" | "configurationCode" | "configurationName">;

const validQuantity = (quantity: number) => Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1000000;

/** Move the whole draft row, including unsaved quantity edits, without changing System membership. */
export function moveTemplateLine(lines: TemplateLineDraft[], index: number, direction: -1 | 1): TemplateLineDraft[] {
  const target = index + direction;
  if (!Number.isInteger(index) || index < 0 || index >= lines.length || target < 0 || target >= lines.length) return lines;
  const moved = [...lines];
  [moved[index], moved[target]] = [moved[target], moved[index]];
  return moved;
}

export function templateDraftChanged(draft: TemplateLineDraft[], saved: TemplateLine[]): boolean {
  return draft.length !== saved.length || draft.some((line, index) => {
    const original = saved[index];
    return line.text !== String(original?.quantity) || line.itemNumber !== original?.itemNumber ||
      line.configurationCode !== original?.configurationCode || line.systemNumber !== original?.systemNumber ||
      JSON.stringify(line.source ?? null) !== JSON.stringify(original?.source ?? null);
  });
}

/** Append rather than merge: existing quantities, line order and source contexts stay untouched. */
export function appendTemplatePart(lines: TemplateLineDraft[], part: TemplateCatalogPart, quantity: number, systemNumber: number | null): TemplateLineDraft[] {
  if (!validQuantity(quantity)) throw new Error("Enter a whole-number quantity between 1 and 1,000,000.");
  if (systemNumber !== null && (!Number.isSafeInteger(systemNumber) || systemNumber < 1 || systemNumber > 100000)) {
    throw new Error("Choose a valid destination System.");
  }
  if (!part.itemNumber.trim()) throw new Error("Choose a catalog part.");
  return [...lines, {
    itemNumber: part.itemNumber, description: part.description,
    configurationCode: part.configurationCode, configurationName: part.configurationName,
    quantity, text: String(quantity), systemNumber, source: null,
  }];
}

/** Persist only template fields, never quote prices, discounts or Optional flags. */
export function templateDraftInputs(lines: TemplateLineDraft[]): TemplateLineInput[] {
  if (!lines.length) throw new Error("A template needs at least one line.");
  return lines.map((line) => {
    if (!/^\d+$/.test(line.text.trim()) || !validQuantity(Number(line.text))) {
      throw new Error(`Enter a whole-number quantity between 1 and 1,000,000 for ${line.itemNumber}.`);
    }
    return {
      itemNumber: line.itemNumber, configurationCode: line.configurationCode,
      quantity: Number(line.text), systemNumber: line.systemNumber, source: line.source ?? null,
    };
  });
}
