/**
 * ETO Requests pages: read-only data from the ETO Request app, through this app's server
 * (GET /api/eto/read/...). The ETO app answers as the "Working as" user (matched by email), with the
 * Sales view: same list, filters, search and detail as a Sales user sees there.
 */

export type EtoRequest = {
  id: number;
  etoNumber: string | null;
  recordKey?: string;
  archived?: boolean;
  source?: string;
  customerName: string;
  quoteNumber: string;
  quoteRevision: string;
  testType?: string;
  distributor?: string | null;
  requestType?: string | null;
  machineType?: string | null;
  expectedForceRange?: string | null;
  expectedForceUnit?: string;
  expectedDisplacement?: string | null;
  expectedDisplacementUnit?: string;
  resultsRequired?: string | null;
  budgetRange?: string | null;
  budgetCurrency?: string;
  acceptableLeadTime?: string | null;
  similarParts?: string | null;
  materials: string;
  specimenDimensions: string;
  relevantStandards?: string | null;
  customerComponents?: string | null;
  customDetails?: string | null;
  stage: string;
  entity?: string | null;
  includeEngineeringReview?: boolean;
  includeProductionReview?: boolean;
  assigneeId?: number | null;
  assigneeName?: string | null;
  stickyEngineerName?: string | null;
  engineeringReviewDurationWeeks?: number | null;
  productionReviewDurationWeeks?: number | null;
  artFinalReviewDurationWeeks?: number | null;
  artReviewAcceptedDate?: string | null;
  dueDate?: string | null;
  submittedById?: number;
  submittedByName?: string | null;
  artReviewEnteredByName?: string | null;
  engineeringEnteredByName?: string | null;
  productionEnteredByName?: string | null;
  artFinalEnteredByName?: string | null;
  artReviewEnteredAt?: string | null;
  engineeringEnteredAt?: string | null;
  productionEnteredAt?: string | null;
  artFinalEnteredAt?: string | null;
  parentEtoRequestId?: number | null;
  parentEtoNumber?: string | null;
  splitChildren?: { id: number; etoNumber: string | null; stage: string; recordKey?: string }[];
  declineReason?: string | null;
  createdAt: string;
  updatedAt: string;
  overdue?: boolean;
};

export type EtoList = { items: EtoRequest[]; total: number; totalGroups: number; page?: number; limit?: number };
export type EtoUser = { id: number; name: string; email: string; role: string };
export type EtoComment = { id: number; authorName: string; authorRole: string; body: string; createdAt: string };
export type EtoTransition = { id: number; actorName: string; actorRole: string; fromStage: string; toStage: string; decision: string; reason?: string | null; createdAt: string };
export type EtoAttachment = { id: number; uploaderName: string; filename: string; contentType?: string | null; fileSize?: number | null; createdAt: string };
export type EtoArtFinalOutput = { marketPrice?: string | null; marketPriceCurrency?: string; marketLeadtime?: string | null; quoteDescription?: string | null; notes?: string | null; createdAt: string };
export type EtoDetailChange = { id: number; section: string; changedByName: string; changedByRole: string; changedAt: string; changes: { field: string; oldValue: string | null; newValue: string | null }[] };

/** Display name for unnumbered drafts without inventing an ETO number (same as the ETO app). */
export function etoLabel(request: { id: number; etoNumber?: string | null }): string {
  return request.etoNumber ?? `Draft #${request.id}`;
}

export class EtoReadError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

const base = () => `${(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}/api/eto/read`;

/** One read through this app's server. `userId` is the Working-as user. */
export async function etoRead<T>(path: string, userId: number | null | undefined, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
  if (!userId) throw new EtoReadError("Choose who you are working as to see ETO requests.", 400, "NO_USER");
  const query = new URLSearchParams({ userId: String(userId) });
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== false) query.set(key, String(value));
  }
  const res = await fetch(`${base()}${path}?${query}`);
  const body = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!res.ok) throw new EtoReadError(body?.error ?? `ETO Request app answered ${res.status}`, res.status, body?.code);
  return body as T;
}

export const ETO_READ_KEY = ["eto-read"] as const;

export const PERSONAL_VIEWS = [
  ["assigned", "Currently assigned to me"],
  ["engineering", "My Engineering involvement"],
  ["production", "My Production involvement"],
  ["submitted", "Submitted by me"],
  ["art", "My ART review activity"],
] as const;
export type PersonalView = typeof PERSONAL_VIEWS[number][0];
