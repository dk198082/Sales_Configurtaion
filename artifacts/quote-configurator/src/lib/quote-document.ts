import type { QuoteItem } from "./quote-items";
import { quoteItemKey } from "./quote-items";
import { currencyFor, type RegionKey } from "./format";
import { effectiveUnitPrice, quoteDiscountError, type QuoteDiscount } from "./quote-discounts";
import { getReviewGroups, type QuoteReviewLayout } from "./quote-review-layout";

export type PaperSize = "letter" | "a4";

/** Header and commercial details entered for the printed quote. Never stored with templates. */
export type QuoteDocumentDetails = {
  quoteNumber: string;
  quoteDate: string;
  validUntil: string;
  customerReference: string;
  customerCompany: string;
  contactName: string;
  /** CRM contact id (crm.contact.contactid) when the contact was picked from CRM. */
  contactId?: string;
  contactEmail: string;
  contactPhone: string;
  customerAddress: string;
  billToAddress: string;
  addressStreet1: string;
  addressStreet2: string;
  addressStreet3: string;
  addressCity: string;
  addressState: string;
  addressPostalCode: string;
  addressCountry: string;
  shipMethod: string;
  namedPlace: string;
  endUser: string;
  preparedBy: string;
  preparedByEmail: string;
  preparedByPhone: string;
  paymentTerms: string;
  paymentMethod?: string;
  warrantyPeriod?: string;
  warrantyTerms?: string;
  shippingDocuments?: string[];
  bankDocument?: string;
  letterOfCredit?: string;
  deliveryTerms: string;
  leadTime: string;
  notes: string;
  paperSize: PaperSize;
  showDiscounts: boolean;
  showNetOnly?: boolean;
  printConfigline?: boolean;
  includeOptional: boolean;
  includeImages?: boolean;
  includeCommercialText?: boolean;
  opportunityId?: string;
  opportunityTopic?: string;
  sentFrom?: string;
  sentTo?: string;
  sentDate?: string;
  sentAt?: string;
  sentEmail?: {
    from?: string | null;
    to: string[];
    cc?: string[];
    subject?: string;
    body?: string;
    attachments?: string[];
    sentAt?: string;
    mode?: string;
  };
  customerId?: string;
  customerProspect?: string;
  sellingEntity?: string;
  companyCode?: string;
  accountNumber?: string;
  salesGroup?: string;
  accountTelephone1?: string;
  billingLocationId?: string;
  billingMappedToAx?: boolean | null;
  shippingLocationId?: string;
  shippingMappedToAx?: boolean | null;
  requestedShipDate?: string;
  confirmedShipDate?: string;
  salesPool?: SalesPoolValue;
};

export type SalesPoolValue = "System" | "Parts" | "";

/** Formats City, State, and Postal/Zip Code into a single Named Place string. */
export function formatNamedPlaceFromAddress(address: {
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}): string {
  return [address.city, address.state, address.postalCode]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0)
    .join(", ");
}

/**
 * Derives the Proposal's Sales Pool value:
 * - "System" when the proposal contains systems (systemCount > 0, system-grouped lines, machine lines, or New System type)
 * - "System" when the proposal is Software Only
 * - "Parts" when the proposal is for Parts or Tooling/Accessories (or other non-system, non-software-only items)
 */
export function deriveSalesPool(input: {
  quoteType?: string | null;
  systemCount?: number | null;
  items?: ReadonlyArray<{ systemNumber?: number | null; source?: { kind?: string } | null }> | null;
}): SalesPoolValue {
  const qt = (input.quoteType ?? "").trim().toLowerCase();
  const items = Array.isArray(input.items) ? input.items : [];
  const hasSystems =
    (typeof input.systemCount === "number" && input.systemCount > 0) ||
    qt.includes("system") ||
    items.some((item) => item.systemNumber != null || item.source?.kind === "machine");
  if (hasSystems) return "System";

  const isSoftwareOnly =
    qt.includes("software") ||
    (items.length > 0 && items.every((item) => item.source?.kind === "software"));
  if (isSoftwareOnly) return "System";

  if (qt.includes("tooling") || qt.includes("accessor") || qt.includes("part") || items.length > 0) {
    return "Parts";
  }

  return "";
}

export const QUOTE_DOCUMENT_STORAGE_KEY = "to-quote:document:v1";

export const SHIP_METHOD_OPTIONS = ["Air", "Sea", "Road"] as const;
export const DELIVERY_TERMS_OPTIONS = [
  "3RD : Third Party Shipper",
  "CIP : Carriage and Insurance Paid To",
  "DAP : Delivery at Place",
  "DDP : Delivered Duty Paid",
  "EXW : Ex-Works",
] as const;
export const PAYMENT_TERMS_OPTIONS = [
  "Net 30 Days",
  "Net 45 Days",
  "Net 60 Days",
  "Cash in Advance",
] as const;

export const DEFAULT_WARRANTY_PERIOD = "1 year warranty (Standard)";

