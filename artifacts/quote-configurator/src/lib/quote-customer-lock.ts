import type { AccountAddress } from "./opportunities-api";
import type { QuoteDocumentDetails } from "./quote-document";
import type { ShippingAddress } from "./proposals-api";

export function isCustomerAccountProposal(
  customerProspect: string | null | undefined,
): boolean {
  return (customerProspect ?? "").trim().toLowerCase() === "customer";
}

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Find the account address matching the given address fields (and optional locationId).
 */
export function findMatchingAccountAddress(
  addresses: readonly AccountAddress[] | undefined,
  target: {
    locationId?: string | null;
    street1?: string | null;
    city?: string | null;
    postalCode?: string | null;
  },
): AccountAddress | null {
  if (!addresses || addresses.length === 0) return null;
  const loc = norm(target.locationId);
  if (loc) {
    const byLoc = addresses.find((a) => norm(a.locationId) === loc);
    if (byLoc) return byLoc;
  }
  const s1 = norm(target.street1);
  if (!s1) return null;
  const city = norm(target.city);
  const postal = norm(target.postalCode);
  const byFields = addresses.find(
    (a) =>
      norm(a.street1) === s1 &&
      (!city || norm(a.city) === city) &&
      (!postal || norm(a.postalCode) === postal),
  );
  return byFields ?? null;
}

/**
 * Resolve whether an address is mapped to AX (true / false / null).
 * Prefers the explicit boolean stored on the proposal when set, otherwise falls back
 * to matching the current address against the account's CRM addresses.
 */
export function resolveMappedToAx(
  storedMappedToAx: boolean | null | undefined,
  matchedAddress: AccountAddress | null,
): boolean | null {
  if (typeof storedMappedToAx === "boolean") return storedMappedToAx;
  if (matchedAddress && typeof matchedAddress.mappedToAx === "boolean") {
    return matchedAddress.mappedToAx;
  }
  return null;
}

export type CustomerLockState = {
  /** True when the Opportunity's account is a Customer (Customer/Prospect === "Customer"). */
  isCustomerAccount: boolean;
  /** Customer-linked fields (Customer Name, Customer/Prospect, Account Number) are non-editable. */
  lockCustomerFields: boolean;
  /** Contact-linked fields (Contact Name, Email, Phone) are non-editable; contact dropdown remains enabled. */
  lockContactFields: boolean;
  /** Resolved Mapped to AX status for Billing / Customer Address. */
  billingMappedToAx: boolean | null;
  /** Billing / Customer Address fields are non-editable when Customer + Mapped to AX is Yes; dropdown remains enabled. */
  lockBillingAddressFields: boolean;
  /** Resolved Mapped to AX status for Shipping Address. */
  shippingMappedToAx: boolean | null;
  /** Shipping Address fields are non-editable when Customer + Mapped to AX is Yes; dropdown remains enabled. */
  lockShippingAddressFields: boolean;
};

export function getCustomerLockState(params: {
  details: QuoteDocumentDetails;
  shipping?: ShippingAddress | null;
  accountAddresses?: readonly AccountAddress[];
}): CustomerLockState {
  const { details, shipping, accountAddresses } = params;
  const isCustomerAccount = isCustomerAccountProposal(details.customerProspect);

  const matchedBilling = findMatchingAccountAddress(accountAddresses, {
    locationId: details.billingLocationId,
    street1: details.addressStreet1,
    city: details.addressCity,
    postalCode: details.addressPostalCode,
  });
  const billingMappedToAx = resolveMappedToAx(details.billingMappedToAx, matchedBilling);

  const matchedShipping = shipping
    ? findMatchingAccountAddress(accountAddresses, {
        locationId: details.shippingLocationId,
        street1: shipping.street1,
        city: shipping.city,
        postalCode: shipping.postalCode,
      })
    : null;
  const shippingMappedToAx = resolveMappedToAx(details.shippingMappedToAx, matchedShipping);

  return {
    isCustomerAccount,
    lockCustomerFields: isCustomerAccount,
    lockContactFields: isCustomerAccount,
    billingMappedToAx,
    lockBillingAddressFields: isCustomerAccount && billingMappedToAx === true,
    shippingMappedToAx,
    lockShippingAddressFields: isCustomerAccount && shippingMappedToAx === true,
  };
}
