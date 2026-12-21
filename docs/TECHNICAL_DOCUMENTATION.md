# Tinius Olsen Sales Configurator — Technical Documentation

**Document Scope:** Complete technical reference covering system architecture, database schemas (operational tables, external CRM/D365FO views, and JSON payload contracts), a form-by-form table usage mapping, end-to-end functional flows, and the REST API surface.

---

## 1. System Architecture Overview

### 1.1 Monorepo & Technology Stack

| Layer | Technology | Location |
|---|---|---|
| Workspace Manager | pnpm workspaces (Node.js 24, TypeScript 5.9) | `/` |
| Frontend Web App | React 19, Vite, Wouter, TanStack React Query, Tailwind CSS, Lucide Icons | `artifacts/quote-configurator/` |
| Backend API Server | Express 5, Drizzle ORM, `pg` connection pools, ExcelJS, Zod | `artifacts/api-server/` |
| Shared DB Schema & Pools | Drizzle ORM (`drizzle-orm/pg-core`), PostgreSQL | `lib/db/` |
| API Contract & Codegen | OpenAPI (`openapi.yaml`), Orval, `drizzle-zod` | `lib/api-spec/`, `lib/api-client-react/`, `lib/api-zod/` |
| Object Storage | Replit App Storage (GCS-backed presigned uploads & streaming downloads) | `artifacts/api-server/src/lib/objectStorage.ts` |
| External Image Source | Microsoft SharePoint (Graph API, read-only product images) | `artifacts/api-server/src/routes/part-images.ts` |

### 1.2 Database Connection Architecture

The backend maintains two logical PostgreSQL pool layers (both pointing to Azure PostgreSQL when `AZURE_PG_*` secrets are configured, with `DATABASE_URL` fallback for local app tables):

1. **Primary Application Pool (`pool` / `db` in `lib/db/src/index.ts`)**: Reads and writes all operational tables in schemas `d365fo` and `app`.
2. **Azure CRM / D365FO Read-Only Pool (`getAzureCrmPool()` in `lib/db/src/azure-crm.ts`)**: Reads live CRM views/tables (`crm.*`), D365FO catalog/reference views (`d365fo.vw_*`), and CRM helper functions (`crm.fn_*`). The application **never writes** to `crm.*` tables or views.

### 1.3 User Identity & Role Model ("Working As")

Authentication via Microsoft Entra ID is deferred. Until login is enabled, the sidebar **Working as** selector (`working-as-select.tsx`) reads users from `app.app_users` and stores the selected user in browser `localStorage`:

- **Sales role (default — Bobby Tait)**: Sees personal open opportunities/proposals filtered by owner (`preparedBy` / CRM `owner`), cannot edit System Templates or manage Software Packages, and sees "My Open Proposals" / "My Open Opportunities".
- **Admin role**: Sees all users' opportunities and proposals, manages System Templates (Price List associations, Add Parts, reorder lines), and creates/edits/deletes Software Packages.

---

## 2. Database & External View Schema Reference

### 2.1 Operational Application Tables (Read / Write)

#### A. `app.app_users`
Placeholder user directory powering the **Working as** selector, template ownership, and template sharing.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Internal user ID |
| `name` | `text` | NOT NULL | Display name (matched against `prepared_by` and CRM `owner`) |
| `email` | `text` | nullable | User email address |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Record creation timestamp |

---

#### B. `d365fo.proposals`
Master record for every saved Proposal (Draft, Sent, Accepted, Ordered, Archived).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Proposal ID |
| `proposal_number` | `text` | NOT NULL, indexed | `DRAFT-YYYY-XXXXXXXX` for unsaved-document drafts; `P-YYYY-XXXXXXXXXXXX` for finalized/sent proposals (legacy `Q-...` supported) |
| `revision_id` | `integer` | NOT NULL, default `1` | Current revision number (incremented on **Revise**) |
| `customer_company` | `text` | NOT NULL | Customer / prospect account name |
| `end_user` | `text` | nullable | End user company (optional) |
| `prepared_by` | `text` | nullable | Salesperson display name |
| `quote_date` | `text` | NOT NULL | Proposal date (`YYYY-MM-DD`) |
| `valid_until` | `text` | nullable | Expiration date (`YYYY-MM-DD`) |
| `price_list_id` | `text` | NOT NULL | Regional price list key: `us`, `sa`, `eu-asia`, `cn` |
| `price_list_label` | `text` | NOT NULL | Human-readable price list label (e.g., `United States · USD`) |
| `quote_type` | `text` | nullable | Configurator path (`new-system`, `tooling-accessories`, `software`, `template`, etc.) |
| `status` | `text` | NOT NULL, default `'draft'` | Lifecycle state: `draft`, `sent`, `accepted`, `ordered`, `archived` (legacy `generated`→`draft`, `closed`→`archived` normalized on read) |
| `line_count` | `integer` | NOT NULL, default `0` | Number of line items |
| `system_count` | `integer` | NOT NULL, default `0` | Number of grouped systems |
| `totals_json` | `text` | NOT NULL, default `'[]'` | JSON array of `{ currency, net, list }` totals (separate per currency; never converted) |
| `details_json` | `text` | NOT NULL | JSON `QuoteDocumentDetails` payload (see Section 2.3) |
| `items_json` | `text` | NOT NULL | JSON array of `QuoteItem` line records (see Section 2.3) |
| `layout_json` | `text` | nullable | JSON `QuoteReviewLayout` (custom line order, system group boundaries) |
| `shipping_street1` | `text` | nullable | Delivery address street line 1 (required before `ordered`) |
| `shipping_street2` | `text` | nullable | Delivery address street line 2 |
| `shipping_street3` | `text` | nullable | Delivery address street line 3 |
| `shipping_city` | `text` | nullable | Delivery city (required before `ordered`) |
| `shipping_state` | `text` | nullable | Delivery state/province (required before `ordered`) |
| `shipping_postal_code` | `text` | nullable | Delivery postal code (required before `ordered`) |
| `shipping_country` | `text` | nullable | Delivery country (required before `ordered`) |
| `created_by_user_id` | `integer` | nullable | Creator's `app.app_users.id` |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Created timestamp |
| `updated_at` | `timestamptz` | NOT NULL, `now()`, indexed | Last modified timestamp |