export const WARRANTY_PERIOD_OPTIONS = [
  {
    value: "1 year warranty (Standard)",
    label: "1 year warranty (Standard)",
    description: "1 year warranty (Standard)",
    months: 12,
  },
  {
    value: "18 Month ( Limited Items- Consult office before Using)",
    label: "18 Month ( Limited Items- Consult office before Using)",
    description: null,
    months: 18,
  },
] as const;

export function warrantyPeriodMonths(warrantyPeriod?: string | null): number {
  const value = (warrantyPeriod ?? "").trim().toLowerCase();
  if (value.includes("18")) return 18;
  return 12;
}

export const WARRANTY_TERMS_OPTIONS = [
  "Tinius Olsen TMC",
  "Tinius Olsen Ltd",
  "Tinius Olsen India",
  "Tinius Olsen Shanghai",
] as const;

export function warrantyTermsFromUsUkIn(usukin: string | number | null | undefined): string {
  const norm = String(usukin ?? "").trim().toUpperCase();
  const map: Record<string, string> = {
    US: "Tinius Olsen TMC",
    TOUS: "Tinius Olsen TMC",
    UK: "Tinius Olsen Ltd",
    TOUK: "Tinius Olsen Ltd",
    IN: "Tinius Olsen India",
    TOIN: "Tinius Olsen India",
    CN: "Tinius Olsen Shanghai",
    TOCN: "Tinius Olsen Shanghai",
  };
  return map[norm] ?? "";
}

export const SHIPPING_DOCUMENT_NONE = "None";

export const SHIPPING_DOCUMENT_OPTIONS = [
  "Certificate of Origin (issued by T.O.)",
  "Certificate of Origin (Issued by Chamber of Commerce)",
  "Certificate of Quantity",
  "Certificate of Quality",
  "Certificate of Weight",
  "Certificate of Conformity",
  "Certificate of Inspection",
  "Certificate of Packing",
  "Certificate of Euro1",
  "Other Than listed",
  "NAFTA",
  "Export License Required",
  "Legalization of documents",
  SHIPPING_DOCUMENT_NONE,
] as const;

export function normalizeShippingDocuments(values: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(values) || values.length === 0) return [SHIPPING_DOCUMENT_NONE];
  const cleaned = values.map((v) => String(v).trim()).filter(Boolean);
  if (cleaned.length === 0) return [SHIPPING_DOCUMENT_NONE];
  const withoutNone = cleaned.filter((v) => v !== SHIPPING_DOCUMENT_NONE);
  if (withoutNone.length > 0) return [...new Set(withoutNone)];
  return [SHIPPING_DOCUMENT_NONE];
}

export function toggleShippingDocument(current: readonly string[] | null | undefined, option: string): string[] {
  const normalized = normalizeShippingDocuments(current);
  if (option === SHIPPING_DOCUMENT_NONE) {
    return [SHIPPING_DOCUMENT_NONE];
  }
  const withoutNone = normalized.filter((v) => v !== SHIPPING_DOCUMENT_NONE);
  if (withoutNone.includes(option)) {
    const remaining = withoutNone.filter((v) => v !== option);
    return remaining.length ? remaining : [SHIPPING_DOCUMENT_NONE];
  }
  return [...withoutNone, option];
}

export const DEFAULT_BANK_DOCUMENT = "None";

export const BANK_DOCUMENT_OPTIONS = [
  "TO TMC Account",
  "TO LTD Account",
  "TO LTD Account (Euro)",
  "TO LTD Account (USD)",
  "TO IN Account (USD)",
  "TO IN Account (GBP)",
  "TO IN Account (INR)",
  "TO China Account",
  "None",
] as const;

