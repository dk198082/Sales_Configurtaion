import assert from "node:assert/strict";
import { test } from "node:test";
import { INITIAL_SOFTWARE_PACKAGES, softwarePackageContentsKey } from "../src/lib/software-package-defaults.ts";

test("the initial set matches all 15 requested rows, excluding the AFM11 Retrofit package", () => {
  const expected = [
    ["HDT", "PP4", "L2", []], ["Hardness", "PP7", "L5", []],
    ["L-Series", "PP2", "L2", []], ["MFI", "PP3", "L2", []],
    ["Met-Impact", "PP5", "L1", []], ["Plas-Impac", "PP5", "L2", []],
    ["Retrofit", "PP1", "L1", ["AFM5"]], ["Retrofit", "PP1", "L1", []],
    ["SL-Series", "PP1", "L1", ["AFM5"]], ["SL-Series", "PP1", "L1", []],
    ["SL-Series", "PP1", "L1", ["AFM3", "AFM5"]],
    ["ST-Series", "PP2", "L2", []], ["ST-Series", "PP2", "L1", []],
    ["Torsion", "PP1", "L1", ["AFM5"]], ["Torsion", "PP2", "L1", ["AFM5"]],
  ];
  assert.deepEqual(INITIAL_SOFTWARE_PACKAGES.map((pkg) => [
    pkg.sc1, pkg.lines[0].configurationCode?.replace("21001197-", ""),
    pkg.lines[1].itemNumber.replace("21001197H-", ""),
    pkg.lines.slice(2).map((line) => line.itemNumber.replace("21001197H-", "")),
  ]), expected);
  assert.equal(INITIAL_SOFTWARE_PACKAGES.flatMap((pkg) => pkg.lines).length, 36);
});

test("all platforms and AFMs are full price, all libraries are 100% discounted, and quantities are one", () => {
  for (const pkg of INITIAL_SOFTWARE_PACKAGES) {
    for (const line of pkg.lines) {
      assert.equal(line.quantity, 1);
      assert.equal(line.discountPercent, /^21001197H-L\d+$/.test(line.itemNumber) ? 100 : 0);
      assert.notEqual(line.itemNumber, "21001197H-AFM11");
    }
  }
  assert.equal(new Set(INITIAL_SOFTWARE_PACKAGES.map((pkg) => pkg.name)).size, 15);
  assert.equal(new Set(INITIAL_SOFTWARE_PACKAGES.map(softwarePackageContentsKey)).size, 15);
});

test("existing matching packages are recognized regardless of name or display order", () => {
  const mfi = INITIAL_SOFTWARE_PACKAGES.find((pkg) => pkg.sc1 === "MFI")!;
  const renamed = {
    ...mfi, name: "Existing custom name", lines: [...mfi.lines].reverse(),
  };
  assert.equal(softwarePackageContentsKey(mfi), softwarePackageContentsKey(renamed));
  const changed = { ...mfi, lines: mfi.lines.map((line) => ({ ...line, discountPercent: 50 })) };
  assert.notEqual(softwarePackageContentsKey(mfi), softwarePackageContentsKey(changed));
});
