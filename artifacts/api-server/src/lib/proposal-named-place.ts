import { getAzureCrmPool } from "@workspace/db";

export type NamedPlaceAddress = {
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Formats City, State, and Postal/Zip Code into a single Named Place string,
 * omitting any blank parts so there are no stray commas.
 */
export function formatNamedPlaceFromAddress(address: NamedPlaceAddress): string {
  return [address.city, address.state, address.postalCode]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0)
    .join(", ");
}

/**
 * Pure rule for Named Place on proposal activation (Draft -> Active):
 * - Preserves an already-entered Named Place.
 * - Otherwise pulls City, State, and Postal/Zip Code strictly from the Delivery Address
 *   (proposal's saved Shipping/Delivery address first, then the CRM account's Delivery address).
 * - Never falls back to the Billing / Customer address.
 */
export function resolveNamedPlaceFromDelivery(
  details: Record<string, unknown>,
  proposalDelivery?: NamedPlaceAddress | null,
  crmDelivery?: NamedPlaceAddress | null,
): string {
  const existing = typeof details.namedPlace === "string" ? details.namedPlace.trim() : "";
  if (existing) return existing;

  const fromProposal = proposalDelivery ? formatNamedPlaceFromAddress(proposalDelivery) : "";
  if (fromProposal) return fromProposal;

  const fromCrm = crmDelivery ? formatNamedPlaceFromAddress(crmDelivery) : "";
  if (fromCrm) return fromCrm;

  return "";
}

/**
 * Looks up the primary Delivery address (addresstypecode_label = 'Delivery') for a CRM account.
 * Returns null if no Delivery address exists or the CRM pool is unavailable.
 */
export async function lookupCrmDeliveryAddress(params: {
  accountId?: string | null;
  accountName?: string | null;
}): Promise<NamedPlaceAddress | null> {
  const crmPool = getAzureCrmPool();
  if (!crmPool) return null;

  try {
    let resolvedAccountId: string | null = null;
    const rawId = typeof params.accountId === "string" ? params.accountId.trim() : "";
    const rawName = typeof params.accountName === "string" ? params.accountName.trim() : "";

    if (rawId && UUID_RE.test(rawId)) {
      resolvedAccountId = rawId;
    } else if (rawName) {
      const acc = await crmPool.query<{ accountid: string }>(
        `select accountid::text as accountid
         from "crm"."account"
         where lower(trim(name)) = lower(trim($1))
         order by coalesce(statecode, 0) asc
         limit 1`,
        [rawName],
      );
      resolvedAccountId = acc.rows[0]?.accountid ?? null;
    }

    if (!resolvedAccountId) return null;

    const result = await crmPool.query<{
      city: string | null;
      state: string | null;
      postalCode: string | null;
    }>(
      `select
         nullif(trim(city), '') as "city",
         nullif(trim(stateorprovince), '') as "state",
         nullif(trim(postalcode), '') as "postalCode"
       from "crm"."vw_account_customeraddress"
       where parentid = $1::uuid
         and addresstypecode_label = 'Delivery'
       order by addressnumber asc nulls last
       limit 1`,
      [resolvedAccountId],
    );
    return result.rows[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolves Named Place when activating a proposal (Draft -> Active) from the Delivery Address.
 */
export async function resolveNamedPlaceOnActivate(params: {
  details: Record<string, unknown>;
  shippingAddress?: NamedPlaceAddress | null;
  customerCompany?: string | null;
}): Promise<string> {
  const direct = resolveNamedPlaceFromDelivery(params.details, params.shippingAddress, null);
  if (direct) return direct;

  const crmDelivery = await lookupCrmDeliveryAddress({
    accountId: typeof params.details.customerId === "string" ? params.details.customerId : null,
    accountName:
      (typeof params.details.customerCompany === "string" && params.details.customerCompany.trim())
        ? params.details.customerCompany
        : params.customerCompany,
  });
  return resolveNamedPlaceFromDelivery(params.details, params.shippingAddress, crmDelivery);
}
