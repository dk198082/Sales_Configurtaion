/**
 * Turns an accepted proposal into the records the app writes to F&O, and the checks that must pass first.
 * Pure: no database or network here, so every mapping rule is tested on its own (tests/fo-order.test.ts).
 *
 * Entities (checked against the F&O service contract):
 *   header  SalesOrderHeadersV2
 *   notes   SalesOrderHeaderDocumentAttachments   (from crm.quote_salesordernotes)
 *   files   SalesOrderHeaderDocumentAttachments   (the proposal's attachments, document type "SO File")
 *   charges TOSalesOrderHeaderChargeV2            (lines whose item is in FO_CHARGE_CODES)
 *   lines   SalesOrderLinesV3                     (every other non-Optional line)
 */

import { extractFoSalesOrder } from "./proposal-lock";

export const FO_ENTITIES = {
  header: "SalesOrderHeadersV2",
  notes: "SalesOrderHeaderDocumentAttachments",
  charges: "TOSalesOrderHeaderChargeV2",
  lines: "SalesOrderLinesV3",
  releasedProducts: "ReleasedProductsV2",
  customers: "CustomersV3",
  contactPersons: "ContactPersons",
} as const;

export type Region = "unitedStates" | "southAmerica" | "europeAsia" | "china";
const PRICE_LIST_REGION: Record<string, Region> = { us: "unitedStates", sa: "southAmerica", "eu-asia": "europeAsia", cn: "china" };

export type FoProposalItem = {
  itemNumber: string;
  displayItemNumber?: string;
  etoRequestNumber?: string;
  description: string;
  configurationCode: string | null;
  quantity: number;
  optional?: boolean;
  prices: { unitedStates: number | null; southAmerica: number | null; europeAsia: number | null; china: number | null; europeAsiaCurrency?: string | null };
  discount?: { type: "percent"; value: number } | { type: "amount"; value: number; currency: string };
  source?: { kind?: string; classification1?: string | null; classification3?: string | null } | null;
  itemCommGroup?: string | null;
  agencySalesPrice?: number | null;
  agencyFee?: number | null;
  agencyCommissionDiscount?: number | null;
  distributorDiscount?: boolean;
};

export type FoProposal = {
  id: number;
  /** d365fo.proposals.opportunityid (filled when the proposal is saved). */
  opportunityId?: string | null;
  proposalNumber: string;
  status: string;
  customerCompany: string;
  endUser: string | null;
  priceListId: string;
  quoteType: string | null;
  systemCount: number;
  items: FoProposalItem[];
  details: Record<string, unknown>;
  shipping: { street1: string | null; street2: string | null; street3: string | null; city: string | null; state: string | null; postalCode: string | null; country: string | null };
};