export const BANK_DOCUMENT_DETAILS: Record<string, string> = {
  "TO TMC Account": [
    "TINIUS OLSEN BANK DETAILS",
    "Bank Name: Provident Bank",
    "Lockbox: PO Box 40120, Newark, NJ 07101, United States of America",
    "Account Name: TINIUS OLSEN TESTING MACHINE COMPANY",
    "Account No: 4767228972",
    "ABA No: 221272303",
    "S.W.I.F.T. No: PRNDUS33XXX",
  ].join("\n"),
  "TO LTD Account": [
    "Bank Details are: NATIONAL WESTMINSTER BANK PLC.",
    "Addiscombe Branch",
    "209 Lower Addiscombe Road",
    "CROYDON, Surrey, CR0 6RB, U.K.",
    "Account Name: TINIUS OLSEN LIMITED - No 1 A/C",
    "Sort Code: 60.01.04",
    "A/C No: 33850763",
    "Tariff No: 902480910",
    "VAT No: GB 218 175 957",
    "Swift Code: NWB KGB 2L XXX",
    "IBAN No: GB97 NWBK 6001 0433 8507 63",
    "Swift/BIC Code: NWBKGB2L",
    "EMAIL ADDRESS FOR SENDING REMITTANCE ADVICE DETAILS: Joanne.Brake-Whitley@Tiniusolsen.co.uk",
  ].join("\n"),
  "TO LTD Account (Euro)": [
    "TINIUS OLSEN BANK DETAILS",
    "Tinius Olsen Limited",
    "Bank Details are: NATIONAL WESTMINSTER BANK PLC.",
    "Addiscombe Branch",
    "209 Lower Addiscombe Road",
    "CROYDON, Surrey, CR0 6RB, U.K.",
    "Account Name: TINIUS OLSEN LIMITED",
    "Sort Code: 60-01-04",
    "A/C No: 140/01/03307360",
    "Tariff No: 902480910",
    "Swift Code: NXBGBLBK-USD01",
    "IBAN No: GB57 NWBK 6073 0103307360",
  ].join("\n"),
  "TO LTD Account (USD)": [
    "TINIUS OLSEN BANK DETAILS",
    "Tinius Olsen Limited",
    "Bank Details are: NATWEST PLC",
    "209 LOWER ADDISCOMBE ROAD, CROYDON, CRO 6RB",
    "NATIONAL WESTMINSTER PLC",
    "Account Name: TINIUS OLSEN LIMITED",
    "Sort Code: 60-01-04",
    "A/C No: 550/00/06877516",
    "Swift Code: NWBKGB2L",
    "IBAN No: GB80 NWBK 6072 0406 8775 16",
  ].join("\n"),
  "TO IN Account (USD)": [
    "TINIUS OLSEN BANK DETAILS",
    "BENEFICIARY BANK NAME: ICICI Bank Ltd",
    "A/C No.: 348806000009",
    "BENEFICIARY BANK ADDRESS: Citi Bank, NA, New Delhi",
    "CITY: Greater Noida",
    "STATE/PROVINCE: Uttar Pradesh",
    "COUNTRY: INDIA",
    "SWIFT CODE / IFSC: ICICINBBCTS",
    "ABA CODE:",
    "Beneficiary Full Name and Address:",
    "Tinius Olsen India PVT Ltd",
    "J3 SDF, NSEZ, Noida, Phase II, Uttar Pradesh 201 305, IN",
    "Telephone: +91 1204525701",
    "Facsimile: +91 1204525711",
  ].join("\n"),
  "TO IN Account (GBP)": [
    "TINIUS OLSEN BANK DETAILS",
    "BENEFICIARY BANK NAME: ICICI Bank Ltd",
    "A/C No.: 348806000008",
    "BENEFICIARY BANK ADDRESS: Citi Bank, NA, New Delhi",
    "CITY: Greater Noida",
    "STATE/PROVINCE: Uttar Pradesh",
    "COUNTRY: INDIA",
    "SWIFT CODE / IFSC: ICICINBBCTS",
    "IBAN No.: N/A",
    "Beneficiary Full Name and Address:",
    "Tinius Olsen India PVT Ltd",
    "J3 SDF, NSEZ, Noida, Phase II, Uttar Pradesh 201 305, IN",
    "Telephone: +91 1204525701",
    "Facsimile: +91 1204525711",
  ].join("\n"),
  "TO IN Account (INR)": [
    "TINIUS OLSEN BANK DETAILS",
    "BENEFICIARY BANK NAME: ICICI Bank Ltd",
    "A/C No.: 348805003459",
    "BENEFICIARY BANK ADDRESS: ICICI Bank Ltd, NOIDA",
    "CITY: NOIDA",
    "STATE/PROVINCE: Uttar Pradesh",
    "COUNTRY: INDIA",
    "SWIFT CODE / IFSC: ICICINBBCTS / ICIC0003488",
    "AD CODE: 6390034",
    "Beneficiary Full Name and Address:",
    "Tinius Olsen India PVT Ltd",
    "J3 SDF, NSEZ, Noida, Phase II, Uttar Pradesh 201 305, IN",
    "Telephone: +91 1204525701",
    "Facsimile: +91 1204525711",
  ].join("\n"),
};

export const DEFAULT_LETTER_OF_CREDIT = "None";

export const LETTER_OF_CREDIT_OPTIONS = [
  "Letter of Credit methods for TO Ltd",
  "Letter of Credit methods for TO TMC",
  "Letter of Credit methods for TO India",
  "None",
] as const;

export function isLcPaymentTerm(paymentTerms: string | number | null | undefined): boolean {
  const norm = String(paymentTerms ?? "").trim();
  if (!norm) return false;
  return /\b(l\.?\/?c\.?(?:\d+)?|letter\s+of\s+credit)\b/i.test(norm);
}