**Indexes:** `proposals_number_idx (proposal_number)`, `proposals_updated_idx (updated_at)`.

---

#### C. `d365fo.proposal_revisions`
Immutable historical snapshots of every Proposal revision.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Snapshot row ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE | Parent proposal |
| `revision_id` | `integer` | NOT NULL | Sequential revision number (`1`, `2`, ...) |
| `summary` | `text` | nullable | User-entered revision note |
| `saved_by` | `text` | nullable | User who saved the revision |
| `status` | `text` | NOT NULL, default `'draft'` | Status at snapshot time (new revisions always start in `draft`) |
| `totals_json` | `text` | NOT NULL, default `'[]'` | Totals snapshot |
| `details_json` | `text` | NOT NULL | Header/commercial details snapshot (retains historical `sentTo`/`sentDate`) |
| `items_json` | `text` | NOT NULL | Line items snapshot |
| `layout_json` | `text` | nullable | Layout snapshot |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Snapshot timestamp |

**Indexes:** `proposal_revisions_proposal_idx (proposal_id, revision_id)`.

---

#### D. `d365fo.proposal_attachments`
Metadata for files attached to a Proposal (customer RFQs, drawings, Customer POs uploaded during Finalize & Accept, and accepted Proposal PDFs). Binary bytes reside in Replit App Storage.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Attachment ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE | Parent proposal |
| `storage_path` | `text` | NOT NULL | Object Storage path key |
| `file_name` | `text` | NOT NULL | Original filename |
| `content_type` | `text` | NOT NULL | MIME type |
| `size_bytes` | `integer` | NOT NULL | File size (max 25 MB enforced in API) |
| `uploaded_by` | `text` | nullable | Uploader name |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Upload timestamp |

**Indexes:** `proposal_attachments_proposal_idx (proposal_id)`.

---

#### E. `d365fo.proposal_notes`
Chronological sales notes and automated audit log entries (e.g., `[Email Sent]`, `[Marked as Sent]`).

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Note ID |
| `proposal_id` | `integer` | NOT NULL, FK → `d365fo.proposals(id)` ON DELETE CASCADE | Parent proposal |
| `body` | `text` | NOT NULL | Note text |
| `author` | `text` | nullable | Author display name |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Created timestamp |

**Indexes:** `proposal_notes_proposal_idx (proposal_id)`.

---

#### F. `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.quote_template_shares`
Reusable proposal templates. Templates **never store prices, currency, discounts, or Optional flags** — lines are repriced live against the active regional Price List when loaded.

**`d365fo.quote_templates`**

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Template ID |
| `name` | `text` | NOT NULL | Template display name |
| `scope` | `text` | NOT NULL (`'system' \| 'user'`) | System-wide (Admin-managed) vs personal User template |
| `price_list_ids` | `text[]` | NOT NULL, default `['us','sa','eu-asia','cn']` | Regional price lists where a System template is offered |
| `owner_user_id` | `integer` | nullable, FK → `app.app_users(id)` ON DELETE CASCADE | Owner for `user` templates (`null` for `system`) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Created timestamp |
| `updated_at` | `timestamptz` | NOT NULL, `now()` | Last updated timestamp |

**`d365fo.quote_template_lines`**

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Line ID |
| `template_id` | `integer` | NOT NULL, FK → `d365fo.quote_templates(id)` ON DELETE CASCADE | Parent template |
| `position` | `integer` | NOT NULL | 0-based line display order |
| `item_number` | `text` | NOT NULL | Catalog part number |
| `configuration_code` | `text` | nullable | Configuration code (if part is configured) |
| `quantity` | `integer` | NOT NULL | Positive integer quantity |
| `system_number` | `integer` | nullable | System group number (`null` = standalone) |
| `source` | `jsonb` | nullable | Configurator navigation context (quote type, classifications) |

**`d365fo.quote_template_shares`**

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `template_id` | `integer` | PK (composite), FK → `d365fo.quote_templates(id)` ON DELETE CASCADE | Shared User template |
| `user_id` | `integer` | PK (composite), FK → `app.app_users(id)` ON DELETE CASCADE | Recipient user |

