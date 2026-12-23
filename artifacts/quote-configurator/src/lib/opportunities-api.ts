import type { PriceListId } from "./quote-items";
import { CLASSIFICATION3_KEY, CLASSIFICATION_KEY, QUOTE_TYPE_KEY, STORAGE_KEY } from "@/pages/quote";
import { QUOTE_FLOW_KEY } from "@/lib/quote-flow";
import {
  defaultQuoteDocumentDetails,
  DRAFT_PROPOSAL_ID_STORAGE_KEY,
  formatCustomerAddress,
  letterOfCreditFromPaymentAndUsUkIn,
  QUOTE_DOCUMENT_STORAGE_KEY,
  readQuoteDocumentDetails,
  warrantyTermsFromUsUkIn,
} from "./quote-document";
import { SYSTEM_STORAGE_KEY } from "./quote-systems";
import { setConfiguratorReturnHref } from "./proposal-draft-session";

/** Grid columns, in the requested order. `kind` controls formatting and the filter hint. */
export const OPPORTUNITY_COLUMNS = [
  { key: "topic", label: "Topic", width: "w-[220px]", kind: "text" },
  { key: "potentialCustomer", label: "Potential Customer", width: "w-[200px]", kind: "text" },
  { key: "emailAddress", label: "Email Address", width: "w-[190px]", kind: "text" },
  { key: "contact", label: "Contact", width: "w-[150px]", kind: "text" },
  { key: "contactEmail", label: "Email (Contact) (Contact)", width: "w-[190px]", kind: "text" },
  { key: "contactMobile", label: "Mobile Phone (Contact) (Contact)", width: "w-[140px]", kind: "text" },
  { key: "contactHomePhone", label: "Home Phone (Contact) (Contact)", width: "w-[140px]", kind: "text" },
  { key: "currency", label: "Currency", width: "w-[120px]", kind: "text" },
  { key: "usukin", label: "US/UK/IN/CN", width: "w-[100px]", kind: "text" },
  { key: "priceList", label: "Price List", width: "w-[150px]", kind: "text" },
  { key: "actualCloseDate", label: "Actual Close Date", width: "w-[120px]", kind: "date" },
  { key: "actualRevenue", label: "Actual Revenue", width: "w-[130px]", kind: "money" },
  { key: "estCloseDate", label: "Est. Close Date", width: "w-[120px]", kind: "date" },
  { key: "estRevenue", label: "Est. Revenue", width: "w-[130px]", kind: "money" },
  { key: "rating", label: "Rating", width: "w-[100px]", kind: "text" },
  { key: "probability", label: "Probability", width: "w-[100px]", kind: "number" },
  { key: "createdOn", label: "Created On", width: "w-[140px]", kind: "datetime" },
  { key: "modifiedOn", label: "Modified On", width: "w-[140px]", kind: "datetime" },
  { key: "modifiedBy", label: "Modified By", width: "w-[140px]", kind: "text" },
  { key: "status", label: "Status", width: "w-[100px]", kind: "text" },
  { key: "statusReason", label: "Status Reason", width: "w-[120px]", kind: "text" },
  { key: "owner", label: "Owner", width: "w-[140px]", kind: "text" },
  { key: "accountNum", label: "accountnum", width: "w-[120px]", kind: "text" },
  { key: "salesGroup", label: "salesgroup", width: "w-[120px]", kind: "text" },
  { key: "deliveryTerm", label: "deliveryterm", width: "w-[120px]", kind: "text" },
  { key: "paymentTerm", label: "paymentterm", width: "w-[120px]", kind: "text" },
  { key: "modeOfDelivery", label: "modeofdelivery", width: "w-[130px]", kind: "text" },
  { key: "methodOfPayment", label: "methodofpayment", width: "w-[140px]", kind: "text" },
  { key: "sellingEntity", label: "sellingentity", width: "w-[140px]", kind: "text" },
] as const;

