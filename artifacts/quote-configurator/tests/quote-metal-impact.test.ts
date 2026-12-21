import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, getGetQuoteClassificationsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { METAL_IMPACT, METAL_BASE_PARTS, hasQuotedMetalImpact, metalBaseChoice } from "../src/lib/quote-metal-impact";
import { machineAddedHref } from "../src/lib/plas-impac";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const machine: QuoteItem = { itemNumber: "12004051", description: "Metals Impact machine", configurationCode: null,
  configurationName: null, quantity: 1,
  prices: { unitedStates: 100, southAmerica: 110, europeAsia: 110, europeAsiaCurrency: "USD", china: null }, systemNumber: 2,
  source: { kind: "machine", quoteType: "new-system", classification1: METAL_IMPACT, classification3: "IT406" } };
const part: PartSummary = {
  itemNumber: "12001003", description: "Charpy Striker", salesUnit: "ea",
  salesClassification1: METAL_IMPACT, salesClassification2: "Tools_Acc", salesClassification3: "Misc",
  itemCategory: "Consumables", itemCommGroup: null, testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: null, varyingPriceRegions: [],
  gridPrices: { unitedStates: 300, southAmerica: 350, europeAsia: 280, europeAsiaCurrency: "GBP", china: null },
};

function screen(stage: "machine" | "concrete-base" | "accessories", items = [machine], family = METAL_IMPACT) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: family, count: 2 }]);
  client.setQueryData(["quote-machine-classification3", family], ["IT406"]);
  client.setQueryData(getListPartsQueryKey({ columnFilters: "{}", toolingGroup: "metals-impact", page: 1, pageSize: 50 }),
    { items: [part], total: 1, page: 1, pageSize: 50 });
  const quote = { items, activeSystemNumber: 2, add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setDiscount: () => true, setPrice: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: stage === "accessories" ? "/quote/tooling-accessories" : `/quote/${stage === "machine" ? "next" : stage}` },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, {
          priceList: "United States", priceListId: "us", quote, quoteType: "New System", quoteTypeId: "new-system", isNewSystem: true,
          classification: family, classification3: "IT406", selectingClassification3: false, next: true,
          concreteBaseStep: stage === "concrete-base", laterStep: stage === "accessories" ? QUOTE_LATER_STEPS[0] : undefined, storageError: false,
          onChoose: () => {}, onChooseClassification3: () => {}, onNavigate: () => {},
          onInvalidClassification3: () => {}, onInvalidSelection: () => {},
        })))));
  client.clear();
  return html;
}
test("both Metals Impact models advance to Concrete Base after machine addition, without changing Plastics Impact", () => {
  for (const model of ["IT406", "IT542"]) assert.equal(machineAddedHref("new-system", METAL_IMPACT, model), "/quote/concrete-base");
  assert.equal(machineAddedHref("new-system", "Plas-Impac", "IT503"), "/quote/notcher");
  assert.equal(machineAddedHref("new-system", "HDT", "HDVT3"), "/quote/tooling-accessories");
  assert.equal(machineAddedHref("tooling-accessories", METAL_IMPACT, "IT406"), "/quote/tooling-accessories");
});
test("Concrete Base eligibility requires the correct model and active System's actual Metals Impact machine", () => {
  assert.equal(hasQuotedMetalImpact([machine], "IT406", 2), true);
  assert.equal(hasQuotedMetalImpact([machine], "IT542", 2), false);
  assert.equal(hasQuotedMetalImpact([machine], "IT406", 1), false);
  assert.equal(hasQuotedMetalImpact([], "IT406", 2), false);
  assert.equal(hasQuotedMetalImpact([{ ...machine, source: { kind: "tooling", group: "metals-impact", stage: "accessories",
    system: { quoteType: "new-system", classification1: METAL_IMPACT, classification3: "IT406" } } }], "IT406", 2), false);
});
test("machine-grid Next cannot bypass Concrete Base or become enabled before a machine is quoted", () => {
  assert.match(screen("machine"), /href="\/quote\/concrete-base"/);
  assert.doesNotMatch(screen("machine", []), /href="\/quote\/concrete-base"/);
});
test("Concrete Base shows explicit Yes and No choices with the correct parts, no skip-to-accessories action", () => {
  const html = screen("concrete-base");
  assert.match(html, /Step 01/);
  assert.match(html, /Include Concrete Base\?/);
  assert.match(html, /data-testid="option-include-concrete-base-yes"/);
  assert.match(html, /data-testid="option-include-concrete-base-no"/);
  assert.match(html, /12007084-1/);
  assert.match(html, /12001035/);
  assert.match(html, /href="\/quote\/next"/);
  assert.doesNotMatch(html, /href="\/quote\/tooling-accessories"/);
  assert.equal(metalBaseChoice("yes"), "yes");
  assert.equal(metalBaseChoice("no"), "no");
  assert.equal(metalBaseChoice("invalid"), null);
});
test("Metals Impact accessories show catalog prices, addition controls and Back to the question", () => {
  const html = screen("accessories");
  assert.match(html, /Step 02/);
  assert.match(html, /data-testid="parts-metals-impact-tooling"/);
  assert.match(html, /data-testid="add-to-quote-12001003"/);
  assert.match(html, /\$300\.00/);
  assert.match(html, /href="\/quote\/concrete-base"/);
  assert.match(html, /href="\/quote\/software"/);
  assert.doesNotMatch(screen("accessories", [machine], "HDT"), /data-testid="parts-metals-impact-tooling"/);
});
test("base, bolt and accessory lines preserve model, System, quantities and stage on reload and Go to selection", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [part], total: 1, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
  try {
    for (const model of ["IT406", "IT542"]) for (const [itemNumber, stage, choice] of [
      [METAL_BASE_PARTS.yes, "concrete-base", "yes"], [METAL_BASE_PARTS.no, "concrete-base", "no"], [part.itemNumber, "accessories", null],
    ] as const) {
      const source: QuoteItemSource = { kind: "tooling", group: "metals-impact", stage,
        system: { quoteType: "new-system", classification1: METAL_IMPACT, classification3: model } };
      const line: QuoteItem = { ...machine, itemNumber, quantity: 3, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      const url = new URL(result.href, "https://example.test");
      assert.equal(url.pathname, stage === "concrete-base" ? "/quote/concrete-base" : "/quote/tooling-accessories");
      assert.equal(url.searchParams.get("choice"), choice);
      assert.equal(url.searchParams.get("item"), itemNumber);
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, stage: "invalid" } }])));
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: { ...source.system, classification1: "HDT" } } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});
test("the two Metals Impact location choices use prompt 03 and accessories 04 only in New System", () => {
  const steps = PLACEMENT_STEPS["new-system"];
  assert.ok(steps.some((s) => s.id === "metals-impact-base" && s.number === 1));
  assert.ok(steps.some((s) => s.id === "tooling-metals-impact" && s.number === 2));
  for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((s) => !s.id.includes("metals-impact")));
});
