/**
 * Grid fields for the Opportunities page and the crm.vw_open_opportunities
 * column names that can feed each one. Matching ignores case, spaces,
 * underscores and punctuation, so "cf_usukin_name", "cf_usukinname" and
 * "US/UK/IN/CN" are all recognised. The first candidate present in the view wins.
 */

export const REGION_FIELDS = {
  accountNum: { label: "accountnum", direct: ["accountnum", "accountnumber"], base: { US: "cf_accountnumberus", UK: "cf_accountnumberuk", IN: "cf_accountnumberin", CN: "cf_accountnumbercn" } },
  salesGroup: { label: "salesgroup", direct: ["salesgroup"], base: { US: "cf_salesgroupus", UK: "cf_salesgroupuk", IN: "cf_salesgroupin", CN: "cf_salesgroupcn" } },
  deliveryTerm: { label: "deliveryterm", direct: ["deliveryterm", "deliveryterms"], base: { US: "cf_deliverytermsus", UK: "cf_deliverytermsuk", IN: "cf_deliverytermsin", CN: "cf_deliverytermscn" } },
  paymentTerm: { label: "paymentterm", direct: ["paymentterm", "paymentterms"], base: { US: "cf_paymenttermsus", UK: "cf_paymenttermsuk", IN: "cf_paymenttermsin", CN: "cf_paymenttermcn" } },
  modeOfDelivery: { label: "modeofdelivery", direct: ["modeofdelivery"], base: { US: "cf_modeofdeliveryus", UK: "cf_modeofdeliveryuk", IN: "cf_modeofdeliveryin", CN: "cf_modeofdeliverycn" } },
  methodOfPayment: { label: "methodofpayment", direct: ["methodofpayment"], base: { US: "cf_methodofpaymentus", UK: "cf_methodofpaymentuk", IN: "cf_methodofpaymentin", CN: "cf_methodofpaymentcn" } },
} as const;

/**
 * The account's customer group, used for the ETO request's Distributor field (REP → Yes).
 * Same rule as the fields above: the column for the opportunity's US/UK/IN/CN value.
 * Not a grid column. GET /api/opportunities/columns shows which view column was matched.
 */
export const CUSTOMER_GROUP_FIELD = {
  direct: ["customergroup", "custgroup", "cf_customergroup", "cf_custgroup", "customergroupid"],
  base: {
    US: ["cf_customergroupus", "cf_custgroupus", "cf_customergroupidus"],
    UK: ["cf_customergroupuk", "cf_custgroupuk", "cf_customergroupiduk"],
    IN: ["cf_customergroupin", "cf_custgroupin", "cf_customergroupidin"],
    CN: ["cf_customergroupcn", "cf_custgroupcn", "cf_customergroupidcn"],
  },
} as const;

export type RegionFieldKey = keyof typeof REGION_FIELDS;
export const isRegionField = (key: string): key is RegionFieldKey => Object.prototype.hasOwnProperty.call(REGION_FIELDS, key);
export type RegionCode = "US" | "UK" | "IN" | "CN";

type FieldDef = { key: string; label: string; candidates: readonly string[]; region?: boolean };

/** Option-set / lookup columns: prefer the "_name" (display text) column over the raw value or GUID. */
const named = (...bases: string[]) => bases.flatMap((b) => [`${b}_name`, `${b}name`, `${b}_display`, b]);