export type OpportunityColumn = (typeof OPPORTUNITY_COLUMNS)[number];
export type OpportunityFieldKey = OpportunityColumn["key"];

export type Opportunity = {
  id: string | null;
  customerId: string | null;
  customerProspect: string | null;
  accountTelephone1: string | null;
  /** Account customer group for the opportunity's US/UK/IN/CN (e.g. "REP"). */
  customerGroup?: string | null;
  country: string | null;
  addressStreet1: string | null;
  addressStreet2: string | null;
  addressStreet3: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostalCode: string | null;
  addressCountry: string | null;
  proposalPriceList: PriceListId | null;
} & Record<OpportunityFieldKey, string | number | null>;

export type AccountContact = {
  id: string;
  fullName: string;
  firstName?: string | null;
  /** crm.contact.cf_mappedtoax as stored (true / false); null when empty. */
  mappedToAx?: boolean | null;
  email: string | null;
  mobilePhone: string | null;
  telephone1: string | null;
  phone: string | null;
};

export type AccountContactsResponse = {
  accountId: string | null;
  accountName: string | null;
  accountTelephone1: string | null;
  accountEmail: string | null;
  contacts: AccountContact[];
};

export type AccountAddress = {
  id: string;
  addressNumber: number | null;
  addressType: "Invoice" | "Delivery" | string;
  addressName: string | null;
  street1: string | null;
  street2: string | null;
  street3: string | null;
  city: string | null;
  postalCode: string | null;
  state: string | null;
  country: string | null;
  locationId: string | null;
  mappedToAx: boolean | null;
};

export type AccountAddressesResponse = {
  accountId: string | null;
  addresses: AccountAddress[];
};

export type OpportunityPage = { page: number; pageSize: number; total: number; items: Opportunity[] };
export type OpportunitySummary = { total: number; us: number; uk: number; in: number; cn: number };

export const OPPORTUNITIES_QUERY_KEY = ["opportunities"] as const;

function apiBase(): string {
  return `${(import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")}/api/opportunities`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    let message = "Could not load open opportunities.";
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* keep default */ }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/**
 * "My Opportunities": the server keeps the opportunities whose owner is the signed-in user (owner email or name,
 * ignoring capitals). The name and email are only used when nobody is signed in (development).
 */
export type MineOwner = { name: string; email?: string | null };

export function mineParams(owner: MineOwner | null | undefined, qs: URLSearchParams = new URLSearchParams()): URLSearchParams {
  if (owner) {
    qs.set("mine", "1");
    if (owner.name.trim()) qs.set("ownerName", owner.name.trim());
    if (owner.email?.trim()) qs.set("ownerEmail", owner.email.trim());
  }
  return qs;
}

export function listOpportunities(params: { page: number; pageSize: number; columnFilters?: string; search?: string; mine?: MineOwner | null }): Promise<OpportunityPage> {
  const qs = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  if (params.columnFilters) qs.set("columnFilters", params.columnFilters);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  mineParams(params.mine, qs);
  return getJson(`${apiBase()}?${qs.toString()}`);
}

export const getOpportunityFilters = () => getJson<Partial<Record<OpportunityFieldKey, string[]>>>(`${apiBase()}/filters`);
export const getOpportunitySummary = (mine?: MineOwner | null) => {
  const qs = mineParams(mine).toString();
  return getJson<OpportunitySummary>(`${apiBase()}/summary${qs ? `?${qs}` : ""}`);
};
export const getOpportunity = (id: string) => getJson<Opportunity>(`${apiBase()}/${encodeURIComponent(id)}`);

export function listAccountContacts(params: { accountId?: string | null; accountName?: string | null }): Promise<AccountContactsResponse> {
  const qs = new URLSearchParams();
  if (params.accountId?.trim()) qs.set("accountId", params.accountId.trim());
  if (params.accountName?.trim()) qs.set("accountName", params.accountName.trim());
  return getJson<AccountContactsResponse>(`${apiBase()}/contacts?${qs.toString()}`);
}

