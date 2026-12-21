import assert from "node:assert/strict";
import { test } from "node:test";
import { orderPartConfigurations } from "../src/lib/part-configuration-order.ts";

test("600SL CLO standard-height configurations precede longer columns without changing voltage or extension order", () => {
  for (const item of ["09002600", "09002610"]) {
    const configurations = [
      { code: `${item}-CL1-HV`, name: "1 FT Longer Adj Columns, Standard Screws, High Voltage", price: 123 },
      { code: `${item}-CL1-LV`, name: "1 FT Longer Adj Columns, Standard Screws, Low Voltage", price: 124 },
      { code: `${item}-CL2-HV`, name: "2 FT Longer Adj Columns, Standard Screws, High Voltage", price: 125 },
      { code: `${item}-CLO-HV`, name: "Standard Height Fixed Columns, Standard Screws, High Voltage", price: 126 },
      { code: `${item}-CLO-LV`, name: "Standard Height Fixed Columns, Standard Screws, Low Voltage", price: 127 },
    ];
    const original = structuredClone(configurations);
    assert.deepEqual(orderPartConfigurations("SL-Series", configurations),
      [configurations[3], configurations[4], configurations[0], configurations[1], configurations[2]]);
    assert.deepEqual(configurations, original, "Do not mutate catalog records or prices");
  }
});

test("SL guard Standard Frame Height and Machine Std Height options precede extended heights", () => {
  const configurations = [
    { code: "09010641-1FT", name: "Frag Guard, 1 FT Extended Frame Height" },
    { code: "09010641-2FT", name: "Frag Guard, 2 FT Extended Frame Height" },
    { code: "09010641-575894", name: 'Frag Guard, Machine Std Height in 24" Pit' },
    { code: "09010641-STD", name: "Frag Guard, Machine Standard Height" },
  ];
  assert.deepEqual(orderPartConfigurations("SL-Series", configurations),
    [configurations[2], configurations[3], configurations[0], configurations[1]]);
});

test("SL CL0, CLO and STD codes identify standard height even without descriptions", () => {
  const configurations = [
    { code: "SL-CL2-HV", name: null }, { code: "SL-CL0-HV", name: null },
    { code: "SL-CLO-LV", name: null }, { code: "SL-STD", name: null },
  ];
  assert.deepEqual(orderPartConfigurations("SL-Series", configurations),
    [configurations[1], configurations[2], configurations[3], configurations[0]]);
});

test("non-height options, already correct SL options and other System Types retain their catalog ordering", () => {
  const configurations = [
    { code: "SL-CL0-HV", name: "Standard Height Columns" },
    { code: "SL-CL1-HV", name: "1 FT Longer Columns, Standard Screws" },
    { code: "SL-CL2-HV", name: "2 FT Longer Columns, Standard Screws" },
  ];
  assert.deepEqual(orderPartConfigurations("SL-Series", configurations), configurations);
  assert.deepEqual(orderPartConfigurations("HDT", [...configurations].reverse()), [...configurations].reverse());
  const nonHeight = [{ code: "Z", name: "Standard Screws" }, { code: "A", name: "Different grip" }];
  assert.deepEqual(orderPartConfigurations("SL-Series", nonHeight), nonHeight);
  assert.deepEqual(orderPartConfigurations(null, configurations), configurations);
});
