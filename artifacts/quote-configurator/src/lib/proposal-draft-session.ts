import {
  buildQuoteDocument,
  defaultQuoteDocumentDetails,
  DRAFT_PROPOSAL_ID_STORAGE_KEY,
  generateQuoteNumber,
  isDraftNumber,
  QUOTE_DOCUMENT_STORAGE_KEY,
  readQuoteDocumentDetails,
  type QuoteDocumentDetails,
} from "./quote-document";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "./quote-items";
import { serializeQuoteDraft, type QuoteLinePolicy } from "./quote-line-policy";
import type { QuoteReviewLayout } from "./quote-review-layout";
import { readQuoteSystemState, SYSTEM_STORAGE_KEY } from "./quote-systems";
import { QUOTE_FLOW_KEY } from "./quote-flow";
import { saveProposal, type ProposalDetail } from "./proposals-api";
import { REGIONS } from "./format";

const PRICE_LIST_LABELS: Record<PriceListId, string> = {
  us: `${REGIONS[0].label} · USD`,
  sa: `${REGIONS[1].label} · USD`,
  "eu-asia": `${REGIONS[2].label} · USD or GBP`,
  cn: `${REGIONS[3].label} · CNY`,
};

export function readActiveDraftDetails(priceListId: PriceListId | null): QuoteDocumentDetails {
  const fallback = defaultQuoteDocumentDetails(new Date(), priceListId === "us" ? "letter" : "a4");
  try {
    return readQuoteDocumentDetails(window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY), fallback);
  } catch {
    return fallback;
  }
}

const EXIT_RETURN_HREF_STORAGE_KEY = "to-quote:exit-return-href:v1";
const SAVED_DRAFT_BASELINE_STORAGE_KEY = "to-quote:saved-draft-baseline:v1";

function normalizeItemForSnapshot(item: QuoteItem) {
  return {
    lineId: item.lineId ?? null,
    itemNumber: item.itemNumber,
    displayItemNumber: item.displayItemNumber ?? null,
    etoRequestNumber: item.etoRequestNumber ?? null,
    description: item.description,
    configurationCode: item.configurationCode ?? null,
    configurationName: item.configurationName ?? null,
    quantity: item.quantity,
    prices: item.prices,
    discount: item.discount ?? null,
    optional: Boolean(item.optional),
    systemNumber: item.systemNumber ?? null,
  };
}

export function buildDraftSnapshotFingerprint(params: {
  items: QuoteItem[];
  layout: QuoteReviewLayout | null | undefined;
  priceListId: PriceListId;
  details: QuoteDocumentDetails;
}): string {
  return JSON.stringify({
    priceListId: params.priceListId,
    items: params.items.map(normalizeItemForSnapshot),
    layout: params.layout ?? null,
    details: params.details,
  });
}

export function isEditingExistingDraft(): boolean {
  try {
    const rawId = window.localStorage.getItem(DRAFT_PROPOSAL_ID_STORAGE_KEY)?.trim();
    return Boolean(rawId && /^\d+$/.test(rawId));
  } catch {
    return false;
  }
}

export function hasUnsavedDraftChanges(params: {
  items: QuoteItem[];
  layout: QuoteReviewLayout | null | undefined;
  priceListId: PriceListId;
}): boolean {
  try {
    const baseline = window.localStorage.getItem(SAVED_DRAFT_BASELINE_STORAGE_KEY);
    if (baseline === null) {
      return params.items.length > 0;
    }
    const current = buildDraftSnapshotFingerprint({
      items: params.items,
      layout: params.layout ?? null,
      priceListId: params.priceListId,
      details: readActiveDraftDetails(params.priceListId),
    });
    return current !== baseline;
  } catch {
    return params.items.length > 0;
  }
}

export function setConfiguratorReturnHref(href: string): void {
  try {
    if (href.startsWith("/")) {
      window.localStorage.setItem(EXIT_RETURN_HREF_STORAGE_KEY, href);
    }
  } catch { /* ignore */ }
}

export function getConfiguratorReturnHref(): string {
  try {
    const rawId = window.localStorage.getItem(DRAFT_PROPOSAL_ID_STORAGE_KEY)?.trim();
    if (rawId && /^\d+$/.test(rawId)) return `/proposals/${rawId}`;
    const stored = window.localStorage.getItem(EXIT_RETURN_HREF_STORAGE_KEY)?.trim();
    if (stored && stored.startsWith("/")) return stored;
  } catch {
    // Fallback to My Proposals grid.
  }
  return "/proposals";
}

export function isActiveProposalAlreadyGenerated(): boolean {
  try {
    const details = readQuoteDocumentDetails(
      window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY),
      defaultQuoteDocumentDetails(),
    );
    const num = details.quoteNumber.trim();
    return Boolean(num && !isDraftNumber(num));
  } catch {
    return false;
  }
}

