# Create Order in Dynamics 365 F&O

**Create Order** on an Accepted proposal now creates the sales order directly in F&O through its OData
entities. Nothing goes through the Logic Apps. Test on **UAT** first; production is only a change of settings.

## How it works for the user

1. **Create Order** → choose the **Delivery** address (and ship method, delivery terms, named place) →
   **Next: Check Order for F&O**. The address and terms are saved; the status does not change yet.
2. The dialog lists every **check** (✓ passed, ✗ must be fixed, ! warning) and shows exactly what will be sent:
   the header fields, every line with its F&O item number, notes and charges. The environment (UAT / PROD)
   is shown next to the title.
3. **Create Order in F&O UAT** creates, in this order: **header → notes → charges → lines → files** (every
   file attached to the proposal: the customer PO, the Accepted Proposal PDF, the Order Agency Sheet, drawings…).
4. When every step is done the proposal becomes **Ordered**, and the F&O sales order number is shown next to
   the status (e.g. `F&O UAT SO-000123 · TOUS`). The order is created **In Review** in F&O.

**If F&O stops part-way** (for example a line is refused), the dialog shows the step, the line and F&O's own
message, and the order that was started. **Continue order SO-…** carries on with the **same** order: the app
checks what is already in F&O (header by `CRMQuoteNum`, notes by name, charges by charge line number, lines by
`CustomersLineNumber`, files by their description "`<proposal> attachment <id>`") and sends only what is missing. Nothing is sent twice, and two people cannot run it at
the same time for one proposal.

If the F&O settings are not set, Create Order works as before (marks the proposal Ordered only).

## Checks before anything is created

