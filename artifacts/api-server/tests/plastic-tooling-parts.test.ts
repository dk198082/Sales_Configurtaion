import assert from "node:assert/strict";
import { test } from "node:test";
import { PLASTIC_TOOLING_PARTS, plasticToolingItems, missingPlasticToolingPlacements } from "../src/lib/plastic-tooling-parts";

test("the supplied Plastic Impact table has six exclusive options containing exactly 30 parts", () => {
  assert.deepEqual(Object.keys(PLASTIC_TOOLING_PARTS), ["tup", "weight", "anvils", "tool", "accessory", "cutter"]);
  assert.deepEqual(Object.values(PLASTIC_TOOLING_PARTS).map((parts) => parts.length), [3, 10, 3, 7, 4, 3]);
  assert.equal(plasticToolingItems().length, 30);
  assert.equal(new Set(plasticToolingItems()).size, 30);
  assert.deepEqual(plasticToolingItems("accessory"), ["12002038", "12002106", "12002126", "12002252"]);
  assert.deepEqual(plasticToolingItems("cutter"), ["12002049", "12002124", "12002201"]);
  for (const excluded of ["12002044", "12002045", "12002311", "12003031", "99-T-12002001/1"]) assert.ok(!plasticToolingItems().includes(excluded));
});
test("Plastic Impact location records use the supplied option assignment, skip missing parts and preserve existing locations", () => {
  const rows = missingPlasticToolingPlacements(plasticToolingItems(), []);
  assert.equal(rows.length, 30);
  assert.ok(rows.every((row) => row.quotePath === "new-system" && row.systemType === null && row.modelType === null));
  for (const [option, ids] of Object.entries(PLASTIC_TOOLING_PARTS))
    assert.deepEqual(rows.filter((row) => row.step === `tooling-plastic-${option}`).map((row) => row.itemNumber), ids);
  assert.deepEqual(missingPlasticToolingPlacements(plasticToolingItems(), rows), []);
  assert.deepEqual(missingPlasticToolingPlacements(["unrelated"], []), []);
  assert.equal(missingPlasticToolingPlacements(["12002038"], [{ itemNumber: "12002038", quotePath: "new-system", step: "tooling" }]).length, 1);
});