export type FoLookups = {
  /** crm.vw_proposal_opportunities: null when the opportunity is not found there. */
  opportunity: {
    additionalSupport: number | null; contactMapped: boolean | null; customerGroup: string | null;
    /** contact_ax_status and cf_contactnumber (the contact's number in F&O) from the same view. */
    contactAxStatus?: string | null; contactNumber?: string | null;
    /** Who was checked ("Bobby Tait <bt@…>"), the raw cf_mappedtoax value, where it was read, and why no contact. */
    contactLabel?: string | null; contactMappedRaw?: string | null; contactSource?: string | null; contactNote?: string | null;
    opportunityName?: string | null;
    contactNumberColumns?: string[];
  } | null;
  /**
   * The order's contact, read live from crm.contact (the contact selected on the proposal, else the
   * opportunity's contact). undefined = not looked up.
   */
  contact?: {
    source: "proposal" | "opportunity" | null; contactId: string | null; label: string | null;
    mapped: boolean; mappedRaw: string | null; number: string | null; numberColumn: string | null; problem: string | null;
  } | null;
  /** Why the opportunity row was not read (shown in the contact check). */
  opportunityNote?: string | null;
  /** Columns that view really has (so "not found" and "column missing" read differently). */
  opportunityColumns: { additionalSupport: boolean; contactMapped: boolean };
  /** d365fo.vw_sales_users personnel number of the Prepared By person. */
  personnelNumber: string | null;
  catalog: (itemNumber: string) => { sc1: string | null; sc2: string | null; sc3: string | null; commGroup: string | null; priceModel: string | null } | null;
  notes: { salesOrderNoteId: string; restrictions: string | null; details: string | null }[];
  /** Upper-cased item numbers released for this company in F&O; null when not looked up yet. */
  releasedItems: Set<string> | null;
  /**
   * The customer in F&O (CustomersV3 for the order's company): undefined = not looked up (F&O not set up or not
   * reached), null = no such customer account in that company.
   */
  foCustomer?: { customerGroupId: string | null; partyNumber?: string | null } | null;
  /**
   * The contact person cf_contactnumber names, in F&O (ContactPersons for the order's company): undefined = not
   * looked up, null = no such contact person in that company.
   */
  foContact?: { associatedPartyNumber: string | null; name: string | null; inactive: boolean } | null;
  /** FO_CHARGE_CODES: proposal item number → F&O charge code and description. */
  chargeCodes: Record<string, { code: string; description?: string }>;
  /** FO_REPAIR_LEVEL (TOLevel1..TOLevel5), optional. */
  repairLevel: string | null;
  /** FO_SALES_TYPE: the F&O order type (SalesType). Default "Journal"; "Sales" makes a normal sales order. */
  salesType?: string | null;
  /** The proposal's attachments; inBlob false = still in the old Replit storage (cannot be sent). */
  attachments: { id: number; fileName: string; sizeBytes: number; inBlob: boolean }[];
  /** FO_ATTACHMENT_TYPE (default "SO File") and FO_ATTACHMENT_RESTRICTION (default Internal). */
  attachmentType: string;
  attachmentRestriction: "Internal" | "External";
};

export type FoCheck = { id: string; ok: boolean; severity: "error" | "warning"; label: string; detail?: string };

