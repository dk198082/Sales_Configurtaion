import crypto from "node:crypto";

export type ProposalEmailPayload = {
  proposalId: number;
  proposalNumber: string;
  revisionId: number;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  includeProposalPdf: boolean;
  attachmentNames: string[];
  sentBy: string | null;
};

export type ProposalEmailResult = {
  mode: "simulated" | "live";
  messageId: string;
  sentAt: string;
  to: string[];
  cc: string[];
  subject: string;
};

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return SIMPLE_EMAIL_RE.test(value.trim());
}

export function normalizeEmailList(input: unknown): string[] {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[;,]/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

/**
 * Email delivery transport adapter.
 * Currently runs in simulated/test mode without connecting to an external mail provider.
 * Replace this implementation with Microsoft Graph / Outlook / SMTP when email credentials are configured.
 */
export async function sendProposalEmailTransport(
  payload: ProposalEmailPayload,
): Promise<ProposalEmailResult> {
  return {
    mode: "simulated",
    messageId: `sim-${crypto.randomUUID()}`,
    sentAt: new Date().toISOString(),
    to: payload.to,
    cc: payload.cc,
    subject: payload.subject,
  };
}
