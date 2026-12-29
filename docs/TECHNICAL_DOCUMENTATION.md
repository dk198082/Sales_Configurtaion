# Tinius Olsen Sales Configurator — Technical Documentation

*Last updated: December 23, 2026*

**Document Scope:** Complete technical reference covering system architecture, Microsoft Entra ID authentication & authorization, Azure Blob Storage, a complete catalog of all operational database tables and external CRM/D365FO views with their full column lists, detailed form-by-form field inventories with exact table/view column mappings, end-to-end functional flows (Agent/Distributor commission pricing, Agent Software Package popup, Customer/AX-mapped address & commercial term locking, PO parsing & Delivery Address verification, ETO Summary PDF attachment, live `crm.contact` F&O validation, Ordered/F&O Sales Order permanent read-only lock, Order Agency Sheet, Proposal Email delivery with Sent Email Preview, and Bank/LC report pages), and the complete REST API surface.

---

## 1. System Architecture Overview

### 1.1 Monorepo & Technology Stack

| Layer | Technology | Location |
|---|---|---|
| Workspace Manager | pnpm workspaces (Node.js 24, TypeScript 5.9) | `/` |
| Frontend Web App | React 19, Vite, Wouter, TanStack React Query, Tailwind CSS, Lucide Icons, `html2canvas-pro`, `jsPDF` | `artifacts/quote-configurator/` |
| Backend API Server | Express 5, Drizzle ORM, `pg` connection pools, `express-session` + `connect-pg-simple`, ExcelJS, `sharp`, Zod | `artifacts/api-server/` |
| Shared DB Schema & Pools | Drizzle ORM (`drizzle-orm/pg-core`), PostgreSQL | `lib/db/` |
| API Contract & Codegen | OpenAPI (`openapi.yaml`), Orval, `drizzle-zod` | `lib/api-spec/`, `lib/api-client-react/`, `lib/api-zod/` |
| Authentication & Sessions | Microsoft Entra ID (OIDC Auth Code + PKCE), Admin Console RBAC API, PostgreSQL session store (`app.user_sessions`) | `artifacts/api-server/src/lib/auth.ts`, `src/middlewares/auth.ts`, `src/routes/auth.ts` |
| Binary Storage | **Azure Blob Storage** (`@azure/storage-blob` + `@azure/identity` `ClientSecretCredential`) for proposal attachments and product picture renditions | `artifacts/api-server/src/lib/attachment-storage.ts`, `src/lib/picture-store.ts` |
| Email Delivery | **Microsoft Graph API** (`POST /v1.0/users/{from}/sendMail`, OAuth2 client credentials with `Mail.Send`, automatic Draft + `createUploadSession` for attachments > 2.5 MB) | `artifacts/api-server/src/lib/proposal-email.ts` |
| Dynamics 365 F&O Integration | Direct OData v4 client (`SalesOrderHeadersV2`, `SalesOrderHeaderDocumentAttachments`, `TOSalesOrderHeaderChargeV2`, `SalesOrderLinesV3`, `CustomersV3`, `ContactPersons`, `ReleasedProductsV2`) with per-environment tracking (`app.fo_sales_orders`) | `artifacts/api-server/src/lib/fo-client.ts`, `src/lib/fo-lookups.ts`, `src/lib/fo-order.ts`, `src/routes/fo-orders.ts` |
| External Image Source | Microsoft SharePoint (Graph API, background-synced into fixed-size `thumb` 480×360 / `view` 1600×1200 JPEG renditions in Azure Blob Storage; never on the viewing path) | `artifacts/api-server/src/lib/sharepoint-images.ts`, `src/lib/picture-renditions.ts` |
| ETO App Integration | REST proxy to Tinius Olsen ETO App (`ETO_APP_API_KEY`) + read-only lookup from `crm.eto_requests` / `crm.eto_users` | `artifacts/api-server/src/lib/eto-app.ts`, `src/routes/eto-requests.ts` |
| Container Deployment | Multi-stage Docker build + runtime dependency bundler for Azure Container Apps / App Service | `Dockerfile`, `.dockerignore`, `deploy/docker-runtime-deps.mjs`, `AZURE_DEPLOYMENT.md` |

### 1.2 Database Connection Architecture

The backend maintains two logical PostgreSQL pool layers (both pointing to Azure PostgreSQL when `AZURE_PG_*` secrets are configured, with `DATABASE_URL` fallback for local app tables), hardened with connection `error` listeners and TCP keep-alive:

1. **Primary Application Pool (`pool` / `db` in `lib/db/src/index.ts`)**: Reads and writes all operational tables in schemas `d365fo`, `app`, and `crm.quote_salesordernotes`.
2. **Azure CRM / D365FO Read-Only Pool (`getAzureCrmPool()` in `lib/db/src/azure-crm.ts`)**: Reads live CRM views/tables (`crm.*`), D365FO catalog/reference/commission views (`d365fo.vw_*`), and CRM helper functions (`crm.fn_*`). The application **never writes** to read-only CRM/D365FO views or master tables.

### 1.3 Authentication, Session & Role Model (Microsoft Entra ID + Admin Console)

Sign-in is enforced on every `/api/*` endpoint except `/api/healthz`, `/api/login`, `/api/auth/callback`, `/api/me`, and `/api/logout`:

1. **Microsoft Entra ID (OIDC + PKCE)**: `/api/login` redirects to Entra ID (`scope: openid profile email`); `/api/auth/callback` exchanges the code server-to-server, validates the ID token (`aud`, `tid`, `iss`, `exp`, `nonce`), and resolves the user's email and display name.
2. **Admin Console Access Control**: Calls `ADMIN_CONSOLE_URL` with `ADMIN_CONSOLE_API_KEY` for app `"Sales Configurator"`:
   - **No access** → sign-in refused.
   - **Read Only** → `access: "read"`; permitted to call `GET`/`HEAD`/`OPTIONS` and read-only lookup `POST` endpoints (`/api/parts/commercial-text`, `/api/part-images/primary`, `/api/sales-groups/agency-sheet-rates`); all mutating calls return `403 READ_ONLY`.
   - **Read / Write** → `access: "write"`; full operational access (proposals, ETO requests, own templates, attachments, email).
   - **Admin** → `access: "write"` AND email listed in `SALES_CONFIGURATOR_ADMIN_EMAILS`; unlocks System Templates, Software Packages, Product Database pictures/locations, catalog refresh, and cross-user visibility.
3. **User Directory & Worker Roles**: Matches/creates the user in `app.app_users` by email, and queries `d365fo.vw_sales_users` for worker roles that determine hidden regional price columns (`hiddenRegions`) in Product Database.
4. **PostgreSQL Session Store**: Sessions persist in `app.user_sessions` via `connect-pg-simple` (`qc.sid` HTTP-only rolling 12-hour cookie). `requireSignIn` binds `res.locals.authUser` and overwrites client-supplied identity fields (`userId`, `ownerUserId`, `actingUserId`, `createdByUserId`, `uploadedBy`) so callers cannot impersonate another user.
5. **Local Development Fallback**: Setting `AUTH_MODE=off` outside production re-enables the browser-local **Working as** picker (`Bobby Tait` default).

---

## 2. Complete Database Tables & Views Reference (With Full Field Lists)

### 2.1 Operational Application Tables (Read / Write)

#### 1. `app.app_users`
User directory synchronized on Entra ID login (or powering local dev **Working as**), template ownership, and template sharing.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Internal user ID |
| `name` | `text` | NOT NULL | Display name (matched against `prepared_by` and CRM `owner`) |
| `email` | `text` | nullable | User email address (matched on Entra ID login; used as Send Email `From`) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Record creation timestamp |

#### 2. `app.user_sessions`
PostgreSQL session store (`connect-pg-simple`) for authenticated Microsoft Entra ID sessions and OIDC PKCE state.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `sid` | `varchar` | PK | Session cookie identifier (`qc.sid`) |
| `sess` | `json` | NOT NULL | Serialized session payload (`user`, `pendingLogin`) |
| `expire` | `timestamp(6)` | NOT NULL, indexed | Rolling 12-hour expiration timestamp |

