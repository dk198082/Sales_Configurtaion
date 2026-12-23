# Sales Configurator — Azure-ready ver3 (22 December 2026)

**Compared:** `Standalone-Quote-Configurator-azure-ready-21122026` (the 21 December Azure package) with the
current Replit app (`Standalone-Quote-Configurator (1)`, last commit `c3448e5`, 22 December 10:58 UTC).

**Result:** the Azure files (`Dockerfile`, `.dockerignore`, `deploy/`, `AZURE_DEPLOYMENT.md`, the `app.ts`
container changes) were already in Replit and are unchanged. Everything new is application work done in Replit
since 21 December. ver3 = the current Replit app (all 547 tracked files, no build output, no `node_modules`,
no `attached_assets`) **plus 2 Azure fixes made in this package** (marked ★ below).

> **Highlights for publishing**
> 1. **New settings for F&O Create Order** (`FO_*`): without them the app works, but Create Order only marks
>    the proposal Ordered. See "Settings to add in Azure".
> 2. **Proposal email now sends through Microsoft Graph** with the sign-in app registration: it needs the Graph
>    application permission **Mail.Send** (admin consent). `EMAIL_MODE` must not be `simulated`.
> 3. **Database:** new column `d365fo.proposals.opportunityid` and new table `app.fo_sales_orders`. Both are in
>    `deploy/azure-new-database.sql` ★. On the shared `d365crm` the column already exists (Replit uses it).
> 4. No new packages: `package.json` and `pnpm-lock.yaml` are unchanged, so the Dockerfile is unchanged.

---

## 1. Changes made in this package (not in Replit) ★

| File | Change | Why |
|---|---|---|
| `deploy/azure-new-database.sql` | **Adds `app.fo_sales_orders`** (progress of each F&O order). | The app creates it at first use; on Azure the database user may not be allowed to create tables, and Create Order would fail the first time. |
| `AZURE_DEPLOYMENT.md` | **New "ver3" section**, F&O and email settings, database notes. | So the deployment notes match this version. |
| `AZURE-VER3-CHANGES.md` | This file. | |

`deploy/azure-new-database.sql` also has `d365fo.proposals.opportunityid` and its index (added in Replit).

---

## 2. New files (20)

| Area | File |
|---|---|
| **F&O Create Order** | `artifacts/api-server/src/lib/fo-client.ts` — F&O connection (token, OData calls, timeouts) |
| | `artifacts/api-server/src/lib/fo-lookups.ts` — CRM / app lookups (opportunity, contact, personnel number, notes, attachments, charge codes) |
| | `artifacts/api-server/src/lib/fo-order.ts` — field mapping and readiness checks |
| | `artifacts/api-server/src/routes/fo-orders.ts` — `GET/POST /api/proposals/:id/fo-order`, `…/progress` |
| | `artifacts/api-server/tests/fo-order.test.ts` — 19 tests |
| | `artifacts/quote-configurator/src/lib/fo-order-api.ts` — dialog API |
| | `FO-SALES-ORDER.md`, `APPLY-FO-SALES-ORDER.md` — mapping, settings, going to PROD |
| | `deploy/backfill-proposal-opportunityid.sql` — optional: fills `opportunityid` on older proposals |
| **Named Place** | `artifacts/api-server/src/lib/proposal-named-place.ts`, `artifacts/api-server/tests/proposal-named-place.test.ts` |
| **Order agency sheet** | `artifacts/quote-configurator/src/components/order-agency-sheet.tsx`, `src/lib/order-agency-sheet.ts`, `tests/order-agency-sheet.test.ts` |
| **Proposal email** | `artifacts/quote-configurator/src/lib/proposal-email-helpers.ts`, `tests/proposal-email.test.ts` |
| **Software packages** | `artifacts/quote-configurator/src/components/quote-software-package-agent-dialog.tsx` |
| **Customer lock** | `artifacts/quote-configurator/src/lib/quote-customer-lock.ts`, `tests/quote-customer-lock.test.ts` |
| **Bank / LC** | `artifacts/quote-configurator/tests/proposal-bank-lc.test.ts` |

## 3. Changed files (40)

**Server (`artifacts/api-server/src/…`)**

| File | Change |
|---|---|
| `app.ts` | **JSON body limit raised to 35 MB** (proposal email attachments). |
| `middlewares/auth.ts` | `POST /sales-groups/agency-sheet-rates` allowed for Read Only (it only reads). |
| `routes/index.ts` | Adds the F&O order routes. |
| `routes/proposals.ts` | **Stores `opportunityid`** on create, save and revision; proposal email sending; Named Place. |
| `routes/sales-groups.ts` | Agency sheet rates. |
| `routes/opportunities.ts` | Small lookup changes for proposals. |
| `lib/proposal-email.ts` | **Sends through Microsoft Graph** (`sendMail`, large attachments by upload session). |
| `lib/catalog-store.ts` | Reads the price model (`pricemodel`) for F&O lines. |
| `lib/settings-check.ts` | Logs missing `FO_*` settings at start. |

