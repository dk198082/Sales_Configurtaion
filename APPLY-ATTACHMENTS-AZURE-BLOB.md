# Apply: proposal attachments in Azure Blob Storage

Built on commit e923155 (your latest upload). No database changes. New packages: @azure/storage-blob, @azure/identity.
Independent of Quote-Configurator-Home-ETO-Cards.zip (either order).

Files:
- new: `artifacts/api-server/src/lib/attachment-storage.ts`, `src/scripts/copy-attachments-to-blob.ts`, `tests/attachment-storage.test.ts`
- changed: `artifacts/api-server/src/routes/proposals.ts` (upload/download/delete), `src/app.ts` (parsers skip uploads),
  `artifacts/api-server/package.json`, `pnpm-lock.yaml`, `artifacts/quote-configurator/src/lib/proposals-api.ts` (upload target)
- docs: `ATTACHMENTS-AZURE-BLOB.md`, `replit.md`