---

#### G. `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.software_package_seeds`
Pre-bundled Horizon software sets associated with a System Type (`sc1`) with per-line preset discounts (e.g., 0% for platform/AFMs, 100% for included libraries).

**`d365fo.software_packages`**

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Package ID |
| `name` | `text` | NOT NULL | Package display name (e.g., `MFI (PP3 + L2)`) |
| `sc1` | `text` | NOT NULL, indexed | Associated System Type (`Sales Classification 1`) |
| `updated_at` | `timestamptz` | NOT NULL, `now()` | Last updated timestamp |

**`d365fo.software_package_lines`**

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Line ID |
| `package_id` | `integer` | NOT NULL, FK → `d365fo.software_packages(id)` ON DELETE CASCADE | Parent package |
| `position` | `integer` | NOT NULL | Display order |
| `item_number` | `text` | NOT NULL | Catalog part number |
| `configuration_code` | `text` | nullable | Configuration code |
| `quantity` | `integer` | NOT NULL | Quantity |
| `discount_percent` | `numeric(5,2)` | NOT NULL, default `0` | Preset line discount % (`0`–`100`) |

**`d365fo.software_package_seeds`**: `key text PK`, `applied_at timestamptz` — one-time seed markers so deleted/edited packages are never overwritten on API restart.

---

#### H. `d365fo.part_placements` & `d365fo.part_placement_seeds`
Display/record table documenting where each Product Database item appears in the guided Configurator workflow. Intentionally has **no foreign key to parts** so catalog refreshes never lose placement records.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Placement ID |
| `item_number` | `text` | NOT NULL, indexed | Catalog item number |
| `quote_path` | `text` | NOT NULL | Path (`New System`, `Tooling/Accessories Only`, `Software Only`) |
| `step` | `text` | NOT NULL | Step label (e.g., `06 · Select Machine`, `07 · Tooling/Accessories`) |
| `system_type` | `text` | nullable | System Type (SC1) |
| `model_type` | `text` | nullable | Model Type / sub-category |
| `updated_at` | `timestamptz` | NOT NULL, `now()` | Updated timestamp |

**`d365fo.part_placement_seeds`**: `key text PK`, `applied_at timestamptz` — one-time seeding markers.

---

#### I. `d365fo.part_images`
User-uploaded product images stored in App Storage (supplementing read-only SharePoint images). `sort_order = 0` designates the primary image shown on Review Proposal and Proposal PDFs.

| Column | Type | Constraints / Default | Description |
|---|---|---|---|
| `id` | `serial` | PK | Image ID |
| `item_number` | `text` | NOT NULL, indexed with `sort_order` | Catalog item number (no FK to survive catalog refreshes) |
| `object_path` | `text` | NOT NULL | Object Storage path |
| `file_name` | `text` | NOT NULL | Filename |
| `content_type` | `text` | NOT NULL | Image MIME type |
| `sort_order` | `integer` | NOT NULL, default `0` | Display order (`0` = primary) |
| `created_at` | `timestamptz` | NOT NULL, `now()` | Uploaded timestamp |

---

### 2.2 External Read-Only Views, Tables & Functions (Azure PostgreSQL)

| Object | Schema | Type | Purpose & Key Columns |
|---|---|---|---|
| `d365fo.vw_crmfopricelist_commercialtext` | `d365fo` | View | Authoritative 2027 Product Catalog (`priceyear = 2027`). Supplies `itemnumber`, `itemdesc`, `configuration`, `configurationname`, `"United States"`, `"South America"`, `"Europe / Asia"`, `gbpinternational`, `"China"`, `salesunit`, `salesclassification1/2/3`, `itemcommgroup`, `itemcategory`, `teststandard`, `salesnotes`, `commercialtext`. Cached in memory (`catalog-store.ts`, 5-min TTL, manual refresh via `POST /api/parts/refresh`). |
| `crm.vw_open_opportunities` | `crm` | View | All open Dynamics CRM opportunities. Columns are discovered dynamically via `opportunity-columns.ts`: `opportunityid`, `name`/`topic`, `customerid`/`account_name`, `cf_customerprospect_name`, `parent_contact_name`, contact email/phone, `price_list_name`, `cf_usukin_name` (selects regional US/UK/IN/CN `accountnum`, `salesgroup`, `deliveryterm`, `paymentterm`, `modeofdelivery`, `methodofpayment`), `cf_sellingentity`, `estimatedvalue`, `estimatedclosedate`, `owner_fullname`, billing address columns. |
| `crm.account` | `crm` | Table | Account lookup by `accountid` (UUID) or `name`, returning `accountid`, `name`, `telephone1`. |
| `crm.contact` | `crm` | Table | Active contacts (`statecode = 0`) for an account (`parentcustomerid = accountid`): `contactid`, `fullname`, `emailaddress1`, `mobilephone`, `telephone1`. |
| `crm.vw_account_customeraddress` | `crm` | View | Invoice (`Billing`) and Delivery (`Shipping`) addresses linked to an account (`parentid = customerid`), including `locationid`, `mappedtoax`, street lines 1–3, city, state, postal code, country, and address type. |
| `d365fo.vw_proposal_salesgroup_list` | `d365fo` | View | Valid D365FO Sales Groups grouped by Selling Entity / Company Code (`TOUS`, `TOUK`, `TOIN`, `TOCN`, etc.). |
| `d365fo.vw_proposal_term_options` | `d365fo` | View | Valid AX commercial term dropdown options (`paymentterms`, `deliveryterms`, `modeofdelivery`, `methodofpayment`) for Prospects. |
| `crm.fn_prospect_term_options(uuid)` | `crm` | Function | Resolves Prospect-specific AX commercial term options for a given Opportunity UUID (falls back to `d365fo.vw_proposal_term_options`). |
| `public.parts` & `public.part_prices` | `public` | Tables (Legacy) | Local Drizzle tables retained for offline Excel price-list workbook import scripts (`scripts/src/import-price-lists.ts`). Live catalog reads use `d365fo.vw_crmfopricelist_commercialtext`. |

