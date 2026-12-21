# Sales Configurator (Quote Configurator): Azure deployment notes (21 December 2026)

**First publish to Azure.** This replaces `AZURE-BUILD-FIX.md` and the notes of the earlier Azure pass
(`Standalone-Quote-Configurator-azure-ready`, built on Replit commit `71cf87a`). It compares that package
with the current Replit app (commit `1c1914c`), lists what is new, what was changed to make the app
publishable on Azure, what you must set, and what is still broken or worth changing.

The Azure files are now part of the Replit project (`Dockerfile`, `.dockerignore`, `deploy/`, the
`app.ts` changes), so they are no longer lost on the next export.

---

## 1. New since the earlier Azure package

| # | Change | Files | Effect on Azure |
|---|---|---|---|
| **N1** | **All files in Azure Blob Storage only** (Replit commit `c99ebda`): proposal attachments, Admin-uploaded Product Database pictures, and the fixed-size picture copies made from SharePoint (`picture-copies/`). Uploads go through this server; Admin pictures are checked to have arrived. | `lib/attachment-storage.ts`, `lib/picture-store.ts`, `routes/part-images.ts`, `routes/proposals.ts`, `quote-configurator/src/lib/part-images.ts`, `app.ts` | Fixes the two flagged gaps: Admin picture uploads and the picture cache no longer use Replit storage, which does not exist on Azure. |
| **N2** | **`@google-cloud/storage` and `google-auth-library` removed**; `lib/objectStorage.ts`, `lib/objectAcl.ts` deleted. | `package.json`, `pnpm-lock.yaml` | Smaller image. |
| **N3** | **ETO attachment links** from the ETO app are made into full addresses (`ETO_APP_URL` + link). | `routes/eto-requests.ts` | Needs `ETO_APP_URL` set to the ETO Azure address. |
| **N4** | One-time copy of old Replit files to Blob (already run: nothing left to copy). | `scripts/copy-attachments-to-blob.ts`, `scripts/replit-storage-reader.ts` | Replit only. |
| **N5** | **`app.ts` Azure changes kept in Replit**: unknown `/api` paths answer JSON 404; the built web app is served when `STATIC_DIR` is set. | `app.ts` | Needed for the single container. |

**What this first Azure version contains** (all already running in Replit): Microsoft sign-in with Admin
Console access (Read Only / Read / Write / Admin by email), price columns hidden by worker role in the
Product Database, the ETO integration (New ETO Request form, ETO Requests pages, home-page ETO cards),
Opportunities, Sales Groups, proposals with attachments, templates, software packages, and SharePoint
product pictures.

---

## 2. Changed in this package to make it publishable

| # | Change | Why |
|---|---|---|
| **C1** | **`Dockerfile`** builds the web app and the server in one container, and **installs the packages the server bundle leaves out** (`@azure/storage-blob`, `@azure/identity`, `sharp`) through `deploy/docker-runtime-deps.mjs`, pinned to the lockfile versions; pnpm pinned to 10.28.0. | **The earlier Azure image could not start:** it copied only `dist/`, so `node dist/index.mjs` stopped with `ERR_MODULE_NOT_FOUND`. Its boot test ran inside the project folder, where the packages exist. |
| **C2** | **`lib/db/drizzle.config.ts` kept to the `public` schema**, with the reason in the file; **`deploy/azure-new-database.sql`** creates the app's tables on a new, empty database only (creates what is missing, never drops). | The earlier Azure package widened `push` to `app`, `d365fo`, `crm`. Tested on a copy: `push` then planned to **DROP** `d365fo.vw_crmfopricelist_commercialtext`, `d365fo.vw_sales_users`, `crm.account`, the ETO app's tables and `app.user_sessions`. |
| **C3** | **SharePoint pictures accept the same setting names as sign-in** (`ENTRA_TENANT_ID` or `AZURE_TENANT_ID` or `TENANT_ID`; `ENTRA_CLIENT_ID`/`CLIENT_ID`; `ENTRA_CLIENT_SECRET`/`CLIENT_SECRET`). | Before, SharePoint needed `AZURE_TENANT_ID` while sign-in asks for `ENTRA_TENANT_ID`; setting only the sign-in names on Azure silently turned pictures off. |
| **C4** | **Missing settings are logged by name at a production start** (`lib/settings-check.ts`), e.g. `Setting ETO_APP_URL is missing: ETO calls go to the Replit ETO app`. Values are never logged. | Makes the first Azure start show what is still to set. |
| **C5** | **Test fix**: `extensometer-placements.test.ts` now expects the five fixed Pages (183 parts); the Vector page is filled from the live catalog. New test: `settings-check.test.ts`. | The stale test flagged in the earlier Azure notes. |
| **C6** | `.dockerignore`. | Smaller, faster builds; `artifacts/mockup-sandbox` is left out. |

