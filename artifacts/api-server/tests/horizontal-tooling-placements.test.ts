import assert from "node:assert/strict";
import { test } from "node:test";
import { HORIZONTAL_TOOLING_PARTS, missingHorizontalToolingPlacements } from "../src/lib/horizontal-tooling-placements";

test("Horizontal tooling locations cover exactly the four requested parts without replacing manual records", () => {
  assert.deepEqual(HORIZONTAL_TOOLING_PARTS, ["08001038", "08007010", "08007016", "90004339"]);
  const rows = missingHorizontalToolingPlacements([...HORIZONTAL_TOOLING_PARTS, "08004450"], []);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => row.quotePath === "new-system" && row.step === "tooling-horizontal" && row.systemType === null && row.modelType === null));
  assert.deepEqual(missingHorizontalToolingPlacements(HORIZONTAL_TOOLING_PARTS, rows), []);
  assert.deepEqual(missingHorizontalToolingPlacements([], []), []);
  assert.equal(missingHorizontalToolingPlacements(["08001038"], [{ itemNumber: "08001038", quotePath: "new-system", step: "tooling" }]).length, 1);
});