### 2.3 Key JSON Payload Contracts (Inside `d365fo.proposals`)

- **`details_json` (`QuoteDocumentDetails`)**: Stores `quoteNumber`, `quoteDate`, `validUntil`, `customerCompany`, `customerProspect` (`Customer` | `Prospect`), `accountNumber`, `salesGroup`, `sellingEntity`, `companyCode`, `contactName`, `contactEmail`, `contactPhone`, `billToAddress`, structured `addressStreet1..3` / `addressCity` / `addressState` / `addressPostalCode` / `addressCountry`, `billingLocationId`, `billingMappedToAx`, `shippingLocationId`, `shippingMappedToAx`, `shipMethod`, `deliveryTerms`, `namedPlace`, `paymentTerms`, `paymentMethod`, `leadTime`, `endUser`, `preparedBy`, `notes`, `paperSize` (`letter` | `a4`), `showDiscounts`, `includeOptional`, `includeImages`, `includeCommercialText`, `opportunityId`, `opportunityTopic`, `sentTo`, and `sentDate`.
- **`items_json` (`QuoteItem[]`)**: Each line stores `id`, `itemNumber`, `displayItemNumber` (for TBC/ETO), `etoRequestNumber`, `description`, `configurationCode`, `configurationName`, `quantity`, `prices` (all 4 regional prices + EU/Asia currency), `discount` (`{ mode: 'percent' | 'amount', value, currency? }`), `isOptional`, `isLibrary`, `packageDiscount`, `systemNumber`, and `source` (exact configurator step context for **Go to selection**).
- **`layout_json` (`QuoteReviewLayout`)**: Stores custom drag-and-drop line ordering and System group boundaries across Review Proposal and PDF rendering.

---

## 3. Forms, Pages & Dialogs — Table Usage Matrix