export function letterOfCreditFromPaymentAndUsUkIn(
  paymentTerms: string | number | null | undefined,
  usukin: string | number | null | undefined,
  currency?: string | null,
): string {
  if (!isLcPaymentTerm(paymentTerms)) return DEFAULT_LETTER_OF_CREDIT;
  const norm = String(usukin ?? "").trim().toUpperCase();
  const map: Record<string, string> = {
    US: "Letter of Credit methods for TO TMC",
    TOUS: "Letter of Credit methods for TO TMC",
    UK: "Letter of Credit methods for TO Ltd",
    TOUK: "Letter of Credit methods for TO Ltd",
    IN: "Letter of Credit methods for TO India",
    TOIN: "Letter of Credit methods for TO India",
  };
  if (map[norm]) return map[norm];

  // Fallback by proposal currency when usukin / company code is not set
  const cur = String(currency ?? "").trim().toUpperCase();
  if (cur === "GBP" || cur === "EUR") return "Letter of Credit methods for TO Ltd";
  if (cur === "INR") return "Letter of Credit methods for TO India";
  if (cur === "USD") return "Letter of Credit methods for TO TMC";
  return DEFAULT_LETTER_OF_CREDIT;
}

function currencyDisplayName(currency: string): string {
  switch (currency.trim().toUpperCase()) {
    case "USD":
      return "US Dollars (USD)";
    case "GBP":
      return "Pound Sterling (GBP)";
    case "EUR":
      return "Euros (EUR)";
    case "INR":
      return "Indian Rupees (INR)";
    case "CNY":
      return "Chinese Yuan (CNY)";
    default:
      return currency.trim().toUpperCase();
  }
}

/**
 * Resolves the Letter of Credit procedure title and currency-adjusted body for the Proposal Report.
 * Triggers when Payment Terms is LC (auto-resolving from usukin + currency), or when an explicit
 * non-"None" Letter of Credit option is selected.
 */
export function resolveLetterOfCreditForReport(params: {
  letterOfCredit?: string | null;
  paymentTerms?: string | null;
  usukin?: string | null;
  currency?: string | null;
}): { option: string; body: string; currency: string | null } | null {
  const explicit = (params.letterOfCredit ?? "").trim();
  const cur = (params.currency ?? "").trim().toUpperCase() || null;

  let option = "";
  if (explicit && explicit !== DEFAULT_LETTER_OF_CREDIT && LETTER_OF_CREDIT_DETAILS[explicit]) {
    option = explicit;
  } else if (isLcPaymentTerm(params.paymentTerms)) {
    const resolved = letterOfCreditFromPaymentAndUsUkIn(params.paymentTerms, params.usukin, cur);
    if (resolved !== DEFAULT_LETTER_OF_CREDIT && LETTER_OF_CREDIT_DETAILS[resolved]) {
      option = resolved;
    }
  }

  if (!option) return null;
  let body = LETTER_OF_CREDIT_DETAILS[option] ?? "";
  if (cur) {
    const curLabel = currencyDisplayName(cur);
    if (option === "Letter of Credit methods for TO Ltd") {
      body = body.replace(
        "All payments to be made in Sterling",
        `All payments to be made in ${curLabel}`,
      );
    } else if (option === "Letter of Credit methods for TO TMC") {
      body = body.replace(
        "The credit is to be payable in US dollars in the amount shown as the total in the quote.",
        `The credit is to be payable in ${curLabel} in the amount shown as the total in the quote.`,
      );
    } else if (option === "Letter of Credit methods for TO India") {
      body = body.replace(
        "CURRENCY: Pound Sterling",
        `CURRENCY: ${curLabel}`,
      );
    }
  }

  return { option, body, currency: cur };
}