export type FoPlanLine = { key: string; position: number; source: string; body: Record<string, unknown> };
export type FoPlan = {
  dataAreaId: string | null;
  currency: string | null;
  checks: FoCheck[];
  header: Record<string, unknown>;
  notes: { key: string; body: Record<string, unknown> }[];
  charges: { key: string; body: Record<string, unknown> }[];
  lines: FoPlanLine[];
  /** Body without the file content: the server adds Attachment (base64) when it sends each file. */
  files: { key: string; attachmentId: number; fileName: string; sizeBytes: number; body: Record<string, unknown> }[];
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function companyFor(code: unknown): string | null {
  const c = str(code).toUpperCase();
  const map: Record<string, string> = { US: "TOUS", UK: "TOUK", IN: "TOIN", CN: "TOCN", TOUS: "TOUS", TOUK: "TOUK", TOIN: "TOIN", TOCN: "TOCN" };
  return map[c] ?? null;
}

/** "EXW : Ex-Works" → "EXW"; anything mentioning Ex-Work → EXW. */
export function deliveryTermsCode(value: unknown): string {
  const v = str(value);
  if (/ex-?works?/i.test(v)) return "EXW";
  return v.split(":")[0]!.trim();
}

/** "2027-01-15" → "2027-01-15T12:00:00Z" (midday UTC, so no time zone moves the date). */
export function foDate(value: unknown): string | null {
  const v = str(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : null;
}

export function currencyOf(item: FoProposalItem, region: Region): string {
  if (region === "china") return "CNY";
  if (region === "europeAsia") return item.prices.europeAsiaCurrency || "USD";
  return "USD";
}

/** Same rule as the proposal (quote-discounts.ts): agency price when entered, discount per unit in cents. */
export function linePricing(item: FoProposalItem, region: Region) {
  const gross = typeof item.agencySalesPrice === "number" && item.agencySalesPrice > 0 ? item.agencySalesPrice : item.prices[region];
  if (gross === null || gross === undefined || !Number.isFinite(gross)) return null;
  const grossCents = Math.round(gross * 100);
  const d = item.discount;
  const discountCents = !d ? 0 : d.type === "percent" ? Math.round((grossCents * d.value) / 100) : Math.round(d.value * 100);
  const netCents = grossCents - discountCents;
  return { unitPrice: grossCents / 100, discountPerUnit: discountCents / 100, lineNet: (netCents * item.quantity) / 100 };
}

export function machineTypeOf(p: Pick<FoProposal, "quoteType" | "systemCount" | "items">): string {
  const qt = (p.quoteType ?? "").toLowerCase();
  const isSystem = qt.includes("system") || p.systemCount > 0 || p.items.some((i) => i.source?.kind === "machine");
  if (!isSystem) return "";
  const out: string[] = [];
  for (const i of p.items) {
    if (i.source?.kind !== "machine") continue;
    const label = [i.source.classification1?.trim(), i.source.classification3?.trim()].filter(Boolean).join(" ");
    if (label && !out.includes(label)) out.push(label);
  }
  return out.join(", ");
}

const isEto = (i: FoProposalItem) => i.source?.kind === "eto" || /^ETO-[1-6]$/i.test(i.itemNumber);

/** Item numbers to look up in F&O released products for one line, in order of preference. */
export function itemCandidates(item: FoProposalItem): string[] {
  // Every line, ETO lines included, uses the Item Number on the proposal line (an ETO line: ETO-1 … ETO-6, never
  // the ETO request number such as ETO-0010, which stays on the line only as its document number).
  return [item.itemNumber.trim()].filter(Boolean);
}

/** Lines that go to F&O (Optional lines never do), split into charges and order lines. */
/** Tinius Olsen fee items. Each is sent to F&O as a header charge, with the item number as the charge code. */
export const FEE_CHARGES: Record<string, string> = {
  "Fee-100": "Export Packing Charges",
  "Fee-110": "Document Charges",
  "Fee-150": "Certificate of Origin Charge",
  "Fee-200": "Inland Freight Charges",
  "Fee-210": "Freight Charges",
  "Fee-220": "Export Packing and Inland Freight Charges",
  "Fee-230": "Courier Charge for Documents",
  "Fee-250": "Packing Charge",
  "Fee-280": "Ancillary Freight Charge",
  "Fee-290": "Core Freight charges",
  "Fee-330": "Fuel surcharge",
  "Fee-340": "Handling Freight charges",
};

/**
 * Charge codes: only the fee items in the list above are header charges (charge code = item number).
 * Every other item, including service items such as SRVTO-Install, SRVTO-Comm_Calib, Fee-Calib, Fee-Train and
 * Fee-Rigging, is an order line and must be a released product in F&O. FO_CHARGE_CODES can override a code or
 * make another item a charge, e.g. {"Fee-110":"DOC"} or {"Fee-Freight":{"code":"FRT","description":"Freight"}}.
 */
export function buildChargeCodes(_itemNumbers: string[], overridesJson?: string, onBadJson?: () => void): FoLookups["chargeCodes"] {
  const out: FoLookups["chargeCodes"] = {};
  for (const [item, description] of Object.entries(FEE_CHARGES)) out[item.toUpperCase()] = { code: item, description };
  const raw = overridesJson?.trim();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string | { code?: string; description?: string }>;
      for (const [item, v] of Object.entries(parsed)) {
        const key = item.trim().toUpperCase();
        const code = typeof v === "string" ? v : v?.code;
        const description = (typeof v === "object" && v?.description) || out[key]?.description;
        if (key && code?.trim()) out[key] = { code: code.trim(), ...(description ? { description } : {}) };
      }
    } catch {
      onBadJson?.();
    }
  }
  return out;
}

const chargeFor = (chargeCodes: FoLookups["chargeCodes"], itemNumber: string) =>
  chargeCodes[itemNumber.trim().toUpperCase()] ?? chargeCodes[itemNumber.trim()];

export function orderedLines(items: FoProposalItem[], chargeCodes: FoLookups["chargeCodes"]) {
  const active = items.filter((i) => i.optional !== true);
  const isCharge = (i: FoProposalItem) => Boolean(chargeFor(chargeCodes, i.itemNumber));
  return { charges: active.filter(isCharge), lines: active.filter((i) => !isCharge(i)) };
}

/** Every item number to look up in F&O for this proposal. */
export function allItemCandidates(p: FoProposal, chargeCodes: FoLookups["chargeCodes"]): string[] {
  return [...new Set(orderedLines(p.items, chargeCodes).lines.flatMap(itemCandidates))];
}

