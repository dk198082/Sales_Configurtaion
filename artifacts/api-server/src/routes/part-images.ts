import { Router, type IRouter } from "express";
import { requireAdmin } from "../middlewares/auth";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db, partImagesTable } from "@workspace/db";
import {
  getPictureStatus,
  getSharePointPrimaryImages,
  getUploadedPictureCopy,
  listSharePointImagesForItem,
  streamSharePointImage,
} from "../lib/sharepoint-images";
import { parseImageSize } from "../lib/image-cache";
import {
  UploadTooLargeError,
  attachmentSize,
  blobStorageConfigured,
  deleteAttachmentBlob,
  downloadAttachmentBuffer,
  downloadAttachmentStream,
  isBlobPath,
  newPartImageUpload,
  partImageBlobName,
  safeFileName,
  uploadAttachmentStream,
} from "../lib/attachment-storage";

const router: IRouter = Router();

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function nonEmptyString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function serializeImage(row: typeof partImagesTable.$inferSelect) {
  return {
    id: row.id as number | string,
    itemNumber: row.itemNumber,
    fileName: row.fileName,
    contentType: row.contentType,
    sortOrder: row.sortOrder,
    url: `api/part-images/${row.id}/file`,
    source: "local" as const,
  };
}

async function listImagesForItem(itemNumber: string) {
  const [rows, spImages] = await Promise.all([
    db
      .select()
      .from(partImagesTable)
      .where(eq(partImagesTable.itemNumber, itemNumber))
      .orderBy(asc(partImagesTable.sortOrder), asc(partImagesTable.id)),
    listSharePointImagesForItem(itemNumber),
  ]);
  return [...rows.map(serializeImage), ...spImages];
}

/** What the picture service is doing: SharePoint list, stored copies, errors. For checking only. */
router.get("/part-images/status", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json(await getPictureStatus());
  } catch (err) {
    next(err);
  }
});

/** List all images for one Product Database item in display order. */
router.get("/part-images", async (req, res, next) => {
  try {
    const itemNumber = nonEmptyString(req.query.itemNumber, 120);
    if (!itemNumber) {
      res.status(400).json({ error: "itemNumber query parameter is required." });
      return;
    }
    const images = await listImagesForItem(itemNumber);
    res.json({ images });
  } catch (err) {
    next(err);
  }
});

/** Batch lookup of the primary (first) image for a list of item numbers (used on Review Quote). */
router.post("/part-images/primary", async (req, res, next) => {
  try {
    const raw = (req.body as { itemNumbers?: unknown } | null)?.itemNumbers;
    if (!Array.isArray(raw) || raw.length > 500) {
      res.status(400).json({ error: "Provide an array of up to 500 itemNumbers." });
      return;
    }
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      const value = nonEmptyString(entry, 120);
      if (value && !seen.has(value)) {
        seen.add(value);
        unique.push(value);
      }
    }
    if (unique.length === 0) {
      res.json({ primaryByItem: {} });
      return;
    }
    const [rows, spPrimary] = await Promise.all([
      db
        .select()
        .from(partImagesTable)
        .where(inArray(partImagesTable.itemNumber, unique))
        .orderBy(asc(partImagesTable.sortOrder), asc(partImagesTable.id)),
      getSharePointPrimaryImages(unique),
    ]);

    const primaryByItem: Record<string, ReturnType<typeof serializeImage> | (typeof spPrimary)[string]> = {
      ...spPrimary,
    };
    for (const row of rows) {
      // Local uploaded primary image takes precedence if present; otherwise SharePoint image is used
      if (!primaryByItem[row.itemNumber] || primaryByItem[row.itemNumber]?.source === "sharepoint") {
        primaryByItem[row.itemNumber] = serializeImage(row);
      }
    }
    res.json({ primaryByItem });
  } catch (err) {
    next(err);
  }
});

/** Stream a SharePoint product image by Graph driveItem ID. */
router.get("/part-images/sp/:driveItemId/file", async (req, res, next) => {
  try {
    const driveItemId = nonEmptyString(req.params.driveItemId, 200);
    if (!driveItemId) {
      res.status(400).json({ error: "Invalid SharePoint image id." });
      return;
    }
    const ok = await streamSharePointImage(driveItemId, res, {
      size: parseImageSize(req.query.size),
      version: typeof req.query.v === "string" ? req.query.v : null,
      ifNoneMatch: req.headers["if-none-match"] ?? null,
    });
    if (!ok) {
      res.status(404).json({ error: "SharePoint image not found." });
    }
  } catch (err) {
    next(err);
  }
});

