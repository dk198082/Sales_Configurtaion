import assert from "node:assert/strict";
import { test } from "node:test";
import { ImageCache, parseImageSize, versionTag } from "../src/lib/image-cache.ts";

const img = (n: number) => ({ bytes: Buffer.alloc(n), contentType: "image/jpeg" });

test("cache stays under its byte limit and drops the least recently used picture first", () => {
  const cache = new ImageCache(100);
  cache.set("a", img(40));
  cache.set("b", img(40));
  cache.get("a"); // a is now the most recent
  cache.set("c", img(40));
  assert.equal(cache.has("b"), false);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("c"), true);
  assert.ok(cache.bytes <= 100);
  cache.set("huge", img(500)); // larger than the whole cache: not stored
  assert.equal(cache.has("huge"), false);
});

test("many requests for the same picture at once cause one download", async () => {
  const cache = new ImageCache(1000);
  let downloads = 0;
  const loader = async () => { downloads++; await new Promise((r) => setTimeout(r, 20)); return img(10); };
  const results = await Promise.all(Array.from({ length: 8 }, () => cache.load("x", loader)));
  assert.equal(downloads, 1);
  assert.ok(results.every((r) => r?.bytes.length === 10));
  await cache.load("x", loader);
  assert.equal(downloads, 1, "a cached picture is not downloaded again");
});

test("a failed download is not cached, so the next request tries again", async () => {
  const cache = new ImageCache(1000);
  let calls = 0;
  assert.equal(await cache.load("y", async () => { calls++; return null; }), null);
  assert.equal((await cache.load("y", async () => { calls++; return img(5); }))?.bytes.length, 5);
  assert.equal(calls, 2);
});

test("size and version helpers", () => {
  assert.equal(parseImageSize("thumb"), "thumb");
  assert.equal(parseImageSize("view"), "view");
  assert.equal(parseImageSize("../../etc"), "full");
  assert.equal(parseImageSize(undefined), "full");
  assert.equal(versionTag("c1", "e1"), versionTag("c1", "e1"));
  assert.notEqual(versionTag("c1", "e1"), versionTag("c2", "e1"));
});
