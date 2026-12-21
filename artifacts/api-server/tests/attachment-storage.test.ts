import { test } from "node:test";
import assert from "node:assert/strict";
import { blobNameFor, blobStorageConfigured, isBlobPath, newAttachmentUpload, safeFileName } from "../src/lib/attachment-storage";

test("file names are made safe for blob names", () => {
  assert.equal(safeFileName("Test drawing (rev 2).pdf"), "Test drawing (rev 2).pdf");
  assert.equal(safeFileName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(safeFileName("a/b\\c?.pdf"), "a_b_c_.pdf");
  assert.equal(safeFileName("Zeichnung Prüfstand 试验.pdf"), "Zeichnung Prüfstand 试验.pdf");
  assert.equal(safeFileName("..."), "file");
});

test("an upload belongs to one proposal and cannot point anywhere else", () => {
  const up = newAttachmentUpload(38, "Drawing #1.pdf");
  assert.match(up.objectPath, /^azure-blob:proposals\/38\/[0-9a-f-]{36}\/Drawing _1\.pdf$/);
  assert.equal(up.uploadPath.startsWith(`/api/proposals/38/attachments/upload/${up.uploadId}?name=`), true);
  assert.equal(blobNameFor(up.objectPath, 38), up.blobName);
  assert.equal(blobNameFor(up.objectPath, 5), null, "another proposal");
  assert.equal(blobNameFor("azure-blob:proposals/38/not-a-uuid/x.pdf", 38), null);
  assert.equal(blobNameFor(`azure-blob:proposals/38/${up.uploadId}/a/b.pdf`, 38), null, "no extra folders");
  assert.equal(blobNameFor("/objects/uploads/abc", 38), null);
  assert.equal(isBlobPath("/objects/uploads/abc"), false);
});

test("Blob storage is used only when all its secrets are set", () => {
  const keys = ["AZURE_STORAGE_ACCOUNT_NAME", "AZURE_STORAGE_CONTAINER_NAME", "AZURE_STORAGE_TENANT_ID", "AZURE_STORAGE_CLIENT_ID", "AZURE_STORAGE_CLIENT_SECRET", "AZURE_STORAGE_CONNECTION_STRING"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    assert.equal(blobStorageConfigured(), false);
    for (const k of keys.slice(0, 5)) process.env[k] = "x";
    assert.equal(blobStorageConfigured(), true);
    delete process.env.AZURE_STORAGE_CLIENT_SECRET;
    assert.equal(blobStorageConfigured(), false);
  } finally {
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});