export async function saveActiveProposalAsDraft(params: {
  items: QuoteItem[];
  layout: QuoteReviewLayout | null | undefined;
  priceListId: PriceListId;
  quoteType?: string | null;
  user?: { id: number; name: string } | null;
}): Promise<ProposalDetail> {
  const details = readActiveDraftDetails(params.priceListId);
  const region = PRICE_LIST_REGION[params.priceListId];
  const built = buildQuoteDocument(params.items, params.layout, region, { includeOptional: details.includeOptional });
  const systemNumbers = new Set(params.items.map((item) => item.systemNumber).filter((n): n is number => n != null));

  let draftId: number | null = null;
  try {
    const rawId = window.localStorage.getItem(DRAFT_PROPOSAL_ID_STORAGE_KEY);
    if (rawId && /^\d+$/.test(rawId)) draftId = Number(rawId);
  } catch { /* ignore */ }

  const proposalNumber = details.quoteNumber.trim() && !isDraftNumber(details.quoteNumber)
    ? details.quoteNumber.trim()
    : generateQuoteNumber();

  const resolvedPreparedBy = details.preparedBy.trim() || params.user?.name?.trim() || "";
  const nextDetails: QuoteDocumentDetails = {
    ...details,
    quoteNumber: proposalNumber,
    preparedBy: resolvedPreparedBy,
  };

  const saved = await saveProposal({
    draftId,
    status: "draft",
    proposalNumber,
    customerCompany: nextDetails.customerCompany.trim() || "(Draft)",
    endUser: nextDetails.endUser.trim() || null,
    preparedBy: resolvedPreparedBy || null,
    quoteDate: nextDetails.quoteDate,
    validUntil: nextDetails.validUntil || null,
    priceListId: params.priceListId,
    priceListLabel: PRICE_LIST_LABELS[params.priceListId],
    quoteType: params.quoteType ?? null,
    lineCount: params.items.length,
    systemCount: systemNumbers.size,
    totals: built.totals.map((entry) => ({
      currency: entry.currency,
      net: entry.netCents / 100,
      list: entry.listCents / 100,
    })),
    details: nextDetails,
    items: params.items,
    layout: params.layout ?? null,
    createdByUserId: params.user?.id ?? null,
  });

  try {
    window.localStorage.setItem(DRAFT_PROPOSAL_ID_STORAGE_KEY, String(saved.id));
    setConfiguratorReturnHref(`/proposals/${saved.id}`);
    const savedDetails = { ...nextDetails, quoteNumber: saved.proposalNumber };
    window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify(savedDetails));
    window.dispatchEvent(new Event("to-quote:document-updated"));
    window.localStorage.setItem(
      SAVED_DRAFT_BASELINE_STORAGE_KEY,
      buildDraftSnapshotFingerprint({
        items: params.items,
        layout: params.layout ?? null,
        priceListId: params.priceListId,
        details: readActiveDraftDetails(params.priceListId),
      }),
    );
  } catch { /* ignore */ }

  return saved;
}

export function clearActiveDraftStorage(): void {
  try {
    window.localStorage.removeItem("to-quote:items:v1");
    window.localStorage.removeItem(SYSTEM_STORAGE_KEY);
    window.localStorage.removeItem("to-quote:type:v1");
    window.localStorage.removeItem("to-quote:classification:v1");
    window.localStorage.removeItem("to-quote:classification3:v1");
    window.localStorage.removeItem(QUOTE_FLOW_KEY);
    window.localStorage.removeItem(DRAFT_PROPOSAL_ID_STORAGE_KEY);
    window.localStorage.removeItem(EXIT_RETURN_HREF_STORAGE_KEY);
    window.localStorage.removeItem(SAVED_DRAFT_BASELINE_STORAGE_KEY);
  } catch { /* ignore */ }
}

export function resumeDraftProposal(detail: ProposalDetail, returnHref?: string): string {
  try {
    setConfiguratorReturnHref(returnHref ?? `/proposals/${detail.id}`);
    window.localStorage.removeItem(QUOTE_FLOW_KEY);
    window.localStorage.removeItem("to-quote:classification:v1");
    window.localStorage.removeItem("to-quote:classification3:v1");
    window.localStorage.setItem("to-quote:price-list:v1", detail.priceListId);
    window.localStorage.setItem(DRAFT_PROPOSAL_ID_STORAGE_KEY, String(detail.id));
    window.localStorage.setItem(
      QUOTE_DOCUMENT_STORAGE_KEY,
      JSON.stringify({ ...detail.details, quoteNumber: detail.proposalNumber }),
    );

    const systems = readQuoteSystemState(null, detail.items);
    const defaultPolicy: QuoteLinePolicy = { optional: "none", discount: { mode: "none" } };
    window.localStorage.setItem(
      "to-quote:items:v1",
      serializeQuoteDraft(detail.items, defaultPolicy, detail.layout ?? null, systems),
    );
    window.localStorage.setItem(SYSTEM_STORAGE_KEY, JSON.stringify(systems));
    window.localStorage.setItem(
      SAVED_DRAFT_BASELINE_STORAGE_KEY,
      buildDraftSnapshotFingerprint({
        items: detail.items,
        layout: detail.layout ?? null,
        priceListId: detail.priceListId,
        details: readActiveDraftDetails(detail.priceListId),
      }),
    );

    const qt = (detail.quoteType ?? "").toLowerCase();
    if (qt.includes("system") || detail.systemCount > 0) {
      window.localStorage.setItem("to-quote:type:v1", "new-system");
    } else if (qt.includes("tooling")) {
      window.localStorage.setItem("to-quote:type:v1", "tooling-accessories");
    } else if (qt.includes("software")) {
      window.localStorage.setItem("to-quote:type:v1", "software");
    } else {
      window.localStorage.removeItem("to-quote:type:v1");
    }
  } catch { /* ignore */ }

  return detail.items.length > 0 ? "/quote/review" : "/quote/source";
}