export const LETTER_OF_CREDIT_DETAILS: Record<string, string> = {
  "Letter of Credit methods for TO TMC": [
    "Documentary Letter of Credit Procedures",
    "",
    "All documentary credits to be issued in accordance with the following terms and conditions, and subject to the Uniform Customs and Practices for Documentary Credits, ICC Publication 500.",
    "",
    "The letter of credit must be irrevocable.",
    "",
    "The credit is to be advised through: -",
    "",
    "Provident Bank",
    "PO Box 40120,",
    "Newark, NJ 07101,",
    "United States of America",
    "",
    "ABA# 221272303",
    "Via SWIFT PRNDUS33XXX",
    "",
    "The credit is to be freely negotiable and payable in the USA.",
    "",
    "The beneficiary is to be shown as Tinius Olsen Testing Machine Co., Inc.",
    "",
    "Name and full address of the opener must appear on the documentary credit.",
    "",
    "The credit is to be payable in US dollars in the amount shown as the total in the quote.",
    "",
    "The credit is to be payable upon presentation of a draft and documents at the counters of the above-mentioned bank and against at sight.",
    "",
    "The credit is to be transferable.",
    "",
    "The applicant should pay for all bank charges both inside opener’s country and outside.",
    "",
    "Partial shipments should be permitted and trans-shipment must be allowed.",
    "",
    "Unless a nominated forwarder is stated on the L/C do not state any prohibitions to carriers or forwarders.",
    "",
    "Please ensure before opening the L/C that the expiry date always be at least 21 days after the shipping date, and the L/C should indicate that documents should be presented within 21 days of the shipping date.",
    "",
    "Beneficiary Full Name and Address",
    "",
    "TINIUS OLSEN TESTING MACHINE CO. INC. 1065 Easton Road, Horsham",
    "PA 19044",
    "USA",
    "Telephone: +1 215 675 7100",
    "Facsimile: +1 215 441 0899",
  ].join("\n"),
  "Letter of Credit methods for TO Ltd": [
    "Documentary Letter of Credit Procedures",
    "",
    "All documentary credits to be advised and paid by a bank registered in England. This should normally be the:-",
    "National Westminster Bank PLC",
    "Documentary Letter of Credit Centre",
    "PO Box 359, 7th Floor",
    "1 Hardman Boulevard",
    "Manchester M3 3AQ",
    "",
    "(Please note, some banks charge an advising fee before passing onto the National Westminster Bank to advise which incurs additional charges, therefore please ensure only one Advising bank in England is used).",
    "",
    "All payments to be made in Sterling",
    "",
    "Payment by Bank Transfer should always be allowed (Banks sometimes indicate 'not allowed', therefore please check this with your bank before opening the L/C as this will delay payment).",
    "",
    "All payments to be made at sight against documents presented in England. (Please do not allow the Issuing bank to request sight before payment in the country of issue. The Issuing bank should not request documents to be sent by courier as this also increases bank charges. If the bank indicates that this is necessary, please add £30 to the value of the Letter of Credit).",
    "",
    "All bank charges including the U.K. should be paid for by the Opener/ Applicant/Buyer and not that of the Beneficiary (i.e. Tinius Olsen Ltd.).",
    "",
    "Please also ensure that any amendment bank charges (if applicable) are for the Opener/Applicant/Buyer and not for Beneficiary i.e. Tinius Olsen Ltd. (except when an extension to the already approved shipping date requires amending, providing this amendment is not due to an error caused by the Opener).",
    "",
    "Name and full address of the Opener must appear on the Documentary Credit (if this is not shown, it is impossible to deliver the goods).",
    "",
    "Goods description should be kept to a minimum. (This reduces spelling and description errors).",
    "",
    "Transhipment must be allowed.",
    "",
    "Shipping date and Expiry date",
    "Please ensure before opening the Letter of Credit that the expiry date should always be at least 21 days after the shipping date, and the L/C should indicate that documents should be presented within 21 days of the shipping date. (Quite often only a few days are specified and this causes problems with getting the documents to the bank after the shipping date on time!).",
    "",
    "Beneficiary Full Name and Address",
    "",
    "Tinius Olsen Ltd",
    "6 Perrywood Business Park",
    "Honeycrock Lane, Salfords",
    "Redhill, Surrey RH1 5DZ",
    "U.K.",
    "Tel +44 1737 765001",
    "Fax +441737 764765",
  ].join("\n"),
  "Letter of Credit methods for TO India": [
    "Documentary Letter of Credit Procedures",
    "All documentary credits to be issued in accordance with the following terms and conditions, and subject to the Uniform Customs and Practices for Documentary Credits, ICC Publication 500.",
    "",
    "The letter of credit must be irrevocable.",
    "",
    "The credit is to be advised through:",
    "",
    "BENEFICIARY BANK NAME: CITI BANK",
    "A/C No.: 0710983232",
    "BENEFICIARY BANK ADDRESS: Citi Bank, NA, New Delhi",
    "CITY: NEW DELHI",
    "STATE/PROVINCE: DELHI",
    "COUNTRY: INDIA",
    "SWIFT CODE / IFSC: CITIINBX",
    "IBAN No.: GB90CITI18500800600091",
    "",
    "Please Note:- If your bank not listed with CITI Bank then please use below information for transfer the fund.",
    "",
    "Instructions For Telegraphic Transfer of funds for CRS to ACCS with CITI Bank India",
    "",
    "Please transfer in MT 103 format, -------------------------------------- (currency & Amount) on ------------------ (date) by order of ------------------------------------- (sender's name) to CITI bank, London (name of CITI Bank overseas branch as mentioned below) for credit of CITI Bank, NA New Delhi (city name), favoring M/s Tinius Olsen India Pvt. Ltd. (beneficiary's name) for credit to GCB Customer savings/current A/C no. 710983232(beneficiary a/c no.) the purpose of remittance is---------.",
    "CURRENCY: Pound Sterling",
    "CITI Bank BRANCH: London",
    "NOSTRO A/C No.: 600091",
    "SWIFT CODE: CITIGB2L",
    "",
    "The credit is to be freely negotiable and payable in India.",
    "",
    "The beneficiary is to be shown as Tinius Olsen India PVT Ltd.",
    "",
    "Name and full address of the opener must appear on the documentary credit.",
    "",
    "The credit is to be payable in the currency and amount shown as the total in the quote.",
    "",
    "The credit is to be payable upon presentation of a draft and documents at the counters of the above-mentioned bank and against at sight.",
    "",
    "The credit is to be transferable.",
    "",
    "The applicant should pay for all bank charges both inside opener’s country and outside.",
    "",
    "Partial shipments should be permitted and trans-shipment must be allowed.",
    "",
    "Unless a nominated forwarder is stated on the L/C do not state any prohibitions to carriers or forwarders.",
    "",
    "Please ensure before opening the L/C that the expiry date always be at least 21 days after the shipping date, and the L/C should indicate that documents should be presented within 21 days of the shipping date.",
    "",
    "Beneficiary Full Name and Address:",
    "",
    "Tinius Olsen India PVT Ltd",
    "J3 SDF, NSEZ",
    "Noida, Phase II",
    "Uttar Pradesh 201 305, IN",
    "Telephone: +91 1204525701",
    "Facsimile: +91 1204525711",
  ].join("\n"),
};

