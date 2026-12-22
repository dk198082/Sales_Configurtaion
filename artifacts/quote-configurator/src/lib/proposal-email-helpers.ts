import type { AccountContact } from "./opportunities-api";

export function isAgentSellingEntity(sellingEntity: string | null | undefined): boolean {
  return (sellingEntity ?? "").trim().toLowerCase() === "agent";
}

export function resolveDefaultRecipientEmail(params: {
  contactEmail?: string | null;
  contactName?: string | null;
  accountContacts?: AccountContact[];
  accountEmail?: string | null;
}): { email: string; source: "proposal-contact" | "account-contact" | "account" | "none" } {
  const direct = (params.contactEmail ?? "").trim();
  if (direct) return { email: direct, source: "proposal-contact" };

  const targetName = (params.contactName ?? "").trim().toLowerCase();
  if (targetName && params.accountContacts?.length) {
    const matched = params.accountContacts.find(
      (c) => c.fullName.trim().toLowerCase() === targetName && c.email?.trim(),
    );
    if (matched?.email?.trim()) {
      return { email: matched.email.trim(), source: "account-contact" };
    }
  }

  const acct = (params.accountEmail ?? "").trim();
  if (acct) return { email: acct, source: "account" };

  return { email: "", source: "none" };
}