/** Where to send an image file: this server, which writes it to Azure Blob Storage. */
router.post("/part-images/upload-url", requireAdmin, async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const itemNumber = nonEmptyString(body.itemNumber, 120);
    const fileName = nonEmptyString(body.fileName, 255);
    const contentType = nonEmptyString(body.contentType, 100)?.toLowerCase() ?? null;
    const size = typeof body.size === "number" ? body.size : NaN;
    if (!itemNumber || !fileName || !contentType || !Number.isSafeInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) {
      res.status(400).json({ error: "Invalid image upload request. Maximum size is 15 MB." });
      return;
    }
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
      res.status(400).json({ error: "Only PNG, JPEG, WebP, and GIF images are supported." });
      return;
    }
    if (!blobStorageConfigured()) {
      res.status(503).json({ error: "File storage is not set up: the Azure Blob Storage secrets (AZURE_STORAGE_*) are missing." });
      return;
    }
    // Azure Blob: the browser sends the file to this server, which writes it to the container.
    const upload = newPartImageUpload(fileName);
    res.json({ uploadURL: upload.uploadPath, uploadPath: upload.uploadPath, objectPath: upload.objectPath, storage: "azure-blob" });
  } catch (err) {
    next(err);
  }
});

/** Receives one picture (raw body) and writes it to Azure Blob Storage. Never overwrites an existing blob. */
router.put("/part-images/upload/:uploadId", requireAdmin, async (req, res, next) => {
  try {
    const name = typeof req.query.name === "string" ? req.query.name : "";
    const blobName = name && safeFileName(name) === name ? partImageBlobName(`azure-blob:part-images/${String(req.params.uploadId)}/${name}`) : null;
    if (!blobName || !blobStorageConfigured()) {
      res.status(400).json({ error: "Invalid upload." });
      return;
    }
    const contentType = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
      res.status(400).json({ error: "Only PNG, JPEG, WebP, and GIF images are supported." });
      return;
    }
    const declared = Number(req.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: "Maximum image size is 15 MB." });
      return;
    }
    const size = await uploadAttachmentStream(blobName, req, contentType, MAX_IMAGE_BYTES);
    res.status(201).json({ ok: true, size });
  } catch (err) {
    if (err instanceof UploadTooLargeError) {
      res.status(413).json({ error: "Maximum image size is 15 MB." });
      return;
    }
    if ((err as { statusCode?: number }).statusCode === 409) {
      res.status(409).json({ error: "This upload was already sent." });
      return;
    }
    next(err);
  }
});

/** Record an uploaded image on a Product Database item, appended at the end of its list. */
router.post("/part-images", requireAdmin, async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const itemNumber = nonEmptyString(body.itemNumber, 120);
    const rawObjectPath = nonEmptyString(body.objectPath, 500);
    const fileName = nonEmptyString(body.fileName, 255);
    const contentType = nonEmptyString(body.contentType, 100)?.toLowerCase() ?? null;
    if (!itemNumber || !rawObjectPath || !fileName || !contentType) {
      res.status(400).json({ error: "Invalid image metadata." });
      return;
    }
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
      res.status(400).json({ error: "Only PNG, JPEG, WebP, and GIF images are supported." });
      return;
    }
    const blobName = partImageBlobName(rawObjectPath);
    const stored = blobName && blobStorageConfigured() ? await attachmentSize(blobName) : null;
    if (!stored) {
      res.status(400).json({ error: "The picture was not received. Please upload it again." });
      return;
    }
    const objectPath = rawObjectPath;

    const [{ maxOrder }] = await db
      .select({ maxOrder: sql<number>`coalesce(max(${partImagesTable.sortOrder}), -1)` })
      .from(partImagesTable)
      .where(eq(partImagesTable.itemNumber, itemNumber));

    const [inserted] = await db
      .insert(partImagesTable)
      .values({
        itemNumber,
        objectPath,
        fileName,
        contentType,
        sortOrder: Number(maxOrder) + 1,
      })
      .returning();

    res.status(201).json({ image: serializeImage(inserted!) });
  } catch (err) {
    next(err);
  }
});

