# Files in Azure Blob Storage only (Sales Configurator)

Every file the app keeps is now in the Azure Blob container named by `AZURE_STORAGE_CONTAINER_NAME`:

| What | Where in the container |
|---|---|
| Proposal attachments | `proposals/<proposal id>/<random id>/<file name>` |
| Product Database pictures uploaded by Admins | `part-images/<random id>/<file name>` |
| Fixed-size copies of SharePoint and uploaded pictures (thumb, view) | `picture-copies/...` |

Replit storage and the `@google-cloud/storage` package are no longer used by the app.
Files go through this server (the browser sends them to `/api/...`, the server writes to Blob), so the
storage account needs no CORS rules and no key reaches the browser.

## Secrets

`AZURE_STORAGE_ACCOUNT_NAME`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`,
`AZURE_STORAGE_CLIENT_ID`, `AZURE_STORAGE_CLIENT_SECRET`, and optionally `AZURE_STORAGE_BLOB_ENDPOINT`
(it must be the `.blob.core.windows.net` address). The App Registration needs **Storage Blob Data
Contributor** on the container or the storage account. Without these secrets, uploads answer
"File storage is not set up" and picture copies are not kept.

## Files from before (one-time copy)

Attachments and Admin pictures uploaded before this change are still in Replit storage. Copy them once,
in the Replit Shell, from `artifacts/api-server`:

```
../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts           # shows what it would copy
../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts --apply   # copies
```

It copies each file, checks its size in Blob, then points the row at the Blob copy. Safe to run again.
The old files are left in Replit storage. Until a file is copied, opening it says it is still in the old
storage. SharePoint picture copies need no copy: they are made again from SharePoint in the background.

## Tested (local Azure Blob emulator)

- Admin picture: upload 201; a second send of the same upload 409; a non-picture type 400; save 201;
  full size identical to the original; thumb 480 × 360; a made-up or other-folder path refused (400);
  delete removes the record and the file in Blob.
- Picture copies are written under `picture-copies/`; `/api/part-images/status` shows `storage: "azure-blob"`.
- Proposal attachment: upload, save, download identical, old-style path refused, delete.
- The server bundle no longer contains `@google-cloud/storage`; server tests unchanged (37 pass, the same
  3 environment-related failures as before).