| Page / Form / Dialog | Route / Trigger | Key Form Fields & Actions | Tables / Views Read | Tables Written |
|---|---|---|---|---|
| **Home Dashboard** (`home.tsx`) | `/` | KPI cards (Open Opportunities, Open Proposals, Catalog Parts, Templates), Recent Proposals, Draft Proposals, **New Proposal** trigger | `d365fo.proposals`, `crm.vw_open_opportunities`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.quote_templates`, `app.app_users` | None |
| **Proposals Grid** (`proposals.tsx`) | `/proposals` | **Open / All / Archived** view tabs, inline search, per-column filters, sorting, pagination, **Export to Excel**, **New Proposal** | `d365fo.proposals` | None |
| **New Proposal Picker Dialog** (`opportunity-picker-dialog.tsx`) | Modal from Home or Proposals | Search & select an open CRM Opportunity (or start standalone), auto-maps regional Price List and launches Configurator | `crm.vw_open_opportunities` | Writes browser `localStorage` draft session |
| **Proposal Detail — Header Tab** (`proposal-detail.tsx`) | `/proposals/:id` | Customer Name, Customer/Prospect, Account #, Contact selector (from CRM), Contact Email/Phone, Prepared By, Proposal Date, Valid Until, Sales Group (entity-filtered dropdown), Payment Terms, Ship Method, Delivery Terms, Named Place, Lead Time, End User, Notes, **Pull from Opportunity**, **Save Changes** | `d365fo.proposals`, `d365fo.proposal_revisions`, `d365fo.proposal_attachments`, `d365fo.proposal_notes`, `crm.vw_open_opportunities`, `crm.account`, `crm.contact`, `crm.vw_account_customeraddress`, `d365fo.vw_proposal_salesgroup_list`, `crm.fn_prospect_term_options`, `d365fo.vw_proposal_term_options`, `app.app_users` | `d365fo.proposals` (PATCH) |
| **Proposal Detail — Lines Tab** (`proposal-detail.tsx`) | `/proposals/:id` | Read-only system-grouped line table, list/discount/net totals by currency, Optional items section, **Open in Configurator** (Draft only) | `d365fo.proposals` | Loads into browser `localStorage` when opening Configurator |
| **Proposal Detail — Addresses Tab** (`proposal-detail.tsx`) | `/proposals/:id` | Billing Address selector (Invoice/Delivery CRM addresses) + editable Billing fields; Shipping Address selector (Delivery-only CRM addresses) + Delivery fields; missing-field validation highlights | `crm.vw_account_customeraddress`, `d365fo.proposals` | `d365fo.proposals` (PATCH) |
| **Proposal Detail — Right Rail** (`proposal-detail.tsx`) | `/proposals/:id` | **Revisions** list (with **View** PDF for any historical rev), **Attachments** (upload/download/delete, max 25 MB), **Sales Notes** (add/delete) | `d365fo.proposal_revisions`, `d365fo.proposal_attachments`, `d365fo.proposal_notes`, Object Storage | `d365fo.proposal_attachments`, `d365fo.proposal_notes`, Object Storage |
| **Send Proposal Email Dialog** (`send-proposal-email-dialog.tsx`) | Modal from Draft Proposal Detail | To, CC, Subject, Message body, Include Proposal PDF toggle, Attachment checkboxes | `d365fo.proposals`, `d365fo.proposal_attachments` | `d365fo.proposals` (`status='sent'`, `sentTo`, `sentDate`, promotes `DRAFT-`→`P-`), `d365fo.proposal_notes` |
| **Mark as Sent Dialog** (`mark-proposal-sent-dialog.tsx`) | Modal from Draft Proposal Detail | **Sent To** (required), **Sent Date** (required), optional Note | `d365fo.proposals` | `d365fo.proposals` (`status='sent'`, `sentTo`, `sentDate`, promotes `DRAFT-`→`P-`), `d365fo.proposal_notes` |
| **Revise Proposal Dialog** (`proposal-detail.tsx`) | Modal from Sent Proposal Detail | Revision summary note; increments `revision_id` and resets status to `draft` | `d365fo.proposals` | `d365fo.proposals` (`revision_id+1`, `status='draft'`, clears active `sentTo`/`sentDate`), `d365fo.proposal_revisions` (INSERT) |
| **Finalize & Accept Dialog** (`finalize-accept-dialog.tsx`) | Modal from Sent Proposal Detail | 2-step wizard: (1) Attach Customer PO(s), (2) Preview ACCEPTED-stamped PDF & Confirm | `d365fo.proposals`, `d365fo.proposal_attachments`, `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.part_images` | `d365fo.proposals` (`status='accepted'`), `d365fo.proposal_attachments` (POs + PDF), Object Storage |
| **Create Order Dialog** (`create-order-dialog.tsx`) | Modal from Accepted Proposal Detail | Delivery-only Ship To Address dropdown (required, read-only address preview), Ship Method, Delivery Terms, Named Place | `d365fo.proposals`, `crm.vw_account_customeraddress`, `crm.fn_prospect_term_options`, `d365fo.vw_proposal_term_options` | `d365fo.proposals` (`status='ordered'`, `shipping_*`, `details_json`) |
| **Archive Proposal Dialog** (`proposal-detail.tsx`) | Modal from Draft/Sent Proposal Detail | Confirmation dialog to move proposal to `archived` | `d365fo.proposals` | `d365fo.proposals` (`status='archived'`) |
| **Opportunities Grid** (`opportunities.tsx`) | `/opportunities` | Inline search, per-column filters (exact dropdowns, text contains, numeric/date comparisons), sorting, pagination, **Export to Excel**, row **Create Proposal** | `crm.vw_open_opportunities` | None |
| **Opportunity Detail** (`opportunity-detail.tsx`) | `/opportunities/:id` | Full CRM opportunity metadata, regional AX fields, Associated Proposals list, **Create Proposal** | `crm.vw_open_opportunities`, `d365fo.proposals` | Browser `localStorage` on **Create Proposal** |
| **Product Database Grid** (`database.tsx`) | `/database` | Inline search, column filters (SC1/SC2/SC3, Comm Group, Category, etc.), regional price columns, configuration/location badges, **Refresh Catalog**, **Export to Excel** | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.part_placements` | In-memory catalog cache refresh |
| **Part Detail Page** (`part-detail-page.tsx`, `part-detail.tsx`, `part-images.tsx`, `part-placements.tsx`) | `/parts/:itemNumber` | Part attributes, 4-region configuration pricing matrix, Commercial Text preview/modal, **Product Images** (upload/reorder/delete + SharePoint gallery), **Quote Configurator Locations** (Add/Edit/Remove) | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.part_images`, `d365fo.part_placements`, SharePoint Graph API | `d365fo.part_images`, `d365fo.part_placements`, Object Storage |
| **Guided Configurator** (`quote.tsx` + step components) | `/quote/:step?` | Price List, Start Source, Quote Type, System/Model selection, Notcher/Concrete Base prompts, Tooling, Software/Packages, Libraries, AFMs, Computer System, Service Calibration, Continue, Order Details, Review Proposal, Generate Proposal Document, Save as Template, Exit (Save Draft / Discard) | `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.proposals`, `d365fo.part_images` | `d365fo.proposals` (on Save Draft or Generate Document), `d365fo.proposal_revisions` (initial Rev 1), `d365fo.quote_templates` + `quote_template_lines` (on Save as Template), browser `localStorage` |
| **Template Proposals** (`templates.tsx`) | `/templates` | Manage System (Admin), My Templates, and Shared With Me; edit Price List checkboxes, Add Parts, reorder lines (up/down), edit quantities, share with users, delete | `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.quote_template_shares`, `app.app_users`, `d365fo.vw_crmfopricelist_commercialtext` | `d365fo.quote_templates`, `d365fo.quote_template_lines`, `d365fo.quote_template_shares` |
| **Software Packages** (`software-packages.tsx`, `software-package-editor.tsx`) | `/software-packages` | Create/edit/delete Horizon software packages (Name, System Type SC1, ordered catalog lines with Quantity & Discount %) | `d365fo.software_packages`, `d365fo.software_package_lines`, `d365fo.vw_crmfopricelist_commercialtext` | `d365fo.software_packages`, `d365fo.software_package_lines` |

---

## 4. Technical Flows by Functionality

### 4.1 Opportunities to Proposal Launch Flow

```
User clicks "Create Proposal" (Opportunities Grid, Opportunity Detail, or New Proposal Picker)
  │
  ▼
