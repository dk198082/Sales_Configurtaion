import assert from "node:assert/strict";
import { test } from "node:test";
import { alphabetizeTextOptions } from "../src/lib/alphabetical-options";
import { PLASTIC_TOOLING_OPTIONS } from "../src/lib/quote-plastic-tooling";
import { MFI_CATEGORIES } from "../src/lib/quote-mfi-tooling";
import { EXTENSOMETER_PAGES, HDT_TOOLING_PAGES } from "../src/lib/quote-tooling";
import { SERVICE_OPTIONS } from "../src/lib/quote-services";
import { sortMachineClassification3Options } from "../src/lib/machine-classifications";

test("text choices sort by visible label without mutating definitions or option identities", () => {
  const original = PLASTIC_TOOLING_OPTIONS.map((entry) => ({ ...entry }));
  const sorted = alphabetizeTextOptions(PLASTIC_TOOLING_OPTIONS, (entry) => entry.label);
  assert.deepEqual(sorted.map((entry) => entry.label), ["Accessory", "Anvils", "Cutter", "Tool", "Tup", "Weight"]);
  assert.deepEqual(PLASTIC_TOOLING_OPTIONS, original);
  assert.equal(sorted[0], PLASTIC_TOOLING_OPTIONS.find((entry) => entry.id === "accessory"));
  const frozen = Object.freeze([{ label: "weight" }, { label: "Accessory" }, { label: "anvils" }].map(Object.freeze));
  assert.deepEqual(alphabetizeTextOptions(frozen, (entry) => entry.label).map((entry) => entry.label), ["Accessory", "anvils", "weight"]);
});
test("nested text-only tooling options and services use alphabetical display order", () => {
  assert.deepEqual(alphabetizeTextOptions(HDT_TOOLING_PAGES, (entry) => entry.label).map((entry) => entry.label), ["Accessory", "Weight"]);
  assert.deepEqual(alphabetizeTextOptions(EXTENSOMETER_PAGES, (entry) => entry.label).map((entry) => entry.label),
    ["Clip-On", "Laser", "LongTravel", "Misc Accs", "Other Extensometers", "Vector"]);
  assert.deepEqual(alphabetizeTextOptions(MFI_CATEGORIES, (entry) => entry.label).map((entry) => entry.label), ["Consumables", "Tooling/Accessory"]);
  for (const category of MFI_CATEGORIES) assert.deepEqual(alphabetizeTextOptions(category.options, (entry) => entry),
    category.id === "consumables" ? ["Accessory", "Misc", "Orifice", "PistonFoot", "Tool"] : ["Accessory", "Tool", "Weight"]);
  assert.deepEqual(alphabetizeTextOptions(SERVICE_OPTIONS, (entry) => entry.title).map((entry) => entry.itemNumber),
    ["Fee-Calib", "SRVTO-Comm_Calib", "SRVTO-Install", "Fee-Rigging", "SRVTO-Automation", "Fee-Train"]);
});
test("numeric/model sequences, mixed numeric lists and Yes/No prompts retain their original order", () => {
  for (const choices of [
    ["1", "2", "3", "4", "5", "…"], ["MP1200MAN", "MP1200MWLD", "MP1200ETO", "MP1500"],
    ["Standard", "Extended 300"], ["Yes", "No"], ["No", "Yes"],
  ]) assert.deepEqual(alphabetizeTextOptions(choices, (entry) => entry), choices);
  assert.deepEqual(sortMachineClassification3Options(["MP1500", "MP1200ETO", "MP1200MWLD", "MP1200MAN"], "MFI"),
    ["MP1200MAN", "MP1200MWLD", "MP1200ETO", "MP1500"]);
});