const TEXT_FIELDS = ["quoteNumber", "quoteDate", "validUntil", "customerReference", "customerCompany", "contactName", "contactEmail",
  "contactPhone", "customerAddress", "billToAddress", "addressStreet1", "addressStreet2", "addressStreet3",
  "addressCity", "addressState", "addressPostalCode", "addressCountry", "shipMethod", "namedPlace", "endUser",
  "preparedBy", "preparedByEmail", "preparedByPhone", "paymentTerms", "deliveryTerms", "leadTime", "notes"] as const;

/** Combine structured address fields into printable lines, falling back to legacy free-text addresses. */
export function formatCustomerAddress(details: Pick<QuoteDocumentDetails,
  "addressStreet1" | "addressStreet2" | "addressStreet3" | "addressCity" | "addressState" | "addressPostalCode" | "addressCountry" | "billToAddress"
>): string {
  const streetLines = [details.addressStreet1, details.addressStreet2, details.addressStreet3]
    .map((line) => line.trim())
    .filter(Boolean);
  const city = details.addressCity.trim();
  const state = details.addressState.trim();
  const postal = details.addressPostalCode.trim();
  const cityState = city && state ? `${city}, ${state}` : city || state;
  const locality = [cityState, postal].filter(Boolean).join(" ");
  const country = details.addressCountry.trim();
  const structured = [...streetLines, ...(locality ? [locality] : []), ...(country ? [country] : [])];
  if (structured.length) return structured.join("\n");
  return details.billToAddress.trim();
}

/** Random rather than sequential: draft numbers can be created in independent browsers. */
export function generateQuoteNumber(_today = new Date(), id = crypto.randomUUID()): string {
  return `P-${id.replaceAll("-", "").slice(0, 10).toUpperCase()}`;
}