1. Resolve Regional Price List from CRM Opportunity:
   - "USD Domestic"      ──▶ United States (us)
   - "USD International" ──▶ South America (sa), or Europe/Asia (eu-asia) if account country is outside Americas
   - "GBP International" ──▶ Europe/Asia (eu-asia)
   - "CNY Domestic"      ──▶ China (cn)
   - Unrecognized        ──▶ Opens /quote (manual Price List selection)
  │
  ▼
2. Hydrate browser localStorage draft session (`startProposalFromOpportunity`):
   - Pre-fills Customer Name, Account #, Contact, Billing Address, Sales Group,
     Payment Terms, Delivery Terms, Ship Method, Opportunity ID & Topic
   - Records Exit Return URL (`to-quote:exit-return-href:v1`):
       • From Proposal Detail  ──▶ /proposals/:id
       • From New Proposal dlg ──▶ /proposals
       • From Opportunity      ──▶ /opportunities/:id
  │
  ▼
3. Navigates directly to /quote/source ("How would you like to start?")
```

---

### 4.2 Guided Proposal Configurator Flow

```
/quote (Price List, if not pre-selected)
  │
  ▼
/quote/source ("How would you like to start?")
  ├── Create a New Proposal ──────────────▶ /quote/type
  │     ├── New System ───────────────────▶ Select System Type (SC1) ─▶ Model Type (SC3) ─▶ Select Machine
  │     │                                     ├── Plas-Impac (IT503/IT504): Include Notcher? ─▶ Combined Notcher List
  │     │                                     ├── Met-Impact: Include Concrete Base? ─▶ Base/Bolts/Accessories
  │     │                                     └─▶ Tooling/Accessories (family-specific: MFI, HDT, Horizontal,
  │     │                                         Torsion, Plas-Impac, SL/ST/L-Series)
  │     │                                           ─▶ Include Software? ─▶ Software (+ Recommended Packages)
  │     │                                           ─▶ Libraries (SC3=Horiz-LIB) ─▶ AFMs (SC3=Horiz-AFM)
  │     │                                           ─▶ Include Computer System? (5 starter systems ─▶ Accessories)
  │     │                                           ─▶ Include Service Calibration? ─▶ Add Another System?
  │     │                                           ─▶ Order Details ─▶ Review Proposal
  │     ├── Tooling/Accessories Only ─────▶ Tooling (Chambers&Furnaces / Extensometers / Misc / Model Tooling)
  │     │                                     ─▶ Software (+ all Software Packages) ─▶ Libraries ─▶ AFMs
  │     │                                     ─▶ Computer System ─▶ Service Calibration ─▶ Continue ─▶ Order Details ─▶ Review
  │     └── Software Only ────────────────▶ Software (Single / Multiple / Add-On / All Packages)
  │                                           ─▶ Libraries ─▶ AFMs ─▶ Computer System ─▶ Service ─▶ Continue ─▶ Order Details ─▶ Review
  ├── Select From Existing Template ──────▶ /quote/template (System filtered by Price List, My, Shared)
  │                                           ─▶ Reprices live from catalog ─▶ Order Details ─▶ Review Proposal
  ├── Select From Previous Proposal ──────▶ /quote/previous (Clone lines from existing proposal, repriced)
  │                                           ─▶ Order Details ─▶ Review Proposal
  └── Create a New ETO Request ───────────▶ Disabled / Greyed out ("Coming Soon"; /quote/eto reserved)
