import assert from "node:assert/strict";
import { test } from "node:test";
import { missingMfiToolingPlacements } from "../src/lib/mfi-tooling-placements";
const groups = [
  ["Tooling / Accessory", ["Tool", "Weight", "Accessory"]],
  ["Consumables", ["Orifice", "Tool", "PistonFoot", "Misc", "Accessory"]],
] as const;
test("MFI locations distinguish the same SC2 across Categories and record all eight valid selections once", () => {
  const parts = groups.flatMap(([itemCategory, options]) => options.map((salesClassification2) => ({
    itemNumber: `${itemCategory}-${salesClassification2}`, itemCategory, salesClassification2, salesClassification1: "MFI",
  })));
  const rows = missingMfiToolingPlacements([...parts, ...parts], []);
  assert.equal(rows.length, 8);
  for (const row of rows) {
    assert.equal(row.quotePath, "new-system");
    assert.equal(row.systemType, null);
    assert.equal(row.modelType, null);
    const part = parts.find((p) => p.itemNumber === row.itemNumber)!;
    assert.equal(row.step, `tooling-mfi-${part.itemCategory === "Consumables" ? "consumables" : "tooling-accessory"}-${part.salesClassification2.toLowerCase()}`);
  }
  assert.deepEqual(missingMfiToolingPlacements(parts, rows), []);
  assert.equal(missingMfiToolingPlacements(parts, [{ ...rows[0], step: "tooling" }]).length, 8);
});
test("MFI placements ignore machines, certificates, other families and invalid Category/SC2 combinations", () => {
  const part = { itemNumber: "0001", itemCategory: "Consumables", salesClassification2: "Tool", salesClassification1: "MFI" };
  assert.equal(missingMfiToolingPlacements([part], []).length, 1);
  for (const patch of [
    { salesClassification1: "HDT" }, { itemCategory: "Machines", salesClassification2: "Machine" },
    { itemCategory: "Certificate", salesClassification2: "Certs" }, { salesClassification2: "Weight" },
    { itemCategory: null }, { salesClassification2: null },
  ]) assert.deepEqual(missingMfiToolingPlacements([{ ...part, ...patch }], []), []);
});