---

## 3. What you must set in Azure

Container: listens on **port 24972** (`EXPOSE 24972`). App Service: `WEBSITES_PORT=24972`; Container Apps:
target port 24972. `NODE_ENV=production` and `STATIC_DIR=/app/public` are set in the image.
Health probe: `GET /api/healthz` (no sign-in needed). Start with **one instance**; more are possible
(section 4, S3).

| Setting | Value | If missing |
|---|---|---|
| `AZURE_PG_HOST`, `AZURE_PG_PORT`, `AZURE_PG_DATABASE` (`d365crm`), `AZURE_PG_USER`, `AZURE_PG_PASSWORD`, `AZURE_PG_SSLMODE` (`require`) | Same as Replit. The user needs read on the views, read/write on the app's tables in `app`, `d365fo`, `crm` | App cannot load data |
| `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_TENANT_ID` | App Registration | **Nobody can sign in** (`/api/login` answers 503 and names what is missing) |
| `SESSION_SECRET` | Long random string | Nobody can sign in |
| `ADMIN_CONSOLE_URL`, `ADMIN_CONSOLE_API_KEY` | Admin Console address and the Sales Configurator key | Nobody can sign in |
| `ADMIN_CONSOLE_APP_NAME` | Optional; default `Sales Configurator` (must match the Admin Console) | Access refused if it differs |
| `SALES_CONFIGURATOR_ADMIN_EMAILS` | Admin emails, comma or semicolon separated | No Admins |
| `AZURE_STORAGE_ACCOUNT_NAME`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`, `AZURE_STORAGE_CLIENT_ID`, `AZURE_STORAGE_CLIENT_SECRET`, `AZURE_STORAGE_BLOB_ENDPOINT` (`.blob.core.windows.net`) | Same as Replit | Attachments and uploaded pictures fail; picture copies not kept |
| `ETO_APP_URL` | **The ETO app's Azure address** | Calls go to the Replit ETO app |
| `ETO_APP_API_KEY` | Same value as the ETO app's `QUOTE_CONFIGURATOR_API_KEY` | New ETO Request, ETO Requests pages and home cards fail |
| `SHAREPOINT_HOSTNAME`, `SHAREPOINT_SITE_PATH`, `SHAREPOINT_IMAGES_FOLDER` | Same as Replit | No product pictures (app still works) |
| Optional | `AUTH_REDIRECT_URI` (default `https://<this site>/api/auth/callback`), `CATALOG_PRICE_YEAR` (2027), `PICTURE_SYNC`, `PICTURE_MEMORY_CACHE_MB`, `SHAREPOINT_MAX_PARALLEL`, `LOG_LEVEL`, `AZURE_PG_POOL_MAX` | |

**Not used on Azure:** `DATABASE_URL` (ignored when `AZURE_PG_*` is set), `PRIVATE_OBJECT_DIR`,
`PICTURE_STORAGE_DIR`, `REPLIT_*`. `AUTH_MODE=off` is ignored in production.

