# Product pictures and server stability

## What was wrong

1. **The API server stopped completely when Azure closed a database connection.** The app's database pool
   (`lib/db/src/index.ts`) had no `error` listener. Azure PostgreSQL closes idle connections from time to
   time (maintenance, failover, network blips). Node treats an unhandled pool `error` as fatal, so the API
   process exited. Every screen then failed at once: "Could not load software packages / templates /
   parts / proposals", "Dropdown options unavailable", "Failed to fetch". Reproduced locally: closing the
   server's idle connection stopped the server; with the fix it logs one line and carries on.
2. **The picture warm-up made it worse.** It fetched every thumbnail at every server start, 4 at a time.
   When SharePoint slowed down (429 "too many requests"), each picture fell back to downloading the full
   original (several MB). Screens could also ask for many pictures at once with no limit. In a test with
   80 pictures, server memory went from 320 MB to 627 MB, and 85 SharePoint downloads ran at the same time.
3. **One failed start-up step stopped the server.** The 15 start-up seeds ran before the server listened.
   If one failed (for example, the database was busy for a moment), the process exited.
4. **The screens gave up after one retry**, so a restart of a few seconds showed as an error.

## What changed

| Area | Now |
|---|---|
| DB pools | `error` listener + TCP keep-alive. A closed connection is replaced. `AZURE_PG_POOL_MAX` (default 10). |
| Start-up | Server listens first. Seeds run after, each on its own, retried up to 5 times. They never stop the server. |
| Process | Unhandled errors are logged, not fatal. |
| Screens | Lists are retried 3 times (1 s, 2 s, 4 s) before an error shows, and reload when the connection comes back. 4xx answers show at once. |
| Connection notice | When the server can't be reached, one notice at the bottom says "Connection lost. Reconnecting…". It goes away by itself and the screens reload when the server is back. If Replit's sign-in for the private app has expired, it says "Your sign-in has expired" instead. Both have a **Reload page** button. |
| Pictures | Stored fixed-size copies (below). SharePoint is not used when a page shows a picture. |

## Pictures: stored fixed-size copies

- Every SharePoint picture is copied **once per version** into two sizes:
  - **thumb, 480 × 360**: lists, Review Proposal, proposal document and PDF. Shown at 128 × 96, so it stays sharp on high-resolution screens.
  - **view, 1600 × 1200**: enlarge dialogs, the add-item carousel, and any "full" picture request.
  Each picture is fitted uncropped on a white 4:3 canvas. Every picture has the same shape and size on every page. Uploaded pictures get the same sizes.
- Copies are kept in **Azure Blob Storage** (the same container as attachments and uploaded pictures),
  under `picture-copies/`. All server instances share them, and they survive restarts and deployments. Recently shown pictures are also kept in memory (64 MB).
- A **background job** makes the missing copies, 2 at a time. It respects SharePoint's "wait" answers.
  A picture a user opens before its copy exists is made at once, ahead of the job. That takes about 1–2 s, once.
- The **SharePoint picture list** refreshes every 10 minutes in the background. It is saved too, so pictures
  still show if SharePoint is down.
- When a picture changes in SharePoint, its version changes. A new copy is made and browsers fetch the new one.

### Check it

Open `/api/part-images/status` in the browser on the running app. The fields to check:

- `storage: "azure-blob"` and `storageReachable: true`. If storage shows `"none"`, the `AZURE_STORAGE_*` secrets are not set.
- `pictureList.source: "sharepoint"`, with `pictures` = the number of files found in the folder. If `lastError` is set, SharePoint could not be read; the saved list is used.
- `copies.ready` grows until `copies.missing` is 0. The first run takes about 1 s per picture. After that, only new or changed pictures are copied.
- `imageLibrary: "sharp"`. If it shows "SharePoint resized copies", the image library did not load. Pictures still work, but without the white 4:3 canvas.

### Settings (all optional)

| Secret / env | Default | Meaning |
|---|---|---|
| `PICTURE_CACHE_DIR` | — | A local folder for the copies instead of Azure Blob (development only). |
| `PICTURE_MEMORY_CACHE_MB` | 64 | Memory for recently shown pictures. |
| `SHAREPOINT_MAX_PARALLEL` | 2 | SharePoint calls at the same time (whole server). |
| `PICTURE_SYNC` | on | `false` = no background job; copies are made only when a picture is opened. |
| `PICTURE_STORAGE` | — | `none` = keep copies in memory only (not recommended). |

The old settings `SHAREPOINT_IMAGE_CACHE_MB` and `SHAREPOINT_PREFETCH_THUMBS` are no longer used and can be deleted.

### Why not Azure Blob Storage

Serving the stored copies from the app's own bucket is about as fast as Blob Storage, and it needs no new
account or secrets. Copies live behind `lib/picture-store.ts`. To move them to Azure Blob later, add a
Blob store class there. Nothing else changes.