export const OPPORTUNITY_FIELDS = [
  { key: "topic", label: "Topic", candidates: ["name", "topic", "opportunityname"] },
  { key: "potentialCustomer", label: "Potential Customer", candidates: ["account_name", "customerid_name", "customeridname", "customerid_display", "potentialcustomer", "customername", "accountname", "customerid"] },
  { key: "emailAddress", label: "Email Address", candidates: ["emailaddress", "email_address", "opportunityemail"] },
  { key: "contact", label: "Contact", candidates: ["parent_contact_name", "parentcontactid_name", "parentcontactidname", "parentcontactid_display", "contact_fullname", "contactname", "fullname", "contact", "parentcontactid"] },
  { key: "contactEmail", label: "Email (Contact) (Contact)", candidates: ["emailcontactcontact", "contact_emailaddress1", "contactemailaddress1", "c_emailaddress1", "contactemail", "contact_email", "emailaddress1"] },
  { key: "contactMobile", label: "Mobile Phone (Contact) (Contact)", candidates: ["mobilephonecontactcontact", "contact_mobilephone", "contactmobilephone", "c_mobilephone", "contactmobile", "mobilephone"] },
  { key: "contactHomePhone", label: "Home Phone (Contact) (Contact)", candidates: ["homephonecontactcontact", "contact_telephone2", "contacttelephone2", "c_telephone2", "contacthomephone", "homephone", "telephone2"] },
  { key: "currency", label: "Currency", candidates: ["currency_code", "transactioncurrencyid_name", "transactioncurrencyidname", "transactioncurrencyid_display", "currencyname", "isocurrencycode", "currency", "transactioncurrencyid"] },
  { key: "usukin", label: "US/UK/IN/CN", candidates: ["cf_usukin_name", "cf_usukinname", "usukincn", "usukin", "cf_usukin"] },
  { key: "priceList", label: "Price List", candidates: ["price_list_name", "pricelevelid_name", "pricelevelidname", "pricelevelid_display", "pricelistname", "pricelevelname", "pricelist", "pricelevelid"] },
  { key: "actualCloseDate", label: "Actual Close Date", candidates: ["actualclosedate", "actualclose"] },
  { key: "actualRevenue", label: "Actual Revenue", candidates: ["actualvalue", "actualrevenue"] },
  { key: "estCloseDate", label: "Est. Close Date", candidates: ["estimatedclosedate", "estclosedate"] },
  { key: "estRevenue", label: "Est. Revenue", candidates: ["estimatedvalue", "estrevenue", "estimatedrevenue"] },
  { key: "rating", label: "Rating", candidates: [...named("opportunityratingcode"), "rating"] },
  { key: "probability", label: "Probability", candidates: ["closeprobability", "probability"] },
  { key: "createdOn", label: "Created On", candidates: ["createdon", "created_on"] },
  { key: "modifiedOn", label: "Modified On", candidates: ["modifiedon", "modified_on"] },
  { key: "modifiedBy", label: "Modified By", candidates: [...named("modifiedby"), "modifiedbyname"] },
  { key: "status", label: "Status", candidates: [...named("statecode"), "status"] },
  { key: "statusReason", label: "Status Reason", candidates: [...named("statuscode"), "statusreason"] },
  { key: "owner", label: "Owner", candidates: ["owner_fullname", "ownerid_name", "owneridname", "ownerid_display", "ownername", "owner", "ownerid"] },
  { key: "accountNum", label: "accountnum", candidates: [], region: true },
  { key: "salesGroup", label: "salesgroup", candidates: [], region: true },
  { key: "deliveryTerm", label: "deliveryterm", candidates: [], region: true },
  { key: "paymentTerm", label: "paymentterm", candidates: [], region: true },
  { key: "modeOfDelivery", label: "modeofdelivery", candidates: [], region: true },
  { key: "methodOfPayment", label: "methodofpayment", candidates: [], region: true },
  { key: "sellingEntity", label: "sellingentity", candidates: [...named("cf_sellingentity"), "sellingentity"] },
] as const satisfies readonly FieldDef[];

export type OpportunityFieldKey = (typeof OPPORTUNITY_FIELDS)[number]["key"];
export const OPPORTUNITY_GRID_KEYS = OPPORTUNITY_FIELDS.map((f) => f.key);

const ID_CANDIDATES = ["opportunityid", "opportunity_id", "id"];
const CUSTOMER_ID_CANDIDATES = ["customerid", "accountid", "parentaccountid"];
const CUSTOMER_PROSPECT_CANDIDATES = ["cf_customerprospect_name", "cf_customerprospectname", "customerprospect"];
const ACCOUNT_TELEPHONE_CANDIDATES = ["account_telephone1", "accounttelephone1", "a_telephone1"];
const COUNTRY_CANDIDATES = [
  "address1_country", "account_address1_country", "a_address1_country", "accountaddress1country",
  "country", "countryregion", "address1countryregion", "billingcountry", "customercountry", "accountcountry",
];

export const OPPORTUNITY_ADDRESS_CANDIDATES = {
  addressStreet1: ["address1_line1", "account_address1_line1", "a_address1_line1", "billingstreet1", "street1"],
  addressStreet2: ["address1_line2", "account_address1_line2", "a_address1_line2", "billingstreet2", "street2"],
  addressStreet3: ["address1_line3", "account_address1_line3", "a_address1_line3", "billingstreet3", "street3"],
  addressCity: ["address1_city", "account_address1_city", "a_address1_city", "billingcity", "city"],
  addressState: ["address1_stateorprovince", "account_address1_stateorprovince", "a_address1_stateorprovince", "billingstate", "stateorprovince", "state"],
  addressPostalCode: ["address1_postalcode", "account_address1_postalcode", "a_address1_postalcode", "billingpostalcode", "postalcode", "zip"],
  addressCountry: COUNTRY_CANDIDATES,
} as const;

export type OpportunityAddressKey = keyof typeof OPPORTUNITY_ADDRESS_CANDIDATES;
export const OPPORTUNITY_ADDRESS_KEYS = Object.keys(OPPORTUNITY_ADDRESS_CANDIDATES) as OpportunityAddressKey[];

export const normalizeColumnName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