**Elsewhere:**
- **Entra App Registration:** add redirect URI `https://<Sales Configurator Azure address>/api/auth/callback`
  and the address as a post-logout URI. The same registration reads SharePoint (Graph *Sites.Read.All*
  application permission, as now).
- **Admin Console:** nothing changes (the app name and key stay the same).
- **ETO app on Azure:** its `QUOTE_CONFIGURATOR_API_KEY` must equal this app's `ETO_APP_API_KEY`.
- **Outbound network:** `login.microsoftonline.com`, `graph.microsoft.com`, the Admin Console, the
  PostgreSQL server, the storage account, the ETO app.
- **Database:** nothing to migrate (same `d365crm` as Replit). **Never run `drizzle-kit push` against it.**
  `app.user_sessions` is created at start; if the database user may not create tables, run the SQL at the
  end of `deploy/azure-new-database.sql` once.

---

## 4. Broken code and suggestions (not changed here)

**B1. 8 web-app tests fail** (they also failed before this package; nothing new). They check screen text and
layout that has since changed: the start page's ETO card; the proposal document header and Order Details
print; the New ETO Request deferred-details screen; quote shortcuts placement; Review Add Line boxes;
saved service price controls; the configurator layout. **They run nowhere automatically**: there is no
`test` script for the web app. Suggestion: add Vitest (it reuses the Vite setup), update these 8, and run
the tests before each publish.

**B2. `template-price-lists.test.ts` needs a running server on `http://localhost:80`**, so it fails in any
normal test run. Suggestion: start the app inside the test (as the other route tests do) or read the address
from a setting.

**S1. `ETO_APP_URL` defaults to the Replit ETO address** (`lib/eto-app.ts`). It is now logged at start when
missing (C4); after both apps are on Azure, consider removing the default so a missing setting cannot
silently use Replit.

**S2. `@replit/connectors-sdk` in the root `package.json` is not used by any code.** Harmless (not in the
image); can be removed.

**S3. More than one instance:** sessions are in the database and uploads stream straight to Blob, so several
instances work. Each instance keeps its own catalog and picture memory and runs the SharePoint picture
check, which only means more SharePoint reads. Start with one.

**S4. Many `APPLY-*.md` notes at the project root** (one per past package). Consider moving them to `docs/`.

---

## 5. Verified

- **Container build, step by step** (same commands and files as the Dockerfile after `.dockerignore`, pnpm
  10.28.0): frozen-lockfile install, typecheck, web build, server build, runtime packages. Docker itself was
  not available here.
- **Assembled image started:** `/`, `/quote`, `/database` 200; `/api/healthz` 200; `/api/me` and
  `/api/proposals` 401 before sign-in; `/api/login` 503 with no sign-in settings; missing settings logged
  by name (C4).
- **Full sign-in test against the image** (stand-in Microsoft sign-in and Admin Console): 60 of 60 checks
  passed: Sales, Admin, Read Only, refused user, price columns per worker role (USRM, CNRM, UKRM), the
  Product Database export, Admin-only actions refused for Sales, sign out.
- Admin picture upload / view / resize / delete and proposal attachments against a local Azure Blob
  emulator; a database `push` with the earlier package's setting, to show the drops in C2.
- **Tests:** server 41 pass, 1 fails (B2); before: 37 pass, 3 fail. Web app 255 pass, 8 fail (B1, unchanged).

## 6. Files in this package

New: `Dockerfile`, `.dockerignore`, `deploy/docker-runtime-deps.mjs`, `deploy/azure-new-database.sql`,
`artifacts/api-server/src/lib/settings-check.ts`, `artifacts/api-server/tests/settings-check.test.ts`,
`AZURE_DEPLOYMENT.md`, `APPLY-AZURE-DEPLOYMENT.md`.
Changed: `lib/db/drizzle.config.ts`, `artifacts/api-server/src/index.ts`,
`artifacts/api-server/src/lib/sharepoint-images.ts`, `artifacts/api-server/tests/extensometer-placements.test.ts`.
Removed: `AZURE-BUILD-FIX.md` (replaced by this file).
