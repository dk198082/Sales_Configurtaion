import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { machineSelectionTitle, sortMachineClassification3Options, sortSystemTypeOptions, systemTypeLabel } from "../src/lib/machine-classifications";
import { PLAS_IMPAC } from "../src/lib/plas-impac";
import { useMachineClassification3 } from "../src/hooks/use-machine-classification3";

const expected = ["300SL", "600SL", "1000SL", "2000SL", "3000SL"];
const alphabetical = ["1000SL", "2000SL", "3000SL", "300SL", "600SL"];

test("System Type uses the requested order and Plas-Impact display spelling without changing catalog identifiers", () => {
  const labels = ["SL-Series", "ST-Series", "MFI", "L-Series", "Met-Impact", PLAS_IMPAC,
    "HDT", "Horizontal", "Torsion", "Hardness", "Retrofit"];
  const input = labels.map((label, count) => ({ label, count })).reverse();
  const original = [...input];
  const sorted = sortSystemTypeOptions(input);
  assert.deepEqual(sorted.map((option) => option.label), labels);
  assert.deepEqual(sorted.map((option) => systemTypeLabel(option.label)),
    ["SL-Series", "ST-Series", "MFI", "L-Series", "Met-Impact", "Plas-Impact",
      "HDT", "Horizontal", "Torsion", "Hardness", "Retrofit"]);
  assert.deepEqual(input, original);
  assert.equal(sorted[5], input.find((option) => option.label === PLAS_IMPAC));
  assert.equal(sorted[5].label, "Plas-Impac");
  assert.deepEqual(sortSystemTypeOptions([input[0], { label: "Future Family", count: 1 }]).map((option) => option.label),
    ["Retrofit", "Future Family"]);
});

test("machine-selection titles name the chosen System Type and retain the impact-tester title", () => {
  assert.equal(machineSelectionTitle("MFI"), "Select Melt Flow Indexer");
  for (const name of ["SL-Series", "L-Series", "ST-Series", "HDT", "Hardness", "Horizontal", "New Machine Family"]) {
    assert.equal(machineSelectionTitle(name), `Select ${name}`);
  }
  assert.equal(machineSelectionTitle(PLAS_IMPAC), "Select Impact Tester");
  assert.equal(machineSelectionTitle(null), "Select System");
});

test("SL-Series Step 05 choices follow the specified machine capacity order without changing cached input", () => {
  const input = [...alphabetical];
  assert.deepEqual(sortMachineClassification3Options(input, "SL-Series"), expected);
  assert.deepEqual(input, alphabetical);
  assert.deepEqual(sortMachineClassification3Options([...input, "Other"], "SL-Series"), [...expected, "Other"]);
});

test("other machine families retain their existing alphabetical classification order", () => {
  assert.deepEqual(sortMachineClassification3Options(["Z", "A", "M"], "HDT"), ["A", "M", "Z"]);
  assert.deepEqual(sortMachineClassification3Options(alphabetical, "Other"), alphabetical);
});

test("MFI choices use the requested model order, including already-cached options", () => {
  const expected = ["MP1200MAN", "MP1200MWLD", "MP1200ETO", "MP1500"];
  const input = ["MP1200ETO", "MP1200MAN", "MP1200MWLD", "MP1500"];
  assert.deepEqual(sortMachineClassification3Options(input, "MFI"), expected);
  assert.deepEqual(sortMachineClassification3Options(["MP1500", "MP1200ETO"], "MFI"), ["MP1200ETO", "MP1500"]);
  const client = new QueryClient();
  const key = ["quote-machine-classification3", "MFI"];
  client.setQueryData(key, input);
  function Choices() {
    const result = useMachineClassification3("MFI", true);
    return createElement("p", null, result.data?.join("|"));
  }
  assert.equal(renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Choices))), `<p>${expected.join("|")}</p>`);
  assert.deepEqual(client.getQueryData(key), input);
  client.clear();
});

test("L-Series Step 05 choices follow 5KL, 10KL, 25KL, 50KL without changing the input", () => {
  const input = ["10KL", "25KL", "50KL", "5KL"];
  assert.deepEqual(sortMachineClassification3Options(input, "L-Series"), ["5KL", "10KL", "25KL", "50KL"]);
  assert.deepEqual(input, ["10KL", "25KL", "50KL", "5KL"]);
});

test("already-cached L-Series choices use the requested order immediately", () => {
  const client = new QueryClient();
  const key = ["quote-machine-classification3", "L-Series"];
  client.setQueryData(key, ["10KL", "25KL", "50KL", "5KL"]);
  function Choices() {
    const result = useMachineClassification3("L-Series", true);
    return createElement("p", null, result.data?.join("|"));
  }
  assert.equal(renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Choices))), "<p>5KL|10KL|25KL|50KL</p>");
  client.clear();
});

test("ST-Series choices display the requested order, including already-cached options", () => {
  const expected = ["1ST", "5ST", "10ST", "25ST", "50ST", "100ST", "150ST", "300ST"];
  const input = [...expected].sort((a, b) => a.localeCompare(b));
  const before = [...input];
  assert.deepEqual(sortMachineClassification3Options(input, "ST-Series"), expected);
  assert.deepEqual(input, before);
  assert.deepEqual(sortMachineClassification3Options(["300ST", "5ST"], "ST-Series"), ["5ST", "300ST"]);
  assert.deepEqual(sortMachineClassification3Options([...input, "Other"], "ST-Series"), [...expected, "Other"]);
  const client = new QueryClient();
  const key = ["quote-machine-classification3", "ST-Series"];
  client.setQueryData(key, input);
  function Choices() {
    const result = useMachineClassification3("ST-Series", true);
    return createElement("p", null, result.data?.join("|"));
  }
  assert.equal(renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Choices))), `<p>${expected.join("|")}</p>`);
  assert.deepEqual(client.getQueryData(key), before);
  client.clear();
});

test("already-cached SL-Series choices display in the new order without waiting for another catalog fetch", () => {
  const client = new QueryClient();
  const key = ["quote-machine-classification3", "SL-Series"];
  client.setQueryData(key, alphabetical);
  function Choices() {
    const result = useMachineClassification3("SL-Series", true);
    return createElement("p", null, result.data?.join("|"));
  }
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Choices)));
  assert.equal(html, `<p>${expected.join("|")}</p>`);
  assert.deepEqual(client.getQueryData(key), alphabetical);
  client.clear();
});
