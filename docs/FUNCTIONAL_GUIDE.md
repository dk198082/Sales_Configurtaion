# Tinius Olsen Sales Configurator — Complete Functional Guide (With Screens)

Step-by-step functional walkthrough covering every module, screen, and workflow in the application.

## 1. Application Overview, Navigation & Role Context

The Tinius Olsen Sales Configurator is an internal sales engineering web application for browsing CRM Opportunities, configuring multi-system equipment proposals against the 2027 regional Price Lists, generating branded PDF proposals, and managing the end-to-end proposal lifecycle from Draft through Ordered.

- Left Navigation Sidebar: Provides one-click access to Home, Proposals, Opportunities, Product Database, Template Proposals, and Software Packages. The sidebar can be collapsed using the top-right toggle icon.
- Working As Selector (Bottom-Left): Switches the active user context without requiring login (until Entra ID is enabled). Sales users (default: Bobby Tait) see their own Opportunities, Proposals, and Templates. Admin users see all users' records and unlock System Template and Software Package administration.
- Consistent Button Colors: Throughout Proposal workflows, primary workflow actions use Tinius Olsen brand green, while secondary/utility actions (View / Print PDF, Archive, Cancel) use white.

![Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and the Working As selector.](screens/01-home.jpg)
*Screen 1 — Home Dashboard showing KPI cards, Recent Proposals, Recent Drafts, and the Working As selector.*

## 2. Home Dashboard (/)

The Home screen gives each salesperson an immediate daily snapshot of their open pipeline and quick-start entry points.

- Step 1 — Review KPI Cards: Four summary cards link directly to My Open Opportunities, My Open Proposals (Draft + Sent), Catalog Parts (3,003 active 2027 parts), and My Templates.
- Step 2 — Jump to Recent Activity: View the 6 most recent active proposals under Recent Proposals and up to 6 in-progress drafts under Recent Drafts, or click See all → to open the full Proposals grid.
- Step 3 — Start a New Proposal: Click the green New Proposal button in the top-right corner to open the Opportunity Picker dialog and launch the Guided Configurator.

## 3. Opportunities Grid (/opportunities) & Opportunity Detail (/opportunities/:id)