/** Persist a new display order for a part's images (index 0 is shown on Review Quote). */
router.put("/part-images/reorder", requireAdmin, async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const itemNumber = nonEmptyString(body.itemNumber, 120);
    const rawIds = body.imageIds;
    if (!itemNumber || !Array.isArray(rawIds) || !rawIds.every((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0)) {
      res.status(400).json({ error: "Provide itemNumber and imageIds." });
      return;
    }
    const imageIds: number[] = rawIds;
    const existing = await db
      .select({ id: partImagesTable.id })
      .from(partImagesTable)
      .where(eq(partImagesTable.itemNumber, itemNumber));

    const existingIds = new Set(existing.map((r) => r.id));
    if (imageIds.length !== existingIds.size || new Set(imageIds).size !== existingIds.size || !imageIds.every((id) => existingIds.has(id))) {
      res.status(400).json({ error: "Image order must include every image on this item exactly once." });
      return;
    }

    await db.transaction(async (tx) => {
      for (let i = 0; i < imageIds.length; i++) {
        await tx
          .update(partImagesTable)
          .set({ sortOrder: i })
          .where(eq(partImagesTable.id, imageIds[i]!));
      }
    });

    const images = await listImagesForItem(itemNumber);
    res.json({ images });
  } catch (err) {
    next(err);
  }
});

/** Stream an uploaded image file from Azure Blob Storage. */
router.get("/part-images/:id/file", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid image ID." });
      return;
    }
    const [row] = await db
      .select()
      .from(partImagesTable)
      .where(eq(partImagesTable.id, id));
    if (!row) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    const size = parseImageSize(req.query.size);
    const resized = size !== "full" && row.contentType !== "image/gif";
    if (isBlobPath(row.objectPath)) {
      // Azure Blob picture.
      const blobName = partImageBlobName(row.objectPath);
      if (resized && blobName) {
        // Same fixed sizes as the SharePoint pictures (an upload never changes, so the copy is kept).
        const copy = await getUploadedPictureCopy(id, size, async () => {
          const bytes = await downloadAttachmentBuffer(blobName);
          if (!bytes) throw new Error("missing");
          return bytes;
        }).catch(() => null);
        if (copy) {
          res.setHeader("Content-Type", copy.contentType);
          res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
          res.setHeader("Content-Length", String(copy.bytes.length));
          res.send(copy.bytes);
          return;
        }
      }
      const stream = blobName ? await downloadAttachmentStream(blobName) : null;
      if (!stream) {
        res.status(404).json({ error: "Image file not found in storage." });
        return;
      }
      res.setHeader("Content-Type", row.contentType);
      res.setHeader("Cache-Control", "public, max-age=3600");
      stream.on("error", () => {
        if (!res.headersSent) res.status(500).json({ error: "Could not read image." });
        else res.end();
      });
      stream.pipe(res);
      return;
    }
    // Uploaded before Azure Blob and not copied yet (src/scripts/copy-attachments-to-blob.ts).
    res.status(404).json({ error: "This picture is still in the old Replit storage." });
  } catch (err) {
    next(err);
  }
});

/** Delete an attached image and compact remaining sort orders. */
router.delete("/part-images/:id", requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid image ID." });
      return;
    }
    const [deleted] = await db
      .delete(partImagesTable)
      .where(eq(partImagesTable.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Image not found." });
      return;
    }

    const remaining = await db
      .select({ id: partImagesTable.id })
      .from(partImagesTable)
      .where(eq(partImagesTable.itemNumber, deleted.itemNumber))
      .orderBy(asc(partImagesTable.sortOrder), asc(partImagesTable.id));

    await db.transaction(async (tx) => {
      for (let i = 0; i < remaining.length; i++) {
        await tx
          .update(partImagesTable)
          .set({ sortOrder: i })
          .where(eq(partImagesTable.id, remaining[i]!.id));
      }
    });

    try {
      const blobName = partImageBlobName(deleted.objectPath);
      if (blobName) await deleteAttachmentBlob(blobName);
    } catch {
      // Best-effort storage cleanup; DB record is already removed.
    }

    const images = await listImagesForItem(deleted.itemNumber);
    res.json({ ok: true, images });
  } catch (err) {
    next(err);
  }
});

export default router;
