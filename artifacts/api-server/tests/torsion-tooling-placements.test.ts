import assert from "node:assert/strict";
import { test } from "node:test";
import { TORSION_TOOLING_PARTS, missingTorsionToolingPlacements } from "../src/lib/torsion-tooling-placements";

test("Torsion uses the exact ten supplied parts, including the bench", () => {
  assert.deepEqual(TORSION_TOOLING_PARTS, ["10005001", "10005002", "10005003", "10005004", "10006001",
    "10006002", "10006003", "10008003", "10011006", "90004215"]);
  assert.equal(new Set(TORSION_TOOLING_PARTS).size, 10);
});
test("Torsion records all catalog-backed locations once only in New System without replacing other locations", () => {
  const rows = missingTorsionToolingPlacements(TORSION_TOOLING_PARTS, []);
  assert.equal(rows.length, 10);
  assert.ok(rows.every((row) => row.quotePath === "new-system" && row.step === "tooling-torsion" && row.systemType === null && row.modelType === null));
  assert.deepEqual(missingTorsionToolingPlacements(TORSION_TOOLING_PARTS, rows), []);
  assert.deepEqual(missingTorsionToolingPlacements(["not-in-list"], []), []);
  assert.equal(missingTorsionToolingPlacements(["90004215"], [{ itemNumber: "90004215", quotePath: "new-system", step: "tooling" }]).length, 1);
});