**Database schema:** `lib/db/src/schema/proposals.ts` — **new column `opportunityid` (uuid) and index**.

**Web app (`artifacts/quote-configurator/src/…`)**

| File | Change |
|---|---|
| `components/create-order-dialog.tsx` | **F&O step**: checks, header and lines preview, files, progress, **PROD confirmation**; Named Place from the delivery address. |
| `components/finalize-accept-dialog.tsx` | Finalize & Accept changes and success message. |
| `components/quote-order-details.tsx` | Order details (contact, delivery, terms). |
| `components/send-proposal-email-dialog.tsx` | Email dialog (recipients, attachments, sending). |
| `components/quote-document.tsx`, `quote-document.css`, `lib/quote-document.ts`, `lib/quote-document-pdf.ts` | Proposal document and PDF changes, Named Place helper. |
| `components/quote-review-step.tsx`, `quote-settings-bar.tsx`, `hooks/use-quote-items.ts` | Quote review and settings. |
| `components/quote-software-only-packages.tsx`, `quote-software-package-card.tsx`, `lib/quote-recommended-software.ts` | Recommended software packages. |
| `lib/sales-groups-api.ts`, `lib/proposals-api.ts`, `lib/opportunities-api.ts` | API clients. |
| `pages/proposal-detail.tsx` | F&O order badge, Named Place, opportunity. |
| `pages/proposals.tsx`, `pages/home.tsx` | Proposals list and home page. |
| `tests/quote-document.test.ts`, `tests/quote-line-policy.test.ts`, `tests/quote-recommended-software.test.ts` | Tests updated. |

**Other:** `deploy/azure-new-database.sql` (★ see section 1), `docs/` (functional and technical documentation,
data model PDF), `.agents/agent_assets_metadata.toml` (Replit only).

## 4. Removed (1)

`generated-artifacts/Sales-Configurator-App-Documentation (copy).html` (duplicate; not tracked in Replit).

---

## 5. Settings to add in Azure (App Service → Configuration)

All earlier settings stay (see `AZURE_DEPLOYMENT.md`, section 3). New:

| Setting | Value | If missing |
|---|---|---|
| **`FO_BASE_URL`** | `https://toprod.operations.dynamics.com` (PROD) or the UAT address | Create Order only marks Ordered, no F&O order |
| **`FO_ENVIRONMENT`** | `PROD` (or `UAT`) | Taken from the address |
| **`FO_CLIENT_ID`, `FO_CLIENT_SECRET`** | App registration allowed in F&O (*Microsoft Entra applications*) | No F&O order |
| `FO_TENANT_ID` | Only if different from `ENTRA_TENANT_ID` | Uses `ENTRA_TENANT_ID` |
| Optional | `FO_TIMEOUT_MS` (120000), `FO_ATTACHMENT_TYPE` (`SO File`), `FO_ATTACHMENT_RESTRICTION` (`Internal`), `FO_CHARGE_CODES`, `FO_REPAIR_LEVEL` | Defaults |
| `EMAIL_MODE` | **Do not set** (or anything but `simulated`) | — |

**Elsewhere**
- **Entra app registration (`ENTRA_CLIENT_ID`)**: Graph application permission **Mail.Send** with admin
  consent, for proposal emails (sent from the sender's mailbox).
- **F&O**: the F&O client ID registered in *System administration > Setup > Microsoft Entra applications*.
- **Outbound network**: add the F&O address (`*.operations.dynamics.com`); `login.microsoftonline.com` and
  `graph.microsoft.com` are already needed.
- **Request size**: emails with attachments send up to 35 MB in one request. If a gateway (Front Door,
  Application Gateway) sits in front, allow at least that body size.

## 6. Database

- **Shared `d365crm` (as used by Replit):** nothing to run. `d365fo.proposals.opportunityid` already exists
  there (the Replit app uses it); `app.fo_sales_orders` is created at first use if the user may create tables,
  otherwise run its `CREATE TABLE` from the end of `deploy/azure-new-database.sql` once.
- **New, empty database:** run `deploy/azure-new-database.sql` (safe to run again).
- **Optional:** `deploy/backfill-proposal-opportunityid.sql` fills `opportunityid` for older proposals.
- **Never run `drizzle-kit push`** against `d365crm`.

## 7. Verified for ver3

- **Container build, step by step** (Dockerfile commands, pnpm 10.28.0): install, typecheck, web build, server
  build, runtime packages — all passed.
- **Assembled image started:** `/` and `/quote` 200, `/api/healthz` 200, API calls 401 before sign-in; missing
  settings logged by name, including the new `FO_*` line.
- **`deploy/azure-new-database.sql`** run twice on an empty database: no errors; creates `app.fo_sales_orders`
  and `d365fo.proposals.opportunityid`.
- **Tests:** server 62 pass, 1 fails (the old template test that needs a running server; same in the
  21 December package). Web 92 pass, 45 fail — the **same 45** fail in the 21 December package (they need the
  web test set-up); the 13 extra passes are new tests.
- **F&O Create Order** was tested end to end against a stand-in F&O (UAT and PROD flows) before this package.
