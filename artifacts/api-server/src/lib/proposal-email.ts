import crypto from "node:crypto";
import { logger } from "./logger";

export type EmailAttachmentBinary = {
  fileName: string;
  contentType: string;
  content: Buffer;
};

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
  attachments?: EmailAttachmentBinary[];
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
const INLINE_SENDMAIL_MAX_BYTES = 2.5 * 1024 * 1024;
const INLINE_ATTACHMENT_MAX_BYTES = 3 * 1024 * 1024;
const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024; // multiple of 320 KiB (3 MiB = 9.6 * 320 KiB -> use 3,276,800 = 10 * 327,680)
const GRAPH_UPLOAD_CHUNK_BYTES = 10 * 320 * 1024; // 3,276,800 bytes (exact multiple of 320 KiB)

let graphTokenCache: { token: string; expiresAt: number } | null = null;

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

function graphMailCredentials() {
  const pick = (...names: string[]) => names.map((n) => process.env[n]?.trim()).find(Boolean) ?? "";
  return {
    tenantId: pick("AZURE_TENANT_ID", "ENTRA_TENANT_ID", "TENANT_ID"),
    clientId: pick("ENTRA_CLIENT_ID", "CLIENT_ID"),
    clientSecret: pick("ENTRA_CLIENT_SECRET", "CLIENT_SECRET"),
  };
}

export function isGraphMailConfigured(): boolean {
  const { tenantId, clientId, clientSecret } = graphMailCredentials();
  return Boolean(tenantId && clientId && clientSecret);
}

async function getGraphMailToken(): Promise<string> {
  if (graphTokenCache && Date.now() < graphTokenCache.expiresAt - 5 * 60 * 1000) {
    return graphTokenCache.token;
  }
  const { tenantId, clientId, clientSecret } = graphMailCredentials();
  if (!tenantId || !clientId || !clientSecret) {
    throw new Error(
      "Microsoft Graph email credentials are not configured (AZURE_TENANT_ID, ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET).",
    );
  }

  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Microsoft Graph token request failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error("Microsoft Graph token response did not include an access_token.");
  }
  graphTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return graphTokenCache.token;
}

async function parseGraphError(res: Response, action: string): Promise<Error> {
  const raw = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: string; message?: string } };
    if (parsed?.error?.message) {
      const code = parsed.error.code ? `${parsed.error.code}: ` : "";
      return new Error(`Microsoft Graph ${action} failed (HTTP ${res.status}) — ${code}${parsed.error.message}`);
    }
  } catch {
    // non-JSON error body
  }
  return new Error(`Microsoft Graph ${action} failed (HTTP ${res.status})${raw ? `: ${raw.slice(0, 300)}` : ""}`);
}

function toGraphRecipients(emails: string[]) {
  return emails.map((address) => ({ emailAddress: { address } }));
}

function toInlineGraphAttachment(att: EmailAttachmentBinary) {
  return {
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: att.fileName,
    contentType: att.contentType || "application/octet-stream",
    contentBytes: att.content.toString("base64"),
  };
}

