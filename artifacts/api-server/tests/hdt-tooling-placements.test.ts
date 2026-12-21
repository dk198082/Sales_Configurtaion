import assert from "node:assert/strict";
import { test } from "node:test";
import { HDT_TOOLING_PARTS, missingHdtToolingPlacements } from "../src/lib/hdt-tooling-placements";

test("HDT locations assign the exact nine Page entries without changing existing records", () => {
  const parts = Object.values(HDT_TOOLING_PARTS).flat();
  assert.equal(HDT_TOOLING_PARTS.weight.length, 4);
  assert.equal(HDT_TOOLING_PARTS.accessory.length, 5);
  const rows = missingHdtToolingPlacements(parts, []);
  assert.equal(rows.length, 9);
  assert.ok(rows.every((row) => row.quotePath === "new-system"));
  for (const [page, ids] of Object.entries(HDT_TOOLING_PARTS)) {
    assert.deepEqual(rows.filter((row) => row.step === `tooling-hdt-${page}`).map((row) => row.itemNumber), ids);
  }
  assert.deepEqual(missingHdtToolingPlacements(parts, rows), []);
  assert.deepEqual(missingHdtToolingPlacements(["CERT-HDTM", "02005151"], []), []);
  assert.equal(missingHdtToolingPlacements(["02005013"], [{ itemNumber: "02005013", quotePath: "new-system", step: "tooling" }]).length, 1);
});
