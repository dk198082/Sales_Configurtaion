import {
  defaultQuoteDocumentDetails,
  QUOTE_DOCUMENT_STORAGE_KEY,
  readQuoteDocumentDetails,
} from "./quote-document";
import type { SalesGroupCommissionRow } from "./sales-groups-api";

export type ProposalSellingContext = {
  sellingEntity: string;
  salesGroup: string;
  isAgent: boolean;
  isDistributor: boolean;
};

/**
 * Read the active proposal's Opportunity selling entity (cf_sellingentity_name)
 * and Sales Group from localStorage quote document details.
 */
export function getActiveProposalSellingContext(): ProposalSellingContext {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY) : null;
    const details = readQuoteDocumentDetails(raw, defaultQuoteDocumentDetails());
    const sellingEntity = (details.sellingEntity ?? "").trim();
    const salesGroup = (details.salesGroup ?? "").trim();
    const normalized = sellingEntity.toLowerCase();
    return {
      sellingEntity,
      salesGroup,
      isAgent: normalized === "agent",
      isDistributor: normalized === "distributor",
    };
  } catch {
    return {
      sellingEntity: "",
      salesGroup: "",
      isAgent: false,
      isDistributor: false,
    };
  }
}

/**
 * Look up the commission discount % from d365fo.vw_quote_salesgroup_commission_details
 * rows for a given salesGroup, matching either commissiongroup (code) or commissiongroupname.
 */
export function findCommissionDiscount(
  rows: SalesGroupCommissionRow[] | undefined,
  itemCommGroup: string | null | undefined,
): { found: boolean; discount: number; matchedRow: SalesGroupCommissionRow | null } {
  const needle = (itemCommGroup ?? "").trim().toLowerCase();
  if (!needle || !rows || rows.length === 0) {
    return { found: false, discount: 0, matchedRow: null };
  }
  const match = rows.find(
    (r) =>
      r.commissiongroup.trim().toLowerCase() === needle ||
      r.commissiongroupname.trim().toLowerCase() === needle,
  );
  if (!match) {
    return { found: false, discount: 0, matchedRow: null };
  }
  const discount = typeof match.discount === "number" && Number.isFinite(match.discount) ? match.discount : 0;
  return { found: true, discount, matchedRow: match };
}

/**
 * Agency Fee formula (applies only when cf_sellingentity_name === "Agent"):
 *   ((actualSalesPrice * (discount / 100)) + (agencySalesPrice - actualSalesPrice)) * quantity
 */
export function calculateAgencyFee(params: {
  actualSalesPrice: number | null | undefined;
  agencySalesPrice: number;
  discountPercent: number;
  quantity: number;
}): number {
  const { actualSalesPrice, agencySalesPrice, discountPercent, quantity } = params;
  if (
    actualSalesPrice === null ||
    actualSalesPrice === undefined ||
    !Number.isFinite(actualSalesPrice) ||
    !Number.isFinite(agencySalesPrice) ||
    agencySalesPrice <= 0 ||
    !Number.isFinite(discountPercent) ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  ) {
    return 0;
  }
  const raw = (actualSalesPrice * (discountPercent / 100) + (agencySalesPrice - actualSalesPrice)) * quantity;
  return Math.round(raw * 100) / 100;
}
