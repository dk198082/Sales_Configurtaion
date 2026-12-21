import { randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BlobServiceClient, RestError, type ContainerClient } from "@azure/storage-blob";
import { ClientSecretCredential } from "@azure/identity";

/**
 * Proposal attachments and admin-uploaded Product Database pictures in Azure Blob Storage.
 *
 * Secrets: AZURE_STORAGE_ACCOUNT_NAME, AZURE_STORAGE_CONTAINER_NAME, AZURE_STORAGE_BLOB_ENDPOINT (optional,
 * default https://<account>.blob.core.windows.net), AZURE_STORAGE_TENANT_ID, AZURE_STORAGE_CLIENT_ID,
 * AZURE_STORAGE_CLIENT_SECRET. The app registration needs the "Storage Blob Data Contributor" role on the
 * container (or the storage account). For local testing only, AZURE_STORAGE_CONNECTION_STRING can be used instead.
 *
 * The browser sends the file to this server (PUT .../attachments/upload/<id>), which writes it to Blob, so
 * the storage account needs no CORS rules and no keys leave the server. Stored paths look like
 * "azure-blob:proposals/<proposalId>/<uuid>/<file name>" and "azure-blob:part-images/<uuid>/<file name>".
 * Older attachments and pictures keep their Replit storage path and are still read from there.
 */

export const BLOB_PREFIX = "azure-blob:";
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const env = (name: string) => process.env[name]?.trim() || "";

export function blobStorageConfigured(vars: NodeJS.ProcessEnv = process.env): boolean {
  const get = (name: string) => vars[name]?.trim() || "";
  if (get("AZURE_STORAGE_CONNECTION_STRING")) return Boolean(get("AZURE_STORAGE_CONTAINER_NAME"));
  return ["AZURE_STORAGE_ACCOUNT_NAME", "AZURE_STORAGE_CONTAINER_NAME", "AZURE_STORAGE_TENANT_ID", "AZURE_STORAGE_CLIENT_ID", "AZURE_STORAGE_CLIENT_SECRET"]
    .every((name) => get(name));
}

let container: ContainerClient | null = null;
let containerChecked: Promise<void> | null = null;

function containerClient(): ContainerClient {
  if (!blobStorageConfigured()) throw new Error("Azure Blob Storage is not configured.");
  if (!container) {
    const connection = env("AZURE_STORAGE_CONNECTION_STRING");
    const service = connection
      ? BlobServiceClient.fromConnectionString(connection)
      : new BlobServiceClient(
          (env("AZURE_STORAGE_BLOB_ENDPOINT") || `https://${env("AZURE_STORAGE_ACCOUNT_NAME")}.blob.core.windows.net`).replace(/\/+$/, ""),
          new ClientSecretCredential(env("AZURE_STORAGE_TENANT_ID"), env("AZURE_STORAGE_CLIENT_ID"), env("AZURE_STORAGE_CLIENT_SECRET")),
        );
    container = service.getContainerClient(env("AZURE_STORAGE_CONTAINER_NAME"));
  }
  return container;
}

/** Creates the container on first use if it is missing (ignored when the app may not create containers). */
async function ready(): Promise<ContainerClient> {
  const client = containerClient();
  if (!containerChecked) {
    containerChecked = client.createIfNotExists().then(
      () => undefined,
      (err: unknown) => {
        if (err instanceof RestError && (err.statusCode === 403 || err.statusCode === 409)) return; // exists, or no right to create
        containerChecked = null;
        throw err;
      },
    );
  }
  await containerChecked;
  return client;
}

/** Keeps letters, digits and . _ - ( ) space; everything else becomes "_". Never empty, max 150 chars. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[^\p{L}\p{N}._\-() ]+/gu, "_").replace(/^[.\s]+/, "").trim().slice(-150);
  return cleaned || "file";
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

/** A new place for one upload: the blob name and the path the browser PUTs the file to. */
export function newAttachmentUpload(proposalId: number, fileName: string) {
  const uploadId = randomUUID();
  const name = safeFileName(fileName);
  return {
    uploadId,
    blobName: `proposals/${proposalId}/${uploadId}/${name}`,
    objectPath: `${BLOB_PREFIX}proposals/${proposalId}/${uploadId}/${name}`,
    uploadPath: `/api/proposals/${proposalId}/attachments/upload/${uploadId}?name=${encodeURIComponent(name)}`,
  };
}

