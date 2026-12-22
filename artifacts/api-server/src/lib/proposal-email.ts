import crypto from "node:crypto";
import { logger } from "./logger";

export type ProposalEmailPayload = {
  proposalId: number;
  proposalNumber: string;
  revisionId: number;
  from: string | null;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  includeProposalPdf: boolean;
  includeOrderAgencySheet: boolean;
  attachmentNames: string[];
  sentBy: string | null;
};

export type ProposalEmailResult = {
  mode: "simulated" | "live";
  messageId: string;
  sentAt: string;
  from: string | null;
  to: string[];
  cc: string[];
  subject: string;
  attachmentNames: string[];
};

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return SIMPLE_EMAIL_RE.test(value.trim());
}

export function isAgentSellingEntity(value: unknown): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "agent";
}

export function proposalReportAttachmentName(
  proposalNumber: string,
  revisionId: number,
  accepted: boolean,
): string {
  const clean = proposalNumber.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "Proposal";
  return accepted ? `${clean}-Rev${revisionId}-ACCEPTED.pdf` : `${clean}-Rev${revisionId}.pdf`;
}

export function orderAgencySheetAttachmentName(proposalNumber: string, revisionId: number): string {
  const clean = proposalNumber.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "Proposal";
  return `${clean}-Rev${revisionId}-Order-Agency-Sheet.pdf`;
}

/**
 * Resolves the attachment list for a proposal email based on selling entity and lifecycle status:
 * - Selling entity = Agent & proposal finalized (accepted): Proposal Report + Order Agency Sheet
 * - Selling entity = Agent & not yet finalized (draft / active): Proposal Report only
 * - Selling entity != Agent: Proposal Report only (never Order Agency Sheet)
 */
export function resolveProposalEmailAttachments(params: {
  proposalNumber: string;
  revisionId: number;
  status: string;
  sellingEntity: unknown;
  includeProposalPdf: boolean;
  includeOrderAgencySheet: boolean;
  selectedAttachmentNames: string[];
}): {
  includeProposalPdf: boolean;
  includeOrderAgencySheet: boolean;
  attachmentNames: string[];
} {
  const isAccepted = params.status === "accepted";
  const isAgent = isAgentSellingEntity(params.sellingEntity);
  const allowAgencySheet = isAgent && isAccepted;
  const includeOrderAgencySheet = allowAgencySheet && params.includeOrderAgencySheet;

  const proposalFileName = proposalReportAttachmentName(
    params.proposalNumber,
    params.revisionId,
    isAccepted,
  );
  const agencySheetFileName = orderAgencySheetAttachmentName(
    params.proposalNumber,
    params.revisionId,
  );

  const seen = new Set<string>();
  const attachmentNames: string[] = [];
  const pushUnique = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    attachmentNames.push(name);
  };

  if (params.includeProposalPdf) pushUnique(proposalFileName);
  if (includeOrderAgencySheet) pushUnique(agencySheetFileName);
  for (const name of params.selectedAttachmentNames) {
    // Never attach an Order Agency Sheet file when selling entity is not Agent or proposal is not finalized.
    if (!allowAgencySheet && /order-agency-sheet/i.test(name)) continue;
    pushUnique(name);
  }

  return {
    includeProposalPdf: params.includeProposalPdf,
    includeOrderAgencySheet,
    attachmentNames,
  };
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
  const result: ProposalEmailResult = {
    mode: "simulated",
    messageId: `sim-${crypto.randomUUID()}`,
    sentAt: new Date().toISOString(),
    from: payload.from,
    to: payload.to,
    cc: payload.cc,
    subject: payload.subject,
    attachmentNames: payload.attachmentNames,
  };
  logger.info(
    {
      mode: result.mode,
      messageId: result.messageId,
      proposalId: payload.proposalId,
      proposalNumber: payload.proposalNumber,
      from: result.from,
      to: result.to,
      cc: result.cc,
      subject: result.subject,
      attachments: result.attachmentNames,
    },
    "Proposal email dispatched (test mode)",
  );
  return result;
}
