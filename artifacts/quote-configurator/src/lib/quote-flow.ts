export type QuoteFlowState =
  | { kind: "new" }
  | { kind: "template-create" }
  | { kind: "template-load"; templateId: number; templateName: string; templateQuote?: boolean };

export const QUOTE_FLOW_KEY = "to-quote:flow:v1";

export function parseQuoteFlow(raw: string | null): QuoteFlowState {
  if (raw === null) return { kind: "new" };
  try {
    const value = JSON.parse(raw);
    if (value?.kind === "template-create") return { kind: "template-create" };
    if (value?.kind === "template-load" && Number.isSafeInteger(value.templateId) && typeof value.templateName === "string") {
      return { kind: "template-load", templateId: value.templateId, templateName: value.templateName, ...(value.templateQuote === true ? { templateQuote: true } : {}) };
    }
  } catch { /* Fall back to the normal quote flow. */ }
  return { kind: "new" };
}

export function isTemplateQuote(flow: QuoteFlowState): boolean {
  return flow.kind === "template-create" || (flow.kind === "template-load" && flow.templateQuote === true);
}

export function withTemplateQuote(flow: QuoteFlowState, checked: boolean): QuoteFlowState {
  if (flow.kind === "template-load") {
    const { templateQuote, ...loaded } = flow;
    return checked ? { ...loaded, templateQuote: true } : loaded;
  }
  return { kind: checked ? "template-create" : "new" };
}
