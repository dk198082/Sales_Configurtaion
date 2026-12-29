# Tinius Olsen Sales Configurator — Complete Functional Guide (With Screens)

*Last updated: December 23, 2026*

Step-by-step screen-by-screen functional walkthrough covering every module, screen, and workflow in the application — from starting a Proposal against a CRM Opportunity to creating a locked Sales Order in Dynamics 365 F&O.

## 1. Application Overview, Sign-In, Navigation & Role Context

The Tinius Olsen Sales Configurator is an internal sales engineering web application for browsing CRM Opportunities, configuring multi-system equipment proposals against the 2027 regional Price Lists, generating branded PDF proposals and Order Agency Sheets, tracking ETO requests, sending live emails via Microsoft 365, and creating verified Sales Orders directly in Microsoft Dynamics 365 Finance & Operations (F&O).

- **Microsoft Entra ID Sign-In & Admin Console Access Control**: Users sign in with their Microsoft Entra ID account. The Admin Console authorizes access to **Sales Configurator** as either **Read Only** (can view all screens, reports, and exports; cannot modify records) or **Read / Write** (full operational access to proposals, templates, ETO requests, and attachments). Users whose email is listed in `SALES_CONFIGURATOR_ADMIN_EMAILS` receive **Admin** privileges (all users' records, System Templates, Software Packages, Product Database pictures/locations, and Catalog Refresh). Regional price visibility in the Product Database is governed by worker roles from `d365fo.vw_sales_users`. *(In local development with `AUTH_MODE=off`, the bottom-left **Working as** selector remains available.)*
- **Left Navigation Sidebar**: Provides one-click access to **Home**, **Proposals**, **Opportunities**, **ETO Requests**, **Sales Group**, **Product Database**, **Template Proposals**, and **Software Packages**. The sidebar can be collapsed using the top-right toggle icon, and displays the signed-in user and **Sign Out** button at the bottom.
- **Consistent Button Colors**: Throughout Proposal workflows, primary workflow actions use Tinius Olsen brand green, while secondary/utility actions (**View / Print PDF**, **Order Agency Sheet**, **Archive**, **Return to Active**, **Cancel**) use white.

![Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and sidebar navigation.](screens/01-home.jpg)
*Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and sidebar navigation.*

## 2. Home Dashboard (/)

The Home screen gives each salesperson an immediate daily snapshot of their open pipeline, accepted/ordered proposals, ETO workload, and quick-start entry points.

- **Step 1 — Review the 6 KPI Tiles**: Summary cards link directly to:
  1. **Open Opportunities** (or **My Open Opportunities**) → `/opportunities`
  2. **Open Proposals** (Draft + Active) → `/proposals`
  3. **Proposals Accepted** (*Ready to map*) → `/proposals?status=accepted`
  4. **Proposal Ordered** → `/proposals?status=ordered`
  5. **Price List Items** (active 2027 catalog parts) → `/database`
  6. **Templates** (or **My Templates**) → `/templates`
- **Step 2 — Jump to Recent Activity**: **Recent Proposals** (6 most recent non-draft proposals) and **Recent Drafts** (up to 6 in-progress drafts) appear directly below the KPI tiles, positioned **above ETO Requests**, with **See all →** links to the Proposals grid.
- **Step 3 — Monitor ETO Requests**: Below Recent Proposals and Recent Drafts, the **ETO Requests** dashboard cards display live ETO counts synced from the connected ETO App.
- **Step 4 — Start a New Proposal**: Click the green **New Proposal** button in the top-right corner to open the Opportunity Picker dialog and launch the Guided Configurator.

## 3. Opportunities Grid (/opportunities) & Opportunity Detail (/opportunities/:id)

Read-only view of live Dynamics CRM open opportunities, automatically enriched with regional AX commercial fields (Account #, Sales Group, Selling Entity, Delivery Terms, Payment Terms, Mode of Delivery, Method of Payment) based on the opportunity's US/UK/IN/CN region.

- **Step 1 — Search & Filter**: Use the inline **Search Opportunities** bar next to the page title, or filter individual columns (exact dropdowns, text contains, or numeric/date comparisons).
- **Step 2 — Export to Excel**: Click **Export to Excel** in the bottom-left footer bar to download the currently filtered opportunities as an `.xlsx` file.
- **Step 3 — Open Opportunity Detail**: Click any row to open the Opportunity Detail page showing full customer, contact, financial, and regional commercial details alongside any **Associated Proposals**.
- **Step 4 — Launch a Proposal**: Click **Create Proposal** on the detail page (or from the grid). The app automatically selects the matching regional Price List (`USD Domestic` → United States; `USD International` → South America or Europe/Asia by country; `GBP International` → Europe/Asia; `CNY Domestic` → China), pre-fills customer/contact/commercial details (including Selling Entity and Sales Group), and opens the Configurator at **How would you like to start?**.

![Screen 2 — My Opportunities grid with inline search, per-column filters, and bottom-left Export to Excel + record count.](screens/04-opportunities-grid.jpg)
*Screen 2 — My Opportunities grid with inline search, per-column filters, and bottom-left Export to Excel + record count.*

![Screen 3 — Opportunity Detail page with CRM metadata, Create Proposal launch button, and Associated Proposals panel.](screens/06-opportunity-detail.jpg)
*Screen 3 — Opportunity Detail page with CRM metadata, Create Proposal launch button, and Associated Proposals panel.*

## 4. Guided Proposal Configurator (/quote/*)

The Guided Configurator walks sales engineers step-by-step through building accurate, multi-system proposals with live regional pricing, Selling Entity commission rules, discount controls, and an interactive Quote Preview panel.

- **Step 1 — Regional Price List**: Automatically set from the launching Opportunity (or manually selected from United States USD, South America USD, Europe/Asia USD or GBP, China CNY when creating a Template).
- **Step 2 — How Would You Like to Start? (`/quote/source`)**: Choose one of four cards in fixed order: (1) **Create a New Proposal**, (2) **Select From Existing Template**, (3) **Select From Previous Proposal**, or (4) **Create a New ETO Request**.
- **Step 3 — Proposal Type (`/quote/type`)**: Choose **New System** (full machine + tooling + software + computer + service path), **Tooling/Accessories Only** (skips machine selection), or **Software Only** (jumps directly to Horizon software).
- **Step 4 — Select System Type (New System)**: Pick a System Type (SC1) in Tinius Olsen's display order: SL-Series, ST-Series, MFI, L-Series, Met-Impact, Plas-Impact, HDT, Horizontal, Torsion, Hardness, Retrofit. From this step onward, the top Settings Bar displays the Opportunity's **Price List** as read-only text (dropdown only when building a standalone Template), alongside global **Discount** (`None` / `By Line` / `All Lines`) and **Optional** (`None` / `By Line` / `All Lines`) dropdowns and the color-coded System Switcher.
- **Selling Entity Pricing Rules (Agent & Distributor)**:
  - **Agent (`Selling Entity = Agent`)**:
    - **Single Item Additions**: When adding an item in the Add Item dialog, **Agency Sales Price** and auto-calculated **Agency Fee** (`((Actual Price × (Discount % / 100)) + (Agency Sales Price − Actual Price)) × Qty`) are shown, using the live commission discount % for the proposal's Sales Group and item commission group. If Agency Sales Price is left blank or `0`, an **Agency Sales Price Required** warning popup prompts the user before adding.
    - **Software Packages & Recommended Software**: When adding a Software Package (in Software Only / Tooling Only, including from **View line details**) or **Recommended Software** (in New System), an **Agency Sales Price** popup opens for **non-library lines only** (primary platform and AFM lines). **Horizon Library** lines (`Horiz-LIB`) are excluded from the popup and added automatically with their package discount.
  - **Distributor (`Selling Entity = Distributor`)**: Automatically looks up and applies the commission discount % from `d365fo.vw_quote_salesgroup_commission_details` based on the proposal's Sales Group and the item's `item_comm_group`.
- **Step 5 — Select Model Type & Step 6 — Select Machine**: Choose the model family (SC3) and add the machine with its configuration (SL-Series lists Standard Height configurations first), quantity, Optional flag, and discount. Special prompts trigger automatically where required: Plas-Impac (`IT503`/`IT504`) asks **Include Notcher?** (combined 799/899 list); Met-Impact asks **Include Concrete Base?** (base, bolts, accessories).
- **Step 7 — Select Tooling / Accessories**: Displays family-specific tooling menus for New System (MFI Category→SC2, HDT Weight/Accessory, Horizontal, Torsion, Plas-Impac 6 categories, SL/ST/L-Series model tooling) or standalone catalogs for Tooling/Accessories Only (Chambers & Furnaces, Extensometers by Page, Misc, Model Tooling).
- **Steps 8–10 — Software, Libraries & AFMs**: Answer **Include Software?**, then select licenses in fixed order (**Single Machine → Multiple Machine → Add-On for Existing**) or apply one-click **Recommended Software / Software Packages** with preset package discounts. Next, browse **Horizon Libraries (`Horiz-LIB`)** (the first library per System defaults to an editable 100% discount, independent of global discount mode) and **AFMs (`Horiz-AFM`)**.
- **Step 11 — Include Computer System?**: Choose **Yes** to pick from the 5 starter computer systems (`21001205`, `21001207`, `21001206`, `21001201`, `21001202`), followed by **Computer System Accessories**.
- **Step 12 — Include Service Calibration?**: Add any of the 6 service items and enter manual unit pricing directly in the preview or review table.
- **Step 13 — Add Another System?**: Loop back to configure System 2, System 3, etc. (each color-coded in the Quote Preview), or continue to Order Details.
- **Step 14 — Order Details**: Review and complete Customer Name, searchable **Account Contact** combobox (`Full Name (email) (Mapped to FO - True / False)` from `crm.contact`), Contact Name / Email / Phone, Prepared By, End User, searchable **Billing Address Lookup** (Invoice / Primary) & Customer Address (with Mapped to AX indicator), Ship Method, Delivery Terms, Payment Terms, Named Place, **Requested Ship Date**, **Confirmed Ship Date**, Warranty Terms & Period, Shipping Documents, Bank Document, Letter of Credit, and Proposal Number (`P-XXXXXXXXXX` — 10 characters after `P-`).
  - **Customer Account & AX-Mapped Address Lock Rules**: When the Opportunity is on an account with **Customer / Prospect = Customer**, Customer Name, Contact fields (Name, Email, Phone), and commercial terms (**Payment Terms**, **Ship Method**, **Delivery Terms**) are read-only while the searchable Contact dropdown remains selectable. Whenever the selected or matched address shows **Mapped to AX = Yes**, all address fields (Street 1–3, City, State/Province, Postal Code, Country) are read-only. If an address shows **Mapped to AX = No** or the account is a **Prospect**, the fields remain editable.
- **Step 15 — Review Proposal**: Full-width interactive table to drag-and-drop line order, resize System boundaries, edit quantities/discounts/Optional/configurations inline, and insert manual lines via **Add Line** (Lookup Item from full catalog, TBC up to 6 items, or ETO up to 6 items). Click **Order Agency Sheet** (Agent proposals) to preview/print/export the internal commission breakdown, **Save as Template** to store a reusable template, or **Generate Proposal** to save the Proposal in Draft status and open the print/PDF viewer (where **Bank Details** and **Letter of Credit Procedures** each render on dedicated pages in both browser Print and PDF export).
- **Exit Navigation**: Clicking **Exit** prompts to **Save as a Draft** or **Exit without Saving**, then returns you to wherever you launched the Configurator (Proposal Detail, My Proposals grid, or Opportunity Detail).

## 5. My Proposals Grid (/proposals)

Central workspace for searching, filtering, exporting, and opening all Proposals.

- **Step 1 — Filter by Lifecycle View**: Use the top view tabs to switch between **Open Proposals** (Draft + Active, default), **Activated** (Active / `sent` proposals only), **All Proposals** (includes Accepted, Ordered, Archived), and **Archived Proposals**, each displaying live record counts. Clicking **Proposals Accepted** or **Proposal Ordered** on the Home dashboard opens this grid pre-filtered to `Accepted` or `Ordered`.
- **Step 2 — Search & Column Filters**: Use the inline **Search Proposals** input next to the title or filter by Proposal #, Customer, Price List, Scope, Total, Date, or Status.
- **Step 3 — Export or Create**: Click **Export to Excel** in the bottom-left footer to export matching rows (honoring the active view tab, including **Activated**), or click **New Proposal** to start a new proposal from an Opportunity.

![Screen 4 — My Proposals grid showing Open / Activated / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.](screens/02-proposals-grid.jpg)
*Screen 4 — My Proposals grid showing Open / Activated / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.*

## 6. Proposal Detail (/proposals/:id), Order Agency Sheet & Complete Proposal Lifecycle

The Proposal Detail page manages every commercial attribute, line item, address, revision, Azure Blob attachment, Sales Order Note, linked ETO Requests, Order Agency Sheet, email delivery, and lifecycle transition from Draft through Ordered.

- **Step 1 — Organize with 3 Tabs & Unsaved Changes Guard**:
  - **Header Tab**: Customer/Prospect, Account Number, searchable **Contact Lookup** (`Full Name (email) (Mapped to FO - True / False)`), Contact Name/Email/Phone, Sales Group, Selling Entity, **Sales Pool** (auto-derived `System` or `Parts`), Payment Terms, Ship Method, Delivery Terms (**read-only** when `Customer / Prospect = Customer`), **Named Place** (auto-populated from Delivery Address `City, State, Postal/Zip Code`), Customer Reference / RFQ, End User, **Requested Ship Date**, **Confirmed Ship Date**, Machine Type, Payment Method, Warranty/Shipping Documents/Bank/L/C options, and Pull from Opportunity.
  - **Lines Tab**: Read-only system-grouped line summary with per-currency totals and Optional items.
  - **Addresses Tab**: Clean two-row searchable **AddressLookupCombobox** for Billing (`Invoice` / `Primary`) and Shipping (`Delivery` / `Alternate Delivery`), Location ID, and Mapped to AX status. Address fields lock read-only whenever `Customer / Prospect = Customer` and `Mapped to AX = Yes`.
  - **Unsaved Changes Confirmation**: Clicking any action button (**View / Print PDF**, **Order Agency Sheet**, **Send Email**, **Activate**, **Revise**, **Finalize & Accept**, **Create Order**, **Archive**, **Open in Configurator**) while edits are unsaved prompts **Save & Continue**, **Continue without Saving**, or **Cancel** so changes are never lost accidentally.
- **Step 2 — Manage Right Rail Panels**:
  - **ETO Requests**: View linked ETO requests from the ETO App and click **Attach summaries** to attach/refresh `"ETO Summary ETO-NNNN.pdf"` files (read-only once Ordered).
  - **Revisions**: View PDFs of past revisions and click **Email** on any sent revision to open the **Sent Email Preview** dialog (showing From, To, CC, Subject, Attachments, and full message body).
  - **Attachments**: Upload files up to 25 MB (Azure Blob Storage), click any filename or the eye icon for **In-App Attachment Preview** (PDF, images, text), download, or delete.
  - **Sales Notes**: **Add**, **Edit**, and **Delete** structured Sales Order Notes (`crm.quote_salesordernotes` with Sales Note Description, Notes Type, Internal/External restriction, and Details).
- **Step 3 — Order Agency Sheet (Agent Proposals Only)**: The **Order Agency Sheet** button appears next to **View / Print PDF** **only when the linked Opportunity's Selling Entity is `Agent`**. It opens the internal commission report listing every proposal item with **Item Number**, **Qty**, **Actual Price**, **Gross Amount**, **Agency Sales Price**, **Agency Net**, **Discount (Comm %)**, **Diff**, **Agency Commission**, and **Total Agency Commission**, with **Print / Save as PDF** and **Export CSV**.
- **Step 4 — Send Email via Microsoft Graph (Draft & Active) & Activate (Draft → Active)**:
  - **Send Email** (available on **Draft** and **Active** proposals; removed from Accepted and Ordered) sends live email via **Microsoft Graph API** directly from the signed-in user's Microsoft 365 mailbox (saved to **Sent Items**):
    - **From** is read-only from the signed-in user's Microsoft 365 email address.
    - **To** and **CC** are full-width **multi-recipient chip inputs** — type emails and press Enter, Tab, comma, or semicolon (or paste a list) to add recipient pills, or quick-pick from account contacts.
    - **Attachments**: Includes the Proposal Report PDF (and selected stored proposal attachments), plus an **Add files** button to attach additional local files (up to 25 MB each).
    - Sending email on a **Draft** promotes any `DRAFT-` number to a 10-character `P-XXXXXXXXXX` proposal number, auto-populates **Named Place** from the Delivery Address if blank, saves the full email record for **Sent Email Preview**, and transitions status to **Active** (`sent`).
  - **Activate** (`MarkProposalSentDialog`) manually records Sent To and Sent Date, promotes `DRAFT-` to `P-XXXXXXXXXX`, auto-populates **Named Place**, and moves Draft → Active.
- **Step 5 — Revising an Active Proposal (Active → Draft, Rev N+1)**: Click **Revise** on an Active proposal and enter a revision summary. The app saves a snapshot, increments the revision number, and resets the active proposal to Draft so you can reopen it in the Configurator and re-send.
- **Step 6 — Finalize & Accept (Active → Accepted)**: Click **Finalize & Accept** to open the 2-step wizard:
  1. **Step 1 (Ship Dates, PO Number & Attach PO)**: Enter **Requested Ship Date \***, **Confirmed Ship Date \***, and **Customer Reference / RFQ (PO Number) \***, and upload Customer PO file(s).
     - **Automatic PO Parsing & Delivery Address Verification**: Uploading a Customer PO PDF/text file automatically extracts the **PO Number** (pre-filling Customer Reference / RFQ) and compares the PO's ship-to address against the proposal's **Delivery Address**, popping up a **Delivery Address Mismatch** warning if they differ.
  2. **Step 2 (Preview & Accept)**: Review the summary and ACCEPTED-stamped Proposal PDF, then click **Confirm & Accept Proposal**.
  - Upon confirmation: saves Ship Dates and PO Number; automatically creates an Internal Shipping Note if Shipping Documents are selected; uploads the Accepted Proposal PDF (plus Order Agency Sheet PDF for Agent proposals, and any PO files) to Azure Blob Storage; and automatically attaches **ETO Request Summary PDFs** (`ETO Summary ETO-NNNN.pdf`) for any linked ETO requests.
  - Accepted proposals also offer **Return to Active** if further edits are needed before order creation.
- **Step 7 — Create Order in Dynamics 365 F&O (Accepted → Ordered)**: Click **Create Order** to launch the 2-step F&O Sales Order wizard:
  1. **Step 1 (Delivery Address & Terms)**: Select a **Delivery**-type Ship To Address from the CRM account dropdown (Street 1, City, State, Postal Code, and Country required; updates **Named Place**) and confirm Ship Method, Delivery Terms, and Named Place, then click **Next: Check Order for F&O**. The app saves the address/terms and automatically refreshes **ETO Request Summary PDFs** so the latest ETO data goes to F&O.
  2. **Step 2 (F&O Readiness Checks & Create)**: Review every automated pre-flight check:
     - Proposal is Accepted (and not already linked to an F&O sales order)
     - Company (`TOUS` / `TOUK` / `TOIN` / `TOCN`) & Customer exists in F&O `CustomersV3`
     - Customer Group (CRM value first, else F&O `CustomerGroupId`)
     - Delivery Address mapped to F&O (`cf_mappedtoax = Yes`, `cf_axrecid`)
     - **Live Contact check from `crm.contact`** (proposal's selected contact first, else opportunity's contact): verifies `cf_mappedtoax = True`, not deleted, belongs to customer account, and has company-specific `cf_contactnumberus/uk/in/cn`; verifies `ContactPersonId` in F&O `ContactPersons`
     - Requested & Confirmed Ship Dates, priced lines, single currency, every item released in F&O `ReleasedProductsV2`, entity fields check, and duplicate-order check (`CRMQuoteNum`)
     - Target environment badge (**UAT** or red **PROD** with explicit confirmation checkbox).
  - Clicking **Create Order in F&O** runs in the background, creating **Header → Notes → Charges → Lines → Files (`SO File`)** in sequence. If F&O stops part-way, **Continue order** resumes the same order without sending completed items twice; retrying clears stale failed logs cleanly.
- **Step 8 — Ordered Status & Permanent Read-Only Lock**:
  - Once the Sales Order is created in F&O, the proposal transitions to **ORDERED**, displays the F&O Sales Order badge next to the status (e.g., `F&O PROD 705570 · TOUS`), and shows a teal **read-only lock banner**.
  - **Everything on an Ordered / F&O-linked proposal is permanently uneditable** in both the UI and API:
    - All Header and Address fields, lookups, and Pull/Copy buttons are locked read-only.
    - **Create Order**, **Save Changes**, **Send Email**, **Revise**, **Return to Active**, **Archive**, and **Open in Configurator** are hidden and blocked on the server (HTTP 409).
    - **Attachments** (Upload / Delete), **Sales Order Notes** (Add / Edit / Delete), **Attach ETO Summaries**, and creating new ETO requests on the proposal are hidden and blocked on the server.
    - Read-only actions remain available: **View / Print PDF**, **Order Agency Sheet** (Agent), **Revision PDF & Sent Email Preview**, and **Attachment Preview / Download**.
- **Step 9 — Archive**: Draft or Active proposals can be moved to Archived via the white **Archive** button (blocked once Accepted or Ordered).

![Screen 5 — Proposal Detail showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.](screens/03-proposal-detail.jpg)
*Screen 5 — Proposal Detail showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.*

## 7. ETO Requests (/eto-requests)

Connected view of Engineer-to-Order (ETO) requests synced live from the external Tinius Olsen ETO App (`ETO_APP_API_KEY`). Sales engineers can browse, filter, and inspect ETO requests from the dedicated sidebar tab, view proposal-linked ETOs and attach ETO Summary PDFs directly on Proposal Detail (until Ordered), and monitor live ETO counts from the Home Dashboard KPI cards.

## 8. Sales Group (/sales-groups)

Read-only grid displaying Sales Group commission structures from `d365fo.vw_quote_salesgroup_commission_details`, positioned directly above Product Database in the sidebar. Users can search, filter by Sales Group, Sales Group Name, Commission Group, Commission Group Name, and Discount %, sort columns, and inspect the exact commission rates used for Distributor discounts, Agent Agency Fees, and Order Agency Sheet calculations.

## 9. Product Database (/database) & Part Detail (/parts/:itemNumber)

Searchable, filterable reference of all active 2027 catalog parts synced live from Azure D365FO with 4-region pricing (filtered by worker role permissions from `d365fo.vw_sales_users`), configurations, commercial text, product images, and Configurator location records.

- **Step 1 — Browse & Filter Parts**: Search by item number or description using the inline **Search Product Database** box, filter by Sales Classification 1/2/3, Item Category, Comm Group, or Test Standard, and export filtered parts via **Export to Excel**.
- **Step 2 — Inspect Part Detail**: Click any item number to view all attributes, Sales Notes, and the full Configurations & 4-Region Pricing matrix (US USD, SA USD, EU/AS USD or GBP, CN CNY; missing prices explicitly marked `NO PRICE`).
- **Step 3 — Commercial Text, Product Images & Configurator Locations**: Scroll down on Part Detail to view full Commercial Text, upload/reorder/delete Product Images (stored as fixed-size `thumb`/`view` renditions in Azure Blob Storage, combined with background-synced SharePoint photos; image #1 is the primary PDF photo), and Add/Edit/Remove Quote Configurator Locations (Admin).

![Screen 6 — Product Database grid with inline search, classification dropdown filters, and Export to Excel.](screens/05-product-database.jpg)
*Screen 6 — Product Database grid with inline search, classification dropdown filters, and Export to Excel.*

![Screen 7 — Part Detail record for 21001197 displaying Sales Notes and 8 configurations priced across all 4 regions.](screens/07-part-detail.jpg)
*Screen 7 — Part Detail record for 21001197 displaying Sales Notes and 8 configurations priced across all 4 regions.*

## 10. Template Proposals (/templates)

Manage reusable proposal templates organized into **System Templates**, **My Templates**, and **Shared With Me**. Templates store part numbers, configurations, quantities, and System grouping — never prices, currency, discounts, or Optional flags.

- **Step 1 — Create or Expand Templates**: Click **+ New Template** to build a template in the Configurator, or click any template row to expand its line items.
- **Step 2 — Admin System Template Management**: Admins can edit a System template's regional Price Lists checkboxes, click **Add parts** to append catalog items to an existing/new System or standalone, reorder lines with up/down arrows, adjust quantities, and click **Save changes** (or **Discard**).
- **Step 3 — Share Personal Templates**: Owners of User templates can share them read-only with colleagues so they appear under **Shared With Me**.

![Screen 8 — Template Proposals page showing System Templates, My Templates, and Shared With Me.](screens/08-templates.jpg)
*Screen 8 — Template Proposals page showing System Templates, My Templates, and Shared With Me.*

## 11. Software Packages (/software-packages)

Database-backed Horizon software bundles associated with each machine System Type (SC1), carrying preset per-line discount percentages (typically 0% for platforms/AFMs and 100% for included libraries).

- **Step 1 — Browse Packages by System Type**: Expand any package row to inspect its ordered part numbers, configurations, quantities, and preset discount percentages.
- **Step 2 — Create or Edit Packages (Admin)**: Admins can create new packages, associate them with a System Type (SC1), add/reorder catalog parts, and adjust each line's Discount %. Changes immediately apply to future Configurator selections without altering already-saved proposals.

![Screen 9 — Software Packages page listing Horizon software bundles across all machine System Types.](screens/09-software-packages.jpg)
*Screen 9 — Software Packages page listing Horizon software bundles across all machine System Types.*