export function listAccountAddresses(params: { accountId?: string | null; accountName?: string | null }): Promise<AccountAddressesResponse> {
  const qs = new URLSearchParams();
  if (params.accountId?.trim()) qs.set("accountId", params.accountId.trim());
  if (params.accountName?.trim()) qs.set("accountName", params.accountName.trim());
  return getJson<AccountAddressesResponse>(`${apiBase()}/addresses?${qs.toString()}`);
}

/* ---------------- Formatting ---------------- */

const DATE_ONLY = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const CURRENCY_SYMBOL: [RegExp, string][] = [[/gbp|pound|sterling/i, "£"], [/cny|yuan|renminbi|rmb/i, "¥"], [/inr|rupee/i, "₹"], [/eur/i, "€"], [/usd|dollar/i, "$"]];

export function formatOpportunityValue(column: OpportunityColumn, row: Opportunity): string | null {
  const value = row[column.key];
  if (value === null || value === undefined || value === "") return null;
  if (column.kind === "date" || column.kind === "datetime") {
    const d = new Date(String(value));
    if (Number.isNaN(d.getTime())) return String(value);
    return (column.kind === "date" ? DATE_ONLY : DATE_TIME).format(d);
  }
  if (column.kind === "money") {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    const symbol = CURRENCY_SYMBOL.find(([re]) => re.test(String(row.currency ?? "")))?.[1] ?? "";
    return `${symbol}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (column.kind === "number") {
    const n = Number(value);
    return Number.isFinite(n) ? `${n}${column.key === "probability" ? "%" : ""}` : String(value);
  }
  return String(value);
}

/* ---------------- Create Proposal ---------------- */

export const PROPOSAL_PRICE_LIST_LABEL: Record<PriceListId, string> = {
  us: "United States · USD",
  sa: "South America · USD",
  "eu-asia": "Europe / Asia · USD or GBP",
  cn: "China · CNY",
};

/**
 * Starts the proposal configurator with the opportunity's price list already chosen,
 * exactly as if the salesperson had clicked that price-list box: a different price
 * list clears the earlier quote type and classifications; the draft lines are kept
 * and repriced by the configurator as usual. Returns the route to open.
 * Without a recognised price list it opens the price-list choice screen.
 */
export type ProspectTermOption = {
  value: string;
  label: string;
};

export type ProspectTermOptionsPayload = {
  opportunityid: string | null;
  dataareaid: string;
  fields: {
    methodofpayment: ProspectTermOption[];
    paymentterms: ProspectTermOption[];
    modeofdelivery: ProspectTermOption[];
    deliveryterms: ProspectTermOption[];
  };
};

export type ProposalSalesGroup = {
  salesgroup: string;
  salesgroupDisplay: string;
  availableCommissionGroups: number;
};

export function companyCodeFromUsUkIn(value: string | number | null | undefined): string {
  const norm = String(value ?? "").trim().toUpperCase();
  const map: Record<string, string> = {
    US: "TOUS",
    UK: "TOUK",
    IN: "TOIN",
    CN: "TOCN",
    TOUS: "TOUS",
    TOUK: "TOUK",
    TOIN: "TOIN",
    TOCN: "TOCN",
  };
  return map[norm] ?? "";
}

export async function fetchProspectTermOptions(params: {
  opportunityId?: string;
  company?: string;
}): Promise<{ status: "ok" | "unavailable"; options: ProspectTermOptionsPayload | null }> {
  const qs = new URLSearchParams();
  if (params.opportunityId) qs.set("opportunityId", params.opportunityId);
  if (params.company) qs.set("company", params.company);
  return getJson(`${apiBase()}/prospect-terms?${qs.toString()}`);
}

export async function fetchProposalSalesGroups(): Promise<{ salesGroups: ProposalSalesGroup[] }> {
  return getJson(`${apiBase()}/sales-groups`);
}

export function startProposalFromOpportunity(
  opportunity: Partial<Opportunity> & Pick<Opportunity, "proposalPriceList">,
  returnHref?: string,
): string {
  // Start a fresh Draft Proposal from the Opportunity — clear prior draft lines and leave Proposal Number blank until saved as Draft or Generated.
  const resolvedReturnHref =
    returnHref ??
    (opportunity.id ? `/opportunities/${encodeURIComponent(String(opportunity.id))}` : "/proposals");
  setConfiguratorReturnHref(resolvedReturnHref);
  try {
    window.localStorage.removeItem("to-quote:items:v1");
    window.localStorage.removeItem(SYSTEM_STORAGE_KEY);
    window.localStorage.removeItem(QUOTE_TYPE_KEY);
    window.localStorage.removeItem(CLASSIFICATION_KEY);
    window.localStorage.removeItem(CLASSIFICATION3_KEY);
    window.localStorage.removeItem(QUOTE_FLOW_KEY);
    window.localStorage.removeItem(DRAFT_PROPOSAL_ID_STORAGE_KEY);

    const prev = readQuoteDocumentDetails(
      window.localStorage.getItem(QUOTE_DOCUMENT_STORAGE_KEY),
      defaultQuoteDocumentDetails(),
    );
    const fresh = defaultQuoteDocumentDetails(new Date(), opportunity.proposalPriceList === "us" ? "letter" : "a4");
    const str = (v: string | number | null | undefined) => (v == null ? "" : String(v).trim());
    const customerProspect = str(opportunity.customerProspect);
    const isCustomer = customerProspect.toLowerCase() === "customer";
    const isProspect = customerProspect.toLowerCase() === "prospect";
    const companyCode = companyCodeFromUsUkIn(opportunity.usukin);
    const next = {
      ...fresh,
      quoteNumber: "",
      opportunityId: str(opportunity.id),
      opportunityTopic: str(opportunity.topic),
      customerId: str(opportunity.customerId),
      customerProspect,
      sellingEntity: str(opportunity.sellingEntity),
      companyCode,
      warrantyTerms: warrantyTermsFromUsUkIn(opportunity.usukin),
      accountNumber: isCustomer ? str(opportunity.accountNum) : "",
      salesGroup: isProspect ? "" : str(opportunity.salesGroup),
      accountTelephone1: str(opportunity.accountTelephone1),
      customerCompany: str(opportunity.potentialCustomer),
      contactName: str(opportunity.contact),
      contactEmail: str(opportunity.contactEmail) || str(opportunity.emailAddress),
      contactPhone: str(opportunity.contactMobile) || str(opportunity.accountTelephone1),
      addressStreet1: str(opportunity.addressStreet1),
      addressStreet2: str(opportunity.addressStreet2),
      addressStreet3: str(opportunity.addressStreet3),
      addressCity: str(opportunity.addressCity),
      addressState: str(opportunity.addressState),
      addressPostalCode: str(opportunity.addressPostalCode),
      addressCountry: str(opportunity.addressCountry) || str(opportunity.country),
      paymentMethod: isProspect ? "" : str(opportunity.methodOfPayment),
      paymentTerms: isProspect ? "" : str(opportunity.paymentTerm),
      letterOfCredit: letterOfCreditFromPaymentAndUsUkIn(isProspect ? "" : str(opportunity.paymentTerm), opportunity.usukin),
      deliveryTerms: isProspect ? "" : str(opportunity.deliveryTerm),
      shipMethod: isProspect ? "" : str(opportunity.modeOfDelivery),
      preparedBy: prev.preparedBy || str(opportunity.owner),
      preparedByEmail: prev.preparedByEmail || "",
    };
    next.billToAddress = formatCustomerAddress(next);
    window.localStorage.setItem(QUOTE_DOCUMENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures when prefilling details.
  }

  const priceList = opportunity.proposalPriceList;
  if (!priceList) return "/opportunities";
  try {
    window.localStorage.setItem(STORAGE_KEY, priceList);
  } catch {
    return "/opportunities";
  }
  return "/quote/source";
}
