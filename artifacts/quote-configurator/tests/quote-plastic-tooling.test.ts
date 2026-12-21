import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, getGetQuoteClassificationsQueryKey } from "@workspace/api-client-react";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { PLASTIC_TOOLING_OPTIONS, plasticToolingHref, isPlasticToolingOption } from "../src/lib/quote-plastic-tooling";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { machineAddedHref } from "../src/lib/plas-impac";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const prices = { unitedStates: 100, southAmerica: 110, europeAsia: 120, europeAsiaCurrency: "USD", china: null };
const part = { itemNumber: "12002038", description: "Pendulum", salesClassification1: "Plas-Impac", salesClassification2: "Misc",
  salesClassification3: "Misc", itemCategory: "Tooling / Accessory", configurationCount: 0, basePrices: prices, gridPrices: prices, varyingPriceRegions: [] };
function screen(model = "IT503", search = "", quoteType = "new-system") {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: "Plas-Impac", count: 9 }]);
  client.setQueryData(["quote-machine-classification3", "Plas-Impac"], ["IT503", "IT504"]);
  client.setQueryData(getListPartsQueryKey({ columnFilters: "{}", toolingGroup: "plastics-impact", plasticToolingOption: "accessory", page: 1, pageSize: 50 }),
    { items: [part], total: 1, page: 1, pageSize: 50 });
  const quote = { items: [], activeSystemNumber: 2, add: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/tooling-accessories", ssrSearch: search },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, { priceList: "United States", priceListId: "us", quote, quoteType: quoteType === "new-system" ? "New System" : "Tooling/Accessories Only",
          quoteTypeId: quoteType, isNewSystem: quoteType === "new-system", classification: "Plas-Impac", classification3: model,
          selectingClassification3: false, next: true, laterStep: QUOTE_LATER_STEPS[0], storageError: false,
          onChoose: () => {}, onChooseClassification3: () => {}, onNavigate: () => {}, onInvalidClassification3: () => {}, onInvalidSelection: () => {} })))));
  client.clear();
  return html;
}
test("both Plastic Impact models show six tooling choices after the unchanged notcher flow", () => {
  for (const model of ["IT503", "IT504"]) {
    const html = screen(model);
    assert.match(html, /Step 02/);
    assert.equal((html.match(/data-testid="plastic-tooling-option-/g) ?? []).length, 6);
    assert.deepEqual([...html.matchAll(/data-testid="plastic-tooling-option-([^"]+)"/g)].map((match) => match[1]),
      ["accessory", "anvils", "cutter", "tool", "tup", "weight"]);
    for (const option of PLASTIC_TOOLING_OPTIONS) assert.ok(html.includes(`data-testid="plastic-tooling-option-${option.id}"`));
    assert.match(html, /href="\/quote\/notcher"/);
    assert.match(html, /href="\/quote\/software"/);
    assert.equal(machineAddedHref("new-system", "Plas-Impac", model), "/quote/notcher");
  }
  assert.doesNotMatch(screen("IT503", "", "tooling-accessories"), /plastic-tooling-option-/);
  assert.equal(isPlasticToolingOption("chambers"), false);
  assert.equal(isPlasticToolingOption("machine"), false);
});
test("Accessory displays the supplied 12002038 assignment despite catalog SC2 Misc and retains normal price/Add/Back controls", () => {
  const html = screen("IT504", "section=accessory");
  assert.match(html, /data-testid="parts-plastic-tooling-accessory"/);
  assert.match(html, /data-testid="add-to-quote-12002038"/);
  assert.match(html, /\$100\.00/);
  assert.match(html, /href="\/quote\/tooling-accessories"/);
  assert.match(html, /href="\/quote\/software"/);
});
test("all six option sources preserve the original impact family, System and quantities through reload and Go to selection", async () => {
  const previousFetch = globalThis.fetch;
  const sample = { tup: "12002015", weight: "12002017", anvils: "12002027", tool: "12002030", accessory: "12002038", cutter: "12002049" };
  try {
    for (const model of ["IT503", "IT504"] as const) for (const option of PLASTIC_TOOLING_OPTIONS) {
      globalThis.fetch = async (url) => {
        const request = new URL(String(url), "https://example.test");
        assert.equal(request.searchParams.get("toolingGroup"), "plastics-impact");
        assert.equal(request.searchParams.get("plasticToolingOption"), option.id);
        return new Response(JSON.stringify({ items: [{ itemNumber: sample[option.id] }], total: 1, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
      };
      const source: QuoteItemSource = { kind: "tooling", group: "plastics-impact", page: option.id,
        system: { quoteType: "new-system", classification1: "Plas-Impac", classification3: model } };
      const line: QuoteItem = { itemNumber: sample[option.id], description: option.label, configurationCode: null, configurationName: null,
        quantity: 3, prices, systemNumber: 2, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      assert.ok(result.href.startsWith(plasticToolingHref(option.id) + "&"));
      assert.equal(new URL(result.href, "https://example.test").searchParams.get("item"), line.itemNumber);
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, page: "machine" } }])));
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: { ...source.system, classification3: "799" } } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});
test("all six Plastic Impact location choices are New System Step 02 only", () => {
  for (const option of PLASTIC_TOOLING_OPTIONS) {
    const id = `tooling-plastic-${option.id}`;
    assert.ok(PLACEMENT_STEPS["new-system"].some((entry) => entry.id === id && entry.number === 2));
    for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((entry) => entry.id !== id));
  }
});