/** The blob name inside a stored path, only if it belongs to this proposal and has the expected shape. */
export function blobNameFor(storagePath: string, proposalId: number): string | null {
  if (!storagePath.startsWith(BLOB_PREFIX)) return null;
  const name = storagePath.slice(BLOB_PREFIX.length);
  return new RegExp(`^proposals/${proposalId}/${UUID}/[^/]+$`).test(name) ? name : null;
}

/** A new place for one Product Database picture upload. */
export function newPartImageUpload(fileName: string) {
  const uploadId = randomUUID();
  const name = safeFileName(fileName);
  return {
    uploadId,
    blobName: `part-images/${uploadId}/${name}`,
    objectPath: `${BLOB_PREFIX}part-images/${uploadId}/${name}`,
    uploadPath: `/api/part-images/upload/${uploadId}?name=${encodeURIComponent(name)}`,
  };
}

/** The blob name inside a stored picture path, only if it has the expected shape. */
export function partImageBlobName(storagePath: string): string | null {
  if (!storagePath.startsWith(BLOB_PREFIX)) return null;
  const name = storagePath.slice(BLOB_PREFIX.length);
  return new RegExp(`^part-images/${UUID}/[^/]+$`).test(name) ? name : null;
}

export const isBlobPath = (storagePath: string) => storagePath.startsWith(BLOB_PREFIX);

export class UploadTooLargeError extends Error {}

/** Streams the request body into the blob; refuses more than maxBytes (default 25 MB) and never overwrites. */
export async function uploadAttachmentStream(
  blobName: string,
  body: Readable,
  contentType: string,
  maxBytes: number = MAX_ATTACHMENT_BYTES,
): Promise<number> {
  const client = (await ready()).getBlockBlobClient(blobName);
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      if (bytes > maxBytes) done(new UploadTooLargeError(`Maximum file size is ${Math.round(maxBytes / 1024 / 1024)} MB.`));
      else done(null, chunk);
    },
  });
  const upload = client.uploadStream(counter, 4 * 1024 * 1024, 2, {
    blobHTTPHeaders: { blobContentType: contentType || "application/octet-stream" },
    conditions: { ifNoneMatch: "*" },
  });
  await Promise.all([pipeline(body, counter), upload]);
  return bytes;
}

export async function attachmentSize(blobName: string): Promise<number | null> {
  try {
    const props = await (await ready()).getBlobClient(blobName).getProperties();
    return props.contentLength ?? null;
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) return null;
    throw err;
  }
}

export async function downloadAttachmentStream(blobName: string): Promise<NodeJS.ReadableStream | null> {
  try {
    const result = await (await ready()).getBlobClient(blobName).download();
    return result.readableStreamBody ?? null;
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) return null;
    throw err;
  }
}

/** The whole file, or null if it is not there. */
export async function downloadAttachmentBuffer(blobName: string): Promise<Buffer | null> {
  try {
    return await (await ready()).getBlobClient(blobName).downloadToBuffer();
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) return null;
    throw err;
  }
}

export async function deleteAttachmentBlob(blobName: string): Promise<void> {
  await (await ready()).getBlobClient(blobName).deleteIfExists();
}

/** For the copy script: write a whole file. */
export async function uploadAttachmentBuffer(blobName: string, bytes: Buffer, contentType: string): Promise<void> {
  await (await ready()).getBlockBlobClient(blobName).uploadData(bytes, {
    blobHTTPHeaders: { blobContentType: contentType || "application/octet-stream" },
  });
}

/** Names of all blobs under a prefix (the prefix is removed from each name). */
export async function listBlobNames(prefix: string): Promise<string[]> {
  const client = await ready();
  const out: string[] = [];
  for await (const blob of client.listBlobsFlat({ prefix })) out.push(blob.name.slice(prefix.length));
  return out;
}