export function resolveColumns(columnNames: string[]) {
  const byNormalized = new Map<string, string>();
  for (const name of columnNames) {
    const key = normalizeColumnName(name);
    if (!byNormalized.has(key)) byNormalized.set(key, name);
  }
  const pick = (candidates: readonly string[]) => {
    for (const c of candidates) {
      const hit = byNormalized.get(normalizeColumnName(c));
      if (hit) return hit;
    }
    return null;
  };

  const fields = {} as Record<OpportunityFieldKey, string | null>;
  const region = {} as Record<RegionFieldKey, Record<RegionCode, string | null>>;
  for (const field of OPPORTUNITY_FIELDS) {
    if (isRegionField(field.key)) {
      const def = REGION_FIELDS[field.key];
      fields[field.key] = pick(def.direct);
      region[field.key] = Object.fromEntries(
        (Object.entries(def.base) as [RegionCode, string][]).map(([code, base]) => [
          code,
          pick([...named(base), `a_${base}_name`, `a_${base}`, `account_${base}`]),
        ]),
      ) as Record<RegionCode, string | null>;
    } else {
      fields[field.key] = pick((field as FieldDef).candidates);
    }
  }
  const regionColumn = (base: string) => [...named(base), `a_${base}_name`, `a_${base}`, `account_${base}`];
  const customerGroup = {
    direct: pick(CUSTOMER_GROUP_FIELD.direct.flatMap((b) => named(b))),
    region: Object.fromEntries(
      (Object.entries(CUSTOMER_GROUP_FIELD.base) as [RegionCode, readonly string[]][]).map(([code, bases]) => [
        code,
        pick(bases.flatMap(regionColumn)),
      ]),
    ) as Record<RegionCode, string | null>,
  };
  const address = {} as Record<OpportunityAddressKey, string | null>;
  for (const key of OPPORTUNITY_ADDRESS_KEYS) {
    address[key] = pick(OPPORTUNITY_ADDRESS_CANDIDATES[key]);
  }
  return {
    id: pick(ID_CANDIDATES),
    customerId: pick(CUSTOMER_ID_CANDIDATES),
    customerProspect: pick(CUSTOMER_PROSPECT_CANDIDATES),
    accountTelephone1: pick(ACCOUNT_TELEPHONE_CANDIDATES),
    country: pick(COUNTRY_CANDIDATES),
    address,
    fields,
    region,
    customerGroup,
  };
}

/* ---------------- Proposal price list ---------------- */

export type ProposalPriceListId = "us" | "sa" | "eu-asia" | "cn";

/** North America (incl. Central America & Caribbean) and South America. */
const AMERICAS = new Set([
  // North America
  "unitedstates", "unitedstatesofamerica", "usa", "us", "america", "canada", "ca", "mexico", "mx", "greenland", "bermuda",
  "saintpierreandmiquelon",
  // Central America
  "belize", "costarica", "elsalvador", "guatemala", "honduras", "nicaragua", "panama",
  // Caribbean
  "antiguaandbarbuda", "bahamas", "thebahamas", "barbados", "cuba", "dominica", "dominicanrepublic", "grenada", "haiti",
  "jamaica", "saintkittsandnevis", "stkittsandnevis", "saintlucia", "stlucia", "saintvincentandthegrenadines",
  "stvincentandthegrenadines", "trinidadandtobago", "puertorico", "aruba", "curacao", "caymanislands", "turksandcaicosislands",
  "britishvirginislands", "usvirginislands", "anguilla", "montserrat", "guadeloupe", "martinique", "sintmaarten", "saintmartin",
  "saintbarthelemy", "bonaire", "caribbeannetherlands",
  // South America
  "argentina", "bolivia", "brazil", "brasil", "chile", "colombia", "ecuador", "guyana", "paraguay", "peru", "suriname",
  "uruguay", "venezuela", "frenchguiana", "falklandislands", "southgeorgiaandthesouthsandwichislands",
]);

export function isAmericasCountry(country: string | null | undefined): boolean {
  if (!country) return false;
  const key = country.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  return AMERICAS.has(key);
}

/**
 * Maps the opportunity's Price List to the proposal's 2027 price list box:
 *   USD Domestic                         → United States
 *   USD International (Americas country) → South America
 *   USD International (other country)    → Europe / Asia
 *   GBP International                    → Europe / Asia
 *   CNY Domestic                         → China
 * An unknown price list returns null, and the salesperson chooses the box.
 */
export function proposalPriceListFor(priceList: string | null, currency: string | null, country: string | null): ProposalPriceListId | null {
  const text = `${priceList ?? ""}`.toLowerCase();
  if (!text.trim()) return null;
  const has = (...words: string[]) => words.some((w) => text.includes(w));
  const cur = (currency ?? "").toLowerCase();
  if (has("cny", "rmb", "renminbi", "yuan", "china")) return "cn";
  if (has("gbp", "pound", "sterling")) return "eu-asia";
  const isUsd = has("usd", "us dollar", "us$") || (!has("eur", "inr") && (cur.includes("usd") || cur.includes("us dollar")));
  if (!isUsd) return null;
  if (has("domestic")) return "us";
  if (has("international", "intl", "int'l", "export")) {
    // USD International stays South America unless the country is known to be outside the Americas.
    return country && country.trim() && !isAmericasCountry(country) ? "eu-asia" : "sa";
  }
  return null;
}
