# Tinius Olsen Sales Configurator — Technical Documentation

*Last updated: December 21, 2026*

**Document Scope:** Complete technical reference covering system architecture, Microsoft Entra ID authentication & authorization, Azure Blob Storage, database schemas (operational tables, external CRM/D365FO views, and JSON payload contracts), a form-by-form table usage mapping, end-to-end functional flows (including Agent/Distributor commission pricing, Order Agency Sheet, ETO integration, and Proposal Email delivery), Azure container deployment, and the complete REST API surface.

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
| External Image Source | Microsoft SharePoint (Graph API, background-synced into fixed-size `thumb` 480×360 / `view` 1600×1200 JPEG renditions in Azure Blob Storage; never on the viewing path) | `artifacts/api-server/src/lib/sharepoint-images.ts`, `src/lib/picture-renditions.ts` |
| ETO App Integration | REST proxy to Tinius Olsen ETO App (`ETO_APP_API_KEY`) | `artifacts/api-server/src/lib/eto-app.ts`, `src/routes/eto-requests.ts` |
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

## 2. Database & External View Schema Reference

### 2.1 Operational Application Tables (Read / Write)

#### A. `app.app_users` & `app.user_sessions`

**`app.app_users`** — User directory synchronized on Entra ID login (or powering the local dev **Working as** selector), template ownership, and template sharing.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Internal user ID |
| `name` | `text` | NOT NULL | Display name (matched against `prepared_by` and CRM `owner`) |
| `email` | `text` | nullable | User email address (matched on Entra ID login; used as Send Email sender) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Record creation timestamp |

**`app.user_sessions`** — `connect-pg-simple` session table (`sid varchar PK`, `sess json NOT NULL`, `expire timestamp(6) NOT NULL`, indexed on `expire`) storing authenticated Entra ID `SessionUser` records and temporary PKCE `pendingLogin` state.

---

