import assert from "node:assert/strict";
import { test } from "node:test";
import { missingComputerPlacements } from "../src/lib/computer-placements.ts";

test("computer items receive a location in all three quoting paths", () => {
  const items = Array.from({ length: 17 }, (_, n) => `computer-${n}`);
  const rows = missingComputerPlacements(items, []);
  assert.equal(rows.length, 51);
  for (const item of items) {
    assert.deepEqual(rows.filter((row) => row.itemNumber === item).map((row) => row.quotePath),
      ["new-system", "tooling-only", "software-only"]);
  }
  assert.ok(rows.every((row) => row.step === "computer-system" && row.systemType === null && row.modelType === null));
});

test("backfill preserves existing records and does not create duplicate locations", () => {
  const existing = [{ itemNumber: "21001043", quotePath: "new-system", step: "computer-system" }] as const;
  const rows = missingComputerPlacements(["21001043", "21001043"], [...existing]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.quotePath), ["tooling-only", "software-only"]);
  assert.deepEqual(missingComputerPlacements(["21001043"], [...existing, ...rows]), []);
  assert.deepEqual(missingComputerPlacements([], [...existing]), []);
});
