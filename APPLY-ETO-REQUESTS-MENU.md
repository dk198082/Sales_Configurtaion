# Apply: ETO Requests menu (Quote Configurator)

Built on commit 549569b (your latest upload). No database changes, no new packages, no new secrets.
Needs the ETO app package ETO-Tracker-ETO-Requests-Read.zip applied and published first.

Files:
- new: `src/pages/eto-requests.tsx`, `src/pages/eto-request-detail.tsx`, `src/lib/eto-api.ts`, `src/lib/eto-grid-columns.ts`,
  `src/hooks/use-eto-grid-preferences.ts`, `src/components/eto/` (5 files), `tests/eto-requests-pages.test.ts`
- changed: `src/App.tsx` (routes), `src/components/shell.tsx` (menu item), `src/components/proposal-eto-requests.tsx`
  (Open goes to the new page), API `src/routes/eto-requests.ts` (read proxy), `src/lib/eto-app.ts`
- docs: `ETO-INTEGRATION.md`, `replit.md`