#### B. `d365fo.proposals`
Master record for every saved Proposal (`draft`, `sent` [displayed as **Active**], `accepted`, `ordered`, `archived`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Proposal ID |
| `proposal_number` | `text` | NOT NULL, indexed | `DRAFT-YYYY-XXXXXXXX` for drafts; promoted to `P-XXXXXX` on Activate / Send Email |
| `revision_id` | `integer` | NOT NULL, default `1` | Current revision number (incremented on **Revise**) |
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
| `shipping_street1..3`, `shipping_city`, `shipping_state`, `shipping_postal_code`, `shipping_country` | `text` | nullable | Delivery address fields (Street 1, City, State, Postal Code, Country required before `ordered`) |
| `created_by_user_id` | `integer` | nullable | Creator's `app.app_users.id` |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL, `now()` | Timestamps (`updated_at` indexed) |

**Indexes:** `proposals_number_idx (proposal_number)`, `proposals_updated_idx (updated_at)`.

---

#### C. `d365fo.proposal_revisions`
Immutable historical snapshots of every Proposal revision (`proposal_id FK → d365fo.proposals(id) ON DELETE CASCADE`, `revision_id`, `summary`, `saved_by`, `status`, `totals_json`, `details_json`, `items_json`, `layout_json`, `created_at`). Indexed on `(proposal_id, revision_id)`.

---

#### D. `d365fo.proposal_attachments`
Metadata for files attached to a Proposal (customer RFQs, drawings, Customer POs, Accepted Proposal PDFs, and Agent **Order Agency Sheet PDFs**). Binary bytes reside in **Azure Blob Storage** (`storage_path` prefixed with `azure-blob:`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Attachment ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE | Parent proposal |
| `storage_path` | `text` | NOT NULL | Azure Blob Storage key (`azure-blob:<container-blob-path>`) |
| `file_name` | `text` | NOT NULL | Original filename (sanitized via `safeFileName`) |
| `content_type` | `text` | NOT NULL | MIME type |
| `size_bytes` | `integer` | NOT NULL | File size (max 25 MB enforced in API) |
| `uploaded_by` | `text` | nullable | Uploader display name (bound from signed-in session) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Upload timestamp |

**Indexes:** `proposal_attachments_proposal_idx (proposal_id)`.

---

#### E. `crm.quote_salesordernotes` (and legacy `d365fo.proposal_notes`)
Structured Sales Order Notes linked to proposals by `proposalnumberref` (automatically synced when `DRAFT-...` promotes to `P-...`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `rowid` | `serial` | PK | Note row ID |
| `sales_order_note_id` | `text` | NOT NULL | User-entered or generated Note ID |
| `notes_type` | `text` | NOT NULL | Validated enum: `Engineering Notes`, `Accounting Note`, `Hold Note`, `Sales Order Note`, `Sales Order Confirm`, `Shipping Notes`, `Software Note`, `Item Note`, `Manufacturing Note` |
| `restrictions` | `text` | nullable | `External` or `Internal` |
| `details` | `text` | nullable | Note body text |
| `proposalnumberref` | `text` | NOT NULL, indexed | Linked `proposal_number` |
| `created_on` | `timestamptz` | NOT NULL, `now()` | Created timestamp |

*(Legacy `d365fo.proposal_notes` remains in schema for backwards compatibility.)*

---

#### F. `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.quote_template_shares`
Reusable proposal templates storing structure only (`item_number`, `configuration_code`, `quantity`, `system_number`, `source`) — never prices, currency, discounts, or Optional flags.
- **`d365fo.quote_templates`**: `id`, `name`, `scope` (`'system' | 'user'`), `price_list_ids text[]`, `owner_user_id FK → app.app_users(id)`, `created_at`, `updated_at`.
- **`d365fo.quote_template_lines`**: `id`, `template_id FK → quote_templates(id) ON DELETE CASCADE`, `position`, `item_number`, `configuration_code`, `quantity`, `system_number`, `source jsonb`.
- **`d365fo.quote_template_shares`**: composite PK `(template_id, user_id)` with cascading FKs.

---

#### G. `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.software_package_seeds`
Pre-bundled Horizon software sets per System Type (`sc1`) with preset `discount_percent numeric(5,2)`. `software_package_seeds` holds one-time seed markers.

---

#### H. `d365fo.part_placements` & `d365fo.part_placement_seeds`
Display/record table mapping catalog `item_number` (no FK to survive catalog refreshes) to `quote_path`, `step`, `system_type`, `model_type`.

---

#### I. `d365fo.part_images`
User-uploaded product images (`id`, `item_number` [no FK], `object_path` in Azure Blob Storage, `file_name`, `content_type`, `sort_order` [`0` = primary], `created_at`). Combined with SharePoint-sourced fixed-size JPEG renditions (`thumb` 480×360, `view` 1600×1200) stored in Azure Blob Storage under `part-pictures/`.

---

### 2.2 External Read-Only Views, Tables & Functions (Azure PostgreSQL)

| Object | Schema | Type | Purpose & Key Columns |
|---|---|---|---|
| `d365fo.vw_crmfopricelist_commercialtext` | `d365fo` | View | Authoritative 2027 Product Catalog (`priceyear = 2027`): `itemnumber`, `itemdesc`, `configuration`, `configurationname`, 4 regional prices, `gbpinternational`, `salesunit`, `salesclassification1/2/3`, `itemcommgroup`, `itemcategory`, `teststandard`, `salesnotes`, `commercialtext`. Cached in memory (`catalog-store.ts`, 5-min TTL). |
| `d365fo.vw_quote_salesgroup_commission_details` | `d365fo` | View | Sales Group commission rate matrix powering `/sales-groups`, Distributor automatic discount lookup, Agent Agency Fee calculation, and Order Agency Sheet (`salesgroup`, `salesgroupname`, `commissiongroup`, `commissiongroupname`, `discountpercent` / commission %). |
| `d365fo.vw_sales_users` | `d365fo` | View | Worker role lookup on Entra ID login determining hidden regional price columns (`hiddenRegions`) in Product Database. |
| `d365fo.vw_proposal_salesgroup_list` | `d365fo` | View | Valid D365FO Sales Groups grouped by Selling Entity / Company Code (`TOUS`, `TOUK`, `TOIN`, `TOCN`, etc.). |
| `d365fo.vw_proposal_term_options` | `d365fo` | View | Valid AX commercial term dropdown options (`paymentterms`, `deliveryterms`, `modeofdelivery`, `methodofpayment`) for Prospects. |
| `crm.vw_open_opportunities` | `crm` | View | All open Dynamics CRM opportunities (dynamic column discovery in `opportunity-columns.ts`), including `cf_sellingentity_name`, `cf_usukin_name` regional AX fields, `emailaddress`, and `contactemail`. |
| `crm.account` | `crm` | Table | Account lookup by `accountid` (UUID) or `name`, returning `accountid`, `name`, `telephone1`, and **`emailaddress1`** (`accountEmail` fallback for Send Proposal Email). |
| `crm.contact` | `crm` | Table | Active contacts (`statecode = 0`) for an account (`parentcustomerid = accountid`): `contactid`, `fullname`, `emailaddress1`, `mobilephone`, `telephone1`. |
| `crm.vw_account_customeraddress` | `crm` | View | Invoice (`Billing`) and Delivery (`Shipping`) addresses linked to an account (`parentid = customerid`), including `locationid`, `mappedtoax`, street lines 1–3, city, state, postal code, country, and `addresstype`. |
| `crm.fn_prospect_term_options(uuid)` | `crm` | Function | Resolves Prospect-specific AX commercial term options for a given Opportunity UUID (falls back to `d365fo.vw_proposal_term_options`). |
| `public.parts` & `public.part_prices` | `public` | Tables (Legacy) | Local Drizzle tables retained for offline Excel workbook import scripts. Live catalog reads use `d365fo.vw_crmfopricelist_commercialtext`. |

### 2.3 Key JSON Payload Contracts (Inside `d365fo.proposals`)

- **`details_json` (`QuoteDocumentDetails`)**: Stores `quoteNumber`, `quoteDate`, `validUntil`, `customerCompany`, `customerProspect` (`Customer` | `Prospect`), `accountNumber`, `salesGroup`, `sellingEntity`, `companyCode`, `contactName`, `contactEmail`, `contactPhone`, `billToAddress`, structured `addressStreet1..3` / `addressCity` / `addressState` / `addressPostalCode` / `addressCountry`, `billingLocationId`, `billingMappedToAx`, `shippingLocationId`, `shippingMappedToAx`, `shipMethod`, `deliveryTerms`, `namedPlace`, `paymentTerms`, `paymentMethod`, `warrantyPeriod`, `warrantyTerms`, `bankDocument`, `letterOfCredit`, `shippingDocuments`, `leadTime`, `endUser`, `preparedBy`, `preparedByEmail`, `notes`, `paperSize` (`letter` | `a4`), `showDiscounts`, `includeOptional`, `includeImages`, `includeCommercialText`, `opportunityId`, `opportunityTopic`, `sentFrom`, `sentTo`, `sentDate`, and `sentAt`.
- **`items_json` (`QuoteItem[]`)**: Each line stores `itemNumber`, `displayItemNumber` (TBC/ETO), `etoRequestNumber`, `description`, `configurationCode`, `configurationName`, `quantity`, `prices` (all 4 regional prices + EU/Asia currency), `discount` (`{ mode: 'percent' | 'amount', value, currency? }`), `optional`, `isLibrary`, `packageDiscount`, `itemCommGroup`, **`agencySalesPrice`**, **`agencyCommissionDiscount`**, **`agencyFee`**, `systemNumber`, and `source` (configurator step context for **Go to selection**).
- **`layout_json` (`QuoteReviewLayout`)**: Custom drag-and-drop line ordering and System group boundaries across Review Proposal and PDF rendering.

---

## 3. Forms, Pages & Dialogs — Table Usage Matrix

| Page / Form / Dialog | Route / Trigger | Key Form Fields & Actions | Tables / Views / Services Read | Tables / Stores Written |
|---|---|---|---|---|
| **Sign-In Gate** (`auth-session.tsx`) | All routes when unauthenticated | Microsoft Entra ID OIDC login redirect, `/api/me` session hydration, Sign Out | `app.user_sessions`, `app.app_users`, `d365fo.vw_sales_users`, Admin Console API | `app.user_sessions`, `app.app_users` |
| **Home Dashboard** (`home.tsx`) | `/` | KPI cards (Open Opportunities, Open Proposals, **ETO Request KPI Cards**, Catalog Parts, Templates), Recent Proposals, Draft Proposals, **New Proposal** | `d365fo.proposals`, `crm.vw_open_opportunities`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.quote_templates`, ETO App API | None |
| **Proposals Grid** (`proposals.tsx`) | `/proposals` | **Open / All / Archived** view tabs, inline search, per-column filters, sorting, pagination, **Export to Excel**, **New Proposal** | `d365fo.proposals` | None |
| **Proposal Detail** (`proposal-detail.tsx`) | `/proposals/:id` | **Header / Lines / Addresses** tabs, CRM contact/address pickers, **Revisions**, **Attachments** (Azure Blob), **Sales Notes** (`crm.quote_salesordernotes`), **ETO Requests**, **Order Agency Sheet**, lifecycle buttons | `d365fo.proposals`, `proposal_revisions`, `proposal_attachments`, `crm.quote_salesordernotes`, `crm.vw_open_opportunities`, `crm.account`, `crm.contact`, `crm.vw_account_customeraddress`, `d365fo.vw_proposal_salesgroup_list`, `d365fo.vw_quote_salesgroup_commission_details`, ETO App API, Azure Blob Storage | `d365fo.proposals`, `proposal_revisions`, `proposal_attachments`, `crm.quote_salesordernotes`, Azure Blob Storage |
| **Order Agency Sheet Viewer** (`order-agency-sheet.tsx`) | Modal from Proposal Detail & Review Proposal | Item Number, Qty, Actual Price, Gross Amount, Agency Sales Price, Agency Net, Discount (Comm %), Diff, Agency Commission, Total Agency Commission; **Print / Save PDF** & **Export CSV** | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.vw_quote_salesgroup_commission_details` | None |
| **Send Proposal Email Dialog** (`send-proposal-email-dialog.tsx`) | Modal from Draft, Active, or Accepted Proposal Detail | Read-only **From** (signed-in user's email), auto-populated **To** (proposal contact → matched CRM contact → `crm.account.emailaddress1` → manual entry), CC, Subject, Body, selling-entity-aware **Attachments** (Proposal Report; + Order Agency Sheet only for Agent when Accepted) | `d365fo.proposals`, `d365fo.proposal_attachments`, `crm.account`, `crm.contact`, `app.user_sessions` | `d365fo.proposals` (`status='sent'` if Draft, promotes `DRAFT-`→`P-`, records `sentFrom`/`sentTo`/`sentDate`/`sentAt`), `d365fo.proposal_revisions` |
| **Activate Dialog** (`mark-proposal-sent-dialog.tsx`) | Modal from Draft Proposal Detail | **Sent To** (required), **Sent Date** (required) | `d365fo.proposals` | `d365fo.proposals` (`status='sent'`, promotes `DRAFT-`→`P-`), `d365fo.proposal_revisions` |
| **Finalize & Accept Dialog** (`finalize-accept-dialog.tsx`) | Modal from Active Proposal Detail | 2-step wizard: (1) Attach Customer PO(s), (2) Preview ACCEPTED-stamped PDF & Confirm. Generates & uploads Accepted Proposal PDF; for **Agent** proposals also generates & uploads **Order Agency Sheet PDF** | `d365fo.proposals`, `d365fo.proposal_attachments`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.vw_quote_salesgroup_commission_details`, `d365fo.part_images` | `d365fo.proposals` (`status='accepted'`), `d365fo.proposal_attachments`, Azure Blob Storage |
| **Create Order Dialog** (`create-order-dialog.tsx`) | Modal from Accepted Proposal Detail | Delivery-only Ship To Address dropdown (required), Ship Method, Delivery Terms, Named Place | `d365fo.proposals`, `crm.vw_account_customeraddress`, `crm.fn_prospect_term_options`, `d365fo.vw_proposal_term_options` | `d365fo.proposals` (`status='ordered'`, `shipping_*`, `details_json`) |
| **Opportunities Grid & Detail** (`opportunities.tsx`, `opportunity-detail.tsx`) | `/opportunities`, `/opportunities/:id` | Search, per-column filters, **Export to Excel**, Associated Proposals, **Create Proposal** | `crm.vw_open_opportunities`, `d365fo.proposals` | Browser `localStorage` draft on Create Proposal |
| **ETO Requests** (`eto-requests.tsx`, `proposal-eto-requests.tsx`) | `/eto-requests` & Proposal Detail | Live ETO list, filters, detail inspection, proposal-linked ETOs | ETO App API (`lib/eto-app.ts`) | ETO App API (when creating/updating) |
| **Sales Group Grid** (`sales-groups.tsx`) | `/sales-groups` | Read-only searchable/filterable Sales Group commission percentage matrix | `d365fo.vw_quote_salesgroup_commission_details` | None |
| **Product Database & Part Detail** (`database.tsx`, `part-detail-page.tsx`) | `/database`, `/parts/:itemNumber` | Search, filters, worker-role-filtered regional pricing, **Export to Excel**, Commercial Text, **Product Images** (Azure Blob + SharePoint renditions), **Configurator Locations** | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.part_images`, `d365fo.part_placements`, Azure Blob Storage, SharePoint Graph API | `d365fo.part_images`, `d365fo.part_placements`, Azure Blob Storage |
| **Guided Configurator** (`quote.tsx` + steps) | `/quote/:step?` | Multi-system configuration, Agent Agency Sales Price & Agency Fee, Distributor auto commission discount, Order Details, Review Proposal, Order Agency Sheet, Save as Template, Generate Proposal | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.vw_quote_salesgroup_commission_details`, `d365fo.quote_templates`, `d365fo.software_packages`, `d365fo.proposals`, `d365fo.part_images` | `d365fo.proposals`, `d365fo.proposal_revisions`, `d365fo.quote_templates`, browser `localStorage` |
| **Template Proposals** (`templates.tsx`) | `/templates` | Manage System (Admin), My Templates, Shared With Me; Price Lists, Add Parts, reorder, share | `d365fo.quote_templates`, `quote_template_lines`, `quote_template_shares`, `app.app_users` | `d365fo.quote_templates`, `quote_template_lines`, `quote_template_shares` |
| **Software Packages** (`software-packages.tsx`) | `/software-packages` | Create/edit/delete Horizon software packages (Admin) | `d365fo.software_packages`, `software_package_lines`, `d365fo.vw_crmfopricelist_commercialtext` | `d365fo.software_packages`, `software_package_lines` |

---

## 4. Technical Flows by Functionality

### 4.1 Selling Entity Commission Pricing & Order Agency Sheet Flow

1. **Commission Rate Lookup**: Both `GET /api/sales-groups/commission-discount` (single item in `QuoteAddItemDialog`) and `POST /api/sales-groups/agency-sheet-rates` (batch items for `OrderAgencySheetViewer` and `FinalizeAcceptDialog`) resolve each item's `item_comm_group` from the live catalog (`getCatalog()`) and match `(salesGroup, itemCommGroup)` against `d365fo.vw_quote_salesgroup_commission_details`.
2. **Distributor (`Selling Entity = Distributor`)**: Automatically fills the line's discount percentage with the matched `discountPercent`.
3. **Agent (`Selling Entity = Agent`)**:
   - Line entry captures **Agency Sales Price** (warning popup if 0 or blank) and computes **Agency Fee** = `((Actual Price × (Discount % / 100)) + (Agency Sales Price − Actual Price)) × Qty`.
   - **Order Agency Sheet (`buildOrderAgencySheet` in `lib/order-agency-sheet.ts`)**:
     - `Gross Amount = Qty × Actual Price`
     - `Agency Net = Agency Sales Price × Qty` (defaults to `Actual Price` if no explicit Agency Sales Price was entered)
     - `Discount Amount = (Discount % / 100) × Actual Price × Qty`
     - `Diff = Agency Net − Gross Amount`
     - `Agency Commission = Discount Amount + Diff`
     - `Total Agency Commission = Σ Agency Commission` (per currency, excluding Optional items).

### 4.2 Proposal Lifecycle, Finalization & Email Attachment Rules

```
                      ┌─────────────────────────────────────────────────────────┐
                      │                     Revise (POST /:id/revisions)        │
                      │           Increments Rev #, resets status ──▶ Draft     │
                      ▼                                                         │
┌────────┐  Send Email (POST /:id/send-email)                                   │
│        │  OR Activate (POST /:id/mark-sent)        ┌────────┐                 │
│  DRAFT ├──────────────────────────────────────────▶│ ACTIVE ├─────────────────┘
│        │  • Promotes DRAFT- to P-XXXXXX            │ (sent) │
└────┬───┘  • Stores sentFrom / sentTo / sentDate    └────┬───┘
     │                                                    │ Finalize & Accept (2 steps)
     │ Archive (PATCH status='archived')                  │ • Always attaches Accepted Proposal PDF (+ POs)
     ├────────────────────────────────────────────────────┤ • If Agent: ALSO generates & attaches
     ▼                                                    │   Order Agency Sheet PDF to Azure Blob Storage
┌──────────┐                                              ▼
│ ARCHIVED │                                        ┌──────────┐  Return to Active (PATCH status='sent')
└──────────┘                                        │ ACCEPTED ├───────────────────▶ ACTIVE
                                                    └────┬─────┘
                                                         │ Create Order (PATCH status='ordered')
                                                         │ • Requires Delivery-only Ship To Address
                                                         ▼
                                                    ┌─────────┐
                                                    │ ORDERED │
                                                    └─────────┘
```

**Send Email Rules (`POST /api/proposals/:id/send-email` + `SendProposalEmailDialog`):**
- Available on **Draft**, **Active (`sent`)**, and **Accepted** proposals (Draft transitions to Active; Active/Accepted retain status).
- **Sender (`from`)**: Authoritatively resolved from `signedInUser(res).email` on the server and shown read-only in the UI.
- **Recipient (`to`)**: Auto-populated in priority order: (1) `details.contactEmail`, (2) matched CRM contact email, (3) `crm.account.emailaddress1`, (4) blank (editable by user).
- **Attachments (`resolveProposalEmailAttachments`)**:
  - `Agent` + `draft` or `sent`: **Proposal Report PDF** only.
  - `Agent` + `accepted` (activated & finalized): **Proposal Report PDF** + **Order Agency Sheet PDF** (both checked by default).
  - Non-`Agent` (any status): **Proposal Report PDF** only (Order Agency Sheet is never attached).

### 4.3 Azure Blob Storage & Product Picture Renditions

- **Proposal Attachments (`attachment-storage.ts`)**: Streams uploads/downloads directly to/from Azure Blob Storage (`AZURE_STORAGE_BLOB_ENDPOINT`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`/`CLIENT_ID`/`CLIENT_SECRET`) with `azure-blob:` prefix in `d365fo.proposal_attachments.storage_path`.
- **Product Pictures (`sharepoint-images.ts`, `picture-renditions.ts`, `picture-store.ts`)**: SharePoint folder index is refreshed in the background (every 10 min); `sharp` builds `thumb` (480×360) and `view` (1600×1200) JPEG renditions stored in Azure Blob Storage and served from memory/blob cache so SharePoint Graph API is never on the user viewing path.

---

## 5. Complete REST API Reference (`/api`)

| Router | Method & Endpoint | Description |
|---|---|---|
| **Health** | `GET /api/healthz` | Service liveness check (public) |
| **Auth** | `GET /api/login` | Start Microsoft Entra ID OIDC PKCE login |
| | `GET /api/auth/callback` | Redeem OIDC code, verify Admin Console access, load worker roles, create session |
| | `GET /api/me` | Return current `SessionUser` (or `401` / `AUTH_MODE=off` status) |
| | `POST /api/logout` | Destroy PostgreSQL session and clear `qc.sid` cookie |
| **Catalog / Parts** | `GET /api/parts` | Paginated, filtered, sorted Product Database list (worker-role price filtering applied) |
| | `GET /api/parts/export` | Export filtered Product Database to `.xlsx` |
| | `GET /api/parts/:itemNumber` | Single part details, configurations & 4-region prices, commercial text |
| | `POST /api/parts/commercial-text` | Batch fetch commercial text for Proposal PDF (Read-Only permitted) |
| | `POST /api/parts/refresh` | Force-refresh in-memory Azure catalog cache (Admin) |
| | `GET /api/catalog/summary`, `GET /api/catalog/filters`, `GET /api/quote/classifications` | Summary KPIs, filter dropdowns, System Types (SC1) |
| **Sales Groups** | `GET /api/sales-groups` | Paginated, searchable, filterable grid from `d365fo.vw_quote_salesgroup_commission_details` |
| | `GET /api/sales-groups/commission-discount` | Single-item commission discount % lookup by `salesGroup` + `itemCommGroup` / `itemNumber` |
| | `POST /api/sales-groups/agency-sheet-rates` | Batch commission group & discount % resolution for Order Agency Sheet (Read-Only permitted) |
| **ETO Requests** | `GET /api/eto-requests`, `GET /api/eto-requests/summary`, `GET /api/eto-requests/:id`, `POST /api/eto-requests` | Proxy to Tinius Olsen ETO App for Home KPI cards, `/eto-requests` grid, and Proposal Detail ETO section |
| **Part Images** | `GET /api/part-images`, `POST /api/part-images/primary`, `POST /api/part-images/upload-url`, `POST /api/part-images`, `PUT /api/part-images/reorder`, `GET /api/part-images/:id/file`, `GET /api/part-images/sp/:driveItemId/file`, `GET /api/part-images/status`, `DELETE /api/part-images/:id` | Product images & SharePoint fixed-size renditions served from Azure Blob Storage |
| **Part Placements** | `GET/POST /api/parts/:itemNumber/placements`, `PUT/DELETE /api/parts/:itemNumber/placements/:placementId` | Quote Configurator Location records (Admin writes) |
| **Opportunities** | `GET /api/opportunities`, `/export`, `/filters`, `/summary`, `/columns`, `/contacts` (includes `accountEmail`), `/addresses`, `/sales-groups`, `/prospect-terms`, `/:id` | Read-only Dynamics CRM opportunities, contacts, account email, addresses, and AX commercial terms |
| **Proposals** | `GET /api/proposals`, `/export`, `/:id`, `POST /api/proposals`, `PATCH /api/proposals/:id`, `DELETE /api/proposals/:id` | Full Proposal CRUD, lifecycle transitions, Excel export |
| | `POST /api/proposals/:id/revisions` | Create next revision snapshot from Active proposal and reset to Draft |
| | `POST /api/proposals/:id/send-email` | Send test-mode proposal email (signed-in `from`, selling-entity attachment rules, promotes Draft→Active) |
| | `POST /api/proposals/:id/mark-sent` | Activate Draft proposal with Sent To & Sent Date |
| | `POST/DELETE /api/proposals/:id/notes(/:noteId)` | Add or delete Sales Order Notes in `crm.quote_salesordernotes` |
| | `POST /api/proposals/:id/attachments/upload`, `GET /:id/attachments/:attachmentId/download`, `DELETE /:id/attachments/:attachmentId` | Streaming Azure Blob Storage attachment upload, download, and deletion |
| **Templates & Users** | `GET /api/users`, `GET/POST /api/templates`, `GET/PATCH/DELETE /api/templates/:templateId`, `PUT /api/templates/:templateId/shares` | User directory, System & User templates, sharing |
| **Software Packages** | `GET/POST /api/software-packages`, `GET/PUT/DELETE /api/software-packages/:packageId` | Horizon software bundle definitions (Admin writes) |
