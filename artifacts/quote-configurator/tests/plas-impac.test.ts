import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetQuoteClassificationsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { machineClassification3Choices, machineClassification3Options } from "../src/lib/machine-classifications";
import { hasQuotedImpact, machineAddedHref, quotedImpactFamilies, PLAS_IMPAC, type ImpactFamily, type PlasImpacStep } from "../src/lib/plas-impac";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { createServiceQuoteItem, SERVICE_OPTIONS } from "../src/lib/quote-services";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { listNotcherParts } from "../src/lib/quote-notcher-parts";

const base = createServiceQuoteItem(SERVICE_OPTIONS[0]);
const impact = (family: ImpactFamily, systemNumber = 1): QuoteItem => ({
  ...base, itemNumber: family === "IT503" ? "12003031" : "12003022", systemNumber,
  source: { kind: "machine", quoteType: "new-system", classification1: PLAS_IMPAC, classification3: family },
});
const notcher: QuoteItem = {
  ...base, lineId: "notcher-test", itemNumber: "12002044", description: "Model 899",
  systemNumber: 1, quantity: 3, optional: true,
  source: { kind: "machine", quoteType: "new-system", classification1: PLAS_IMPAC, classification3: "899", impactFamily: "IT503" },
};
const notcherPart = (family: string, itemNumber = `PART-${family}`): PartSummary => ({
  itemNumber, description: `Model ${family}`, salesClassification1: PLAS_IMPAC,
  salesClassification2: "Machine", salesClassification3: family, configurationCount: 0,
  gridPrices: base.prices, varyingPriceRegions: [],
} as PartSummary);

test("the combined Notcher list includes both families across pages and excludes impact testers and accessories", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const pages = [
    [notcherPart("799"), notcherPart("IT503")],
    [notcherPart("899"), { ...notcherPart("799"), salesClassification2: "Accessory" }],
    [{ ...notcherPart("899"), salesClassification1: "Other" }],
  ];
  try {
    globalThis.fetch = async (input) => {
      const url = new URL(String(input), "https://example.test");
      assert.deepEqual(JSON.parse(url.searchParams.get("columnFilters")!), {
        salesClassification1: "=Plas-Impac", salesClassification2: "=Machine",
      });
      const page = Number(url.searchParams.get("page"));
      calls++;
      return new Response(JSON.stringify({ items: pages[page - 1], total: 5, page, pageSize: 200 }),
        { headers: { "Content-Type": "application/json" } });
    };
    assert.deepEqual((await listNotcherParts()).map((part) => part.itemNumber), ["PART-799", "PART-899"]);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = original; }
});

test("Plas-Impac SC3 choices contain only IT503/IT504, including previously cached choices", () => {
  const input = ["799", "IT504", "899", "IT503"];
  assert.deepEqual(machineClassification3Choices(input, PLAS_IMPAC), ["IT503", "IT504"]);
  assert.deepEqual(input, ["799", "IT504", "899", "IT503"]);
  const part = (family: string, sc2 = "Machine", sc1 = PLAS_IMPAC) => ({
    itemNumber: family, salesClassification1: sc1, salesClassification2: sc2, salesClassification3: family,
  } as PartSummary);
  assert.deepEqual(machineClassification3Options([
    part("IT504"), part("IT503"), part("799"), part("899"), part("IT503"), part("Other"),
    part("IT503", "Accessory"), part("IT504", "Machine", "Other"),
  ], PLAS_IMPAC), ["IT503", "IT504"]);
  assert.deepEqual(machineClassification3Options([part("799"), part("IT503", "Accessory")], PLAS_IMPAC), []);
  assert.deepEqual(machineClassification3Choices(["799", "899"], "Other"), ["799", "899"]);
});