```

**Pricing, Discount & Optional Policy Engine (`quote-settings-bar.tsx`):**
- Global bar offers **Price List**, **Discount** (`None` / `By Line` / `All Lines`), and **Optional** (`None` / `By Line` / `All Lines`).
- Changing **Price List** reprices every catalog line from its stored 4-region price map without currency conversion.
- **Horizon Libraries (`Horiz-LIB`)** maintain independent editable discounts (first library per System defaults to an editable 100%; global Discount changes never overwrite library discounts).
- **Software Package** lines apply their stored package discounts atomically without pop-ups and remain independently editable.
- **Review Proposal (`quote-review-step.tsx`)** supports drag-and-drop line reordering, System boundary resizing, inline quantity/discount/Optional/configuration editing, and manual additions (**Lookup Item**, **TBC** [max 6], **ETO** [max 6]).
- **Exit Behavior (`quote-step-layout.tsx`)**: Prompts **Save as a Draft** (`POST /api/proposals` with `status: "draft"`) or **Exit without Saving**, then routes back to the recorded launch origin.

---

### 4.3 Proposal Lifecycle & State Machine

```
                      ┌─────────────────────────────────────────────────────────┐
                      │                     Revise (POST /:id/revisions)        │
                      │           Increments Rev #, resets status ──▶ Draft     │
                      ▼           (clears active sentTo/sentDate; keeps Rev log)│
┌────────┐  Send Email (POST /:id/send-email)                                   │
│        │  OR Mark as Sent (POST /:id/mark-sent)    ┌────────┐                 │
│  DRAFT ├──────────────────────────────────────────▶│  SENT  ├─────────────────┘
│        │  • Promotes DRAFT- to P-YYYY-...          │        │
└────┬───┘  • Stores sentTo + sentDate               └────┬───┘
     │      • Logs Sales Note                             │
     │                                                    │ Finalize & Accept
     │ Archive (PATCH status='archived')                  │ (2 steps: Attach PO(s) ─▶ Preview ACCEPTED PDF)
     ├────────────────────────────────────────────────────┤
     ▼                                                    ▼
┌──────────┐                                        ┌──────────┐
│ ARCHIVED │ (Viewable under Archived / All tabs)   │ ACCEPTED │ (PO + ACCEPTED PDF attached)
└──────────┘                                        └────┬─────┘
                                                         │
                                                         │ Create Order (PATCH status='ordered')
                                                         │ • Requires Delivery-only Ship To Address
                                                         │   (Street 1, City, State, Postal, Country)
                                                         │ • Captures Ship Method, Delivery Terms, Named Place
                                                         ▼
                                                    ┌─────────┐
                                                    │ ORDERED │ (Final state; ERP integration TBD)
                                                    └─────────┘
