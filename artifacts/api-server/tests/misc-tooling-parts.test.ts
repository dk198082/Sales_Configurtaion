import assert from "node:assert/strict";
import { test } from "node:test";
import { MISC_TOOLING_PARTS, missingMiscToolingPlacements } from "../src/lib/misc-tooling-parts";

test("Misc contains exactly the 28 supplied item numbers, preserving slash variants", () => {
  assert.equal(MISC_TOOLING_PARTS.length, 28);
  assert.equal(new Set(MISC_TOOLING_PARTS).size, 28);
  assert.deepEqual(MISC_TOOLING_PARTS.slice(0, 6), ["13001001", "13001002", "13001003", "13001004", "13001005", "13001006"]);
  assert.deepEqual(MISC_TOOLING_PARTS.slice(6, 10), ["99-1002964", "99-1007865/01", "99-1007865/02", "99-1007865/04"]);
  assert.deepEqual(MISC_TOOLING_PARTS.slice(10, 20), ["99-999-0620", "99-999-0622", "99-999-0623", "99-999-0624",
    "99-999-0625", "99-999-0626", "99-999-0627", "99-999-0628", "99-999-0629", "99-999-1033"]);
  assert.deepEqual(MISC_TOOLING_PARTS.slice(20), ["99-999-1040/13", "99-999-1040/15", "99-999-1040/19",
    "99-999-1040/2", "99-999-1040/4", "99-999-1040/5", "99-999-1040/7", "99-999-1040/9"]);
  assert.equal(MISC_TOOLING_PARTS.includes("99-999-1092"), false);
});
test("Misc locations are Tooling Only, deduplicated, catalog-backed and do not replace other existing placements", () => {
  const rows = missingMiscToolingPlacements(MISC_TOOLING_PARTS, []);
  assert.equal(rows.length, 28);
  assert.ok(rows.every((row) => row.quotePath === "tooling-only" && row.step === "tooling-misc" && row.systemType === null && row.modelType === null));
  assert.deepEqual(missingMiscToolingPlacements(MISC_TOOLING_PARTS, rows), []);
  assert.deepEqual(missingMiscToolingPlacements(["unrelated"], []), []);
  assert.equal(missingMiscToolingPlacements([MISC_TOOLING_PARTS[0]], [{ itemNumber: MISC_TOOLING_PARTS[0], quotePath: "tooling-only", step: "tooling" }]).length, 1);
});