/** Puts only fields that have a value, so F&O keeps its own defaults for the rest. */
function put(target: Record<string, unknown>, field: string, value: unknown) {
  if (value === null || value === undefined) return;
  if (typeof value === "string" && value.trim() === "") return;
  target[field] = typeof value === "string" ? value.trim() : value;
}

export function buildFoPlan(p: FoProposal, lk: FoLookups): FoPlan {
  const d = p.details;
  const checks: FoCheck[] = [];
  const check = (id: string, ok: boolean, label: string, detail?: string, severity: FoCheck["severity"] = "error") =>
    checks.push({ id, ok, severity, label, ...(ok || !detail ? {} : { detail }) });

  const dataAreaId = companyFor(d.companyCode);
  const region = PRICE_LIST_REGION[p.priceListId] ?? null;
  const isAgent = str(d.sellingEntity).toLowerCase() === "agent";

  // ── Proposal and customer ───────────────────────────────────────────────
  // Customer group: the CRM value (cf_customergroup..) when filled, else the customer's group in F&O.
  const customerGroup = str(lk.opportunity?.customerGroup) || str(lk.foCustomer?.customerGroupId) || null;
  // ContactPersonId: cf_contactnumber, sent only when F&O has that contact person for this customer (F&O refuses
  // any other value and stops the order); otherwise the order goes without it, with the contact's name, email
  // and phone, and a warning says why.
  // From crm.contact when that check ran (only a valid contact's number), else from the view.
  const contactNumber = lk.contact !== undefined
    ? (lk.contact && !lk.contact.problem && lk.contact.mapped ? str(lk.contact.number) : "")
    : str(lk.opportunity?.contactNumber);
  const customerParty = str(lk.foCustomer?.partyNumber);
  const fc = lk.foContact;
  const contactProblem = !contactNumber ? null
    : fc === undefined ? "it could not be checked in F&O"
      : fc === null ? `F&O has no contact person ${contactNumber} in ${dataAreaId ?? "this company"}`
        : fc.inactive ? `contact person ${contactNumber}${fc.name ? ` (${fc.name})` : ""} is inactive in F&O`
          : customerParty && str(fc.associatedPartyNumber) && str(fc.associatedPartyNumber) !== customerParty
            ? `contact person ${contactNumber}${fc.name ? ` (${fc.name})` : ""} belongs to party ${fc.associatedPartyNumber}, not to customer ${str(d.accountNumber)} (party ${customerParty})`
            : null;
  const contactPersonId = contactNumber && !contactProblem ? contactNumber : null;
  const linkedFoOrder = extractFoSalesOrder(d);
  check("status", p.status === "accepted", "Proposal is Accepted",
    p.status === "ordered"
      ? "Proposal is already Ordered. A new sales order cannot be created."
      : `Status is "${p.status}". Finalize & Accept the proposal first.`);
  if (linkedFoOrder) {
    const label = [linkedFoOrder.environment, linkedFoOrder.salesOrderNumber, linkedFoOrder.dataAreaId ? `· ${linkedFoOrder.dataAreaId}` : null]
      .filter(Boolean)
      .join(" ");
    check("already-ordered", false, "Proposal is not linked to an F&O sales order yet",
      `Already linked to F&O Sales Order ${label}. A new sales order cannot be created.`);
  }
  check("company", Boolean(dataAreaId), "Company (US / UK / IN / CN) is known",
    `Company code "${str(d.companyCode) || "empty"}" does not match TOUS, TOUK, TOIN or TOCN.`);
  check("customer", str(d.customerProspect).toLowerCase() === "customer" && Boolean(str(d.accountNumber)),
    "Customer exists in F&O (Customer with an account number)",
    str(d.customerProspect).toLowerCase() !== "customer"
      ? "The account is a Prospect. It must be created as a Customer in F&O first."
      : "No account number for this company.");
  if (lk.foCustomer === null && str(d.accountNumber) && dataAreaId) {
    check("customer-in-fo", false, `Customer ${str(d.accountNumber)} exists in F&O company ${dataAreaId}`,
      `F&O has no customer ${str(d.accountNumber)} in ${dataAreaId} (CustomersV3).`);
  }
  if (lk.foCustomer !== undefined || customerGroup) {
    check("customer-group", Boolean(customerGroup), "Customer group is known",
      `Empty in crm.vw_proposal_opportunities (cf_customergroup${str(d.companyCode).toUpperCase().replace(/^TO/, "").toLowerCase() || ".."})${lk.foCustomer ? " and on the customer in F&O" : ""}. F&O requires it on the order.`);
  } else {
    check("customer-group", false, "Customer group is known",
      "Empty in crm.vw_proposal_opportunities; it is read from the customer in F&O once F&O can be reached.", "warning");
  }
  check("delivery-address", d.shippingMappedToAx === true && Boolean(str(d.shippingLocationId)),
    "Delivery address is mapped to F&O",
    !str(d.shippingLocationId) ? "The selected Delivery address has no F&O location id (cf_axrecid)." : "The selected Delivery address is not mapped to AX (cf_mappedtoax is not Yes).");
  if (lk.contact !== undefined) {
    // The contact selected on the proposal (else the opportunity's contact), read live from crm.contact.
    const c = lk.contact;
    const who = c?.label ?? "The contact";
    const from = c?.source === "opportunity" ? " (the opportunity's contact; none is selected on the proposal)" : "";
    check("contact", Boolean(c && !c.problem && c.mapped && c.number), `Contact${c?.label ? ` ${c.label}` : ""} is mapped to F&O`,
      !c ? "The contact could not be read from crm.contact."
        : c.problem ? c.problem
          : !c.mapped ? `${who}${from}: not mapped to F&O in crm.contact (cf_mappedtoax is ${c.mappedRaw ?? "empty"}, must be True).`
            : `${who}${from}: ${c.numberColumn ?? "the contact number"} is empty in crm.contact for company ${dataAreaId ?? str(d.companyCode)}.`);
  } else if (!lk.opportunityColumns.contactMapped) {
    check("contact", false, "Contact is mapped to F&O", "crm.vw_proposal_opportunities has no contact-mapped column, so this could not be checked.", "warning");
  } else {
    const o = lk.opportunity;
    const who = o?.contactLabel ? `${o.contactLabel}: ` : "";
    const status = o?.contactAxStatus ? `, contact_ax_status ${o.contactAxStatus}` : "";
    const raw = o?.contactMappedRaw ? `"${o.contactMappedRaw}"` : "empty";
    check("contact", o?.contactMapped === true && Boolean(o.contactNumber), `Contact${o?.contactLabel ? ` ${o.contactLabel}` : ""} is mapped to F&O`,
      !o ? (lk.opportunityNote || "The proposal's opportunity was not found in crm.vw_proposal_opportunities.")
        : o.contactNote ? o.contactNote
          : o.contactMapped !== true ? `${who}not mapped to F&O (cf_mappedtoax is ${raw}${status}, read from ${o.contactSource ?? "CRM"}${o.opportunityName ? ` for opportunity ${o.opportunityName}` : ""}).`
            : `${who}no F&O contact number (${o.contactNumberColumns?.length ? o.contactNumberColumns.join(" and ") : "cf_contactnumber"} ${o.contactNumberColumns && o.contactNumberColumns.length > 1 ? "are" : "is"} empty${status}${o.contactSource ? `, read from ${o.contactSource}` : ""}).`);
  }
  const contactPhone = str(d.contactPhone) || str(d.contactMobile);
  const missingContact = [
    !str(d.contactName) && "Contact Name (DelContactName)",
    !str(d.contactEmail) && "Contact Email (TOCustomerDeliveryEmail)",
    !contactPhone && "Contact Phone / Mobile (TOPhone)",
  ].filter(Boolean);
  if (contactNumber && lk.foContact !== undefined) {
    check("contact-person", !contactProblem, `Contact person ${contactNumber} is a contact of the customer in F&O`,
      `Not sent as ContactPersonId: ${contactProblem}. The order is created without it; contact name, email and phone are still sent.`, "warning");
  }
  check("delivery-contact", missingContact.length === 0, "Delivery contact name, email and phone are filled",
    `Empty, so not sent to F&O: ${missingContact.join(", ")}. Fill them on the proposal's contact.`, "warning");
  check("requested-date", Boolean(foDate(d.requestedShipDate)), "Requested Ship Date is set", "Set it in Finalize & Accept or on the proposal.");
  // Optional since 24 Dec 2026 (no longer asked at Finalize & Accept): when empty, F&O's confirmed dates stay empty.
  check("confirmed-date", Boolean(foDate(d.confirmedShipDate)), "Confirmed Ship Date is set",
    "Not set, so ConfirmedShippingDate and ConfirmedReceiptDate stay empty in F&O (enter it on the proposal's Header if needed).", "warning");
  check("customer-reference", Boolean(str(d.customerReference)), "Customer Reference / RFQ (customer PO) is set",
    "PurchOrderFormNum will be empty in F&O.", "warning");
  check("sales-group", Boolean(str(d.salesGroup)), "Sales Group is set", "The order will have no commission sales group.", "warning");
  check("personnel", Boolean(lk.personnelNumber), "Prepared By has a personnel number (d365fo.vw_sales_users)",
    `No personnel number found for ${str(d.preparedByEmail) || str(d.preparedBy) || "the Prepared By person"}.`, "warning");
  if (lk.opportunityColumns.additionalSupport && lk.opportunity && lk.opportunity.additionalSupport === null) {
    check("additional-support", false, "Additional support is set", "Empty in crm.vw_proposal_opportunities; 0 is used.", "warning");
  }

  // ── Lines ────────────────────────────────────────────────────────────────
  const { charges: chargeItems, lines: lineItems } = orderedLines(p.items, lk.chargeCodes);
  check("has-lines", lineItems.length > 0, "At least one non-Optional line", "Every line is Optional or a charge.");
  check("price-list", Boolean(region), "Price list is known", `Price list "${p.priceListId}" is not US, SA, EU/Asia or CN.`);

  const currencies = new Set([...lineItems, ...chargeItems].map((i) => (region ? currencyOf(i, region) : "")));
  const currency = currencies.size === 1 ? [...currencies][0]! : null;
  check("currency", currencies.size <= 1, "One currency for the whole order",
    `Lines are in ${[...currencies].join(" and ")}. An F&O order has one currency.`);

  const noPrice = region ? [...lineItems, ...chargeItems].filter((i) => !linePricing(i, region)) : [];
  check("prices", noPrice.length === 0, "Every line has a price",
    `No price for: ${noPrice.map((i) => i.displayItemNumber || i.itemNumber).join(", ")}.`);

  const resolved = new Map<FoProposalItem, string | null>();
  if (lk.releasedItems) {
    const missing: string[] = [];
    for (const item of lineItems) {
      const hit = itemCandidates(item).find((c) => lk.releasedItems!.has(c.toUpperCase())) ?? null;
      resolved.set(item, hit);
      if (!hit) {
        const tried = itemCandidates(item);
        missing.push(`${item.displayItemNumber || item.itemNumber}${isEto(item) ? ` (ETO line: item ${tried.join(", ") || item.itemNumber} must be a released product)` : ""}`);
      }
    }
    check("items-released", missing.length === 0, `Every item is released in F&O for ${dataAreaId ?? "the company"}`,
      `Not released: ${missing.join("; ")}.`);
  }

  const additionalSupport = lk.opportunity?.additionalSupport ?? 0;

  // ── Header ───────────────────────────────────────────────────────────────
  const header: Record<string, unknown> = {};
  const s = p.shipping;
  put(header, "dataAreaId", dataAreaId);
  put(header, "DeliveryAddressStreet", [s.street1, s.street2, s.street3].map((v) => str(v)).filter(Boolean).join(" "));
  put(header, "DeliveryAddressCity", s.city);
  put(header, "DeliveryAddressStateId", s.state);
  put(header, "DeliveryAddressZipCode", s.postalCode);
  put(header, "DeliveryAddressCountryRegionId", s.country);
  put(header, "DeliveryAddressLocationId", d.shippingLocationId);
  put(header, "DeliveryAddressDescription", d.shippingAddressName);
  put(header, "RequestedReceiptDate", foDate(d.requestedShipDate));
  put(header, "RequestedShippingDate", foDate(d.requestedShipDate));
  put(header, "ConfirmedReceiptDate", foDate(d.confirmedShipDate));
  put(header, "ConfirmedShippingDate", foDate(d.confirmedShipDate));
  put(header, "OrderIDCRM", p.proposalNumber);
  put(header, "ScribeCRMKey", p.proposalNumber);
  put(header, "CRMQuoteNum", p.proposalNumber);
  put(header, "CustomersOrderReference", p.endUser ?? d.endUser);
  put(header, "PurchOrderFormNum", d.customerReference);
  put(header, "Email", d.contactEmail);
  put(header, "TOCustomerDeliveryEmail", d.contactEmail);
  put(header, "TOPhone", str(d.contactPhone) || str(d.contactMobile));
  put(header, "ContactPersonId", contactPersonId);
  put(header, "DelContactName", d.contactName);
  put(header, "SalesOrderPoolId", d.salesPool);
  put(header, "CommissionSalesRepresentativeGroupId", d.salesGroup);
  header.TOAdditionalSupport = additionalSupport;
  put(header, "InvoiceCustomerAccountNumber", d.accountNumber);
  put(header, "OrderingCustomerAccountNumber", d.accountNumber);
  put(header, "LanguageId", dataAreaId === "TOUK" ? "en-gb" : "en-us");
  header.AgencyOrder = isAgent ? "Yes" : "No";
  put(header, "DeliveryTermsCode", deliveryTermsCode(d.deliveryTerms));
  put(header, "CurrencyCode", currency);
  put(header, "OrderResponsiblePersonnelNumber", lk.personnelNumber);
  put(header, "ExportReason", d.namedPlace);
  put(header, "SalesOrderName", p.customerCompany);
  put(header, "CustGroup", customerGroup);
  put(header, "TOMachineType", machineTypeOf(p));
  header.CFSShopifyFlitsDiscount = 0;
  header.InReview = "Yes";
  // Order type: Journal by default (FO_SALES_TYPE), so F&O does not reserve stock or plan until it is changed to a
  // sales order there. Undefined (older callers) also means Journal.
  put(header, "SalesType", lk.salesType === undefined ? "Journal" : lk.salesType);
  header.TORMAPriority = "StandardPriority";

  // ── Notes ────────────────────────────────────────────────────────────────
  const notes = lk.notes
    .filter((n) => str(n.details) || str(n.salesOrderNoteId))
    .map((n) => {
      const body: Record<string, unknown> = {};
      put(body, "dataAreaId", dataAreaId);
      const r = str(n.restrictions).toLowerCase();
      body.AccessRestriction = r === "external" ? "External" : "Internal";
      put(body, "AttachmentDescription", p.proposalNumber);
      put(body, "Notes", n.details);
      body.Name = `RM Notes- ${str(n.salesOrderNoteId)}`;
      body.DocumentAttachmentTypeCode = "SO Note";
      return { key: body.Name as string, body };
    });

  // ── Files (proposal attachments) ─────────────────────────────────────────
  const notInBlob = lk.attachments.filter((a) => !a.inBlob);
  if (notInBlob.length) {
    check("files", false, "Every attachment can be sent", `Still in the old storage, not sent: ${notInBlob.map((a) => a.fileName).join(", ")}.`, "warning");
  }
  const files = lk.attachments.filter((a) => a.inBlob).map((a) => {
    const dot = a.fileName.lastIndexOf(".");
    const body: Record<string, unknown> = {};
    put(body, "dataAreaId", dataAreaId);
    body.DocumentAttachmentTypeCode = lk.attachmentType;
    body.AccessRestriction = lk.attachmentRestriction;
    put(body, "Name", dot > 0 ? a.fileName.slice(0, dot) : a.fileName);
    put(body, "FileName", a.fileName);
    put(body, "FileType", dot > 0 ? a.fileName.slice(dot + 1).toLowerCase() : "");
    // Marks the file so a retry can see it is already on the order.
    body.AttachmentDescription = `${p.proposalNumber} attachment ${a.id}`;
    return { key: `file-${a.id}`, attachmentId: a.id, fileName: a.fileName, sizeBytes: a.sizeBytes, body };
  });

  // ── Charges ──────────────────────────────────────────────────────────────
  const charges = chargeItems.map((item, i) => {
    const code = chargeFor(lk.chargeCodes, item.itemNumber)!;
    const pricing = region ? linePricing(item, region) : null;
    const body: Record<string, unknown> = {};
    put(body, "dataAreaId", dataAreaId);
    put(body, "SalesChargeCode", code.code);
    put(body, "ChargeDescription", code.description || item.description);
    put(body, "ChargeAccountingCurrencyCode", currency);
    body.FixedChargeAmount = pricing?.lineNet ?? 0;
    body.ChargeLineNumber = i + 1;
    body.WillInvoiceProcessingKeepCharge = "No";
    body.ChargeCategory = "Fixed";
    return { key: String(i + 1), body };
  });

  // ── Lines ────────────────────────────────────────────────────────────────
  const lines: FoPlanLine[] = lineItems.map((item, i) => {
    const position = i + 1;
    const pricing = region ? linePricing(item, region) : null;
    const cat = lk.catalog(item.itemNumber.trim());
    const itemNumber = resolved.get(item) ?? itemCandidates(item)[0] ?? item.itemNumber;
    const distributorPercent = item.distributorDiscount && item.discount?.type === "percent" ? item.discount.value : 0;
    const body: Record<string, unknown> = {};
    put(body, "dataAreaId", dataAreaId);
    put(body, "ItemNumber", itemNumber);
    put(body, "ItemDesc", item.description);
    body.OrderedSalesQuantity = item.quantity;
    put(body, "ProductConfigurationId", item.configurationCode);
    body.SalesPrice = pricing?.unitPrice ?? 0;
    body.ActiveSalesPrice = pricing?.unitPrice ?? 0;
    body.LineDiscountAmount = pricing?.discountPerUnit ?? 0;
    body.LineDiscountPercentage = 0;
    body.DistributorDiscount = distributorPercent;
    body.AgentCommPercent = isAgent ? (item.agencyCommissionDiscount ?? 0) : distributorPercent;
    body.AgentsComm = isAgent ? (item.agencyFee ?? 0) : 0;
    body.TOAdditionalSupport = additionalSupport;
    put(body, "ItemGroupId", cat?.sc1);
    put(body, "PackagingGroupId", cat?.sc2);
    put(body, "AKAPackagingGroupId", cat?.sc3);
    put(body, "CommissionGroup", cat?.commGroup ?? item.itemCommGroup);
    put(body, "ItemCommGroup", cat?.commGroup ?? item.itemCommGroup);
    put(body, "toPriceModelId", cat?.priceModel);
    put(body, "TORepairLevel", lk.repairLevel);
    // Marks the line so a retry can see which lines already reached F&O.
    body.CustomersLineNumber = position;
    return { key: String(position), position, source: item.displayItemNumber || item.itemNumber, body };
  });

  return { dataAreaId, currency, checks, header, notes, charges, lines, files };
}

/** Field names the app writes per entity (for the check against the F&O environment). */
export function writtenFields(plan: FoPlan): Record<keyof typeof FO_ENTITIES, string[]> {
  const keys = (rows: Record<string, unknown>[]) => [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return {
    header: keys([plan.header]),
    notes: keys([...plan.notes.map((n) => n.body), ...plan.files.map((f) => ({ ...f.body, Attachment: "" }))]),
    charges: keys(plan.charges.map((c) => c.body)),
    lines: keys(plan.lines.map((l) => l.body)),
    releasedProducts: ["dataAreaId", "ItemNumber"],
    customers: ["dataAreaId", "CustomerAccount", "CustomerGroupId", "PartyNumber"],
    contactPersons: ["dataAreaId", "ContactPersonId", "AssociatedPartyNumber", "ContactPersonName", "IsInactive"],
  };
}

export const blockingProblems = (plan: FoPlan) => plan.checks.filter((c) => !c.ok && c.severity === "error");