test("an impact tester is required for the selected family and active system, without counting notchers or other paths", () => {
  const items = [impact("IT503", 1), impact("IT504", 2), notcher];
  assert.equal(hasQuotedImpact(items, "IT503", 1), true);
  assert.equal(hasQuotedImpact(items, "IT504", 1), false);
  assert.equal(hasQuotedImpact(items, "IT503", 2), false);
  assert.equal(hasQuotedImpact(items, "IT504", 2), true);
  assert.equal(hasQuotedImpact([notcher], "IT503", 1), false);
  assert.equal(hasQuotedImpact([{ ...impact("IT503"), source: { ...impact("IT503").source!, quoteType: "eto" } as QuoteItem["source"] }], "IT503", 1), false);
  const legacy = { ...impact("IT503"), systemNumber: undefined };
  assert.deepEqual(quotedImpactFamilies([legacy, impact("IT503"), impact("IT504", 2)], 1), ["IT503"]);
  assert.deepEqual(quotedImpactFamilies([impact("IT503"), impact("IT504")], 1), ["IT503", "IT504"]);
});

test("notcher source round trips with its impact family and existing optional/quantity/system/prices", () => {
  assert.deepEqual(parseQuoteItems(JSON.stringify([impact("IT503"), notcher])), [impact("IT503"), notcher]);
  for (const bad of ["799", "IT505", null, ""]) {
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...notcher, source: { ...notcher.source, impactFamily: bad } }])));
  }
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...notcher, source: { ...notcher.source, classification3: "IT503" } }])));
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...notcher, source: { ...notcher.source, quoteType: "eto" } }])));
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...notcher, source: { ...notcher.source, classification1: "Other" } }])));
});

test("notcher source navigation returns either family to the combined list, preserving its original source", async () => {
  const original = globalThis.fetch;
  const before = JSON.stringify(notcher);
  try {
    for (const family of ["799", "899"] as const) {
      const item: QuoteItem = { ...notcher, source: { ...notcher.source as Extract<QuoteItem["source"], { kind: "machine" }>, classification3: family } };
      globalThis.fetch = async (input) => {
        const url = new URL(String(input), "https://example.test");
        const filters = JSON.parse(url.searchParams.get("columnFilters")!);
        assert.equal(filters.salesClassification1, "=Plas-Impac");
        assert.equal(filters.salesClassification2, "=Machine");
        assert.equal(filters.salesClassification3, undefined);
        const parts = ["799", "899"].map((model) => notcherPart(model, model === family ? item.itemNumber : `OTHER-${model}`));
        return new Response(JSON.stringify({ items: parts, total: 2, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
      };
      const target = await resolveQuoteLineSource(item);
      const url = new URL(target.href, "https://example.test");
      assert.equal(url.pathname, "/quote/notcher-type");
      assert.equal(url.searchParams.get("model"), null);
      assert.equal(url.searchParams.get("item"), item.itemNumber);
      assert.equal(url.searchParams.get("page"), "1");
      assert.deepEqual(target.source, item.source);
    }
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(JSON.stringify(notcher), before);
});

test("legacy notcher sources without an impact family remain readable and request family selection instead of guessing", async () => {
  const source = { kind: "machine", quoteType: "new-system", classification1: PLAS_IMPAC, classification3: "899" } as const;
  const legacy = { ...notcher, source };
  assert.deepEqual(parseQuoteItems(JSON.stringify([legacy])), [legacy]);
  assert.equal(new URL((await resolveQuoteLineSource(legacy)).href, "https://example.test").pathname, "/quote/classification3");
});

test("successful IT503 and IT504 New System additions open the Notcher question, not tooling", () => {
  for (const model of ["IT503", "IT504"]) {
    assert.equal(machineAddedHref("new-system", PLAS_IMPAC, model), "/quote/notcher");
  }
});

test("other machine-selection additions continue directly to tooling", () => {
  for (const [family, model] of [["MFI", "MP1200MAN"], ["SL-Series", "600SL"], ["HDT", null]]) {
    assert.equal(machineAddedHref("new-system", family, model), "/quote/tooling-accessories");
  }
  assert.equal(machineAddedHref("tooling-accessories", PLAS_IMPAC, "IT503"), "/quote/tooling-accessories");
});

function renderStage(stage?: PlasImpacStep | "classification3" | "tooling", items: QuoteItem[] = [impact("IT503")]) {
  const client = new QueryClient();
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: PLAS_IMPAC, count: 9 }]);
  client.setQueryData(["quote-machine-classification3", PLAS_IMPAC], ["799", "899", "IT503", "IT504"]);
  client.setQueryData(["quote-notcher-parts"], [notcherPart("799"), notcherPart("899")]);
  const quote: ReturnType<typeof useQuoteItems> = {
    items, error: null, activeSystemNumber: 1, ensureSystem: () => true, startAnotherSystem: () => true, activateSystem: () => true,
    add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setPrice: () => true, setDiscount: () => true,
  };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/next" },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, {
          priceList: "United States · USD", priceListId: "us", quote, quoteType: "New System", quoteTypeId: "new-system",
          isNewSystem: true, classification: PLAS_IMPAC, classification3: "IT503",
          selectingClassification3: stage === "classification3", next: stage !== "classification3", storageError: false,
          plasStep: stage?.startsWith("notcher") ? stage as PlasImpacStep : undefined,
          laterStep: stage === "tooling" ? QUOTE_LATER_STEPS[0] : undefined,
          onChoose: () => {}, onChooseClassification3: () => {}, onInvalidSelection: () => {}, onInvalidClassification3: () => {}, onNavigate: () => {},
        })))));
  client.clear();
  return html;
}

