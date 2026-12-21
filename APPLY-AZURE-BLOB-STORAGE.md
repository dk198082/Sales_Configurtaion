# Apply: all files in Azure Blob Storage (no Replit storage, no @google-cloud/storage)

Apply after Sales-Configurator-Azure-Build-Fix.zip.

1. Unzip over the project root (files replace those with the same path).
2. **Delete** these two files (no longer used):
   - `artifacts/api-server/src/lib/objectStorage.ts`
   - `artifacts/api-server/src/lib/objectAcl.ts`
3. `pnpm install` (removes `@google-cloud/storage` and `google-auth-library`), then `pnpm run typecheck`.
4. Restart the API Server and web workflows.
5. In the Shell, from `artifacts/api-server`, run the copy without `--apply` and report what it lists
   (see AZURE-BLOB-STORAGE.md). Run with `--apply` only when asked.

Also changed: the Sales Configurator now turns the ETO app's attachment link into a full address
(`routes/eto-requests.ts`); apply the ETO Tracker package too.