export function generateDraftNumber(today = new Date(), id = crypto.randomUUID()): string {
  return `DRAFT-${today.getFullYear()}-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

export function isDraftNumber(value: string | null | undefined): boolean {
  return /^DRAFT-/i.test((value ?? "").trim());
}

export const DRAFT_PROPOSAL_ID_STORAGE_KEY = "to-quote:draft-proposal-id:v1";

const isoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function defaultQuoteDocumentDetails(today = new Date(), paperSize: PaperSize = "letter"): QuoteDocumentDetails {
  const valid = new Date(today);
  valid.setDate(valid.getDate() + 30);
  return {
    quoteNumber: "", quoteDate: isoDate(today), validUntil: isoDate(valid), customerReference: "",
    customerCompany: "", contactName: "", contactEmail: "", contactPhone: "", customerAddress: "",
    billToAddress: "", addressStreet1: "", addressStreet2: "", addressStreet3: "",
    addressCity: "", addressState: "", addressPostalCode: "", addressCountry: "",
    shipMethod: "", namedPlace: "", endUser: "",
    preparedBy: "", preparedByEmail: "", preparedByPhone: "", paymentTerms: "", warrantyPeriod: DEFAULT_WARRANTY_PERIOD, warrantyTerms: "", shippingDocuments: [SHIPPING_DOCUMENT_NONE], bankDocument: DEFAULT_BANK_DOCUMENT, letterOfCredit: DEFAULT_LETTER_OF_CREDIT, deliveryTerms: "", leadTime: "", notes: "",
    requestedShipDate: "", confirmedShipDate: "",
    paperSize, showDiscounts: true, showNetOnly: false, printConfigline: true, includeOptional: true, includeImages: true, includeCommercialText: true,
  };
}

/** Restore saved details; malformed storage is ignored rather than producing a partial header. */
export function readQuoteDocumentDetails(raw: string | null, fallback: QuoteDocumentDetails): QuoteDocumentDetails {
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return fallback;
    const next = { ...fallback };
    for (const field of TEXT_FIELDS) if (typeof value[field] === "string") next[field] = value[field];
    // Preserve previously entered customer addresses when adopting separate billing/shipping fields.
    if (typeof value.billToAddress !== "string" && typeof value.customerAddress === "string") next.billToAddress = value.customerAddress;
    if (value.paperSize === "letter" || value.paperSize === "a4") next.paperSize = value.paperSize;
    if (typeof value.showDiscounts === "boolean") next.showDiscounts = value.showDiscounts;
    if (typeof value.showNetOnly === "boolean") next.showNetOnly = value.showNetOnly;
    if (typeof value.printConfigline === "boolean") next.printConfigline = value.printConfigline;
    if (typeof value.includeOptional === "boolean") next.includeOptional = value.includeOptional;
    if (typeof value.includeImages === "boolean") next.includeImages = value.includeImages;
    if (typeof value.includeCommercialText === "boolean") next.includeCommercialText = value.includeCommercialText;
    if (typeof value.opportunityId === "string" && value.opportunityId.trim()) next.opportunityId = value.opportunityId;
    if (typeof value.opportunityTopic === "string" && value.opportunityTopic.trim()) next.opportunityTopic = value.opportunityTopic;
    if (typeof value.customerId === "string" && value.customerId.trim()) next.customerId = value.customerId;
    if (typeof value.customerProspect === "string" && value.customerProspect.trim()) next.customerProspect = value.customerProspect;
    if (typeof value.paymentMethod === "string") next.paymentMethod = value.paymentMethod;
    if (typeof value.warrantyPeriod === "string" && value.warrantyPeriod.trim()) next.warrantyPeriod = value.warrantyPeriod.trim();
    if (typeof value.warrantyTerms === "string" && value.warrantyTerms.trim()) {
      next.warrantyTerms = value.warrantyTerms.trim();
    } else if (typeof value.companyCode === "string" && value.companyCode.trim()) {
      const derived = warrantyTermsFromUsUkIn(value.companyCode);
      if (derived) next.warrantyTerms = derived;
    }
    if (Array.isArray(value.shippingDocuments)) {
      next.shippingDocuments = normalizeShippingDocuments(value.shippingDocuments);
    }
    if (typeof value.bankDocument === "string" && value.bankDocument.trim()) {
      next.bankDocument = value.bankDocument.trim();
    }
    if (typeof value.letterOfCredit === "string" && value.letterOfCredit.trim()) {
      next.letterOfCredit = value.letterOfCredit.trim();
    }
    if (typeof value.sellingEntity === "string" && value.sellingEntity.trim()) next.sellingEntity = value.sellingEntity;
    if (typeof value.companyCode === "string" && value.companyCode.trim()) next.companyCode = value.companyCode;
    if (typeof value.accountNumber === "string" && value.accountNumber.trim()) next.accountNumber = value.accountNumber;
    if (typeof value.salesGroup === "string" && value.salesGroup.trim()) next.salesGroup = value.salesGroup;
    if (typeof value.accountTelephone1 === "string" && value.accountTelephone1.trim()) next.accountTelephone1 = value.accountTelephone1;
    if (typeof value.billingLocationId === "string") next.billingLocationId = value.billingLocationId;
    if (typeof value.billingMappedToAx === "boolean" || value.billingMappedToAx === null) next.billingMappedToAx = value.billingMappedToAx;
    if (typeof value.shippingLocationId === "string") next.shippingLocationId = value.shippingLocationId;
    if (typeof value.shippingMappedToAx === "boolean" || value.shippingMappedToAx === null) next.shippingMappedToAx = value.shippingMappedToAx;
    if (typeof value.requestedShipDate === "string") next.requestedShipDate = value.requestedShipDate.trim();
    if (typeof value.confirmedShipDate === "string") next.confirmedShipDate = value.confirmedShipDate.trim();
    if (typeof value.sentTo === "string" && value.sentTo.trim()) next.sentTo = value.sentTo.trim();
    if (typeof value.sentDate === "string" && value.sentDate.trim()) next.sentDate = value.sentDate.trim();
    return next;
  } catch { return fallback; }
}

export function quoteDocumentDetailsErrors(details: QuoteDocumentDetails): Partial<Record<keyof QuoteDocumentDetails, string>> {
  const errors: Partial<Record<keyof QuoteDocumentDetails, string>> = {};
  if (!details.customerCompany.trim()) errors.customerCompany = "Enter the customer company.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(details.quoteDate)) errors.quoteDate = "Enter the quote date.";
  if (details.validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(details.validUntil)) errors.validUntil = "Enter a valid date.";
  else if (details.validUntil && details.validUntil < details.quoteDate) errors.validUntil = "Valid Until cannot be before the quote date.";
  for (const field of ["contactEmail", "preparedByEmail"] as const) {
    if (details[field].trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details[field].trim())) errors[field] = "Enter a valid email address.";
  }
  return errors;
}

export type DocumentLine = {
  key: string;
  position: number;
  itemNumber: string;
  displayItemNumber: string | null;
  etoRequestNumber: string | null;
  description: string;
  configurationCode: string | null;
  configurationName: string | null;
  quantity: number;
  currency: string;
  discount: QuoteDiscount | null;
  /** All money values are minor units (cents); null means the line has no usable price. */
  listUnitCents: number | null;
  netUnitCents: number | null;
  listCents: number | null;
  discountCents: number | null;
  netCents: number | null;
  problem: string | null;
  systemNumber: number | null;
};

export type CurrencyTotal = { currency: string; listCents: number; discountCents: number; netCents: number };
export type DocumentSection = { id: string; systemNumber: number | null; title: string; subtitle: string | null; lines: DocumentLine[]; totals: CurrencyTotal[] };

export type QuoteDocumentModel = {
  sections: DocumentSection[];
  optionalLines: DocumentLine[];
  totals: CurrencyTotal[];
  optionalTotals: CurrencyTotal[];
  unpricedLines: number;
  unpricedOptionalLines: number;
  lineCount: number;
  systemCount: number;
  hasDiscounts: boolean;
};

function documentLine(item: QuoteItem, region: RegionKey, position: number, systemNumber: number | null): DocumentLine {
  const currency = currencyFor(region, item.prices);
  const gross = effectiveUnitPrice(item, region);
  const problem = gross === null ? "Price to be confirmed" : quoteDiscountError(item.discount, gross, currency) ? "Discount requires review" : null;
  const discount = item.discount && item.discount.value > 0 ? item.discount : null;
  let listUnitCents: number | null = null, netUnitCents: number | null = null;
  if (!problem && gross !== null) {
    listUnitCents = Math.round(gross * 100);
    const off = !discount ? 0 : discount.type === "percent" ? Math.round(listUnitCents * discount.value / 100) : Math.round(discount.value * 100);
    netUnitCents = listUnitCents - off;
  }
  const listCents = listUnitCents === null ? null : listUnitCents * item.quantity;
  const netCents = netUnitCents === null ? null : netUnitCents * item.quantity;
  return {
    key: quoteItemKey(item), position, itemNumber: item.itemNumber,
    displayItemNumber: item.displayItemNumber?.trim() || null,
    etoRequestNumber: item.etoRequestNumber?.trim() || null,
    // ETO lines carry the ART lead time; it is printed with the description.
    description: item.leadTime?.trim() ? `${item.description} (Lead time: ${item.leadTime.trim()})` : item.description,
    configurationCode: item.configurationCode, configurationName: item.configurationName, quantity: item.quantity, currency, discount,
    listUnitCents, netUnitCents, listCents, netCents, discountCents: listCents === null || netCents === null ? null : listCents - netCents,
    problem, systemNumber,
  };
}

export function totalLines(lines: DocumentLine[]): CurrencyTotal[] {
  const totals = new Map<string, CurrencyTotal>();
  for (const line of lines) {
    if (line.listCents === null || line.netCents === null || line.discountCents === null) continue;
    const total = totals.get(line.currency) ?? { currency: line.currency, listCents: 0, discountCents: 0, netCents: 0 };
    total.listCents += line.listCents; total.discountCents += line.discountCents; total.netCents += line.netCents;
    totals.set(line.currency, total);
  }
  return [...totals.values()];
}

/** The machine line names its System; otherwise the first line does. */
function systemSubtitle(items: QuoteItem[]): string | null {
  const machine = items.find((item) => item.source?.kind === "machine") ?? items[0];
  return machine ? machine.description : null;
}

/** Build the printable quote in Review order: Systems, then standalone items, then Optional items. */
export function buildQuoteDocument(items: QuoteItem[], layout: QuoteReviewLayout | null | undefined, region: RegionKey,
  { includeOptional = true }: { includeOptional?: boolean } = {}): QuoteDocumentModel {
  const groups = getReviewGroups(items, layout);
  const ordered = [...groups.filter((group) => group.systemNumber !== null),
    { id: "additional", systemNumber: null, items: groups.filter((group) => group.systemNumber === null).flatMap((group) => group.items) }];
  let position = 0;
  const sections: DocumentSection[] = [];
  const optionalSource: { item: QuoteItem; systemNumber: number | null }[] = [];
  for (const group of ordered) {
    const regular = group.items.filter((item) => item.optional !== true);
    optionalSource.push(...group.items.filter((item) => item.optional === true).map((item) => ({ item, systemNumber: group.systemNumber })));
    if (!regular.length) continue;
    const lines = regular.map((item) => documentLine(item, region, ++position, group.systemNumber));
    sections.push({ id: group.id, systemNumber: group.systemNumber,
      title: group.systemNumber === null ? "Additional Items" : `System ${group.systemNumber}`,
      subtitle: group.systemNumber === null ? null : systemSubtitle(regular), lines, totals: totalLines(lines) });
  }
  const optionalLines = includeOptional ? optionalSource.map(({ item, systemNumber }) => documentLine(item, region, ++position, systemNumber)) : [];
  const regularLines = sections.flatMap((section) => section.lines);
  return {
    sections, optionalLines,
    totals: totalLines(regularLines), optionalTotals: totalLines(optionalLines),
    unpricedLines: regularLines.filter((line) => line.netCents === null).length,
    unpricedOptionalLines: optionalLines.filter((line) => line.netCents === null).length,
    lineCount: regularLines.length + optionalLines.length,
    systemCount: sections.filter((section) => section.systemNumber !== null).length,
    hasDiscounts: [...regularLines, ...optionalLines].some((line) => line.discount !== null),
  };
}
