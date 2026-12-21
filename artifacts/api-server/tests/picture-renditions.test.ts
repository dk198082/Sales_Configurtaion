import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { RENDITIONS, renderRenditions } from "../src/lib/picture-renditions";
import { createPictureStore } from "../src/lib/picture-store";

async function picture(width: number, height: number, format: "jpeg" | "png") {
  const img = sharp({ create: { width, height, channels: 4, background: { r: 200, g: 30, b: 30, alpha: format === "png" ? 0 : 1 } } });
  return format === "png" ? img.png().toBuffer() : img.jpeg().toBuffer();
}

test("every picture comes out at exactly the same sizes, whatever its shape", async () => {
  for (const [w, h, fmt] of [[3000, 1000, "jpeg"], [600, 2400, "png"], [200, 150, "jpeg"]] as const) {
    const out = await renderRenditions(await picture(w, h, fmt));
    assert.ok(out);
    for (const size of ["thumb", "view"] as const) {
      const meta = await sharp(out[size]).metadata();
      assert.equal(meta.format, "jpeg");
      assert.equal(meta.width, RENDITIONS[size].width, `${w}x${h} ${size} width`);
      assert.equal(meta.height, RENDITIONS[size].height, `${w}x${h} ${size} height`);
    }
  }
});

test("transparent pictures get a white background, not black", async () => {
  const out = await renderRenditions(await picture(400, 400, "png"));
  assert.ok(out);
  const { data } = await sharp(out.thumb).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0]! > 240 && data[1]! > 240 && data[2]! > 240, `corner pixel ${[...data]}`);
});

test("picture storage choice and the local folder store", async () => {
  assert.equal(createPictureStore({}).kind, "none");
  const blob = { AZURE_STORAGE_CONNECTION_STRING: "UseDevelopmentStorage=true", AZURE_STORAGE_CONTAINER_NAME: "c" };
  assert.equal(createPictureStore({ PRIVATE_OBJECT_DIR: "/bucket/.private" }).kind, "none");
  assert.equal(createPictureStore(blob).kind, "azure-blob");
  assert.equal(createPictureStore({ ...blob, PICTURE_STORAGE: "none" }).kind, "none");
  const dir = mkdtempSync(path.join(tmpdir(), "pics-"));
  try {
    const store = createPictureStore({ PICTURE_CACHE_DIR: dir });
    assert.equal(store.kind, "disk");
    assert.equal(await store.get("thumb/a.jpg"), null);
    await store.put("thumb/a.jpg", Buffer.from("x"), "image/jpeg");
    assert.deepEqual(await store.get("thumb/a.jpg"), Buffer.from("x"));
    assert.deepEqual(await store.list(), ["thumb/a.jpg"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
