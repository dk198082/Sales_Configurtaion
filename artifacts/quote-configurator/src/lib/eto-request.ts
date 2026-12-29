/**
 * New ETO Request inside the Quote Configurator. The form is filled in here; this app's server sends it
 * to the ETO Request app (ETO Tracker), which creates it for the Sales user and submits it to ART
 * (the ETO number is assigned and ART is emailed). Attachments are added later in the ETO app.
 *
 *   ETO form field   ← value
 *   Customer Name    ← proposal customer (editable)
 *   Quote Number     ← proposal number (fixed)
 *   RFQ Date         ← today (set by the ETO app)
 *   Sales Person     ← user who created the proposal (by email in the ETO app)
 *   Distributor      ← customer group REP → Yes, else No (editable)
 */

export type EtoDistributor = "Yes" | "No";

/** REP customers are distributors. Matches "REP", "rep", "REP - Representative"; not "REPAIR". */
export function distributorFromCustomerGroup(group: string | null | undefined): EtoDistributor {
  return /^\s*rep\b/i.test(group ?? "") ? "Yes" : "No";
}

/** Same rule as the ETO app: empty, or whole numbers, optionally a range ("1000 - 2000", "1,000–2,000"). */
export function isWholeBudget(value: string | null | undefined): boolean {
  const text = (value ?? "").trim();
  return !text || /^\d+(?:,\d{3})*(?:\s*[-–]\s*\d+(?:,\d{3})*)?$/.test(text);
}

export type EtoFormOptions = {
  options: Record<"distributor" | "requestType" | "machineType" | "expectedForceUnit" | "expectedDisplacementUnit" | "budgetCurrency", string[]>;
  defaults: Record<string, string>;
  etoAppUrl: string;
  configured: boolean;
};

export type EtoFormValues = {
  customerName: string;
  distributor: string;
  requestType: string;
  machineType: string;
  expectedForceRange: string;
  expectedForceUnit: string;
  expectedDisplacement: string;
  expectedDisplacementUnit: string;
  materials: string;
  specimenDimensions: string;
  resultsRequired: string;
  relevantStandards: string;
  customDetails: string;
  budgetRange: string;
  budgetCurrency: string;
  acceptableLeadTime: string;
  similarParts: string;
};

export function initialEtoValues(prefill: { customerName: string; distributor: EtoDistributor | null }, defaults: Record<string, string> = {}): EtoFormValues {
  return {
    customerName: prefill.customerName,
    distributor: prefill.distributor ?? "",
    requestType: "",
    machineType: "",
    expectedForceRange: "",
    expectedForceUnit: defaults.expectedForceUnit ?? "N",
    expectedDisplacement: "",
    expectedDisplacementUnit: defaults.expectedDisplacementUnit ?? "mm",
    materials: "",
    specimenDimensions: "",
    resultsRequired: "",
    relevantStandards: "",
    customDetails: "",
    budgetRange: "",
    budgetCurrency: defaults.budgetCurrency ?? "USD",
    acceptableLeadTime: "",
    similarParts: "",
  };
}

const REQUIRED: [keyof EtoFormValues, string][] = [
  ["customerName", "Customer name is required"],
  ["distributor", "Please select Yes or No"],
  ["requestType", "Request type is required"],
  ["machineType", "System type is required"],
  ["expectedForceRange", "Expected force range is required"],
  ["expectedDisplacement", "Expected displacement is required"],
  ["materials", "Materials are required"],
  ["specimenDimensions", "Specimen dimensions are required"],
  ["resultsRequired", "Results required is required"],
  ["customDetails", "Custom requests are required"],
];

/** Same required fields and budget rule as the ETO app's form. */
export function validateEtoForm(values: EtoFormValues): Partial<Record<keyof EtoFormValues, string>> {
  const errors: Partial<Record<keyof EtoFormValues, string>> = {};
  for (const [key, message] of REQUIRED) if (!values[key].trim()) errors[key] = message;
  if (!isWholeBudget(values.budgetRange)) errors.budgetRange = "Enter a whole-number amount or range, such as 1000 - 2000";
  return errors;
}

/** What is sent: trimmed, optional fields left out when empty. */
export function etoRequestPayload(values: EtoFormValues) {
  const t = (v: string) => v.trim();
  const optional = (v: string) => (t(v) ? t(v) : undefined);
  return {
    customerName: t(values.customerName),
    distributor: values.distributor,
    requestType: values.requestType,
    machineType: values.machineType,
    expectedForceRange: t(values.expectedForceRange),
    expectedForceUnit: values.expectedForceUnit,
    expectedDisplacement: t(values.expectedDisplacement),
    expectedDisplacementUnit: values.expectedDisplacementUnit,
    materials: t(values.materials),
    specimenDimensions: t(values.specimenDimensions),
    resultsRequired: t(values.resultsRequired),
    customDetails: t(values.customDetails),
    relevantStandards: optional(values.relevantStandards),
    budgetRange: optional(values.budgetRange),
    budgetCurrency: values.budgetCurrency,
    acceptableLeadTime: optional(values.acceptableLeadTime),
    similarParts: optional(values.similarParts),
  };
}

