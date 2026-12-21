import assert from "node:assert/strict";
import { test } from "node:test";
import { missingChamberPlacements } from "../src/lib/chamber-placements.ts";

test("chamber locations include both classifications and Category choices, only in Tooling Only", () => {
  const parts = ["Chamb_Fur", "EnvironC&F"].flatMap((salesClassification1) =>
    ["Machines", "Tooling / Accessory"].map((itemCategory) => ({ itemNumber: `${salesClassification1}-${itemCategory}`, salesClassification1, itemCategory })));
  const rows = missingChamberPlacements(parts, []);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => row.quotePath === "tooling-only" && row.systemType === null && row.modelType === null));
  assert.equal(rows.filter((row) => row.step === "tooling-chambers-machines").length, 2);
  assert.equal(rows.filter((row) => row.step === "tooling-chambers-accessories").length, 2);
  assert.deepEqual(missingChamberPlacements(parts, rows), []);
});

test("backfill leaves existing locations intact and excludes unrelated classifications or categories", () => {
  const machine = { itemNumber: "20001013", salesClassification1: "Chamb_Fur", itemCategory: "Machines" };
  const existing = [{ itemNumber: "20001013", quotePath: "tooling-only", step: "tooling-chambers-machines" }];
  assert.deepEqual(missingChamberPlacements([machine, machine], existing), []);
  assert.equal(missingChamberPlacements([machine, machine], []).length, 1);
  assert.deepEqual(missingChamberPlacements([
    { ...machine, salesClassification1: "MFI" }, { ...machine, itemCategory: "Other" },
    { ...machine, salesClassification1: null },
  ], []), []);
});