Read-only view of live Dynamics CRM open opportunities, automatically enriched with regional AX commercial fields (Account #, Sales Group, Delivery Terms, Payment Terms, Mode of Delivery, Method of Payment) based on the opportunity's US/UK/IN/CN region.

- Step 1 — Search & Filter: Use the inline Search Opportunities bar next to the page title, or filter individual columns (exact dropdowns, text contains, or numeric/date comparisons).
- Step 2 — Export to Excel: Click Export to Excel in the bottom-left footer bar to download the currently filtered opportunities as an .xlsx file.
- Step 3 — Open Opportunity Detail: Click any row to open the Opportunity Detail page showing full customer, contact, financial, and regional commercial details alongside any Associated Proposals.
- Step 4 — Launch a Proposal: Click Create Proposal on the detail page (or from the grid). The app automatically selects the matching regional Price List (USD Domestic → United States; USD International → South America or Europe/Asia by country; GBP International → Europe/Asia; CNY Domestic → China), pre-fills customer/contact/commercial details, and opens the Configurator at How would you like to start?.

![Screen 2 — My Opportunities grid with inline search, per-column filters, and bottom-left Export to Excel + record count.](screens/04-opportunities-grid.jpg)
*Screen 2 — My Opportunities grid with inline search, per-column filters, and bottom-left Export to Excel + record count.*

![Screen 3 — Opportunity Detail page with CRM metadata, Create Proposal launch button, and Associated Proposals panel.](screens/06-opportunity-detail.jpg)
*Screen 3 — Opportunity Detail page with CRM metadata, Create Proposal launch button, and Associated Proposals panel.*

## 4. Guided Proposal Configurator (/quote/*)

The Guided Configurator walks sales engineers step-by-step through building accurate, multi-system proposals with live regional pricing, discount controls, and an interactive Quote Preview panel.

- Step 1 — Regional Price List: Automatically set from the launching Opportunity (or manually selected from United States USD, South America USD, Europe/Asia USD or GBP, China CNY when creating a Template).
- Step 2 — How Would You Like to Start? (/quote/source): Choose one of four cards in fixed order: (1) Create a New Proposal, (2) Select From Existing Template, (3) Select From Previous Proposal, or (4) Create a New ETO Request (currently greyed out / Coming Soon until defined).
- Step 3 — Proposal Type (/quote/type): Choose New System (full machine + tooling + software + computer + service path), Tooling/Accessories Only (skips machine selection), or Software Only (jumps directly to Horizon software).
- Step 4 — Select System Type (New System): Pick a System Type (SC1) in Tinius Olsen's display order: SL-Series, ST-Series, MFI, L-Series, Met-Impact, Plas-Impact, HDT, Horizontal, Torsion, Hardness, Retrofit. From this step onward, the top Settings Bar exposes global Price List, Discount (None / By Line / All Lines), and Optional (None / By Line / All Lines) controls, plus the color-coded System Switcher.
- Step 5 — Select Model Type & Step 6 — Select Machine: Choose the model family (SC3) and add the machine with its configuration (SL-Series lists Standard Height configurations first), quantity, Optional flag, and discount. Special prompts trigger automatically where required: Plas-Impac (IT503/IT504) asks Include Notcher? (combined 799/899 list); Met-Impact asks Include Concrete Base? (base, bolts, accessories).
- Step 7 — Select Tooling / Accessories: Displays family-specific tooling menus for New System (MFI Category→SC2, HDT Weight/Accessory, Horizontal, Torsion, Plas-Impac 6 categories, SL/ST/L-Series model tooling) or standalone catalogs for Tooling/Accessories Only (Chambers & Furnaces, Extensometers by Page, Misc, Model Tooling).
- Steps 8–10 — Software, Libraries & AFMs: Answer Include Software?, then select licenses in fixed order (Single Machine → Multiple Machine → Add-On for Existing) or apply one-click Recommended Software / Software Packages with preset package discounts. Next, browse Horizon Libraries (Horiz-LIB) (the first library per System defaults to an editable 100% discount, independent of global discount mode) and AFMs (Horiz-AFM).
- Step 11 — Include Computer System?: Choose Yes to pick from the 5 starter computer systems (21001205, 21001207, 21001206, 21001201, 21001202), followed by Computer System Accessories.
- Step 12 — Include Service Calibration?: Add any of the 6 service items and enter manual unit pricing directly in the preview or review table.
- Step 13 — Add Another System?: Loop back to configure System 2, System 3, etc. (each color-coded in the Quote Preview), or continue to Order Details.
- Step 14 — Order Details: Review and complete Customer Name, Prepared By, Bill To Address, Ship To Address, Ship Method, Delivery Terms, Payment Terms, Named Place, End User, and Proposal Number.
- Step 15 — Review Proposal: Full-width interactive table to drag-and-drop line order, resize System boundaries, edit quantities/discounts/Optional/configurations inline, and insert manual lines via Add Line (Lookup Item from full catalog, TBC up to 6 items, or ETO up to 6 items). Click Save as Template to store a reusable template, or click Generate Proposal Document to save the Proposal in Draft status (assigned a P-YYYY-... number) and open the print/PDF viewer.
- Exit Navigation: Clicking Exit prompts to Save as a Draft or Exit without Saving, then returns you to wherever you launched the Configurator (Proposal Detail, My Proposals grid, or Opportunity Detail).

## 5. My Proposals Grid (/proposals)

Central workspace for searching, filtering, exporting, and opening all Proposals.

- Step 1 — Filter by Lifecycle View: Use the top view tabs to switch between Open Proposals (Draft + Sent, default), All Proposals (includes Accepted, Ordered, Archived), and Archived Proposals, each displaying live record counts.
- Step 2 — Search & Column Filters: Use the inline Search Proposals input next to the title or filter by Proposal #, Customer, Price List, Scope, Total, Date, or Status.
- Step 3 — Export or Create: Click Export to Excel in the bottom-left footer to export matching rows, or click New Proposal to start a new proposal from an Opportunity.

![Screen 4 — My Proposals grid showing Open / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.](screens/02-proposals-grid.jpg)
*Screen 4 — My Proposals grid showing Open / All / Archived tabs, inline search, column filters, and bottom-left Export to Excel.*

## 6. Proposal Detail (/proposals/:id) & Complete Proposal Lifecycle

The Proposal Detail page manages every commercial attribute, line item, address, revision, attachment, sales note, and lifecycle transition from Draft through Ordered.

- Step 1 — Organize with 3 Tabs: Switch between Header (Customer/Prospect, CRM Contact selector, Sales Group, Payment Terms, Ship Method, Delivery Terms, Named Place, Lead Time, End User, Notes, and Pull from Opportunity), Lines (read-only system-grouped line summary with per-currency totals and Optional items), and Addresses (CRM Invoice/Delivery address pickers for Billing and Shipping).
- Step 2 — Manage Right Rail Panels: Inspect or view PDFs of past Revisions, upload/download/delete Attachments (up to 25 MB each), and add/delete internal Sales Notes.
- Step 3 — Draft Actions: While in Draft status, available buttons are Open in Configurator (green), View / Print PDF (white), Send Email (green), Mark as Sent (green), and Archive (white).
- Step 4 — Sending to the Customer (Draft → Sent): Use Send Email to compose an email with optional PDF/attachments (logs To/CC/Sent Date to Sales Notes and transitions to Sent), OR use Mark as Sent if you emailed the customer manually (captures required Sent To and Sent Date plus optional note, promotes any DRAFT- number to P-YYYY-..., and transitions to Sent). Both methods display Sent to [recipient] on [date] directly under the proposal header.
- Step 5 — Revising a Sent Proposal (Sent → Draft, Rev N+1): Click Revise on a Sent proposal and enter a revision summary. The app saves a snapshot, increments the revision number, and resets the active proposal to Draft (clearing active Sent To/Sent Date while preserving them on the previous revision) so you can reopen it in the Configurator and re-send.
- Step 6 — Finalize & Accept (Sent → Accepted): Click Finalize & Accept to open a 2-step wizard: (1) upload/attach Customer PO file(s), and (2) preview the ACCEPTED-stamped Proposal PDF and confirm. Both the PO(s) and accepted PDF are saved to Attachments.
- Step 7 — Create Order (Accepted → Ordered): Click Create Order to verify Shipping Information before marking the proposal Ordered. You must select a Delivery-type Ship To Address from the CRM account dropdown (Copy from Billing is disallowed; Street 1, City, State, Postal Code, and Country are required) and confirm Ship Method, Delivery Terms, and Named Place.
- Step 8 — Archive: Draft or Sent proposals can be moved to Archived via the white Archive button (blocked once Accepted or Ordered).

![Screen 5 — Proposal Detail (Draft) showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.](screens/03-proposal-detail.jpg)
*Screen 5 — Proposal Detail (Draft) showing action bar, Header/Lines/Addresses tabs, CRM pickers, and Revisions/Attachments/Sales Notes.*

## 7. Product Database (/database) & Part Detail (/parts/:itemNumber)

Searchable, filterable reference of all 3,003 active 2027 catalog parts synced live from Azure D365FO with 4-region pricing, configurations, commercial text, product images, and Configurator location records.

- Step 1 — Browse & Filter Parts: Search by item number or description using the inline Search Product Database box, filter by Sales Classification 1/2/3, Item Category, Comm Group, or Test Standard, and export filtered parts via Export to Excel.
- Step 2 — Inspect Part Detail: Click any item number to view all attributes, Sales Notes, and the full Configurations & 4-Region Pricing matrix (US USD, SA USD, EU/AS USD or GBP, CN CNY; missing prices explicitly marked NO PRICE).
- Step 3 — Commercial Text, Product Images & Configurator Locations: Scroll down on Part Detail to view full Commercial Text, upload/reorder/delete Product Images (combined with SharePoint photos; image #1 is the primary PDF photo), and Add/Edit/Remove Quote Configurator Locations.

![Screen 6 — Product Database grid with inline search, classification dropdown filters, and Export to Excel.](screens/05-product-database.jpg)
*Screen 6 — Product Database grid with inline search, classification dropdown filters, and Export to Excel.*

![Screen 7 — Part Detail record for 21001197 displaying Sales Notes and 8 configurations priced across all 4 regions.](screens/07-part-detail.jpg)
*Screen 7 — Part Detail record for 21001197 displaying Sales Notes and 8 configurations priced across all 4 regions.*

## 8. Template Proposals (/templates)

Manage reusable proposal templates organized into System Templates, My Templates, and Shared With Me. Templates store part numbers, configurations, quantities, and System grouping — never prices, currency, discounts, or Optional flags.

- Step 1 — Create or Expand Templates: Click + New Template to build a template in the Configurator, or click any template row to expand its line items.
- Step 2 — Admin System Template Management: When working as Admin, edit a System template's regional Price Lists checkboxes, click Add parts to append catalog items to an existing/new System or standalone, reorder lines with up/down arrows, adjust quantities, and click Save changes (or Discard).
- Step 3 — Share Personal Templates: Owners of User templates can share them read-only with colleagues so they appear under Shared With Me.

![Screen 8 — Template Proposals page showing System Templates, My Templates, and Shared With Me.](screens/08-templates.jpg)
*Screen 8 — Template Proposals page showing System Templates, My Templates, and Shared With Me.*

## 9. Software Packages (/software-packages)

Database-backed Horizon software bundles associated with each machine System Type (SC1), carrying preset per-line discount percentages (typically 0% for platforms/AFMs and 100% for included libraries).

- Step 1 — Browse Packages by System Type: Expand any package row to inspect its ordered part numbers, configurations, quantities, and preset discount percentages.
- Step 2 — Create or Edit Packages (Admin): Admins can create new packages, associate them with a System Type (SC1), add/reorder catalog parts, and adjust each line's Discount %. Changes immediately apply to future Configurator selections without altering already-saved proposals.

![Screen 9 — Software Packages page listing Horizon software bundles across all machine System Types.](screens/09-software-packages.jpg)
*Screen 9 — Software Packages page listing Horizon software bundles across all machine System Types.*