export type EtoRequestSummary = { id: number; etoNumber: string | null; stage: string; createdAt: string; url: string };
export type CreatedEtoRequest = EtoRequestSummary & { customerName: string; quoteNumber: string; submittedBy: { name: string; email: string } };
export type ExistingEtoRequest = EtoRequestSummary & {
  customerName: string;
  quoteNumber: string;
  requestType: string;
  machineType: string;
  customDetails: string;
};

export class EtoRequestError extends Error {
  constructor(message: string, public status: number, public code?: string, public existing?: EtoRequestSummary[]) {
    super(message);
  }
}

const api = () => `${(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}/api/eto`;

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string; code?: string; existing?: EtoRequestSummary[] }) | null;
  if (!res.ok) throw new EtoRequestError(body?.error ?? fallback, res.status, body?.code, body?.existing);
  return body as T;
}

export const ETO_QUERY_KEY = ["eto"] as const;

export async function getEtoForm(): Promise<EtoFormOptions> {
  return readJson(await fetch(`${api()}/form`), "Could not load the ETO request form from the ETO Request app.");
}

export type EtoSummaryResult = {
  configured: boolean;
  attached: { etoNumber: string; fileName: string; attachmentId: number; replaced: boolean; unchanged?: boolean }[];
  skipped: { etoNumber: string; reason: string }[];
  error?: string;
};

/** Attaches (or refreshes) one PDF summary per ETO request of the proposal, as proposal attachments. */
export async function attachEtoSummaries(proposalId: number, options: { syncLines?: boolean } = {}): Promise<EtoSummaryResult> {
  const base = `${(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}/api/proposals`;
  const qs = options.syncLines === false ? "?sync=0" : "";
  return readJson(await fetch(`${base}/${proposalId}/eto-summaries${qs}`, { method: "POST" }), "Could not attach the ETO summaries.");
}

export type EtoLineSyncResult = {
  configured: boolean;
  changes: {
    etoNumber: string;
    itemNumber: string;
    price?: { from: number | null; to: number; currency: string };
    description?: { from: string; to: string };
    leadTime?: { from: string | null; to: string };
  }[];
  skipped: { etoNumber: string; reason: string }[];
  error?: string;
};

/** Writes the ETO app's ART final output (price, lead time, description) into the proposal's ETO lines. */
export async function syncEtoLines(proposalId: number): Promise<EtoLineSyncResult> {
  const base = `${(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}/api/proposals`;
  return readJson(await fetch(`${base}/${proposalId}/eto-lines/sync`, { method: "POST" }), "Could not update the ETO lines.");
}

/** "ETO-1 (ETO-0010): price, lead time, description updated from the ETO app" */
export function etoLineSyncMessage(r: EtoLineSyncResult): string | null {
  if (!r.changes.length) return null;
  return r.changes.map((c) => {
    const what = [c.price && "price", c.leadTime && "lead time", c.description && "description"].filter(Boolean).join(", ");
    return `${c.itemNumber} (${c.etoNumber}): ${what} updated from the ETO app`;
  }).join(" · ");
}

/** One line for people: what was attached, and why anything was not. */
export function etoSummaryMessage(r: EtoSummaryResult): string | null {
  if (!r.configured) return null;
  const parts: string[] = [];
  if (r.attached.length) parts.push(`ETO summary attached: ${r.attached.map((a) => a.etoNumber).join(", ")}`);
  if (r.skipped.length) parts.push(`not attached: ${r.skipped.map((s) => `${s.etoNumber} (${s.reason.replace(/\.$/, "")})`).join("; ")}`);
  if (r.error) parts.push(r.error);
  return parts.length ? parts.join(" · ") : null;
}

export async function listEtoRequestsForQuote(quoteNumber: string): Promise<{ items: EtoRequestSummary[]; configured: boolean }> {
  return readJson(await fetch(`${api()}/requests?quoteNumber=${encodeURIComponent(quoteNumber)}`), "Could not load ETO requests.");
}

export async function listMyEtoRequests(userId: number | null | undefined): Promise<{ items: ExistingEtoRequest[]; noEmail: boolean }> {
  const qs = userId ? `?userId=${encodeURIComponent(String(userId))}` : "";
  return readJson(await fetch(`${api()}/requests/mine${qs}`), "Could not load your existing ETO requests.");
}

export async function createEtoRequest(input: { proposalId: number; userId?: number | null; allowDuplicate?: boolean; values: EtoFormValues }): Promise<CreatedEtoRequest> {
  const res = await fetch(`${api()}/requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      proposalId: input.proposalId,
      userId: input.userId ?? undefined,
      allowDuplicate: input.allowDuplicate === true,
      request: etoRequestPayload(input.values),
    }),
  });
  return readJson(res, "Could not create the ETO request.");
}

export const ETO_STAGE_LABELS: Record<string, string> = {
  draft: "Draft",
  "art-review": "ART Review",
  "engineering-review": "Engineering Review",
  "production-review": "Production Review",
  "art-final-review": "ART Final Review",
  quoted: "Quoted",
  won: "Won",
  lost: "Lost",
  declined: "Declined",
  abandoned: "Abandoned",
};
