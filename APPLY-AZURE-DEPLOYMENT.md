# Apply: Sales Configurator Azure deployment files (first Azure publish)

1. Unzip over the project root (files replace those with the same path).
2. Delete `AZURE-BUILD-FIX.md` (replaced by AZURE_DEPLOYMENT.md).
3. `pnpm install --frozen-lockfile`, then `pnpm run typecheck`.
4. From `artifacts/api-server`, run `../../scripts/node_modules/.bin/tsx --test tests/settings-check.test.ts tests/extensometer-placements.test.ts` (no database needed) and report the result.
5. Restart the workflows. Nothing changes in Replit: the Dockerfile is used only by Azure, the missing-settings
   log runs only in production, and SharePoint pictures accept the same settings as before plus the sign-in names.
6. Do not run `pnpm --filter db run push` (see AZURE_DEPLOYMENT.md, C2).