#### 3. `d365fo.proposals`
Master record for every saved Proposal (`draft`, `sent` [displayed as **Active**], `accepted`, `ordered`, `archived`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Proposal ID |
| `proposal_number` | `text` | NOT NULL, indexed | `DRAFT-YYYY-XXXXXXXX` for drafts; promoted to 10-character `P-XXXXXXXXXX` on Activate / Send Email |
| `revision_id` | `integer` | NOT NULL, default `1` | Current revision number (incremented on **Revise**) |
| `opportunityid` | `uuid` | nullable, indexed (`proposals_opportunityid_idx`) | CRM Opportunity UUID (`crm.vw_proposal_opportunities.opportunityid`), populated automatically on create/update/revision |
| `customer_company` | `text` | NOT NULL | Customer / prospect account name |
| `end_user` | `text` | nullable | End user company (optional) |
| `prepared_by` | `text` | nullable | Salesperson display name |
| `quote_date` | `text` | NOT NULL | Proposal date (`YYYY-MM-DD`) |
| `valid_until` | `text` | nullable | Expiration date (`YYYY-MM-DD`) |
| `price_list_id` | `text` | NOT NULL | Regional price list key: `us`, `sa`, `eu-asia`, `cn` |
| `price_list_label` | `text` | NOT NULL | Human-readable price list label (e.g., `United States · USD`) |
| `quote_type` | `text` | nullable | Configurator path (`new-system`, `tooling-accessories`, `software`, `template`, etc.) |
| `status` | `text` | NOT NULL, default `'draft'` | Lifecycle state: `draft`, `sent` (**Active**), `accepted`, `ordered`, `archived` |
| `line_count` | `integer` | NOT NULL, default `0` | Number of line items |
| `system_count` | `integer` | NOT NULL, default `0` | Number of grouped systems |
| `totals_json` | `text` | NOT NULL, default `'[]'` | JSON array of `{ currency, net, list }` totals (separate per currency; never converted) |
| `details_json` | `text` | NOT NULL | JSON `QuoteDocumentDetails` payload (see Section 2.3) |
| `items_json` | `text` | NOT NULL | JSON array of `QuoteItem` line records (see Section 2.3) |
| `layout_json` | `text` | nullable | JSON `QuoteReviewLayout` (custom line order, system group boundaries) |
| `shipping_street1` | `text` | nullable | Delivery Street 1 (required for `ordered`) |
| `shipping_street2` | `text` | nullable | Delivery Street 2 |
| `shipping_street3` | `text` | nullable | Delivery Street 3 |
| `shipping_city` | `text` | nullable | Delivery City (required for `ordered`) |
| `shipping_state` | `text` | nullable | Delivery State / Province (required for `ordered`) |
| `shipping_postal_code` | `text` | nullable | Delivery Postal Code (required for `ordered`) |
| `shipping_country` | `text` | nullable | Delivery Country (required for `ordered`) |
| `created_by_user_id` | `integer` | nullable | Creator's `app.app_users.id` |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Created timestamp |
| `updated_at` | `timestamptz` | NOT NULL, `now()`, indexed | Last updated timestamp |

#### 4. `d365fo.proposal_revisions`
Immutable historical snapshots of every Proposal revision.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Snapshot row ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE | Parent proposal |
| `revision_id` | `integer` | NOT NULL, indexed with `proposal_id` | Revision number |
| `summary` | `text` | nullable | Human-readable summary of revision event |
| `saved_by` | `text` | nullable | User who saved/created the revision |
| `status` | `text` | NOT NULL, default `'draft'` | Status at snapshot time |
| `totals_json` | `text` | NOT NULL, default `'[]'` | Totals snapshot |
| `details_json` | `text` | NOT NULL | `QuoteDocumentDetails` snapshot |
| `items_json` | `text` | NOT NULL | `QuoteItem[]` snapshot |
| `layout_json` | `text` | nullable | `QuoteReviewLayout` snapshot |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Snapshot timestamp |

#### 5. `d365fo.proposal_attachments`
Metadata for files attached to a Proposal (RFQs, drawings, Customer POs, Accepted Proposal PDFs, and Agent **Order Agency Sheet PDFs**). Binary content resides in **Azure Blob Storage**.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Attachment ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE, indexed | Parent proposal |
| `storage_path` | `text` | NOT NULL | Azure Blob Storage key (`azure-blob:<blob-path>`) |
| `file_name` | `text` | NOT NULL | Original filename (sanitized via `safeFileName`) |
| `content_type` | `text` | NOT NULL | MIME type |
| `size_bytes` | `integer` | NOT NULL | File size in bytes (max 25 MB enforced) |
| `uploaded_by` | `text` | nullable | Uploader display name (bound from signed-in session) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Upload timestamp |

#### 6. `crm.quote_salesordernotes` *(and legacy `d365fo.proposal_notes`)*
Structured Sales Order Notes linked to proposals by `proposalnumberref` (automatically synced when `DRAFT-` promotes to `P-`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `rowid` | `serial` | PK | Note row ID |
| `sales_order_note_id` | `text` | NOT NULL | User-entered or generated Note ID |
| `notes_type` | `text` | NOT NULL | Validated enum: `Engineering Notes`, `Accounting Note`, `Hold Note`, `Sales Order Note`, `Sales Order Confirm`, `Shipping Notes`, `Software Note`, `Item Note`, `Manufacturing Note` |
| `restrictions` | `text` | nullable | `External` or `Internal` |
| `details` | `text` | nullable | Note body text |
| `proposalnumberref` | `text` | NOT NULL, indexed | Linked `proposal_number` |
| `created_on` | `timestamptz` | NOT NULL, `now()` | Created timestamp |

*(Legacy `d365fo.proposal_notes`: `id`, `proposal_id FK`, `body`, `author`, `created_at`.)*

#### 7. `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.quote_template_shares`
Reusable proposal templates storing structure only — never prices, currency, discounts, or Optional flags.

- **`d365fo.quote_templates`**: `id` (`serial PK`), `name` (`text NOT NULL`), `scope` (`'system' | 'user' NOT NULL`), `price_list_ids` (`text[] NOT NULL`, default `ARRAY['us','sa','eu-asia','cn']`), `owner_user_id` (`integer FK → app.app_users(id) ON DELETE CASCADE`, indexed), `created_at` (`timestamptz`), `updated_at` (`timestamptz`).
- **`d365fo.quote_template_lines`**: `id` (`serial PK`), `template_id` (`integer FK → quote_templates(id) ON DELETE CASCADE`, indexed), `position` (`integer NOT NULL`), `item_number` (`text NOT NULL`), `configuration_code` (`text`), `quantity` (`integer NOT NULL`), `system_number` (`integer`), `source` (`jsonb`).
- **`d365fo.quote_template_shares`**: `template_id` (`integer FK ON DELETE CASCADE`), `user_id` (`integer FK → app.app_users(id) ON DELETE CASCADE`, indexed); composite PK `(template_id, user_id)`.

#### 8. `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.software_package_seeds`
Pre-bundled Horizon software sets per System Type (`sc1`).

- **`d365fo.software_packages`**: `id` (`serial PK`), `name` (`text NOT NULL`), `sc1` (`text NOT NULL`, indexed), `updated_at` (`timestamptz`).
- **`d365fo.software_package_lines`**: `id` (`serial PK`), `package_id` (`integer FK → software_packages(id) ON DELETE CASCADE`, indexed), `position` (`integer NOT NULL`), `item_number` (`text NOT NULL`), `configuration_code` (`text`), `quantity` (`integer NOT NULL`), `discount_percent` (`numeric(5,2) NOT NULL default 0`).
- **`d365fo.software_package_seeds`**: `key` (`text PK`), `applied_at` (`timestamptz`).

#### 9. `d365fo.part_placements` & `d365fo.part_placement_seeds`
Display/record table tracking where catalog items appear in the Configurator (intentionally no FK to parts so catalog refreshes never lose records).

- **`d365fo.part_placements`**: `id` (`serial PK`), `item_number` (`text NOT NULL`, indexed), `quote_path` (`text NOT NULL`), `step` (`text NOT NULL`), `system_type` (`text`), `model_type` (`text`), `updated_at` (`timestamptz`).
- **`d365fo.part_placement_seeds`**: `key` (`text PK`), `applied_at` (`timestamptz`).

#### 10. `d365fo.part_images`
User-uploaded product images stored in Azure Blob Storage (combined at read time with SharePoint-sourced fixed-size JPEG renditions).

- **`d365fo.part_images`**: `id` (`serial PK`), `item_number` (`text NOT NULL`), `object_path` (`text NOT NULL`), `file_name` (`text NOT NULL`), `content_type` (`text NOT NULL`), `sort_order` (`integer NOT NULL default 0`; `0` = primary), `created_at` (`timestamptz`). Indexed on `(item_number, sort_order)`.

#### 11. `app.fo_sales_orders`
Tracks Dynamics 365 F&O Sales Order creation progress per proposal and per F&O environment (`base_url`), enabling resumable **Continue** without duplicate writes and separating UAT from PROD orders.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `proposal_id` | `integer` | PK (with `base_url`) | Proposal ID (`d365fo.proposals.id`) |
| `base_url` | `text` | PK (with `proposal_id`) | Target F&O OData base URL (UAT vs PROD) |
| `environment` | `text` | NOT NULL | Environment label (`UAT` or `PROD`) |
| `data_area_id` | `text` | NOT NULL | F&O company (`TOUS`, `TOUK`, `TOIN`, `TOCN`) |
| `sales_order_number` | `text` | nullable | Returned F&O Sales Order number once header is created |
| `status` | `text` | NOT NULL | `in_progress`, `completed`, or `failed` |
| `done` | `jsonb` | NOT NULL | Step progress (`step`, `totals`, `headerTried`, completed `notes[]`, `charges[]`, `lines[]`, `files[]`) |
| `last_error` | `text` | nullable | Last F&O OData validation or transport error message |
| `created_by` | `text` | nullable | Display name of signed-in user who initiated order creation |
| `updated_at` | `timestamptz` | NOT NULL, `now()` | Last progress update timestamp |

#### 12. `public.parts` & `public.part_prices` *(Legacy / Offline Import)*
- **`public.parts`**: `item_number` (`text PK`), `description`, `sales_unit`, `sales_classification_1`, `sales_classification_2`, `sales_classification_3`, `item_comm_group`, `item_category`, `test_standard`, `sales_notes`, `commercial_text`, `sort_order`.
- **`public.part_prices`**: `id` (`serial PK`), `item_number` (`FK → public.parts`), `configuration_code`, `configuration_name`, `price_united_states`, `price_south_america`, `price_europe_asia`, `europe_asia_currency`, `price_china`, `sort_order`.

---

### 2.2 External Read-Only Views, Tables & Functions (Azure PostgreSQL)

#### 1. `d365fo.vw_crmfopricelist_commercialtext` (View)
Authoritative 2027 Product Catalog (`WHERE priceyear = 2027`), cached in memory (`catalog-store.ts`, 5-min TTL).

| Column | Used As / Purpose |
|---|---|
| `priceyear` | Filtered to `2027` |
| `itemnumber` | Catalog Part / Item Number (`itemNumber`) |
| `itemdesc` | Part Description (`description`) |
| `configuration` | Configuration Code (`configurationCode`) |
| `configurationname` | Configuration Name (`configurationName`) |
| `"United States"` | US regional list price (USD) |
| `"South America"` | South America regional list price (USD) |
| `"Europe / Asia"` | Europe / Asia regional list price (USD or GBP) |
| `gbpinternational` | GBP price indicator/amount for Europe / Asia (`europeAsiaCurrency = 'GBP'` vs `'USD'`) |
| `"China"` | China regional list price (CNY) |
| `salesunit` | Sales Unit (`salesUnit`) |
| `salesclassification1` | SC1 / System Type (`salesClassification1`) |
| `salesclassification2` | SC2 / Category / Machine / Tooling group (`salesClassification2`) |
| `salesclassification3` | SC3 / Model Type / `Horiz-LIB` / `Horiz-AFM` (`salesClassification3`) |
| `itemcommgroup` | Item Commission Group (`itemCommGroup`) — matched to Sales Group commission rates |
| `itemcategory` | Item Category (`itemCategory`) |
| `teststandard` | Test Standard (`testStandard`) |
| `salesnotes` | Internal Sales Notes (`salesNotes`) |
| `commercialtext` | Proposal Commercial Text (`commercialText`) |

#### 2. `d365fo.vw_quote_salesgroup_commission_details` (View)
Sales Group commission rate matrix powering `/sales-groups`, Distributor automatic discount, Agent Agency Fee calculation, and Order Agency Sheet.

| Column | Purpose |
|---|---|
| `salesgroup` | Sales Group code (matched to Opportunity/Proposal `salesGroup`) |
| `salesgroupname` | Sales Group display name |
| `commissiongroup` | Commission Group code (matched to part `itemcommgroup`) |
| `commissiongroupname` | Commission Group display name (secondary match to `itemcommgroup`) |
| `discount` | Commission / discount percentage (`discountPercent`) |

#### 3. `d365fo.vw_sales_users` (View)
Worker role lookup executed at Entra ID sign-in to compute `hiddenRegions` in Product Database, and `OrderResponsiblePersonnelNumber` for Dynamics 365 F&O sales orders.

#### 3a. `crm.vw_proposal_opportunities` (View)
Proposal-to-F&O enrichment view joined by `d365fo.proposals.opportunityid` (or proposal number when present): supplies `opportunityid` (`uuid`), `cf_mappedtoax`, `contact_ax_status`, `cf_contactnumber`, company-specific customer group (`cf_customergroupus/uk/in/cn`), and `toadditionalsupport` for Dynamics 365 F&O pre-flight checks and header/line mapping.

| Column | Purpose |
|---|---|
| email column (auto-discovered, e.g. `email`) | Matched case-insensitively to signed-in Entra ID user email |
| worker-role column (auto-discovered, e.g. `workerroles` / `roles`) | Determines regional price list visibility |

#### 4. `d365fo.vw_proposal_salesgroup_list` (View)
Valid D365FO Sales Groups for Prospect selection on Proposal Detail.

| Column | Purpose |
|---|---|
| `salesgroup` | Sales Group code |
| `salesgroup_display` | Human-readable Sales Group display label |
| `available_commission_groups` | Count of commission groups configured for this Sales Group |

#### 5. `d365fo.vw_proposal_term_options` (View) & `crm.fn_prospect_term_options(uuid)` (Function)
Valid AX commercial term dropdown options for Prospects, keyed by company (`dataareaid`: `TOUS`, `TOUK`, `TOIN`, `TOCN`).

| Column | Purpose |
|---|---|
| `dataareaid` | Company code (`TOUS`, `TOUK`, `TOIN`, `TOCN`) |
| `field_name` | One of `methodofpayment`, `paymentterms`, `modeofdelivery`, `deliveryterms` |
| `value` | Option value saved to proposal |
| `label` | Option display label |
| `sort_order` | Display ordering |

#### 6. `crm.vw_open_opportunities` (View)
Live Dynamics CRM open opportunities (columns discovered dynamically at runtime via `opportunity-columns.ts`).

| Logical Field | Source View Column(s) |
|---|---|
| Opportunity ID | `opportunityid` / `opportunity_id` / `id` |
| Customer / Account ID | `customerid` / `accountid` / `parentaccountid` |
| Topic | `name` / `topic` / `opportunityname` |
| Potential Customer | `account_name` / `customerid_name` / `customername` |
| Customer / Prospect | `cf_customerprospect_name` / `customerprospect` |
| Selling Entity | `cf_sellingentity_name` / `sellingentity` (`Direct`, `Agent`, `Distributor`, etc.) |
| US / UK / IN / CN | `cf_usukin_name` / `usukin` (selects regional AX columns below & company code) |
| Price List | `price_list_name` / `pricelevelid_name` |
| Currency | `currency_code` / `transactioncurrencyid_name` / `isocurrencycode` |
| Owner | `owner_fullname` / `ownerid_name` |
| Contact | `parent_contact_name` / `parentcontactid_name` / `contact_fullname` |
| Contact Email | `emailcontactcontact` / `contact_emailaddress1` / `contactemail` |
| Opportunity Email | `emailaddress` / `opportunityemail` |
| Contact Mobile / Home Phone | `contact_mobilephone`, `contact_telephone2`, `account_telephone1` |
| Primary Address | `address1_line1`, `address1_line2`, `address1_line3`, `address1_city`, `address1_stateorprovince`, `address1_postalcode`, `address1_country` |
| Regional Account Number | `cf_accountnumberus` / `uk` / `in` / `cn` (or direct `accountnum`) |
| Regional Sales Group | `cf_salesgroupus` / `uk` / `in` / `cn` (or direct `salesgroup`) |
| Regional Delivery Terms | `cf_deliverytermsus` / `uk` / `in` / `cn` (or direct `deliveryterm`) |
| Regional Payment Terms | `cf_paymenttermsus` / `uk` / `in` / `cn` (or direct `paymentterm`) |
| Regional Mode of Delivery | `cf_modeofdeliveryus` / `uk` / `in` / `cn` (or direct `modeofdelivery`) |
| Regional Method of Payment | `cf_methodofpaymentus` / `uk` / `in` / `cn` (or direct `methodofpayment`) |
| Regional Customer Group | `cf_customergroupus` / `uk` / `in` / `cn` (used for ETO Distributor flag `REP → Yes`) |
| Pipeline / Dates / Status | `estimatedclosedate`, `estimatedvalue`, `actualclosedate`, `actualvalue`, `opportunityratingcode_name`, `closeprobability`, `createdon`, `modifiedon`, `modifiedby_name`, `statecode_name`, `statuscode_name` |

#### 7. `crm.account` (Table)
Read-only CRM Account lookup used for contacts, primary address fallback, and Send Proposal Email recipient fallback.

| Column | Purpose |
|---|---|
| `accountid` | Account UUID |
| `name` | Account display name |
| `statecode` | Active (`0`) sort preference |
| `telephone1` | Fallback account phone (`accountTelephone1`) |
| `emailaddress1` | Account email fallback (`accountEmail`) for Send Proposal Email |
| `address1_line1`, `address1_line2`, `address1_line3`, `address1_city`, `address1_stateorprovince`, `address1_postalcode`, `address1_country` | Primary account address fallback when no matching Invoice address exists |

#### 8. `crm.contact` (Table)
Read-only active CRM contacts linked to an account (`parentcustomerid = accountid AND statecode = 0`). Also queried live by `orderContact()` in `fo-lookups.ts` during Dynamics 365 F&O pre-flight checks.

| Column | Purpose |
|---|---|
| `contactid` | Contact UUID (saved as `details_json.contactId` when picked in `ContactLookupCombobox`) |
| `parentcustomerid` | Linked Account UUID (verified against proposal's customer account during F&O check) |
| `statecode` | Filtered to `0` (active) |
| `is_deleted` | Verified not `true` during F&O order contact check |
| `fullname` / `firstname` / `lastname` | Contact Name (`contactName`) |
| `emailaddress1` | Contact Email (`contactEmail`) |
| `mobilephone` | Contact Mobile Phone (`contactPhone` primary) |
| `telephone1` | Secondary phone |
| `cf_mappedtoax` | Boolean Mapped to F&O status (`Mapped to FO - True / False` shown in contact lookup; must be `True` for F&O order) |
| `cf_contactnumberus` / `uk` / `in` / `cn` | Company-specific F&O Contact Person ID (`ContactPersonId`, selected by order `dataAreaId`) |

#### 9. `crm.vw_account_customeraddress` (View)
Read-only Billing (`Invoice`) and Shipping (`Delivery`, `Alternate Delivery`) addresses linked to a CRM account (`parentid = accountid`). (`Third Party Shipping Address` is excluded from UI dropdowns.)

| Column | Purpose |
|---|---|
| `customeraddressid` | Address UUID (`id`) |
| `parentid` | Account UUID |
| `addressnumber` | Sequence number (`addressNumber`) |
| `addresstypecode_label` | Address type: `Invoice` (Billing), `Delivery` / `Alternate Delivery` (Shipping) |
| `name` | Address name (`addressName`) |
| `line1`, `line2`, `line3` | Street lines 1–3 (`street1..3`) |
| `city` | City (`city`) |
| `stateorprovince` | State / Province (`state`) |
| `postalcode` | Postal / Zip Code (`postalCode`) |
| `country` | Country (`country`) |
| `cf_axrecid` | ERP Location ID (`locationId` → `billingLocationId` / `shippingLocationId`) |
| `cf_mappedtoax` | Boolean Mapped to AX status (`mappedToAx` → `billingMappedToAx` / `shippingMappedToAx`; locks address fields on Customer accounts when `true`) |

#### 10. `crm.eto_requests` & `crm.eto_users` (Read-Only Tables)
Used by `GET /api/eto/requests/mine` to show ETO requests submitted by the signed-in user.

- **`crm.eto_requests`**: `id`, `eto_number`, `customer_name`, `quote_number`, `stage`, `request_type`, `machine_type`, `custom_details`, `submitted_by_id`, `created_at`.
- **`crm.eto_users`**: `id`, `email` (joined on `u.id = r.submitted_by_id`).

---

### 2.3 Key JSON Payload Contracts (Inside `d365fo.proposals`)

- **`details_json` (`QuoteDocumentDetails`)**: Stores `quoteNumber`, `quoteDate`, `validUntil`, `customerCompany`, `customerProspect` (`Customer` | `Prospect`), `accountNumber`, `salesGroup`, `sellingEntity`, `companyCode`, `contactId`, `contactName`, `contactEmail`, `contactPhone`, `billToAddress`, structured `addressStreet1..3` / `addressCity` / `addressState` / `addressPostalCode` / `addressCountry`, `billingLocationId`, `billingMappedToAx`, `shippingLocationId`, `shippingMappedToAx`, `shipMethod`, `deliveryTerms`, `namedPlace`, `paymentTerms`, `paymentMethod`, `salesPool`, **`requestedShipDate`**, **`confirmedShipDate`**, `warrantyPeriod`, `warrantyTerms`, `bankDocument`, `letterOfCredit`, `shippingDocuments`, `leadTime`, `endUser`, `preparedBy`, `preparedByEmail`, `notes`, `paperSize` (`letter` | `a4`), `showDiscounts`, `showNetOnly`, `printConfigline`, `includeOptional`, `includeImages`, `includeCommercialText`, `opportunityId`, `opportunityTopic`, `sentFrom`, `sentTo`, `sentDate`, `sentAt`, **`sentEmail`** (`{ from, to[], cc[], subject, body, attachments[], sentAt, mode }` for Sent Email Preview on revisions), and **`foSalesOrder`** (`{ salesOrderNumber, environment, dataAreaId, createdBy, createdAt }` — triggers the F&O SO badge and permanent read-only lock).
- **`items_json` (`QuoteItem[]`)**: Each line stores `itemNumber`, `displayItemNumber` (TBC/ETO), `etoRequestNumber`, `description`, `configurationCode`, `configurationName`, `quantity`, `prices` (all 4 regional prices + EU/Asia currency), `discount` (`{ type: 'percent' | 'amount', value, currency? }`), `optional`, `horizonLibrary`, `packageDiscount`, `distributorDiscount`, `itemCommGroup`, **`agencySalesPrice`**, **`agencyCommissionDiscount`**, **`agencyFee`**, `systemNumber`, and `source` (configurator step context for **Go to selection**).
- **`layout_json` (`QuoteReviewLayout`)**: Custom drag-and-drop line ordering and System group boundaries across Review Proposal and PDF rendering.

---

## 3. Detailed Forms, Fields & Table/View Column Mapping

### 3.1 Order Details Form (`quote-order-details.tsx` — `/quote/order-details`)

**Linked Tables / Views:**
- **Read:** `crm.vw_open_opportunities` (prefilled into draft on Create Proposal), `crm.contact`, `crm.account`, `crm.vw_account_customeraddress`, browser `localStorage` (`to-quote:document:v1`)
- **Write:** Browser `localStorage` draft → persisted to `d365fo.proposals` (`details_json` & top-level columns) on **Save and Review Proposal**

| Form Field | Control Type | Editability / Rules | Source Table / View & Column | Saved To |
|---|---|---|---|---|
| Proposal Number | Read-only text | Auto-assigned (`DRAFT-...` or `P-XXXXXXXXXX`) | `d365fo.proposals.proposal_number` | `proposals.proposal_number`, `details_json.quoteNumber` |
| Customer Name | Text | **Read-only** when `customerProspect = Customer` | `crm.vw_open_opportunities.account_name` (`potentialCustomer`) | `proposals.customer_company`, `details_json.customerCompany` |
| Account Contact Selector | Dropdown | Always selectable when account contacts exist | `crm.contact` (`contactid`, `fullname`, `emailaddress1`, `mobilephone`) + `crm.account.telephone1` | Populates Contact Name, Email, Phone |
| Contact Name | Text | **Read-only** when `customerProspect = Customer` | `crm.vw_open_opportunities.parent_contact_name` or `crm.contact.fullname` | `details_json.contactName` |
| Email | Email | **Read-only** when `customerProspect = Customer` | `crm.vw_open_opportunities.contact_emailaddress1` / `emailaddress` or `crm.contact.emailaddress1` | `details_json.contactEmail` |
| Phone Number | Tel | **Read-only** when `customerProspect = Customer` | `crm.vw_open_opportunities.contact_mobilephone` / `account_telephone1` or `crm.contact.mobilephone` | `details_json.contactPhone` |
| Prepared by | Dropdown | Owner list from CRM opportunities; defaults to signed-in user | `crm.vw_open_opportunities.owner_fullname` / `app.app_users.name` | `proposals.prepared_by`, `details_json.preparedBy` |
| End User | Text | Editable | User input | `proposals.end_user`, `details_json.endUser` |
| Billing Address Lookup | Dropdown | Always selectable (Invoice / Primary addresses) | `crm.vw_account_customeraddress` (`addresstypecode_label IN ('Invoice')`) + `crm.account.address1_*` | Populates Street 1–3, City, State, Zip, Country, `billingLocationId`, `billingMappedToAx` |
| Street 1, 2, 3 / City / State / Zip / Country | Text (7 fields) | **Read-only** when `customerProspect = Customer` AND `Mapped to AX = Yes` | `crm.vw_open_opportunities.address1_*` or `crm.vw_account_customeraddress` (`line1..3`, `city`, `stateorprovince`, `postalcode`, `country`) | `details_json.addressStreet1..3`, `addressCity`, `addressState`, `addressPostalCode`, `addressCountry`, `billToAddress` |
| Mapped to AX | Read-only badge | Shows `Yes` / `No` when resolved | `crm.vw_account_customeraddress.cf_mappedtoax` | `details_json.billingMappedToAx` |
| Ship Method | Dropdown | Editable | `crm.vw_open_opportunities.cf_modeofdelivery*` | `details_json.shipMethod` |
| Named Place | Text | Editable | User input | `details_json.namedPlace` |
| Payment Terms | Dropdown | Editable; selecting `LC` auto-selects Letter of Credit | `crm.vw_open_opportunities.cf_paymentterms*` | `details_json.paymentTerms` |
| Delivery Terms | Dropdown | Editable | `crm.vw_open_opportunities.cf_deliveryterms*` | `details_json.deliveryTerms` |
| **Requested Ship Date** | Date | Editable (required at Finalize & Accept) | User input / `details_json.requestedShipDate` | `details_json.requestedShipDate` |
| **Confirmed Ship Date** | Date | Editable (required at Finalize & Accept) | User input / `details_json.confirmedShipDate` | `details_json.confirmedShipDate` |
| Terms Warranty | Dropdown | Defaults from `cf_usukin_name` | Derived from `details_json.companyCode` | `details_json.warrantyTerms` |
| Warranty Period | Radio group | 12 / 24 / 36 months | Default `12 months` | `details_json.warrantyPeriod` |
| Shipping Documents | Checkboxes | Multi-select (`None`, Commercial Invoice, Packing List, etc.) | User input | `details_json.shippingDocuments` |
| Bank Document | Dropdown | Drives dedicated Bank Details page on Proposal PDF | Constant option list | `details_json.bankDocument` |
| Letter of Credit | Dropdown | Drives dedicated LC Procedures page on Proposal PDF | Derived from `paymentTerms` + `companyCode` | `details_json.letterOfCredit` |

---

### 3.2 Proposal Detail — Header Tab (`proposal-detail.tsx` — `/proposals/:id`)

**Linked Tables / Views:**
- **Read:** `d365fo.proposals`, `crm.vw_open_opportunities`, `crm.account`, `crm.contact`, `d365fo.vw_proposal_salesgroup_list`, `crm.fn_prospect_term_options`, `d365fo.vw_proposal_term_options`
- **Write:** `d365fo.proposals` (`PATCH /api/proposals/:id`)

| Form Field | Control Type | Editability / Rules | Source Table / View & Column | Saved To |
|---|---|---|---|---|
| Customer Name * | Text | **Read-only** when `Customer / Prospect = Customer` | `d365fo.proposals.customer_company` / `crm.vw_open_opportunities.account_name` | `proposals.customer_company`, `details_json.customerCompany` |
| Customer / Prospect | Dropdown | **Disabled** when `Customer` | `crm.vw_open_opportunities.cf_customerprospect_name` | `details_json.customerProspect` |
| Account Number | Text | **Read-only** when `Customer`; disabled when `Prospect` | `crm.vw_open_opportunities.cf_accountnumber*` | `details_json.accountNumber` |
| Contact Selector | Dropdown | Always selectable when account contacts exist | `crm.contact` (`contactid`, `fullname`, `emailaddress1`, `mobilephone`) | Updates Contact Name, Email, Phone |
| Contact Name / Email / Phone | Text / Email / Tel | **Read-only** when `Customer / Prospect = Customer` | `crm.contact` (`fullname`, `emailaddress1`, `mobilephone`) / `crm.account.telephone1` | `details_json.contactName`, `contactEmail`, `contactPhone` |
| Prepared By | Dropdown | Editable | `crm.vw_open_opportunities.owner_fullname` | `proposals.prepared_by`, `details_json.preparedBy` |
| Proposal Date / Valid Until | Date | Editable | `d365fo.proposals.quote_date`, `valid_until` | `proposals.quote_date`, `valid_until`, `details_json` |
| Sales Group | Dropdown (Prospect) / Text | Prospect picks from `d365fo.vw_proposal_salesgroup_list` | `d365fo.vw_proposal_salesgroup_list.salesgroup` or `crm.vw_open_opportunities.cf_salesgroup*` | `details_json.salesGroup` |
| Payment Terms / Ship Method / Delivery Terms / Payment Method | Dropdown / Text | Prospect options from `crm.fn_prospect_term_options` / `d365fo.vw_proposal_term_options` | `crm.vw_open_opportunities.cf_*` or `d365fo.vw_proposal_term_options` (`field_name`, `value`, `label`) | `details_json.paymentTerms`, `shipMethod`, `deliveryTerms`, `paymentMethod` |
| Named Place / Customer Ref / End User | Text | Editable | `details_json` / `proposals.end_user` | `details_json`, `proposals.end_user` |
| **Requested Ship Date** | Date | Editable; auto-populated from Finalize & Accept | `details_json.requestedShipDate` | `details_json.requestedShipDate` |
| **Confirmed Ship Date** | Date | Editable; auto-populated from Finalize & Accept | `details_json.confirmedShipDate` | `details_json.confirmedShipDate` |
| Machine Type | Read-only text | Derived from `items_json` machine `source.classification1/3` | `d365fo.proposals.items_json` | Display only |
| Terms Warranty / Warranty Period / Shipping Documents / Bank Document / Letter of Credit | Selects / Radios / Checkboxes | Editable | `details_json` | `details_json` |

---

### 3.3 Proposal Detail — Addresses Tab (`proposal-detail.tsx` — `/proposals/:id`)

**Linked Tables / Views:**
- **Read:** `d365fo.proposals`, `crm.vw_account_customeraddress`, `crm.account`
- **Write:** `d365fo.proposals` (`details_json` for billing; `shipping_*` columns + `details_json` for shipping)

| Form Section & Field | Control Type | Editability / Rules | Source Table / View & Column | Saved To |
|---|---|---|---|---|
| **Billing Address Lookup** | Dropdown | Always selectable (`Invoice` & `Primary` addresses) | `crm.vw_account_customeraddress` (`addresstypecode_label = 'Invoice'`) + `crm.account.address1_*` | Populates Customer Address fields, `billingLocationId`, `billingMappedToAx` |
| Customer Address (Street 1–3, City, State, Zip, Country) | Text (7 fields) | **Read-only** when `Customer` AND `Mapped to AX = Yes` | `crm.vw_account_customeraddress` (`line1..3`, `city`, `stateorprovince`, `postalcode`, `country`) | `details_json.addressStreet1..3`, `addressCity`, `addressState`, `addressPostalCode`, `addressCountry`, `billToAddress` |
| Billing Location ID / Mapped to AX | Read-only | Always read-only | `crm.vw_account_customeraddress.cf_axrecid`, `cf_mappedtoax` | `details_json.billingLocationId`, `billingMappedToAx` |
| **Shipping Address Lookup** & Copy Customer | Dropdown / Button | Always selectable (`Delivery`, `Alternate Delivery`, `Third Party Shipping Address`) | `crm.vw_account_customeraddress` (`addresstypecode_label IN (...)`) | Populates Shipping Address fields, `shippingLocationId`, `shippingMappedToAx` |
| Shipping Address (Street 1–3, City, State, Postal Code, Country) | Text (7 fields) | **Read-only** when `Customer` AND `Mapped to AX = Yes`; required before `Ordered` | `crm.vw_account_customeraddress` (`line1..3`, `city`, `stateorprovince`, `postalcode`, `country`) | `proposals.shipping_street1..3`, `shipping_city`, `shipping_state`, `shipping_postal_code`, `shipping_country` |
| Shipping Location ID / Mapped to AX | Read-only | Always read-only | `crm.vw_account_customeraddress.cf_axrecid`, `cf_mappedtoax` | `details_json.shippingLocationId`, `shippingMappedToAx` |

---

### 3.4 Proposal Detail — Lines, Sales Notes, Attachments, Revisions & ETO Sections

| Section | Fields | Source Table / View & Columns | Written To |
|---|---|---|---|
| **Lines Tab** | System, Item Number / Configuration, Description, Qty, Optional, Currency Totals | `d365fo.proposals.items_json`, `totals_json` | Edited via Configurator (**Resume / Edit Lines**) |
| **Sales Order Notes** | Note ID (`sales_order_note_id`), Note Type (`notes_type`), Restrictions (`restrictions`), Details (`details`) | `crm.quote_salesordernotes` (filtered by `proposalnumberref = proposal_number`) | `crm.quote_salesordernotes` (`POST` / `PATCH` / `DELETE`; blocked when Ordered) |
| **Attachments** | File upload (max 25 MB), File Name, Size, Uploaded By, **In-App Preview** (`?inline=1`), Download, Delete | `d365fo.proposal_attachments` + Azure Blob Storage | `d365fo.proposal_attachments` + Azure Blob Storage (Upload/Delete blocked when Ordered) |
| **Revisions** | Rev #, Status, Summary, Saved By, Timestamp, View Snapshot PDF, **Sent Email Preview** | `d365fo.proposal_revisions` (`proposal_id`, `revision_id`, `summary`, `saved_by`, `status`, `details_json`, `items_json`) | `d365fo.proposal_revisions` (on Revise / Activate / Send Email; blocked when Ordered) |
| **Linked ETO Requests** | ETO #, Stage, Request Type, Machine Type, Custom Details, **Attach summaries** (`ETO Summary ETO-NNNN.pdf`) | ETO App API (`/eto-requests?quoteNumber=...`) | ETO App API + `d365fo.proposal_attachments` (blocked when Ordered) |

---

### 3.5 Lifecycle & Pricing Dialogs — Field-to-Table Mapping

| Dialog | Form Fields & Rules | Source Tables / Views & Columns | Written To |
|---|---|---|---|
| **Finalize & Accept Proposal** (`finalize-accept-dialog.tsx`) | Step 1: **Requested Ship Date \*** (required), **Confirmed Ship Date \*** (required), Purchase Order file upload (drag & drop, max 25 MB each). Step 2: Preview ACCEPTED PDF + summary of dates & files to attach. | `d365fo.proposals` (`details_json`, `items_json`, `layout_json`), `d365fo.vw_crmfopricelist_commercialtext` (`itemcommgroup`), `d365fo.vw_quote_salesgroup_commission_details` (`discount`), `d365fo.part_images` | `d365fo.proposals` (`status='accepted'`, `details_json.requestedShipDate`, `details_json.confirmedShipDate`), `d365fo.proposal_attachments` + Azure Blob Storage (PO files, Accepted Proposal PDF, and for Agent: Order Agency Sheet PDF) |
| **Create Order** (`create-order-dialog.tsx`) | Delivery Address dropdown * (required; `Delivery` type only), read-only Street 1–3 / City / State / Postal Code / Country, Ship Method, Delivery Terms, Named Place | `crm.vw_account_customeraddress` (`addresstypecode_label = 'Delivery'`, `line1..3`, `city`, `stateorprovince`, `postalcode`, `country`, `cf_axrecid`, `cf_mappedtoax`), `crm.fn_prospect_term_options` / `d365fo.vw_proposal_term_options` | `d365fo.proposals` (`status='ordered'`, `shipping_*`, `details_json.shipMethod`, `deliveryTerms`, `namedPlace`, `shippingLocationId`, `shippingMappedToAx`) |
| **Send Proposal Email** (`send-proposal-email-dialog.tsx`) | Read-only **From** (`app.app_users.email` from Entra ID session), **To** (auto-filled from `details_json.contactEmail` → `crm.contact.emailaddress1` → `crm.account.emailaddress1`), CC, Subject, Body, Attachment checkboxes (Proposal Report PDF; + Order Agency Sheet PDF only when `sellingEntity = Agent` and `status = accepted`) | `app.user_sessions`, `d365fo.proposals`, `d365fo.proposal_attachments`, `crm.contact.emailaddress1`, `crm.account.emailaddress1` | `d365fo.proposals` (promotes `DRAFT-` → `P-XXXXXXXXXX` and `draft` → `sent`, saves `sentFrom`/`sentTo`/`sentDate`/`sentAt`), `d365fo.proposal_revisions` |
| **Activate Proposal** (`mark-proposal-sent-dialog.tsx`) | **Sent To \***, **Sent Date \*** | `d365fo.proposals` | `d365fo.proposals` (`status='sent'`, promotes `DRAFT-` → `P-XXXXXXXXXX`, `details_json.sentTo/sentDate`), `d365fo.proposal_revisions` |
| **Add Item Dialog** (`quote-add-item-dialog.tsx`) | Configuration, Quantity, Optional, Discount, and when `sellingEntity = Agent`: **Agency Sales Price** (> 0 required) & calculated **Agency Fee** | `d365fo.vw_crmfopricelist_commercialtext` (`itemnumber`, `configuration`, 4 regional prices, `itemcommgroup`, `salesnotes`), `d365fo.vw_quote_salesgroup_commission_details` (`discount`), `d365fo.part_images` | Browser `localStorage` draft (`to-quote:items:v1`) → `d365fo.proposals.items_json` |
| **Software Package Agent Dialog** (`quote-software-package-agent-dialog.tsx`) | Triggered for **Software Packages** & **Recommended Software** when `sellingEntity = Agent`. Prompts **Agency Sales Price** (> 0 required) & calculated **Agency Fee** for **non-library lines only**; Horizon Library lines (`SC3 = Horiz-LIB`) are excluded and added automatically with package discount | `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.vw_crmfopricelist_commercialtext` (`itemcommgroup`, regional prices), `d365fo.vw_quote_salesgroup_commission_details` (`discount`) | Browser `localStorage` draft → `d365fo.proposals.items_json` (`agencySalesPrice`, `agencyFee`, `agencyCommissionDiscount`, `itemCommGroup`) |

---

### 3.6 Other Pages & Admin Forms — Table/View Mapping

| Page / Form | Route | Key Fields | Tables / Views Read | Tables / Stores Written |
|---|---|---|---|---|
| **Home Dashboard** (`home.tsx`) | `/` | 6 KPI tiles (Open Opportunities, Open Proposals, **Proposals Accepted**, **Proposal Ordered**, Price List Items, Templates), **Recent Proposals** & **Recent Drafts** (above **ETO Requests**), **New Proposal** | `d365fo.proposals`, `crm.vw_open_opportunities`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.quote_templates`, `crm.eto_requests`, `crm.eto_users`, ETO App API | None |
| **Proposals Grid** (`proposals.tsx`) | `/proposals` | Open / All / Archived tabs, search, per-column filters, sort, pagination, **Export to Excel** | `d365fo.proposals` | None |
| **Opportunities Grid & Detail** (`opportunities.tsx`, `opportunity-detail.tsx`) | `/opportunities`, `/opportunities/:id` | All 29 CRM opportunity columns, filters, **Export to Excel**, Linked Proposals, **Create Proposal** | `crm.vw_open_opportunities`, `d365fo.proposals` | Browser `localStorage` draft on Create Proposal |
| **Sales Group Grid** (`sales-groups.tsx`) | `/sales-groups` | `salesgroup`, `salesgroupname`, `commissiongroup`, `commissiongroupname`, `discount` | `d365fo.vw_quote_salesgroup_commission_details` | None |
| **Order Agency Sheet** (`order-agency-sheet.tsx`) | Modal from Proposal Detail & Review | Item #, Qty, Actual Price, Gross Amount, Agency Sales Price, Agency Net, Discount (Comm %), Diff, Agency Commission, Total Agency Commission; Print PDF / Export CSV | `d365fo.proposals.items_json`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.vw_quote_salesgroup_commission_details` | None |
| **Product Database & Part Record** (`database.tsx`, `part-detail-page.tsx`) | `/database`, `/parts/:itemNumber` | Item #, Description, SC1/2/3, Comm Group, Category, Test Standard, 4 regional prices (role-filtered), Sales Notes, Commercial Text, Product Images, Configurator Locations | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.part_images`, `d365fo.part_placements`, Azure Blob Storage, SharePoint Graph API | `d365fo.part_images`, `d365fo.part_placements`, Azure Blob Storage |
| **Quote Configurator Settings Bar** (`quote-settings-bar.tsx`) | Top of `/quote/*` | **Price List** (plain read-only text when from Opportunity; dropdown only for new standalone template), **Discount** (All Lines / By Line / None), **Optional** (All Lines / By Line / None) | Browser `localStorage` draft | Browser `localStorage` draft |
| **Template Proposals** (`templates.tsx`) | `/templates` | Template Name, Scope (`system`/`user`), Price Lists (`us`/`sa`/`eu-asia`/`cn`), ordered lines (`item_number`, `configuration_code`, `quantity`, `system_number`), Shares (`user_id`) | `d365fo.quote_templates`, `quote_template_lines`, `quote_template_shares`, `app.app_users`, `d365fo.vw_crmfopricelist_commercialtext` | `d365fo.quote_templates`, `quote_template_lines`, `quote_template_shares` |
| **Software Packages** (`software-packages.tsx`) | `/software-packages` | Package Name, System Type (`sc1`), ordered lines (`item_number`, `configuration_code`, `quantity`, `discount_percent`) | `d365fo.software_packages`, `software_package_lines`, `d365fo.vw_crmfopricelist_commercialtext` | `d365fo.software_packages`, `software_package_lines` |
| **ETO Requests & Creation Dialog** (`eto-requests.tsx`, `eto-request-dialog.tsx`) | `/eto-requests`, Review Proposal | ETO #, Customer Name, Quote #, Stage, Request Type, Machine Type, Distributor (`REP → Yes`), Custom Details | ETO App API, `crm.eto_requests`, `crm.eto_users`, `crm.vw_open_opportunities` | ETO App API |

---

## 4. Technical Flows by Functionality

### 4.1 Selling Entity Commission Pricing & Order Agency Sheet Flow

1. **Commission Rate Lookup**: Both `GET /api/sales-groups/commission-discount` (single item in `QuoteAddItemDialog`) and `POST /api/sales-groups/agency-sheet-rates` (batch items for `QuoteSoftwarePackageAgentDialog`, `OrderAgencySheetViewer`, and `FinalizeAcceptDialog`) resolve each item's `itemcommgroup` from the live catalog (`getCatalog()`) and match `(salesGroup, itemCommGroup)` against `d365fo.vw_quote_salesgroup_commission_details`.
2. **Distributor (`Selling Entity = Distributor`)**: Automatically fills the line's discount percentage with the matched `discountPercent`.
3. **Agent (`Selling Entity = Agent`)**:
   - **Single Item & Software Packages / Recommended Software**: Line entry captures **Agency Sales Price** (warning popup if 0 or blank) and computes **Agency Fee** = `((Actual Price × (Discount % / 100)) + (Agency Sales Price − Actual Price)) × Qty`. For Software Packages and Recommended Software, `QuoteSoftwarePackageAgentDialog` prompts only for non-library lines (`!horizonLibrary`); Horizon Library lines are excluded from the popup and added automatically with their package discount.
   - **Order Agency Sheet (`buildOrderAgencySheet` in `lib/order-agency-sheet.ts`)**:
     - `Gross Amount = Qty × Actual Price`
     - `Agency Net = Agency Sales Price × Qty` (defaults to `Actual Price` if no explicit Agency Sales Price was entered)
     - `Discount Amount = (Discount % / 100) × Actual Price × Qty`
     - `Diff = Agency Net − Gross Amount`
     - `Agency Commission = Discount Amount + Diff`
     - `Total Agency Commission = Σ Agency Commission` (per currency, excluding Optional items).

### 4.2 Customer Account, AX-Mapped Address & Ordered Proposal Lock Rules

**Customer Account & AX-Mapped Address Locks (`quote-customer-lock.ts`):**
Applied identically on both **Order Details** (`/quote/order-details`) and **Proposal Detail** (`/proposals/:id`):
- When `details.customerProspect` is `Customer`:
  - **Customer fields** (`Customer Name`, `Customer / Prospect`, `Account Number`) are non-editable (`readOnly` / `disabled`).
  - **Commercial terms** (`Payment Terms`, `Ship Method`, `Delivery Terms`) are read-only on Proposal Detail.
  - **Searchable Contact combobox** (`ContactLookupCombobox`) remains enabled so users can switch contacts on the account (showing `Mapped to FO - True / False` from `crm.contact`), while `Contact Name`, `Contact Email`, and `Contact Phone / Mobile` are `readOnly`.
  - **Searchable Billing & Shipping Address comboboxes** (`AddressLookupCombobox`, two-row display, excluding `Third Party Shipping Address`) remain enabled so users can pick any account address; whenever the selected or matched address has `cf_mappedtoax = true` (`Mapped to AX = Yes`), all Street 1–3, City, State/Province, Postal Code, and Country fields are `readOnly`. Selecting an address with `Mapped to AX = No` or working on a `Prospect` account leaves address fields editable.

**Ordered / F&O Sales Order Permanent Read-Only Lock (`artifacts/api-server/src/lib/proposal-lock.ts`):**
- Triggered whenever `status === "ordered"` **or** `details.foSalesOrder.salesOrderNumber` is non-empty (or `app.fo_sales_orders` holds a completed / other-environment order).
- **Server-side enforcement (HTTP `409 Conflict`, `{ error, locked: true }`)**: Blocks `POST /api/proposals` (upsert on existing), `PATCH /api/proposals/:id`, `DELETE /api/proposals/:id`, `POST /:id/revisions`, `POST /:id/send-email`, `POST /:id/mark-sent`, `POST/PATCH/DELETE /:id/notes`, `POST /:id/parse-po`, `POST/PUT/DELETE /:id/attachments*`, `POST /:id/eto-summaries`, `POST /api/eto/requests`, and `POST /:id/fo-order`. `buildFoPlan()` also emits blocking `status` and `already-ordered` errors.
- **UI enforcement (`proposal-detail.tsx`, `create-order-dialog.tsx`)**: Displays a teal read-only lock banner with the linked F&O SO number, locks all Header and Address inputs/selects/checkboxes/radios, and hides Create Order, Save Changes, Pull/Copy, Attachment Upload/Delete, Sales Note Add/Edit/Delete, Attach ETO Summaries, and all status-changing buttons. Read-only actions (View / Print PDF, Order Agency Sheet, Revision PDF & Sent Email Preview, Attachment Preview / Download) remain available.

### 4.3 Proposal Lifecycle, Ship Dates, Finalization & Email Rules

```
                      ┌─────────────────────────────────────────────────────────┐
                      │                     Revise (POST /:id/revisions)        │
                      │           Increments Rev #, resets status ──▶ Draft     │
                      ▼                                                         │
┌────────┐  Send Email (POST /:id/send-email)                                   │
│        │  OR Activate (POST /:id/mark-sent)        ┌────────┐                 │
│  DRAFT ├──────────────────────────────────────────▶│ ACTIVE ├─────────────────┘
│        │  • Promotes DRAFT- to P-XXXXXXXXXX        │ (sent) │
└────┬───┘  • Stores sentFrom / sentTo / sentDate    └────┬───┘
     │                                                    │ Finalize & Accept (2 steps)
     │ Archive (PATCH status='archived')                  │ • Requires Requested & Confirmed Ship Dates
     ├────────────────────────────────────────────────────┤ • Copies dates + PO files to proposal
     ▼                                                    │ • Always attaches Accepted Proposal PDF
┌──────────┐                                              │ • If Agent: ALSO attaches Order Agency Sheet PDF
│ ARCHIVED │                                              ▼
└──────────┘                                        ┌──────────┐  Return to Active (PATCH status='sent')
                                                    │ ACCEPTED ├───────────────────▶ ACTIVE
                                                    └────┬─────┘
                                                         │ Create Order (PATCH status='ordered')
                                                         │ • Requires Delivery-only Ship To Address
                                                         ▼
                                                    ┌─────────┐
                                                    │ ORDERED │
                                                    └─────────┘
```

**Proposal Document Bank Details & Letter of Credit Pages (`quote-document.tsx`, `quote-document-pdf.ts`):**
- Bank Details (`.qd-bank-page`) and Letter of Credit Procedures (`.qd-lc-page`) each start on a dedicated page in both browser print and `jsPDF` export.
- When `paymentTerms` is Letter of Credit (`LC`), `letterOfCreditFromPaymentAndUsUkIn` resolves the default LC procedure from `companyCode` (`usukin`) and adjusts currency wording to match the proposal's active currency.

**Send Email Rules (`POST /api/proposals/:id/send-email` + `SendProposalEmailDialog` + `proposal-email.ts`):**
- Available on **Draft** and **Active (`sent`)** proposals (removed from Accepted and Ordered proposals; Draft transitions to Active, Active retains status).
- **Multi-Recipient Chip Inputs & Manual Files**: **To** and **CC** use full-width multi-recipient chip inputs (Enter/Tab/comma/semicolon/paste) with contact quick-pick; an **Add files** button lets users attach additional local files (up to 25 MB each).
- **Sent Email Preview**: Full email details (`from`, `to`, `cc`, `subject`, `body`, `attachments`, `sentAt`, `mode`) are stored in `details_json.sentEmail` on both the proposal and the active revision so users can click **Email** on any sent revision to inspect the exact sent message.
- **Live Microsoft Graph Transport**: Acquires a cached OAuth2 client-credentials token (`AZURE_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, scope `https://graph.microsoft.com/.default`, `Mail.Send` application role) and sends via `POST https://graph.microsoft.com/v1.0/users/{from}/sendMail` (`saveToSentItems: true`). When total binary attachment size exceeds 2.5 MB, automatically uses Graph Draft → inline/chunked `createUploadSession` (3.2 MB chunks) → `POST /messages/{id}/send`.

**Sales Pool, Named Place, PO Parsing, ETO Summaries & Finalize & Accept Rules:**
- **Sales Pool (`deriveSalesPool`)**: Automatically derived on every proposal save/update (`"System"` for system quotes or Software Only; `"Parts"` for Tooling/Accessories/Parts) and stored in `details.salesPool`.
- **Named Place (`proposal-named-place.ts`)**: Auto-populated strictly from **Delivery Address** (`City, State, Postal/Zip Code`) on Draft → Active activation and updated live whenever the Delivery Address changes.
- **PO Parsing & Delivery Address Verification (`POST /api/proposals/:id/parse-po`, `lib/po-parser.ts`)**: In Finalize & Accept Step 1, uploading a Customer PO PDF/text file automatically extracts the PO Number (pre-filling Customer Reference / RFQ) and compares the PO ship-to address against the proposal's Delivery Address, surfacing a Delivery Address mismatch warning popup if they differ.
- **ETO Summary PDFs (`POST /api/proposals/:id/eto-summaries`, `lib/eto-summary.ts`)**: Automatically generates and attaches `"ETO Summary ETO-NNNN.pdf"` (Sales view) for all ETO requests linked to the proposal number or ETO lines after Finalize & Accept and before Create Order checks.
- **Order Agency Sheet Visibility**: Shown on Proposal Detail only when the linked Opportunity's **Selling Entity** is `Agent` (`isAgentSellingEntity`).

### 4.4 Dynamics 365 F&O Direct Sales Order Integration (`fo-client.ts`, `fo-lookups.ts`, `fo-order.ts`, `routes/fo-orders.ts`)

- **Pre-Flight Readiness Checks (`GET /api/proposals/:id/fo-order`)**: Queries `crm.vw_proposal_opportunities` (additional support, customer group), **`crm.contact` live** via `orderContact()` (selected proposal `contactId` first, else opportunity's `parentcontactid`; checks `cf_mappedtoax = True`, `is_deleted`, `parentcustomerid`, and company-specific `cf_contactnumberus/uk/in/cn`), `d365fo.vw_sales_users` (personnel number), F&O `CustomersV3` (verifies customer exists in `dataAreaId` and falls back to `CustomerGroupId`), F&O `ContactPersons` (verifies `ContactPersonId` is active and belongs to the customer's `PartyNumber`), F&O `ReleasedProductsV2`, and duplicate-order check by `CRMQuoteNum`. Blocks with hard errors if the proposal is already Ordered or linked to an F&O Sales Order.
- **Background Order Creation (`POST /api/proposals/:id/fo-order`, polled via `GET /:id/fo-order/progress`)**: Persists per-environment progress in `app.fo_sales_orders` (keyed by `proposal_id, base_url` so UAT and PROD are tracked independently) with a per-proposal lock. Creates in sequence:
  1. **Header (`SalesOrderHeadersV2`)** — `dataAreaId`, Delivery Address & `DeliveryAddressLocationId`, Ship Dates, `CRMQuoteNum`/`OrderIDCRM`/`ScribeCRMKey`, `PurchOrderFormNum`, delivery contact & verified `ContactPersonId`, `SalesOrderPoolId`, `CommissionSalesRepresentativeGroupId`, `CustGroup`, `AgencyOrder`, `ExportReason` (Named Place), `InReview: "Yes"`.
  2. **Notes (`SalesOrderHeaderDocumentAttachments`, `SO Note`)** — from `crm.quote_salesordernotes`.
  3. **Charges (`TOSalesOrderHeaderChargeV2`)** — built-in Fee items (`Fee-100` … `Fee-340`, overrideable via `FO_CHARGE_CODES`); service items (`SRVTO-*`, `Fee-Calib`, `Fee-Train`, `Fee-Rigging`) remain order lines.
  4. **Lines (`SalesOrderLinesV3`)** — non-Optional lines with ETO/TBC item resolution, Agency/Distributor commission fields, and catalog classifications.
  5. **Files (`SalesOrderHeaderDocumentAttachments`, `SO File`)** — every proposal attachment streamed from Azure Blob Storage.
- **Idempotent Resume & PROD Safeguards**: If any step fails, **Continue** checks existing records in F&O (`CRMQuoteNum`, note name, `ChargeLineNumber`, `CustomersLineNumber`, attachment description) and sends only missing items. When targeting PROD (`FO_ENVIRONMENT=PROD` or non-sandbox `FO_BASE_URL`), the UI shows a red **PROD** badge and requires an explicit confirmation checkbox before creating a real sales order.

### 4.5 Azure Blob Storage & Product Picture Renditions

- **Proposal Attachments (`attachment-storage.ts`)**: Streams uploads/downloads directly to/from Azure Blob Storage (`AZURE_STORAGE_BLOB_ENDPOINT`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`/`CLIENT_ID`/`CLIENT_SECRET`) with `azure-blob:` prefix in `d365fo.proposal_attachments.storage_path`.
- **Product Pictures (`sharepoint-images.ts`, `picture-renditions.ts`, `picture-store.ts`)**: SharePoint folder index refreshes in the background (every 10 min); `sharp` builds `thumb` (480×360) and `view` (1600×1200) JPEG renditions stored in Azure Blob Storage and served from memory/blob cache so SharePoint Graph API is never on the user viewing path.

---

## 5. Complete REST API Reference (`/api`)

| Router | Method & Endpoint | Description |
|---|---|---|
| **Health** | `GET /api/healthz` | Service liveness check (public) |
| **Auth** | `GET /api/login`, `GET /api/auth/callback`, `GET /api/me`, `POST /api/logout` | Microsoft Entra ID OIDC PKCE login, Admin Console access & `vw_sales_users` role check, session hydration & sign-out |
| **Catalog / Parts** | `GET /api/parts`, `/export`, `/:itemNumber`, `POST /api/parts/commercial-text`, `POST /api/parts/refresh`, `GET /api/catalog/summary`, `/filters`, `/quote/classifications` | Live 2027 catalog from `d365fo.vw_crmfopricelist_commercialtext` with worker-role price filtering and Excel export |
| **Sales Groups** | `GET /api/sales-groups`, `GET /api/sales-groups/filters`, `GET /api/sales-groups/by-sales-group`, `GET /api/sales-groups/commission-discount`, `POST /api/sales-groups/agency-sheet-rates` | Commission rate grid, single-item & batch rate lookups from `d365fo.vw_quote_salesgroup_commission_details` |
| **ETO Requests** | `GET /api/eto/requests/mine`, `GET /api/eto/requests`, `GET /api/eto/read/*`, `POST /api/eto/requests` | User's ETO requests (`crm.eto_requests`/`crm.eto_users`), proposal-linked ETOs, and ETO App proxy |
| **Part Images** | `GET /api/part-images`, `POST /api/part-images/primary`, `/upload-url`, `/`, `PUT /reorder`, `GET /:id/file`, `GET /sp/:driveItemId/file`, `GET /status`, `DELETE /:id` | Product images & SharePoint fixed-size renditions served from Azure Blob Storage |
| **Part Placements** | `GET/POST /api/parts/:itemNumber/placements`, `PUT/DELETE /api/parts/:itemNumber/placements/:placementId` | Quote Configurator Location records (Admin writes) |
| **Opportunities** | `GET /api/opportunities`, `/export`, `/filters`, `/summary`, `/columns`, `/contacts` (includes `accountEmail`), `/addresses`, `/sales-groups`, `/prospect-terms`, `/:id` | Read-only Dynamics CRM opportunities, contacts, account email, addresses (`cf_mappedtoax`, `cf_axrecid`), and AX commercial terms |
| **Proposals** | `GET /api/proposals`, `/export` (`?view=open\|activated\|all\|archived`), `/:id`, `POST /api/proposals`, `PATCH /api/proposals/:id`, `DELETE /api/proposals/:id` | Full Proposal CRUD (`opportunityid` persisted on create/update/revision), lifecycle transitions, Sales Pool, Named Place, Ship Dates, Excel export |
| | `POST /api/proposals/:id/revisions`, `POST /:id/send-email`, `POST /:id/mark-sent`, `POST /:id/parse-po`, `POST /:id/eto-summaries` | Revision snapshots, live Microsoft Graph email delivery with Sent Email Preview, Draft→Active promotion, PO PDF/text parsing & Delivery Address check, and automatic ETO Summary PDF attachment (all return HTTP 409 when Ordered) |
| | `GET/POST /api/proposals/:id/fo-order`, `GET /api/proposals/:id/fo-order/progress` | Dynamics 365 F&O pre-flight readiness checks (live `crm.contact` + F&O checks), background Sales Order creation (Header → Notes → Charges → Lines → SO File), and resumable progress polling (returns HTTP 409 once Ordered/linked) |
| | `POST/PATCH/DELETE /api/proposals/:id/notes(/:noteId)` | Add, edit, or delete Sales Order Notes in `crm.quote_salesordernotes` (returns HTTP 409 when Ordered) |
| | `POST /api/proposals/:id/attachments/upload-url`, `PUT /:id/attachments/upload/:uploadId`, `POST /:id/attachments`, `GET /:id/attachments/:attachmentId/download(?inline=1)`, `DELETE /:id/attachments/:attachmentId` | Streaming Azure Blob Storage attachment upload, inline preview/download, and deletion (uploads/deletes return HTTP 409 when Ordered) |
| **Templates & Users** | `GET /api/users`, `GET/POST /api/templates`, `GET/PATCH/DELETE /api/templates/:templateId`, `PUT /api/templates/:templateId/shares` | User directory, System & User templates, sharing |
| **Software Packages** | `GET/POST /api/software-packages`, `GET/PUT/DELETE /api/software-packages/:packageId` | Horizon software bundle definitions (Admin writes) |
