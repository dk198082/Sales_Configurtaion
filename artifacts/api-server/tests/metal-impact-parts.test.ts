import assert from "node:assert/strict";
import { test } from "node:test";
import { METAL_IMPACT_ACCESSORIES, METAL_IMPACT_BASE_PARTS, missingMetalImpactPlacements } from "../src/lib/metal-impact-parts";

test("the supplied list separates 32 accessories from the exact Yes/No prompt items", () => {
  assert.equal(METAL_IMPACT_ACCESSORIES.length, 32);
  assert.equal(new Set(METAL_IMPACT_ACCESSORIES).size, 32);
  assert.deepEqual(METAL_IMPACT_BASE_PARTS, ["12007084-1", "12001035"]);
  for (const id of METAL_IMPACT_BASE_PARTS) assert.ok(!METAL_IMPACT_ACCESSORIES.includes(id));
  assert.ok(METAL_IMPACT_ACCESSORIES.includes("12001313"));
  assert.ok(METAL_IMPACT_ACCESSORIES.includes("90005722"));
});
test("locations record both prompt branches and all accessories without duplicating or replacing existing records", () => {
  const ids = [...METAL_IMPACT_ACCESSORIES, ...METAL_IMPACT_BASE_PARTS];
  const rows = missingMetalImpactPlacements(ids, []);
  assert.equal(rows.filter((r) => r.step === "metals-impact-base").length, 2);
  assert.equal(rows.filter((r) => r.step === "tooling-metals-impact").length, 32);
  assert.ok(rows.every((r) => r.quotePath === "new-system"));
  assert.deepEqual(missingMetalImpactPlacements(ids, rows), []);
  assert.deepEqual(missingMetalImpactPlacements(["not-in-list", "12004051"], []), []);
  assert.equal(missingMetalImpactPlacements(["12001035"], [{ itemNumber: "12001035", quotePath: "new-system", step: "tooling" }]).length, 1);
});