| Check | Blocks? | Source |
|---|---|---|
| Proposal is Accepted | yes | proposal status |
| Company is TOUS / TOUK / TOIN / TOCN | yes | `details.companyCode` |
| Customer (not Prospect) with an account number | yes | `details.customerProspect`, `details.accountNumber` |
| Delivery address mapped to F&O, with a location id | yes | `cf_mappedtoax`, `cf_axrecid` of the chosen Delivery address |
| Customer exists in the order's F&O company | yes | F&O `CustomersV3` (company + customer account) |
| Customer group is known | yes | `cf_customergroup..` in `crm.vw_proposal_opportunities`, else the customer's `CustomerGroupId` in F&O |
| Contact mapped to F&O | yes | `crm.vw_proposal_opportunities`: `cf_mappedtoax` is Yes **and** `cf_contactnumber` (the contact's F&O number) is filled; `contact_ax_status` is shown in the message |
| Delivery contact name, email and phone filled | warning | proposal contact (an empty one is not sent) |
| Requested and Confirmed Ship Dates | yes | Finalize & Accept |
| At least one non-Optional line; every line priced; one currency | yes | proposal lines |
| Every item **released for that company** in F&O | yes | F&O `ReleasedProductsV2` |
| F&O has every field the app writes | yes | asks F&O for exactly those fields on each entity |
| Customer Reference / RFQ, Sales Group, personnel number, additional support | warning | proposal, views |

## Field mapping

**Header: `SalesOrderHeadersV2`**

| F&O field | App source |
|---|---|
| `dataAreaId` | `companyCode`: US → TOUS, UK → TOUK, IN → TOIN, CN → TOCN |
| `DeliveryAddressStreet`, `City`, `StateId`, `ZipCode`, `CountryRegionId` | Delivery address (street lines joined with a space) |
| `DeliveryAddressLocationId`, `DeliveryAddressDescription` | Delivery address `cf_axrecid`, address name |
| `RequestedReceiptDate`, `RequestedShippingDate` | Requested Ship Date |
| `ConfirmedReceiptDate`, `ConfirmedShippingDate` | Confirmed Ship Date |
| `OrderIDCRM`, `ScribeCRMKey`, `CRMQuoteNum` | Proposal number |
| `CustomersOrderReference` | End User |
| `PurchOrderFormNum` | **Customer Reference / RFQ** |
| `DelContactName` | Contact Name |
| `TOCustomerDeliveryEmail`, `Email` | Contact Email |
| `TOPhone` | Contact Phone / Mobile (mobile, else the account phone, as the proposal shows it) |
| `ContactPersonId` | `cf_contactnumber` from `crm.vw_proposal_opportunities`, **only** when F&O has that contact person in the order's company, active and belonging to the customer (checked in `ContactPersons`); otherwise left out, with a warning |
| `SalesOrderPoolId` | Sales Pool (System / Parts) |
| `CommissionSalesRepresentativeGroupId` | Sales Group |
| `TOAdditionalSupport` | `crm.vw_proposal_opportunities` additional support (0 if empty) |
| `InvoiceCustomerAccountNumber`, `OrderingCustomerAccountNumber` | Account number |
| `LanguageId` | TOUK → en-gb, else en-us |
| `AgencyOrder` | Selling Entity = Agent → Yes, else No |
| `DeliveryTermsCode` | Delivery Terms code ("EXW : Ex-Works" → EXW) |
| `CurrencyCode` | Price list currency (USD, GBP for EU/Asia GBP items, CNY) |
| `OrderResponsiblePersonnelNumber` | `d365fo.vw_sales_users` personnel number of Prepared By (by email) |
| `ExportReason` | Named Place |
| `SalesOrderName` | Customer name |
| `CustGroup` | `crm.vw_proposal_opportunities` customer group for the company |
| `TOMachineType` | Machine Type (from the proposal's machine lines) |
| `CFSShopifyFlitsDiscount` 0, `InReview` **Yes** (every order created from the app is in review), `TORMAPriority` StandardPriority | fixed |

**Notes: `SalesOrderHeaderDocumentAttachments`** (from `crm.quote_salesordernotes`)
`AccessRestriction` ← restrictions (External / Internal); `Notes` ← details; `Name` ← "RM Notes- " + note id;
`AttachmentDescription` ← proposal number; `DocumentAttachmentTypeCode` "SO Note".

**Files: `SalesOrderHeaderDocumentAttachments`** (every proposal attachment, read from Azure Blob Storage)
`DocumentAttachmentTypeCode` "**SO File**" (document type *Sales Order File*, class Attach file, stored in Azure storage);
`Attachment` ← the file content; `FileName` ← file name; `FileType` ← extension (pdf, png…); `Name` ← file name
without extension; `AttachmentDescription` ← "`<proposal number> attachment <id>`"; `AccessRestriction` Internal.
Files still in the old Replit storage are listed as a warning and not sent.

**Charges: `TOSalesOrderHeaderChargeV2`** (only the fee items listed below)
Built-in fee items, sent with the item number as the F&O charge code: Fee-100 Export Packing Charges, Fee-110
Document Charges, Fee-150 Certificate of Origin Charge, Fee-200 Inland Freight Charges, Fee-210 Freight Charges,
Fee-220 Export Packing and Inland Freight Charges, Fee-230 Courier Charge for Documents, Fee-250 Packing Charge,
Fee-280 Ancillary Freight Charge, Fee-290 Core Freight charges, Fee-330 Fuel surcharge, Fee-340 Handling Freight
charges. Service items (SRVTO-Comm_Calib, SRVTO-Install, SRVTO-Automation, Fee-Calib, Fee-Train, Fee-Rigging …)
are **order lines**, not charges, and are checked as released products like every other item.
`SalesChargeCode` ← item number (or `FO_CHARGE_CODES`); `ChargeDescription` ← the list above (or the line description); `FixedChargeAmount` ← line net amount;
`ChargeLineNumber` ← 1, 2, …; `ChargeAccountingCurrencyCode` ← order currency; `WillInvoiceProcessingKeepCharge` No;
`ChargeCategory` Fixed.

**Lines: `SalesOrderLinesV3`** (every other non-Optional line; this entity holds all your custom line fields)

| F&O field | App source |
|---|---|
| `ItemNumber` | Item number. **TBC** lines: their TBC number. **ETO** lines: an item number written in the line's description, if released for the company; otherwise the ETO request number (ETO-NNNN) |
| `ItemDesc` | Line description |
| `OrderedSalesQuantity`, `ProductConfigurationId` | Quantity, configuration |
| `SalesPrice`, `ActiveSalesPrice` | Unit price shown on the proposal (Agency Sales Price on Agent lines) |
| `LineDiscountAmount` | Discount per unit (% converted to an amount); `LineDiscountPercentage` 0 |
| `DistributorDiscount` | Distributor discount % |
| `AgentCommPercent` | Agent: commission % (`agencyCommissionDiscount`); otherwise the distributor % |
| `AgentsComm` | Agent: Agency Fee; otherwise 0 |
| `TOAdditionalSupport` | Same as the header |
| `ItemGroupId`, `PackagingGroupId`, `AKAPackagingGroupId` | Catalog Sales Classification 1, 2, 3 |
| `CommissionGroup`, `ItemCommGroup` | Catalog item commission group |
| `toPriceModelId` | Catalog `pricemodel` |
| `CustomersLineNumber` | Line position (used to recognise lines already sent) |
| `TORepairLevel` | Only if `FO_REPAIR_LEVEL` is set (see below) |

Fields with no value are left out, so F&O keeps its own defaults.

## Settings (Secrets, and Deployments before publishing)

| Setting | Value |
|---|---|
| `FO_BASE_URL` | F&O address, e.g. `https://toprod-uat.sandbox.operations.dynamics.com` (no `/data`) |
| `FO_CLIENT_ID`, `FO_CLIENT_SECRET` | An Entra App Registration **added in F&O** (System administration → Setup → Microsoft Entra applications), linked to an F&O user that may create sales orders in TOUS, TOUK, TOIN and TOCN |
| `FO_TENANT_ID` | Optional; defaults to `ENTRA_TENANT_ID` |
| `FO_ENVIRONMENT` | `UAT` (default) or `PROD`: shown to users and stored with each order |
| `FO_CHARGE_CODES` | Optional JSON, only to override or add: e.g. `{"Fee-110":"DOC"}` sends Fee-110 with charge code DOC, `{"Fee-Rigging":{"code":"RIGGING","description":"Rigging charges"}}` makes a non-Fee item a charge. Not needed when the F&O charge codes equal the Fee-100 … Fee-340 item numbers |
| `FO_TIMEOUT_MS` | Optional: how long one F&O call may take, in milliseconds (default 120000) |
| `FO_REPAIR_LEVEL` | Optional: `TOLevel1` … `TOLevel5`. F&O's repair level has no "Standard Priority" value, so it is left out unless set |
| `FO_ATTACHMENT_TYPE` | Optional: F&O document type for proposal files (default `SO File`) |
| `FO_ATTACHMENT_RESTRICTION` | Optional: `Internal` (default) or `External` for proposal files |

**Moving to production:** change `FO_BASE_URL` (and the client id and secret, if different) and set
`FO_ENVIRONMENT=PROD`. Orders are kept per environment, so a proposal ordered in UAT can be ordered again in
PROD.

**Database:** the app creates `app.fo_sales_orders` (progress of each order per environment) at first use.
No other schema change.

## Assumptions to confirm on UAT

1. **Agent lines:** the F&O sales price is the Agency Sales Price (what the proposal shows), with the Agency Fee
   in `AgentsComm`.
2. **Country:** the Delivery address country from CRM is sent as `DeliveryAddressCountryRegionId` as it is
   (the location id identifies the address in F&O). If F&O refuses it, the error names the field.
3. **`crm.vw_proposal_opportunities`:** the app finds its columns by name: opportunity id, a column containing
   "additionalsupport", `cf_mappedtoax`, `contact_ax_status`, `cf_contactnumber`, and customer group columns
   (`cf_customergroupus/uk/in/cn` or `customergroup`). If one is not found, the start-up log lists the view's
   columns and the check says so.
4. **Charges:** the F&O charge codes are assumed to equal the Fee item numbers (Fee-110 …). If F&O uses other codes, set `FO_CHARGE_CODES`.

## Tested here

- Every field written exists on its entity in your F&O service contract (`FO_DataEntityFields.csv`), and every
  choice value is valid (`NoYes`, `TORMAPriority`, `DocuRestriction`, `MarkupCategory`).
- 19 tests of the mapping rules (header, lines, notes, charges, Fee charge codes, contact, files, Agent, Distributor, ETO and TBC items,
  checks, mixed currencies, warnings).
- In the browser against a stand-in F&O that enforces those field lists: a proposal with machine, software,
  ETO, TBC, fee and Optional lines. All checks passed, the ETO line became `99-1234567`, line 3 was refused once,
  **Continue** went on, then the first file (customer PO) was refused once, and **Continue** finished the same
  order with nothing sent twice (1 header, 2 notes, 1 charge, 4 lines, 2 files as SO File, byte-identical to the
  proposal's files). The proposal became Ordered with the order number shown, and a second Create sent nothing.

## Speed and timeouts
- **Readiness check:** the field check asks each entity for the written fields filtered on an order number that
  cannot exist, so F&O answers from its index at once (it still refuses an unknown field). The four entities are
  checked together. If F&O does not answer in time, this shows as a warning, not a blocking problem: F&O checks
  the fields again when the order is created. Item checks filter on company and item number (indexed).
- **Create Order runs in the background on the server.** The dialog follows it through
  `GET /api/proposals/:id/fo-order/progress` and shows the step ("Lines 2 of 4"). A large order is not cut off
  by the time limit on a web request behind Azure or Replit, and closing the browser does not stop it.
- **Each F&O call may take up to `FO_TIMEOUT_MS`** (default 120000 = 2 minutes). A timeout names the call, e.g.
  "F&O did not answer within 120 seconds for POST SalesOrderLinesV3". F&O may still save that record: Continue
  first reads what is on the order and does not send it twice.
- The header is looked up by CRM quote number only when an earlier run had already sent it; a first run does not
  search F&O for it.
- If the app restarts during a run, the dialog says so; Continue picks up where it stopped.

## Finding the proposal's opportunity in crm.vw_proposal_opportunities
The row is found by the proposal number when the view has a proposal number column (`proposalnumber`,
`cf_proposalnumber`, `proposalnumberref`, `quotenumber`), otherwise by the opportunity id: the proposal's
`opportunityId` from the Opportunities screen, or `d365fo.proposals.opportunityid`. The view's id column is found by name (`opportunityid`, `opportunity_id`, `cf_opportunityid`, any `..._opportunityid`, then `id`),
and ids are compared in lower case without braces. When no row is read, the "Contact is mapped" check says why:
the CRM database is not connected, the view is missing, it has no id column (the message lists its columns), the
proposal has no opportunity, the view could not be read (with the database's error), or there is no row for that
opportunity id (the id is shown, so it can be looked up in the view). The view's columns are read again every 10
minutes.

### d365fo.proposals.opportunityid
The app fills this column whenever a proposal is saved (Create Order's first step saves the proposal too).
Proposals saved before the column existed can be filled at once with `deploy/backfill-proposal-opportunityid.sql`
(only empty values; safe to run again). `deploy/azure-new-database.sql` now creates the column and its index, and
adds them to a database made from the earlier script.

## Customer group (CustGroup)
F&O requires a customer group on every order ("Field 'Customer group' must be filled in"). The header uses the
group from `crm.vw_proposal_opportunities` (`cf_customergroupus/uk/in/cn` for the order's company) when it is
filled, and otherwise the customer's own group in F&O (`CustomersV3.CustomerGroupId`, read by company and account
number). If neither has one, or the customer account does not exist in that F&O company, the check blocks the
order before anything is sent.

## ContactPersonId
F&O accepts `ContactPersonId` only for an active contact person of the order's customer in that company; any
other value stops the header ("validateField failed on field 'SalesOrderHeaderV2Entity.ContactPersonId'"). Before
sending, the app reads the contact person by company and id (`ContactPersons`) and compares its
`AssociatedPartyNumber` with the customer's `PartyNumber` (`CustomersV3`). If it does not match, is inactive or
does not exist, the order is created without `ContactPersonId` (name, email and phone are still sent) and the
check "Contact person … is a contact of the customer in F&O" says why, so the contact can be fixed in CRM or F&O.

## Going to PROD
The app talks to one F&O environment at a time, chosen by the settings. Moving from UAT to PROD is a settings
change; orders are kept per environment (`app.fo_sales_orders` by F&O address), so UAT test orders do not count
as PROD orders.

**In F&O PROD (F&O administrator), before the first order**
1. *System administration > Setup > Microsoft Entra applications*: add the app registration's client ID with a
   user whose roles can create sales orders and attach documents, and read released products, customers and
   contact persons (same as UAT).
2. Document type **SO File** (Attach file, Azure storage) exists, as in UAT.
3. Charge codes **Fee-100 … Fee-340** exist in each company (TOUS, TOUK, TOIN, TOCN) that will take orders.
4. Service items (SRVTO-…, Fee-Calib, Fee-Train, Fee-Rigging) are released products in those companies.

**Settings** (Replit Secrets now; App Service settings on Azure later)
| Setting | PROD value |
|---|---|
| `FO_BASE_URL` | `https://toprod.operations.dynamics.com` |
| `FO_ENVIRONMENT` | `PROD` |
| `FO_CLIENT_ID`, `FO_CLIENT_SECRET` | the app registration allowed in F&O PROD (change only if PROD uses another one) |
| `FO_TENANT_ID` | only if PROD is in another tenant |

Then restart the app (and publish, so the published app uses the new settings).

**Safeguards in PROD**
- The dialog shows **PROD** in red, and *Create Order in F&O PROD* stays locked until "This creates a real sales
  order in F&O PROD" is ticked.
- Before creating, F&O is asked whether this customer already has a sales order with this proposal number
  (`CRMQuoteNum`); if so, the order is blocked and the existing order number is shown.
- Without `FO_ENVIRONMENT`, the label comes from the address (sandbox/uat → UAT, otherwise PROD), so a PROD
  address is never shown as UAT.
- Create Order is offered only for Accepted proposals, so a proposal already Ordered in a UAT test is not sent to
  PROD by mistake.

**Back to UAT**: set `FO_BASE_URL` to the UAT address and `FO_ENVIRONMENT=UAT`, and restart.