async function uploadLargeAttachment(
  token: string,
  senderPath: string,
  messageId: string,
  att: EmailAttachmentBinary,
): Promise<void> {
  const sessionRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${senderPath}/messages/${encodeURIComponent(messageId)}/attachments/createUploadSession`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        AttachmentItem: {
          attachmentType: "file",
          name: att.fileName,
          size: att.content.length,
          contentType: att.contentType || "application/octet-stream",
        },
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!sessionRes.ok) {
    throw await parseGraphError(sessionRes, `createUploadSession for ${att.fileName}`);
  }
  const { uploadUrl } = (await sessionRes.json()) as { uploadUrl?: string };
  if (!uploadUrl) {
    throw new Error(`Microsoft Graph did not return an uploadUrl for attachment "${att.fileName}".`);
  }

  const total = att.content.length;
  for (let start = 0; start < total; start += GRAPH_UPLOAD_CHUNK_BYTES) {
    const end = Math.min(start + GRAPH_UPLOAD_CHUNK_BYTES, total) - 1;
    const chunk = att.content.subarray(start, end + 1);
    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(chunk.length),
        "Content-Range": `bytes ${start}-${end}/${total}`,
      },
      body: chunk,
      signal: AbortSignal.timeout(60_000),
    });
    if (!putRes.ok) {
      throw await parseGraphError(putRes, `chunk upload for ${att.fileName}`);
    }
  }
}

async function sendViaMicrosoftGraph(payload: ProposalEmailPayload): Promise<ProposalEmailResult> {
  const sender = payload.from?.trim() || "";
  if (!sender || !isValidEmail(sender)) {
    throw new Error(
      "A valid signed-in sender email address (From) is required to send via Microsoft Graph.",
    );
  }

  const token = await getGraphMailToken();
  const senderPath = encodeURIComponent(sender);
  const binaries = payload.attachments ?? [];
  const totalAttachmentBytes = binaries.reduce((sum, a) => sum + a.content.length, 0);

  const baseMessage = {
    subject: payload.subject,
    body: {
      contentType: "Text",
      content: payload.body,
    },
    toRecipients: toGraphRecipients(payload.to),
    ...(payload.cc.length > 0 ? { ccRecipients: toGraphRecipients(payload.cc) } : {}),
  };

  let messageId = `graph-${crypto.randomUUID()}`;

  if (totalAttachmentBytes <= INLINE_SENDMAIL_MAX_BYTES) {
    const sendRes = await fetch(
      `https://graph.microsoft.com/v1.0/users/${senderPath}/sendMail`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            ...baseMessage,
            ...(binaries.length > 0 ? { attachments: binaries.map(toInlineGraphAttachment) } : {}),
          },
          saveToSentItems: true,
        }),
        signal: AbortSignal.timeout(45_000),
      },
    );
    if (!sendRes.ok) {
      throw await parseGraphError(sendRes, "sendMail");
    }
    const reqId = sendRes.headers.get("request-id");
    if (reqId) messageId = `graph-${reqId}`;
  } else {
    // Draft -> Attach (inline <= 3 MB, uploadSession > 3 MB) -> Send
    const draftRes = await fetch(
      `https://graph.microsoft.com/v1.0/users/${senderPath}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(baseMessage),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!draftRes.ok) {
      throw await parseGraphError(draftRes, "create draft message");
    }
    const draft = (await draftRes.json()) as { id?: string };
    if (!draft.id) {
      throw new Error("Microsoft Graph did not return a draft message ID.");
    }
    messageId = draft.id;

    try {
      for (const att of binaries) {
        if (att.content.length <= INLINE_ATTACHMENT_MAX_BYTES) {
          const attRes = await fetch(
            `https://graph.microsoft.com/v1.0/users/${senderPath}/messages/${encodeURIComponent(draft.id)}/attachments`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(toInlineGraphAttachment(att)),
              signal: AbortSignal.timeout(30_000),
            },
          );
          if (!attRes.ok) {
            throw await parseGraphError(attRes, `attach ${att.fileName}`);
          }
        } else {
          await uploadLargeAttachment(token, senderPath, draft.id, att);
        }
      }

      const sendDraftRes = await fetch(
        `https://graph.microsoft.com/v1.0/users/${senderPath}/messages/${encodeURIComponent(draft.id)}/send`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(45_000),
        },
      );
      if (!sendDraftRes.ok) {
        throw await parseGraphError(sendDraftRes, "send draft message");
      }
    } catch (err) {
      // Clean up the unsent draft best-effort so failed attempts don't pile up in Drafts.
      void fetch(
        `https://graph.microsoft.com/v1.0/users/${senderPath}/messages/${encodeURIComponent(draft.id)}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
      ).catch(() => {});
      throw err;
    }
  }

  const result: ProposalEmailResult = {
    mode: "live",
    messageId,
    sentAt: new Date().toISOString(),
    from: sender,
    to: payload.to,
    cc: payload.cc,
    subject: payload.subject,
    attachmentNames: binaries.length > 0 ? binaries.map((b) => b.fileName) : payload.attachmentNames,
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
      totalAttachmentBytes,
    },
    "Proposal email sent via Microsoft Graph",
  );
  return result;
}

/**
 * Email delivery transport adapter.
 * Uses Microsoft Graph API (`POST /v1.0/users/{from}/sendMail`) with the Entra App Registration.
 * Only runs in simulated mode when `EMAIL_MODE=simulated` is explicitly set.
 */
export async function sendProposalEmailTransport(
  payload: ProposalEmailPayload,
): Promise<ProposalEmailResult> {
  if ((process.env.EMAIL_MODE ?? "").trim().toLowerCase() === "simulated") {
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
      "Proposal email dispatched (simulated mode)",
    );
    return result;
  }

  return sendViaMicrosoftGraph(payload);
}