```

**Action Button Availability & Color Rules on Proposal Detail:**
- **Active-only visibility**: Buttons are rendered only when valid for the current status.
- **Button color hierarchy**: **View / Print PDF** and **Archive** are white; all workflow action buttons (**Open in Configurator**, **Send Email**, **Mark as Sent**, **Revise**, **Finalize & Accept**, **Create Order**, **Save Changes**) use the primary brand green.

| Status | Available Header Actions |
|---|---|
| `draft` | **Open in Configurator**, **View / Print PDF**, **Send Email**, **Mark as Sent**, **Archive**, (**Save Changes** when dirty) |
| `sent` | **View / Print PDF**, **Revise**, **Finalize & Accept**, **Archive**, (**Save Changes** when dirty) |
| `accepted` | **View / Print PDF**, **Create Order**, (**Save Changes** when dirty) |
| `ordered` | **View / Print PDF**, (**Save Changes** when dirty) |
| `archived` | **View / Print PDF**, (**Save Changes** when dirty) |

---

### 4.4 Product Database, Images & Configurator Locations Flow

1. **Catalog Loading (`catalog-store.ts`)**: Queries `d365fo.vw_crmfopricelist_commercialtext` for `priceyear = 2027`, excludes 7 retired protective-screen items, groups rows into `Part` + `PartPrice[]` (ordering SL-Series Standard Height configurations first), and caches for 5 minutes.
2. **Product Images (`part-images.ts`)**: Combines user-uploaded images in `d365fo.part_images` (stored in App Storage via presigned PUT URLs) with SharePoint product photos resolved by item number. Primary image (`sort_order = 0`) is fetched in bulk via `POST /api/part-images/primary` for Review Proposal and Proposal PDFs.
3. **Configurator Locations (`part-placements.ts`)**: Manages `d365fo.part_placements` records (Add/Edit/Remove on Part Detail). One-time seed markers in `d365fo.part_placement_seeds` ensure manual deletions are preserved across restarts.

---

### 4.5 Templates & Software Packages Flow

- **Templates (`templates.ts`)**:
  - **Save as Template** (from Review Proposal) strips prices, currency, discounts, and Optional flags, storing only `item_number`, `configuration_code`, `quantity`, `system_number`, and `source`.
  - **System Templates** are filtered by `price_list_ids` during **Select From Existing Template**, and managed by Admins on `/templates` (including **Add parts** and **up/down row reordering** with atomic draft save).
  - **User Templates** are private to `owner_user_id` and can be shared read-only with specific users via `d365fo.quote_template_shares`.
- **Software Packages (`software-packages.ts`)**:
  - Managed on `/software-packages`; each package binds to a `sc1` System Type and stores ordered catalog lines with preset `discount_percent`.
  - In **New System**, Recommended Software filters by the active System's `sc1`. In **Software Only** and **Tooling/Accessories Only**, all packages across all System Types are offered.
  - Adding a package verifies live catalog availability, calculates shortfalls against already-quoted lines in the target System to avoid duplicates, and writes atomically.

---

## 5. Complete REST API Reference (`/api`)

| Router | Method & Endpoint | Description |
|---|---|---|
| **Health** | `GET /api/healthz` | Service liveness check |
| **Catalog / Parts** | `GET /api/parts` | Paginated, filtered, sorted Product Database list (also supports Configurator filters: SC1/SC2/SC3, `computerSystemStage`, tooling groups) |
| | `GET /api/parts/export` | Export filtered Product Database to `.xlsx` |
| | `GET /api/parts/:itemNumber` | Single part details, all configurations & 4-region prices, commercial text |
| | `POST /api/parts/commercial-text` | Batch fetch commercial text for a list of item numbers (used by Proposal PDF) |
| | `POST /api/parts/refresh` | Force-refresh in-memory Azure catalog cache |
| | `GET /api/catalog/summary` | Total parts / price row counts for Home KPI |
| | `GET /api/catalog/filters` | Distinct filter values for Product Database dropdowns |
| | `GET /api/quote/classifications` | Distinct Machine System Types (SC1) with counts |
| **Part Images** | `GET /api/part-images?itemNumber=` | List App Storage + SharePoint images for a part |
| | `POST /api/part-images/primary` | Batch primary image lookup for Proposal PDFs |
| | `POST /api/part-images/upload-url` | Request presigned Object Storage upload URL |
| | `POST /api/part-images` | Register uploaded image record in `d365fo.part_images` |
| | `PUT /api/part-images/reorder` | Reorder part images (`sort_order = 0` becomes primary) |
| | `GET /api/part-images/:id/file` | Stream App Storage image binary |
| | `GET /api/part-images/sp/:driveItemId/file` | Proxy/stream SharePoint image binary |
| | `DELETE /api/part-images/:id` | Delete uploaded image record & object |
| **Part Placements** | `GET/POST /api/parts/:itemNumber/placements` | List or add Configurator Location records |
| | `PUT/DELETE /api/parts/:itemNumber/placements/:placementId` | Edit or remove a Configurator Location record |
| **Opportunities** | `GET /api/opportunities` | Paginated, filtered, sorted open CRM opportunities |
| | `GET /api/opportunities/export` | Export filtered opportunities to `.xlsx` |
| | `GET /api/opportunities/filters` | Distinct filter values for Opportunities grid |
| | `GET /api/opportunities/summary` | Open opportunity counts for Home KPI |
| | `GET /api/opportunities/columns` | Diagnostic map of resolved CRM view columns |
| | `GET /api/opportunities/contacts` | Lookup active CRM contacts for an account |
| | `GET /api/opportunities/addresses` | Lookup Invoice & Delivery addresses for an account |
| | `GET /api/opportunities/sales-groups` | Sales Group options from D365FO view |
| | `GET /api/opportunities/prospect-terms` | Prospect AX commercial term options |
| | `GET /api/opportunities/:id` | Single opportunity detail |
| **Proposals** | `GET /api/proposals` | List proposals (supports `view=open\|all\|archived`, search, filters) |
| | `GET /api/proposals/export` | Export filtered proposals to `.xlsx` |
| | `GET /api/proposals/:id` | Full proposal detail (header, items, layout, revisions, attachments, notes) |
| | `POST /api/proposals` | Create or upsert Draft proposal + initial Revision 1 |
| | `PATCH /api/proposals/:id` | Update header, details, shipping address, or status (enforces complete shipping on `ordered`; blocks archiving `accepted`/`ordered`) |
| | `POST /api/proposals/:id/revisions` | Create next revision snapshot from a `sent` proposal and reset status to `draft` |
| | `POST /api/proposals/:id/send-email` | Send proposal email (test mode), store `sentTo`/`sentDate`, log note, transition `draft`→`sent` |
| | `POST /api/proposals/:id/mark-sent` | Manually record `sentTo`/`sentDate`, log note, transition `draft`→`sent` |
| | `POST/DELETE /api/proposals/:id/notes(/:noteId)` | Add or delete Sales Notes |
| | `POST /api/proposals/:id/attachments/upload-url` | Presigned upload URL for proposal attachment |
| | `POST /api/proposals/:id/attachments` | Save attachment metadata |
| | `GET /api/proposals/:id/attachments/:attachmentId/download` | Download attachment binary |
| | `DELETE /api/proposals/:id/attachments/:attachmentId` | Delete attachment |
| | `DELETE /api/proposals/:id` | Delete proposal (cascades revisions, notes, attachments) |
| **Templates & Users** | `GET /api/users` | List `app.app_users` for **Working as** selector |
| | `GET/POST /api/templates` | List accessible templates or create new template |
| | `GET/PATCH/DELETE /api/templates/:templateId` | View, update (name, price lists, lines, order), or delete template |
| | `PUT /api/templates/:templateId/shares` | Replace shared-with user list for a User template |
| **Software Packages** | `GET/POST /api/software-packages` | List (optional `?sc1=`) or create Software Package |
| | `GET/PUT/DELETE /api/software-packages/:packageId` | Read, update, or delete Software Package & lines |
