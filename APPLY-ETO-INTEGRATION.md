# Apply: New ETO Request inside the Quote Configurator

Built on commit 185282e. Includes everything from ETO-Request-Link.zip, so it works whether or not that was applied.
No database changes, no new packages.

After unzipping, delete these old files if they exist: `ETO-REQUEST-LINK.md`, `APPLY-ETO-REQUEST-LINK.md`.

Files:
- API: `artifacts/api-server/src/lib/eto-app.ts` (new), `src/routes/eto-requests.ts` (new), `src/routes/index.ts`,
  `src/lib/opportunity-columns.ts`, `src/routes/opportunities.ts` (opportunity `customerGroup`)
- Web: `src/components/eto-request-dialog.tsx`, `src/components/proposal-eto-requests.tsx` (new),
  `src/lib/eto-request.ts`, `src/components/quote-source-step.tsx`, `src/lib/quote-steps.ts`, `src/pages/quote.tsx`,
  `src/pages/proposal-detail.tsx`, `src/lib/opportunities-api.ts`
- Tests: `tests/eto-request.test.ts`, `tests/quote-eto.test.ts`
- Docs: `ETO-INTEGRATION.md`, `replit.md`

Secrets: `ETO_APP_API_KEY` (same value as `QUOTE_CONFIGURATOR_API_KEY` in the ETO app); optional `ETO_APP_URL`.
