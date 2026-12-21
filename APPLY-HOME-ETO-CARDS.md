# Apply: ETO cards on the home page (Quote Configurator)

Built on commit e923155 (your latest upload). No database changes, no new packages, no new secrets.
No change to the ETO Request app.

Files:
- new: `src/components/eto/home-eto-dashboard.tsx`, `src/components/eto/personal-report-panel.tsx`
- changed: `src/pages/home.tsx` (section above Recent Proposals), `src/pages/eto-requests.tsx` (opens with ?view= and ?overdue=true)
- tests: `tests/eto-requests-pages.test.ts`
- docs: `ETO-INTEGRATION.md`, `replit.md`
