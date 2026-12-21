# Apply: stability fix + stored product pictures

Built on your latest upload (commit dfed379). No database changes. No new secrets.

1. Unzip over the project root, replacing files. Changed files:
   - `lib/db/src/index.ts`, `lib/db/src/azure-crm.ts`: pool error listener and keep-alive (the main fix)
   - `artifacts/api-server/src/index.ts`: listen first, seeds retried, errors logged
   - `artifacts/api-server/src/lib/sharepoint-images.ts`, `picture-store.ts` (new), `picture-renditions.ts` (new)
   - `artifacts/api-server/src/routes/part-images.ts`: sizes for uploaded pictures, `/api/part-images/status`
   - `artifacts/api-server/package.json`, `pnpm-lock.yaml`: adds `sharp` (image resizing)
   - `artifacts/quote-configurator/src/App.tsx`: retries before "Could not load …"
   - `artifacts/quote-configurator/src/lib/part-images.ts`: sizes for uploaded pictures
   - `artifacts/quote-configurator/src/lib/connection-monitor.ts` and `src/components/connection-banner.tsx` (new): the "Connection lost" / "Sign-in expired" notice with a Reload page button; `tests/connection-monitor.test.ts` (new)
   - `artifacts/api-server/tests/picture-renditions.test.ts` (new), `PICTURES-LOADING.md`, `replit.md`
2. In the Shell:
   ```
   pnpm install
   pnpm run typecheck
   ```
3. Restart the "API Server" and web workflows.
4. Open `/api/part-images/status`. Check that `storage` is `object-storage`, `storageReachable` is `true`,
   and `copies.ready` is going up. See PICTURES-LOADING.md for what each field means.
5. Publish (Deploy) so the live app gets the fix.

Optional: delete the secrets `SHAREPOINT_IMAGE_CACHE_MB` and `SHAREPOINT_PREFETCH_THUMBS` if you added them. They are no longer used.

Prompt for the Replit Agent, if it applies the zip:
"Unzip Stability-and-Stored-Pictures.zip over the project root, run pnpm install and pnpm run typecheck,
restart the API Server and web workflows, then open /api/part-images/status and report storage,
storageReachable, pictureList and copies. Do not change other files."