test("Select Notcher keeps its combined parts list available after additions, with Next to tooling", () => {
  for (const stage of ["notcher-type", "notcher-items"] as const) {
    assert.doesNotMatch(renderStage(stage), /href="\/quote\/tooling-accessories"/);
    const html = renderStage(stage, [impact("IT503"), notcher]);
    assert.match(html, /Select Notcher/);
    assert.match(html, /add-to-quote-PART-799/);
    assert.match(html, /add-to-quote-PART-899/);
    assert.match(html, /href="\/quote\/tooling-accessories"/);
  }
});

test("Plas-Impac step labels, exclusive choices and tooling Back link follow the impact-first flow", () => {
  const family = renderStage("classification3");
  assert.match(family, /Step 01/);
  assert.match(family, /option-sc3-IT503/);
  assert.match(family, /option-sc3-IT504/);
  assert.doesNotMatch(family, /option-sc3-799|option-sc3-899/);
  const machine = renderStage();
  assert.match(machine, /Step 01/);
  assert.match(machine, /Select Impact Tester/);
  assert.match(machine, /href="\/quote\/notcher"/);
  assert.doesNotMatch(renderStage(undefined, []), /href="\/quote\/notcher"/);
  const question = renderStage("notcher");
  assert.match(question, /Step 01/);
  assert.match(question, /Include Notcher\?/);
  assert.match(question, /option-include-notcher-yes/);
  assert.match(question, /option-include-notcher-no/);
  assert.doesNotMatch(question, /option-notcher-model-/);
  const models = renderStage("notcher-type");
  assert.match(models, /Step 01/);
  assert.match(models, /Select Notcher/);
  assert.match(models, /add-to-quote-PART-799/);
  assert.match(models, /add-to-quote-PART-899/);
  assert.doesNotMatch(models, /option-notcher-model-/);
  assert.doesNotMatch(models, /option-include-notcher-/);
  const parts = renderStage("notcher-items");
  assert.match(parts, /Step 01/);
  assert.match(parts, /Select Notcher/);
  assert.match(parts, /add-to-quote-PART-799/);
  assert.match(parts, /add-to-quote-PART-899/);
  assert.doesNotMatch(parts, /text-notcher-model/);
  const tooling = renderStage("tooling");
  assert.match(tooling, /Step 02/);
  assert.match(tooling, /href="\/quote\/notcher"/);
});
