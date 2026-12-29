import type { PriceListId, QuoteItem } from "./quote-items";
import type { QuoteReviewLayout } from "./quote-review-layout";
import type { QuoteDocumentDetails } from "./quote-document";

export type ProposalStatus = "draft" | "sent" | "accepted" | "ordered" | "archived";

export type ShippingAddress = {
  street1: string;
  street2: string;
  street3: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export const EMPTY_SHIPPING_ADDRESS: ShippingAddress = {
  street1: "",
  street2: "",
  street3: "",
  city: "",
  state: "",
  postalCode: "",
  country: "",
};

export function missingShippingAddressFields(addr: ShippingAddress): (keyof ShippingAddress)[] {
  const missing: (keyof ShippingAddress)[] = [];
  if (!addr.street1.trim()) missing.push("street1");
  if (!addr.city.trim()) missing.push("city");
  if (!addr.state.trim()) missing.push("state");
  if (!addr.postalCode.trim()) missing.push("postalCode");
  if (!addr.country.trim()) missing.push("country");
  return missing;
}

export type ProposalTotal = {
  currency: string;
  net: number;
  list: number;
};

export type ProposalSummary = {
  id: number;
  proposalNumber: string;
  revisionId: number;
  opportunityId: string | null;
  opportunityTopic: string | null;
  customerCompany: string;
  endUser: string | null;
  preparedBy: string | null;
  quoteDate: string;
  validUntil: string | null;
  priceListId: PriceListId;
  priceListLabel: string;
  quoteType: string | null;
  salesPool?: "System" | "Parts" | "";
  status: ProposalStatus;
  lineCount: number;
  systemCount: number;
  systemTypes?: { type: string; count: number }[];
  totals: ProposalTotal[];
  shippingAddress: ShippingAddress;
  hasShippingAddress: boolean;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export function formatProposalScope(proposal: Pick<ProposalSummary, "lineCount" | "systemCount" | "systemTypes">): string {
  const typedEntries = (proposal.systemTypes ?? []).filter((entry) => entry.type);
  const knownSystems = typedEntries.reduce((total, entry) => total + entry.count, 0);
  const systemLabels = typedEntries
    .map(({ type, count }) => `${count} ${type} ${count === 1 ? "System" : "Systems"}`);
  const untypedCount = Math.max(0, proposal.systemCount - knownSystems);
  if (untypedCount) systemLabels.push(`${untypedCount} ${untypedCount === 1 ? "System" : "Systems"}`);
  if (!systemLabels.length && proposal.systemCount) {
    systemLabels.push(`${proposal.systemCount} ${proposal.systemCount === 1 ? "System" : "Systems"}`);
  }
  const linesLabel = `${proposal.lineCount} ${proposal.lineCount === 1 ? "line" : "lines"}`;
  return systemLabels.length ? `${systemLabels.join(", ")} · ${linesLabel}` : linesLabel;
}

export type ProposalRevision = {
  id: number;
  proposalId: number;
  revisionId: number;
  summary: string | null;
  savedBy: string | null;
  status: ProposalStatus;
  totals: ProposalTotal[];
  details: QuoteDocumentDetails;
  items: QuoteItem[];
  layout: QuoteReviewLayout | null;
  createdAt: string;
};

export type ProposalAttachment = {
  id: number;
  proposalId: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  downloadPath: string;
  createdAt: string;
};

export const SALES_ORDER_NOTE_TYPES = [
  "Engineering Notes",
  "Accounting Note",
  "Hold Note",
  "Sales Order Note",
  "Sales Order Confirm",
  "Shipping Notes",
  "Software Note",
  "Item Note",
  "Manufacturing Note",
] as const;

export const SALES_ORDER_NOTE_RESTRICTIONS = [
  "External",
  "Internal",
] as const;

export type ProposalNote = {
  rowid: number;
  id: number;
  salesOrderNoteId: string;
  notesType: string;
  restrictions: string | null;
  details: string;
  proposalNumberRef: string;
  createdOn: string;
  body: string;
  createdAt: string;
};

export type AddProposalNoteInput = {
  salesOrderNoteId: string;
  notesType: string;
  restrictions?: string | null;
  details?: string | null;
};

export type ProposalDetail = ProposalSummary & {
  details: QuoteDocumentDetails;
  items: QuoteItem[];
  layout: QuoteReviewLayout | null;
  revisions: ProposalRevision[];
  attachments: ProposalAttachment[];
  notes: ProposalNote[];
};

export type SaveProposalInput = {
  proposalNumber?: string;
  status?: ProposalStatus;
  draftId?: number | null;
  customerCompany: string;
  endUser?: string | null;
  preparedBy?: string | null;
  quoteDate: string;
  validUntil?: string | null;
  priceListId: PriceListId;
  priceListLabel: string;
  quoteType?: string | null;
  lineCount: number;
  systemCount: number;
  totals: ProposalTotal[];
  details: QuoteDocumentDetails;
  items: QuoteItem[];
  layout?: QuoteReviewLayout | null;
  shippingAddress?: ShippingAddress;
  createdByUserId?: number | null;
};

export type UpdateProposalInput = {
  status?: ProposalStatus;
  customerCompany?: string;
  endUser?: string | null;
  preparedBy?: string | null;
  quoteDate?: string;
  validUntil?: string | null;
  details?: Partial<QuoteDocumentDetails>;
  shippingAddress?: ShippingAddress;
};

export class ProposalValidationError extends Error {
  missingShippingFields: string[];
  constructor(message: string, missingShippingFields: string[] = []) {
    super(message);
    this.missingShippingFields = missingShippingFields;
  }
}

export const PROPOSALS_QUERY_KEY = ["proposals"] as const;

function basePrefix(): string {
  return (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
}

function apiBase(): string {
  return `${basePrefix()}/api/proposals`;
}

export function attachmentDownloadUrl(downloadPath: string): string {
  return `${basePrefix()}${downloadPath}`;
}

export async function listProposals(params?: { search?: string; status?: string; opportunityId?: string; preparedBy?: string; createdByUserId?: number }): Promise<{ items: ProposalSummary[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set("search", params.search.trim());
  if (params?.status && params.status !== "all") query.set("status", params.status);
  if (params?.opportunityId?.trim()) query.set("opportunityId", params.opportunityId.trim());
  if (params?.preparedBy?.trim()) query.set("preparedBy", params.preparedBy.trim());
  if (params?.createdByUserId != null) query.set("createdByUserId", String(params.createdByUserId));
  const qs = query.toString();
  const res = await fetch(`${apiBase()}${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error("Could not load saved proposals.");
  return res.json();
}

export async function getProposal(id: number): Promise<ProposalDetail> {
  const res = await fetch(`${apiBase()}/${id}`);
  if (!res.ok) throw new Error("Could not load proposal details.");
  return res.json();
}

export async function saveProposal(input: SaveProposalInput): Promise<ProposalDetail> {
  const res = await fetch(apiBase(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body?.error === "string" ? body.error : "Could not save proposal.");
  }
  return res.json();
}

export async function updateProposal(id: number, input: UpdateProposalInput): Promise<ProposalDetail> {
  const send = () => fetch(`${apiBase()}/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  // A dropped connection or a server error (e.g. while the server restarts) is tried once more after a moment:
  // saving the same values twice is harmless.
  let res: Response;
  try {
    res = await send();
    if (res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await send();
    }
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      res = await send();
    } catch {
      throw new Error("Could not update proposal: the server could not be reached. Check your connection and try again.");
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (Array.isArray(body?.missingShippingFields)) {
      throw new ProposalValidationError(
        typeof body?.error === "string" ? body.error : "Shipping address is required for Accepted proposals.",
        body.missingShippingFields,
      );
    }
    throw new Error(typeof body?.error === "string" ? body.error : `Could not update proposal (server answered ${res.status}).`);
  }
  return res.json();
}

export async function updateProposalStatus(id: number, status: ProposalStatus): Promise<ProposalDetail> {
  return updateProposal(id, { status });
}

export type SendProposalEmailInput = {
  from?: string | null;
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
  includeProposalPdf?: boolean;
  includeOrderAgencySheet?: boolean;
  attachmentIds?: number[];
  generatedAttachments?: { fileName: string; contentType: string; contentBase64: string }[];
  sentBy?: string | null;
};

export type SendProposalEmailResponse = {
  proposal: ProposalDetail;
  email: {
    mode: "simulated" | "live";
    messageId: string;
    sentAt: string;
    from: string | null;
    to: string[];
    cc: string[];
    subject: string;
    attachmentNames: string[];
  };
};

export async function sendProposalEmail(id: number, input: SendProposalEmailInput): Promise<SendProposalEmailResponse> {
  const res = await fetch(`${apiBase()}/${id}/send-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body?.error === "string" ? body.error : "Could not send proposal email.");
  }
  return res.json();
}

export async function createProposalRevision(
  id: number,
  input: { summary?: string; savedBy?: string | null; status?: ProposalStatus; details?: Partial<QuoteDocumentDetails>; shippingAddress?: ShippingAddress },
): Promise<ProposalDetail> {
  const res = await fetch(`${apiBase()}/${id}/revisions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (Array.isArray(body?.missingShippingFields)) {
      throw new ProposalValidationError(
        typeof body?.error === "string" ? body.error : "Shipping address is required for Accepted proposals.",
        body.missingShippingFields,
      );
    }
    throw new Error(typeof body?.error === "string" ? body.error : "Could not save new revision.");
  }
  return res.json();
}

export async function addProposalNote(id: number, input: AddProposalNoteInput): Promise<ProposalNote> {
  const res = await fetch(`${apiBase()}/${id}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      salesOrderNoteId: input.salesOrderNoteId,
      notesType: input.notesType,
      restrictions: input.restrictions?.trim() || null,
      details: input.details?.trim() || null,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "Could not add sales note.");
  }
  return res.json();
}

export async function updateProposalNote(
  id: number,
  noteId: number,
  input: AddProposalNoteInput,
): Promise<ProposalNote> {
  const res = await fetch(`${apiBase()}/${id}/notes/${noteId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      salesOrderNoteId: input.salesOrderNoteId,
      notesType: input.notesType,
      restrictions: input.restrictions?.trim() || null,
      details: input.details?.trim() || null,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "Could not update sales note.");
  }
  return res.json();
}

export async function deleteProposalNote(id: number, noteId: number): Promise<void> {
  const res = await fetch(`${apiBase()}/${id}/notes/${noteId}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Could not delete sales note.");
}

export async function uploadProposalAttachment(id: number, file: File, uploadedBy?: string | null): Promise<ProposalAttachment> {
  const contentType = file.type || "application/octet-stream";
  const urlRes = await fetch(`${apiBase()}/${id}/attachments/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, contentType, size: file.size }),
  });
  if (!urlRes.ok) {
    const err = await urlRes.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "Could not initiate attachment upload.");
  }
  const { uploadURL, uploadPath, objectPath } = (await urlRes.json()) as { uploadURL: string; uploadPath?: string; objectPath: string };

  // Azure Blob: the file goes to this app's server (uploadPath), which stores it in the container.
  const putRes = await fetch(uploadPath ? `${basePrefix()}${uploadPath}` : uploadURL, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "File upload to storage failed.");
  }

  const saveRes = await fetch(`${apiBase()}/${id}/attachments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      objectPath,
      fileName: file.name,
      contentType,
      sizeBytes: file.size,
      uploadedBy: uploadedBy ?? null,
    }),
  });
  if (!saveRes.ok) {
    const err = await saveRes.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "Could not save attachment record.");
  }
  return saveRes.json();
}

export type PoAddressCheckResult = {
  status: "match" | "mismatch" | "missing_proposal_address" | "unreadable";
  mismatchedFields: string[];
  matchedFields: string[];
  proposalAddressSummary: string;
  poAddressSummary: string | null;
  message: string;
};

export type PoParseResult = {
  readable: boolean;
  poNumber: string | null;
  poDeliveryAddress: string | null;
  addressCheck: PoAddressCheckResult;
  reason?: string;
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read PO file."));
    reader.readAsDataURL(file);
  });
}

export async function parseProposalPoFile(id: number, file: File): Promise<PoParseResult> {
  const contentBase64 = await readFileAsBase64(file);
  const res = await fetch(`${apiBase()}/${id}/parse-po`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      contentBase64,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err?.error === "string" ? err.error : "Could not read attached PO file.");
  }
  return res.json();
}

export async function deleteProposalAttachment(id: number, attachmentId: number): Promise<void> {
  const res = await fetch(`${apiBase()}/${id}/attachments/${attachmentId}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Could not delete attachment.");
}

export async function deleteProposal(id: number): Promise<void> {
  const res = await fetch(`${apiBase()}/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Could not delete proposal.");
}

export async function markProposalAsSent(
  id: number,
  payload: { sentTo: string; sentDate: string; note?: string; sentBy?: string | null },
): Promise<ProposalDetail> {
  const res = await fetch(`${apiBase()}/${id}/mark-sent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as (ProposalDetail & { error?: string }) | null;
  if (!res.ok || !data) {
    throw new Error(data?.error ?? `Could not mark proposal as sent (HTTP ${res.status})`);
  }
  return data;
}
