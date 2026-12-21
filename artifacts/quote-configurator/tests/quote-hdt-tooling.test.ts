import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, getGetQuoteClassificationsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { HDT_TOOLING_PAGES, hdtToolingFilters } from "../src/lib/quote-tooling";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const part: PartSummary = {
  itemNumber: "02005013", description: "HDT weights", salesUnit: "ea",
  salesClassification1: "HDT", salesClassification2: "Weight", salesClassification3: "Misc",
  itemCategory: "Tooling / Accessory", itemCommGroup: null, testStandard: null, salesNotes: "Weight notes",
  configurationCount: 0, basePrices: null, varyingPriceRegions: [],
  gridPrices: { unitedStates: 300, southAmerica: 350, europeAsia: 280, europeAsiaCurrency: "GBP", china: null },
};
function screen(search: string, family = "HDT", model = "HDVT3", toolingOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: family, count: 2 }]);
  client.setQueryData(["quote-machine-classification3", family], [model]);
  for (const page of HDT_TOOLING_PAGES) client.setQueryData(getListPartsQueryKey({
    columnFilters: JSON.stringify(hdtToolingFilters(page.id)), page: 1, pageSize: 50,
  }), { items: [part], total: 1, page: 1, pageSize: 50 });
  const quote = { items: [], activeSystemNumber: 2, add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setDiscount: () => true, setPrice: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/tooling-accessories", ssrSearch: search },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, {
          priceList: "United States", priceListId: "us", quote, quoteType: toolingOnly ? "Tooling/Accessories Only" : "New System",
          quoteTypeId: toolingOnly ? "tooling-accessories" : "new-system", isNewSystem: !toolingOnly,
          classification: family, classification3: model, selectingClassification3: false, next: true,
          laterStep: QUOTE_LATER_STEPS[0], storageError: false,
          onChoose: () => {}, onChooseClassification3: () => {}, onNavigate: () => {},
          onInvalidClassification3: () => {}, onInvalidSelection: () => {},
        })))));
  client.clear();
  return html;
}
test("both HDT models offer Weight and Accessory at Step 02; other families and Tooling Only do not", () => {
  for (const model of ["HDVT3", "HDVT6"]) {
    const html = screen("", "HDT", model);
    assert.match(html, /Step 02/);
    assert.match(html, /data-testid="hdt-tooling-option-weight"/);
    assert.match(html, /data-testid="hdt-tooling-option-accessory"/);
    assert.match(html, /href="\/quote\/next"/);
    assert.match(html, /href="\/quote\/software"/);
    assert.doesNotMatch(html, /Back to Tooling\/Accessories/);
  }
  assert.doesNotMatch(screen("", "MFI", "MP1200MAN"), /hdt-tooling-option-/);
  assert.doesNotMatch(screen("", "HDT", "HDVT3", true), /hdt-tooling-option-/);
});
test("both HDT lists show catalog prices and Add to Quote, with Back to the two choices", () => {
  for (const page of HDT_TOOLING_PAGES) {
    const html = screen(`?section=${page.id}`);
    assert.ok(html.includes(`data-testid="parts-hdt-tooling-${page.id}"`));
    assert.match(html, /02005013/);
    assert.match(html, /\$300\.00/);
    assert.match(html, /Add to Proposal/);
    assert.match(html, /href="\/quote\/tooling-accessories"/);
    assert.match(html, /data-testid="button-quote-back"[^>]*href="\/quote\/tooling-accessories"[^>]*>.*Back to Tooling\/Accessories/);
    assert.equal(hdtToolingFilters(page.id).salesClassification1, "=HDT");
    assert.equal(hdtToolingFilters(page.id).salesClassification2, `=${page.label}`);
    assert.ok(!("salesClassification3" in hdtToolingFilters(page.id)));
  }
});
test("HDT tooling retains Page, model and System across draft reload and Go to selection", async () => {
  const previousFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ items: [part], total: 1, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    for (const model of ["HDVT3", "HDVT6"]) for (const page of HDT_TOOLING_PAGES) {
      const source: QuoteItemSource = { kind: "tooling", group: "hdt", page: page.id,
        system: { quoteType: "new-system", classification1: "HDT", classification3: model } };
      const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null,
        configurationName: null, quantity: 2, prices: part.gridPrices!, systemNumber: 2, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      const href = new URL(result.href, "https://example.test");
      assert.equal(href.pathname, "/quote/tooling-accessories");
      assert.equal(href.searchParams.get("section"), page.id);
      assert.equal(href.searchParams.get("item"), part.itemNumber);
      const request = new URL(requests.at(-1)!, "https://example.test");
      assert.deepEqual(JSON.parse(request.searchParams.get("columnFilters")!), hdtToolingFilters(page.id));
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, page: "invalid" } }])));
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: {
        quoteType: "tooling-accessories", classification1: null, classification3: null,
      } } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});
test("HDT location choices are limited to New System Step 02", () => {
  const steps = PLACEMENT_STEPS["new-system"].filter((step) => step.id.startsWith("tooling-hdt-"));
  assert.equal(steps.length, 2);
  assert.ok(steps.every((step) => step.number === 2));
  for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((step) => !step.id.startsWith("tooling-hdt-")));
});
