/**
 * One-time copy of proposal attachments and admin-uploaded Product Database pictures made before Azure Blob
 * Storage (Replit storage) into the Blob container, then points each row at its Blob copy.
 * The old files are left in place.
 *
 * Run in the Replit Shell from artifacts/api-server:
 *   ../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts            (shows what it would do)
 *   ../../scripts/node_modules/.bin/tsx src/scripts/copy-attachments-to-blob.ts --apply    (copies)
 * Safe to run again: files already in Blob are skipped.
 */
import { eq } from "drizzle-orm";
import { db, partImagesTable, pool, proposalAttachmentsTable } from "@workspace/db";
import { readReplitFile } from "./replit-storage-reader";
import { BLOB_PREFIX, attachmentSize, blobStorageConfigured, isBlobPath, newAttachmentUpload, newPartImageUpload, uploadAttachmentBuffer } from "../lib/attachment-storage";

async function main() {
  const apply = process.argv.includes("--apply");
  if (!blobStorageConfigured()) throw new Error("Azure Blob Storage secrets are missing (AZURE_STORAGE_*).");
  const rows = await db.select().from(proposalAttachmentsTable);
  const legacy = rows.filter((r) => !isBlobPath(r.storagePath));
  console.log(`${rows.length} attachment(s); ${legacy.length} still in Replit storage.${apply ? "" : " (dry run: add --apply to copy)"}`);
  let copied = 0;
  let failed = 0;
  for (const row of legacy) {
    const label = `#${row.id} proposal ${row.proposalId} "${row.fileName}" (${row.sizeBytes} bytes)`;
    if (!apply) { console.log(`would copy ${label}`); continue; }
    try {
      const bytes = await readReplitFile(row.storagePath);
      const target = newAttachmentUpload(row.proposalId, row.fileName);
      await uploadAttachmentBuffer(target.blobName, bytes, row.contentType);
      if ((await attachmentSize(target.blobName)) !== bytes.length) throw new Error("size check failed after upload");
      await db.update(proposalAttachmentsTable).set({ storagePath: target.objectPath, sizeBytes: bytes.length })
        .where(eq(proposalAttachmentsTable.id, row.id));
      copied++;
      console.log(`copied ${label} -> ${target.objectPath.slice(BLOB_PREFIX.length)}`);
    } catch (err) {
      failed++;
      console.error(`FAILED ${label}: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (apply) console.log(`Attachments done: ${copied} copied, ${failed} failed.`);

  // Product Database pictures uploaded by Admins.
  const pictures = await db.select().from(partImagesTable);
  const oldPictures = pictures.filter((r) => !isBlobPath(r.objectPath));
  console.log(`${pictures.length} uploaded picture(s); ${oldPictures.length} still in Replit storage.`);
  let picturesCopied = 0;
  let picturesFailed = 0;
  for (const row of oldPictures) {
    const label = `picture #${row.id} item ${row.itemNumber} "${row.fileName}"`;
    if (!apply) { console.log(`would copy ${label}`); continue; }
    try {
      const bytes = await readReplitFile(row.objectPath);
      const target = newPartImageUpload(row.fileName);
      await uploadAttachmentBuffer(target.blobName, bytes, row.contentType);
      if ((await attachmentSize(target.blobName)) !== bytes.length) throw new Error("size check failed after upload");
      await db.update(partImagesTable).set({ objectPath: target.objectPath }).where(eq(partImagesTable.id, row.id));
      picturesCopied++;
      console.log(`copied ${label} -> ${target.objectPath.slice(BLOB_PREFIX.length)}`);
    } catch (err) {
      picturesFailed++;
      console.error(`FAILED ${label}: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (apply) console.log(`Pictures done: ${picturesCopied} copied, ${picturesFailed} failed. Old files were left in Replit storage.`);
}

main().then(
  async () => { await pool.end().catch(() => {}); },
  async (err) => { console.error(err instanceof Error ? err.message : err); await pool.end().catch(() => {}); process.exitCode = 1; },
);
