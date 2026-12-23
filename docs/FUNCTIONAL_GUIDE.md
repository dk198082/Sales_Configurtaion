# Tinius Olsen Sales Configurator — Complete Functional Guide (With Screens)

*Last updated: December 22, 2026*

Step-by-step functional walkthrough covering every module, screen, and workflow in the application.

## 1. Application Overview, Sign-In, Navigation & Role Context

The Tinius Olsen Sales Configurator is an internal sales engineering web application for browsing CRM Opportunities, configuring multi-system equipment proposals against the 2027 regional Price Lists, generating branded PDF proposals and Order Agency Sheets, tracking ETO requests, and managing the end-to-end proposal lifecycle from Draft through Ordered.

- **Microsoft Entra ID Sign-In & Admin Console Access Control**: Users sign in with their Microsoft Entra ID account. The Admin Console authorizes access to **Sales Configurator** as either **Read Only** (can view all screens, reports, and exports; cannot modify records) or **Read / Write** (full operational access to proposals, templates, ETO requests, and attachments). Users whose email is listed in `SALES_CONFIGURATOR_ADMIN_EMAILS` receive **Admin** privileges (all users' records, System Templates, Software Packages, Product Database pictures/locations, and Catalog Refresh). Regional price visibility in the Product Database is governed by worker roles from `d365fo.vw_sales_users`. *(In local development with `AUTH_MODE=off`, the bottom-left **Working as** selector remains available.)*
- **Left Navigation Sidebar**: Provides one-click access to **Home**, **Proposals**, **Opportunities**, **ETO Requests**, **Sales Group**, **Product Database**, **Template Proposals**, and **Software Packages**. The sidebar can be collapsed using the top-right toggle icon, and displays the signed-in user and **Sign Out** button at the bottom.
- **Consistent Button Colors**: Throughout Proposal workflows, primary workflow actions use Tinius Olsen brand green, while secondary/utility actions (**View / Print PDF**, **Order Agency Sheet**, **Archive**, **Return to Active**, **Cancel**) use white.

![Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and sidebar navigation.](screens/01-home.jpg)
*Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and sidebar navigation.*

## 2. Home Dashboard (/)

The Home screen gives each salesperson an immediate daily snapshot of their open pipeline, ETO workload, and quick-start entry points.

- **Step 1 — Review KPI Cards**: Summary cards link directly to **My Open Opportunities**, **My Open Proposals** (Draft + Active), **Catalog Parts** (active 2027 parts), and **My Templates**.
- **Step 2 — Jump to Recent Activity**: **Recent Proposals** (6 most recent active proposals) and **Recent Drafts** (up to 6 in-progress drafts) appear directly below the KPI cards, positioned **above ETO Requests**, with **See all →** links to the full Proposals grid.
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
- **Step 4 — Select System Type (New System)**: Pick a System Type (SC1) in Tinius Olsen's display order: SL-Series, ST-Series, MFI, L-Series, Met-Impact, Plas-Impact, HDT, Horizontal, Torsion, Hardness, Retrofit. From this step onward, the top Settings Bar displays the Opportunity's **Price List** as read-only text (without a dropdown arrow, since it populates automatically from the Opportunity; a dropdown is shown only when building a standalone Template), alongside global **Discount** (`None` / `By Line` / `All Lines`) and **Optional** (`None` / `By Line` / `All Lines`) dropdowns and the color-coded System Switcher.
- **Selling Entity Pricing Rules (Agent & Distributor)**:
  - **Agent (`Selling Entity = Agent`)**:
    - **Single Item Additions**: When adding an item in the Add Item dialog, **Agency Sales Price** and auto-calculated **Agency Fee** (`((Actual Price × (Discount % / 100)) + (Agency Sales Price − Actual Price)) × Qty`) are shown, using the live commission discount % for the proposal's Sales Group and item commission group. If Agency Sales Price is left blank or `0`, an **Agency Sales Price Required** warning popup prompts the user before adding.
    - **Software Packages & Recommended Software**: When adding a Software Package (in Software Only / Tooling Only, including from **View line details**) or **Recommended Software** (in New System), an **Agency Sales Price** popup opens for **non-library lines only** (such as primary platform and AFM lines) to enter Agency Sales Price and view the calculated Agency Fee. **Horizon Library** lines (`Horiz-LIB`) are excluded from the popup and added automatically with their package discount.
  - **Distributor (`Selling Entity = Distributor`)**: Automatically looks up and applies the commission discount % from `d365fo.vw_quote_salesgroup_commission_details` based on the proposal's Sales Group and the item's `item_comm_group`.
- **Step 5 — Select Model Type & Step 6 — Select Machine**: Choose the model family (SC3) and add the machine with its configuration (SL-Series lists Standard Height configurations first), quantity, Optional flag, and discount. Special prompts trigger automatically where required: Plas-Impac (`IT503`/`IT504`) asks **Include Notcher?** (combined 799/899 list); Met-Impact asks **Include Concrete Base?** (base, bolts, accessories).
- **Step 7 — Select Tooling / Accessories**: Displays family-specific tooling menus for New System (MFI Category→SC2, HDT Weight/Accessory, Horizontal, Torsion, Plas-Impac 6 categories, SL/ST/L-Series model tooling) or standalone catalogs for Tooling/Accessories Only (Chambers & Furnaces, Extensometers by Page, Misc, Model Tooling).
- **Steps 8–10 — Software, Libraries & AFMs**: Answer **Include Software?**, then select licenses in fixed order (**Single Machine → Multiple Machine → Add-On for Existing**) or apply one-click **Recommended Software / Software Packages** with preset package discounts. Next, browse **Horizon Libraries (`Horiz-LIB`)** (the first library per System defaults to an editable 100% discount, independent of global discount mode) and **AFMs (`Horiz-AFM`)**.
- **Step 11 — Include Computer System?**: Choose **Yes** to pick from the 5 starter computer systems (`21001205`, `21001207`, `21001206`, `21001201`, `21001202`), followed by **Computer System Accessories**.
- **Step 12 — Include Service Calibration?**: Add any of the 6 service items and enter manual unit pricing directly in the preview or review table.
- **Step 13 — Add Another System?**: Loop back to configure System 2, System 3, etc. (each color-coded in the Quote Preview), or continue to Order Details.
- **Step 14 — Order Details**: Review and complete Customer Name, Account Contact selector, Contact Name / Email / Phone, Prepared By, End User, Billing Address Lookup & Customer Address (with Mapped to AX indicator), Ship Method, Delivery Terms, Payment Terms, Named Place, **Requested Ship Date**, **Confirmed Ship Date**, Warranty Terms & Period, Shipping Documents, Bank Document, Letter of Credit, and Proposal Number (`P-XXXXXXXXXX` — 10 characters after `P-`).
  - **Customer Account & AX-Mapped Address Lock Rules**: When the Opportunity is on an account with **Customer / Prospect = Customer**, Customer Name and all Contact fields (Name, Email, Phone) are read-only while the Account Contact dropdown remains selectable. Similarly, the Billing Address Lookup dropdown remains selectable, and whenever the selected or matched address shows **Mapped to AX = Yes**, all address fields (Street 1–3, City, State/Province, Postal Code, Country) are read-only. If an address shows **Mapped to AX = No** or the account is a **Prospect**, the fields remain editable.
- **Step 15 — Review Proposal**: Full-width interactive table to drag-and-drop line order, resize System boundaries, edit quantities/discounts/Optional/configurations inline, and insert manual lines via **Add Line** (Lookup Item from full catalog, TBC up to 6 items, or ETO up to 6 items). Click **Order Agency Sheet** to preview/print/export the internal commission breakdown, **Save as Template** to store a reusable template, or **Generate Proposal** to save the Proposal in Draft status and open the print/PDF viewer (where **Bank Details** and **Letter of Credit Procedures** each render on dedicated pages in both browser Print and PDF export).
- **Exit Navigation**: Clicking **Exit** prompts to **Save as a Draft** or **Exit without Saving**, then returns you to wherever you launched the Configurator (Proposal Detail, My Proposals grid, or Opportunity Detail).

## 5. My Proposals Grid (/proposals)

Central workspace for searching, filtering, exporting, and opening all Proposals.

- **Step 1 — Filter by Lifecycle View**: Use the top view tabs to switch between **Open Proposals** (Draft + Active, default), **Activated** (Active / `sent` proposals only), **All Proposals** (includes Accepted, Ordered, Archived), and **Archived Proposals**, each displaying live record counts.
- **Step 2 — Search & Column Filters**: Use the inline **Search Proposals** input next to the title or filter by Proposal #, Customer, Price List, Scope, Total, Date, or Status.
- **Step 3 — Export or Create**: Click **Export to Excel** in the bottom-left footer to export matching rows (honoring the active view tab, including **Activated**), or click **New Proposal** to start a new proposal from an Opportunity.

![Screen 4 — My Proposals grid showing Open / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.](screens/02-proposals-grid.jpg)
*Screen 4 — My Proposals grid showing Open / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.*

## 6. Proposal Detail (/proposals/:id), Order Agency Sheet & Complete Proposal Lifecycle

The Proposal Detail page manages every commercial attribute, line item, address, revision, Azure Blob attachment, Sales Order Note, linked ETO Requests, Order Agency Sheet, email delivery, and lifecycle transition from Draft through Ordered.

- **Step 1 — Organize with 3 Tabs**: Switch between **Header** (Customer/Prospect, Account Number, CRM Contact selector, Contact Name/Email/Phone, Sales Group, Selling Entity, **Sales Pool** [auto-derived `System` or `Parts`], Payment Terms, Ship Method, Delivery Terms, **Named Place** [auto-populated strictly from the Delivery Address `City, State, Postal/Zip Code` on activation and whenever the Delivery Address changes], Customer Reference / RFQ, End User, **Requested Ship Date**, **Confirmed Ship Date**, Machine Type, Payment Method, Warranty/Shipping Documents/Bank/L/C options, and Pull from Opportunity), **Lines** (read-only system-grouped line summary with per-currency totals and Optional items), and **Addresses** (CRM Invoice/Delivery address pickers for Billing and Shipping, Location ID, and Mapped to AX status). The same **Customer Account & AX-Mapped Address Lock Rules** apply here: for `Customer` accounts, Customer Name, Customer/Prospect, Account Number, and Contact fields are read-only while the Contact dropdown stays selectable; Billing and Shipping address fields are read-only whenever their selected/matched address has **Mapped to AX = Yes**, while both Address Lookup dropdowns stay selectable.
- **Step 2 — Manage Right Rail Panels**: Inspect or view PDFs of past **Revisions**, upload/download/delete **Attachments** (up to 25 MB each, stored in Azure Blob Storage), manage structured **Sales Notes** (`crm.quote_salesordernotes` with Note ID, Note Type, Internal/External restriction, and Details), and view linked **ETO Requests**.
- **Step 3 — Order Agency Sheet**: Click **Order Agency Sheet** (next to **View / Print PDF**) to open the internal commission report listing every proposal item with **Item Number**, **Qty**, **Actual Price**, **Gross Amount** (`Qty × Actual Price`), **Agency Sales Price**, **Agency Net** (`Agency Sales Price × Qty`), **Discount (Comm %)** (`(Discount % / 100) × Actual Price × Qty`), **Diff** (`Agency Net − Gross Amount`), **Agency Commission** (`Discount Amount + Diff`), and **Total Agency Commission** — all displaying the proposal's currency symbol, with **Print / Save as PDF** and **Export CSV**.
- **Step 4 — Send Email via Microsoft Graph (Draft, Active, or Accepted) & Activate (Draft → Active)**:
  - **Send Email** sends live email via **Microsoft Graph API** directly from the signed-in user's Microsoft 365 mailbox (automatically saved to **Sent Items**):
    - **From** is automatically populated from the signed-in user's Microsoft 365 email address.
    - **To** is automatically populated from the contact email on the proposal, falling back to the matching CRM contact email or the CRM account email (`crm.account.emailaddress1`). If blank, the user can type/add one or more recipient email addresses manually.
    - **Real Attachments**: Selected stored Azure Blob attachments and generated PDFs are attached directly to the Microsoft Graph message (using inline attachments up to 2.5 MB and automatic chunked upload sessions for larger attachments up to 25 MB per file):
      - When **Selling Entity = Agent** and the proposal is **Draft** or **Active**, only the **Proposal report** is attached.
      - When **Selling Entity = Agent** and the proposal is **Activated and Finalized (Accepted)**, **both** the **Proposal report** and the **Order Agency Sheet** are attached.
      - When **Selling Entity is not Agent**, **only the Proposal report** is attached in all statuses.
    - Sending email on a **Draft** promotes any `DRAFT-` number to a 10-character `P-XXXXXXXXXX` proposal number, auto-populates **Named Place** from the Delivery Address if blank, and transitions status to **Active** (`sent`). Sending on **Active** or **Accepted** preserves the current status.
  - **Activate** (`MarkProposalSentDialog`) manually records Sent To and Sent Date, promotes `DRAFT-` to `P-XXXXXXXXXX`, auto-populates **Named Place** from the Delivery Address if blank, and moves Draft → Active.
- **Step 5 — Revising an Active Proposal (Active → Draft, Rev N+1)**: Click **Revise** on an Active proposal and enter a revision summary. The app saves a snapshot, increments the revision number, and resets the active proposal to Draft (clearing active Sent To/Sent Date while preserving them on the previous revision) so you can reopen it in the Configurator and re-send.
- **Step 6 — Finalize & Accept (Active → Accepted)**: Click **Finalize & Accept** to open a 2-step wizard:
  1. **Step 1 (Ship Dates, PO Number & Attach PO)**: Enter the three **required** fields — **Requested Ship Date \***, **Confirmed Ship Date \***, and **Customer Reference / RFQ (PO Number) \*** (prefilled if already entered on Order Details or Proposal Detail; all three are required before continuing) — and optionally upload/attach Customer PO file(s).
  2. **Step 2 (Preview & Accept)**: Review the summary (including Requested Ship Date, Confirmed Ship Date, PO Number, and files to attach) and the ACCEPTED-stamped Proposal PDF, then click **Confirm & Accept Proposal**.
  - Upon confirmation, **Requested Ship Date**, **Confirmed Ship Date**, and **Customer Reference / RFQ** are saved onto the Proposal alongside any attached PO files.
  - If the proposal has **Shipping Documents** selected (excluding `None`), the app automatically creates a **Sales Order Note** (`Note ID: Order Shipping Documents Required`, `Type: Shipping Notes`, `Restrictions: Internal`, `Details`: selected shipping documents).
  - For **non-Agent** proposals, the accepted **Proposal Report PDF** (plus any POs) is generated and uploaded to Azure Blob Storage under Attachments.
  - For **Agent** proposals, **both** the accepted **Proposal Report PDF** **and** the **Order Agency Sheet PDF** (plus any POs) are automatically generated and uploaded to Attachments.
  - Accepted proposals also offer **Return to Active** if further changes are needed before order creation.
- **Step 7 — Create Order in Dynamics 365 F&O (Accepted → Ordered)**: Click **Create Order** to launch the 2-step F&O Sales Order wizard:
  1. **Step 1 (Delivery Address & Terms)**: Select a **Delivery**-type Ship To Address from the CRM account dropdown (Copy from Billing is disallowed; Street 1, City, State, Postal Code, and Country are required; changing the Delivery Address automatically updates **Named Place**) and confirm Ship Method, Delivery Terms, and Named Place, then click **Next: Check Order for F&O**.
  2. **Step 2 (F&O Readiness Checks & Create)**: Review every automated pre-flight check (Proposal status, Company, Customer in F&O `CustomersV3`, Customer Group, AX-mapped Delivery Address, AX-mapped Contact & `ContactPersonId`, Ship Dates, released products in `ReleasedProductsV2`, and duplicate-order check) along with the exact Header, Notes, Charges, Lines, and SO File attachments preview. The target environment badge (**UAT** or red **PROD** with explicit confirmation checkbox) is shown at the top.
  - Clicking **Create Order in F&O** runs in the background on the server, creating **Header → Notes → Charges → Lines → Files (SO File)** in order. When finished, the proposal transitions to **Ordered** and displays the F&O Sales Order number (e.g., `F&O UAT SO-000123 · TOUS`, created **In Review**). If F&O rejects a step partway through, **Continue order** resumes the same order without sending any completed item twice.
- **Step 8 — Archive**: Draft or Active proposals can be moved to Archived via the white **Archive** button (blocked once Accepted or Ordered).

![Screen 5 — Proposal Detail (Draft) showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.](screens/03-proposal-detail.jpg)
*Screen 5 — Proposal Detail (Draft) showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.*

## 7. ETO Requests (/eto-requests)

Connected view of Engineer-to-Order (ETO) requests synced live from the external Tinius Olsen ETO App (`ETO_APP_API_KEY`). Sales engineers can browse, filter, and inspect ETO requests from the dedicated sidebar tab, view proposal-linked ETOs directly on Proposal Detail, and monitor live ETO counts from the Home Dashboard KPI cards.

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
