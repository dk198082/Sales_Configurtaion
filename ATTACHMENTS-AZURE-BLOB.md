# Proposal attachments in Azure Blob Storage

Every file attached to a proposal is saved in Azure Blob Storage when these secrets are set:

| Secret | Value |
|---|---|
| `AZURE_STORAGE_ACCOUNT_NAME` | storage account name |
| `AZURE_STORAGE_CONTAINER_NAME` | container, e.g. `proposal-attachments` |
| `AZURE_STORAGE_BLOB_ENDPOINT` | optional; default `https://<account>.blob.core.windows.net` |
| `AZURE_STORAGE_TENANT_ID`, `AZURE_STORAGE_CLIENT_ID`, `AZURE_STORAGE_CLIENT_SECRET` | the app registration |

The app registration needs the role **Storage Blob Data Contributor** on the container (or the storage account).
The container is created on first use if the app may create it; otherwise create it once in the Azure portal.
No CORS settings are needed. If any secret is missing, attachments keep using Replit storage as before.

## How it works

1. Upload: the browser sends the file to this app's server (`PUT /api/proposals/<id>/attachments/upload/<uuid>?name=`),
   which streams it to the blob `proposals/<proposal id>/<uuid>/<file name>`. Max 25 MB; a blob is never overwritten.
2. Save: the server checks the blob exists with the same size, then records it (`storage_path` = `azure-blob:proposals/...`).
3. Download and delete go through the server too (deleting a proposal deletes its files).
   Keys and tokens never reach the browser.

Older attachments keep their Replit storage path and still download from there.

## Copy older attachments to Blob (once, optional)

In the Shell, from `artifacts/api-server`:

```
../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts            # shows what it would copy
../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts --apply    # copies and updates the records
```

It checks each copy's size, then points the record at Blob. The old files stay in Replit storage. Safe to run again.

## Note

A file whose upload finished but whose "save" step never ran (for example, the browser was closed in between) stays
in the container without a record. An Azure lifecycle rule can delete such files if wanted.
