import assert from "node:assert/strict";
import { test } from "node:test";
import { EXTENSOMETER_PARTS, extensometerItemNumbers } from "../src/lib/extensometer-pages";
import { missingExtensometerPlacements } from "../src/lib/extensometer-placements";

// The Vector page is no longer a fixed list: it is filled from the live catalog by Sales Classification 1
// (syncVectorExtensometerPlacements). The five other Pages keep their fixed part numbers.
test("the five fixed Page definitions contain 183 unique exact part numbers", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(EXTENSOMETER_PARTS).map(([page, items]) => [page, items.length])), {
    "misc-accs": 92, "clip-on": 68, laser: 1, "long-travel": 15, "other-extensometers": 7,
  });
  assert.equal(extensometerItemNumbers().length, 183);
  assert.equal(new Set(extensometerItemNumbers()).size, 183);
  assert.ok(EXTENSOMETER_PARTS["misc-accs"].includes("03010047"));
  assert.deepEqual(EXTENSOMETER_PARTS.laser, ["99-994-0600/00"]);
});

test("locations cover each exact Page in Tooling Only and retain existing records", () => {
  const all = missingExtensometerPlacements(extensometerItemNumbers(), []);
  assert.equal(all.length, 183);
  assert.ok(all.every((row) => row.quotePath === "tooling-only" && row.systemType === null && row.modelType === null));
  for (const [page, ids] of Object.entries(EXTENSOMETER_PARTS)) {
    assert.deepEqual(all.filter((row) => row.step === `tooling-extensometers-${page}`).map((row) => row.itemNumber), ids);
  }
  assert.deepEqual(missingExtensometerPlacements(extensometerItemNumbers(), all), []);
  assert.equal(missingExtensometerPlacements(["03010047", "03010047", "not-in-workbook"], []).length, 1);
  assert.deepEqual(missingExtensometerPlacements([], []), []);
  const manual = [{ itemNumber: "03010047", quotePath: "tooling-only", step: "tooling" }];
  assert.equal(missingExtensometerPlacements(["03010047"], manual).length, 1);
  assert.deepEqual(manual, [{ itemNumber: "03010047", quotePath: "tooling-only", step: "tooling" }]);
});
