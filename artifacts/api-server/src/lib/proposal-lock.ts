/**
 * Permanently locks a proposal once its status is "ordered" or it is linked to
 * an F&O Sales Order (details.foSalesOrder.salesOrderNumber).
 *
 * When locked, the proposal, its related records (notes, revisions, ETO requests),
 * and its attachments cannot be edited, added, or deleted, and a new F&O sales
 * order cannot be created from it.
 */

export type FoSalesOrderInfo = {
  salesOrderNumber: string;
  environment: string | null;
  dataAreaId: string | null;
};

export function extractFoSalesOrder(details: Record<string, unknown> | null | undefined): FoSalesOrderInfo | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const raw = details.foSalesOrder;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const salesOrderNumber = typeof obj.salesOrderNumber === "string" ? obj.salesOrderNumber.trim() : "";
  if (!salesOrderNumber) return null;
  return {
    salesOrderNumber,
    environment: typeof obj.environment === "string" && obj.environment.trim() ? obj.environment.trim() : null,
    dataAreaId: typeof obj.dataAreaId === "string" && obj.dataAreaId.trim() ? obj.dataAreaId.trim() : null,
  };
}

function parseDetailsJson(detailsJson: string | null | undefined): Record<string, unknown> | null {
  if (!detailsJson) return null;
  try {
    const parsed = JSON.parse(detailsJson);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function isProposalOrderedOrLinkedToFo(input: {
  status?: string | null;
  details?: Record<string, unknown> | null;
  detailsJson?: string | null;
}): boolean {
  const status = typeof input.status === "string" ? input.status.trim().toLowerCase() : "";
  if (status === "ordered") return true;
  if (input.details && extractFoSalesOrder(input.details)) return true;
  if (input.detailsJson && extractFoSalesOrder(parseDetailsJson(input.detailsJson))) return true;
  return false;
}

export function proposalLockedErrorMessage(input: {
  status?: string | null;
  details?: Record<string, unknown> | null;
  detailsJson?: string | null;
}): string {
  const fo = extractFoSalesOrder(input.details) ?? extractFoSalesOrder(parseDetailsJson(input.detailsJson));
  if (fo) {
    const label = [fo.environment, fo.salesOrderNumber, fo.dataAreaId ? `· ${fo.dataAreaId}` : null]
      .filter(Boolean)
      .join(" ");
    return `This proposal is Ordered and linked to F&O Sales Order ${label}. Ordered proposals, related records, and files are read-only, and a new order cannot be created.`;
  }
  return "This proposal has status Ordered and is locked. Ordered proposals, related records, and files are read-only, and a new order cannot be created.";
}
