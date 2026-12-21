import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { QuoteToolingStep } from "../src/components/quote-tooling-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { CHAMBER_CATEGORIES, chamberSelectionHref } from "../src/lib/quote-tooling";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";
import { resolveQuoteLineSource, sourceFromPart } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const part: PartSummary = {
  itemNumber: "20001013", description: "Hot/Cold Temp Chamber", salesUnit: "ea",
  salesClassification1: "Chamb_Fur", salesClassification2: "Chambers", salesClassification3: "Misc",
  itemCategory: "Machines", itemCommGroup: null, testStandard: null, salesNotes: "Chamber notes",
  configurationCount: 0, basePrices: null, varyingPriceRegions: [],
  gridPrices: { unitedStates: 300, southAmerica: 350, europeAsia: 280, europeAsiaCurrency: "GBP", china: null },
};

function screen(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  for (const category of CHAMBER_CATEGORIES) {
    client.setQueryData(getListPartsQueryKey({
      columnFilters: "{}", toolingGroup: "chambers-furnaces", category: category.label, page: 1, pageSize: 50,
    }), { items: [{ ...part, itemCategory: category.label }], total: 1, page: 1, pageSize: 50 });
  }
  const quote = { items: [], add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setDiscount: () => true, setPrice: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client,
    children: createElement(Router, { ssrPath: "/quote/tooling-accessories", ssrSearch: search,
      children: createElement(QuoteDraftProvider, {
        value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } },
        children: createElement(QuoteToolingStep, { priceListId: "us", storageError: false, quote }),
      }),
    }),
  }));
  client.clear();
  return html;
}

test("Tooling Only offers Chambers&Furnaces, then the two Category choices, within Step 04", () => {
  const root = screen("");
  assert.match(root, /data-testid="tooling-option-chambers-furnaces"/);
  assert.match(root, /Chambers&amp;Furnaces/);
  assert.match(root, /href="\/quote\/type"/);
  const categories = screen("?group=chambers-furnaces");
  assert.match(categories, /data-testid="tooling-option-machines"/);
  assert.match(categories, /data-testid="tooling-option-accessories"/);
  assert.match(categories, /Tooling \/ Accessory/);
  assert.doesNotMatch(categories, /data-testid="parts-tooling/);
  assert.match(categories, /href="\/quote\/tooling-accessories"/);
  assert.match(categories, /href="\/quote\/software"/);
});

test("each chamber category renders catalog prices, Add to Quote, preview and correct Back/Next links", () => {
  for (const category of CHAMBER_CATEGORIES) {
    const html = screen(`?group=chambers-furnaces&category=${category.id}`);
    assert.match(html, new RegExp(`data-testid="parts-tooling-chambers-${category.id}"`));
    assert.match(html, /20001013/);
    assert.match(html, /\$300\.00/);
    assert.match(html, /Add to Proposal/);
    assert.match(html, /data-testid="quote-summary"/);
    assert.match(html, /href="\/quote\/software"/);
    assert.match(html, /href="\/quote\/tooling-accessories\?group=chambers-furnaces"/);
    assert.doesNotMatch(html, /Details to be defined/);
  }
  assert.doesNotMatch(screen("?category=machines"), /data-testid="parts-tooling/);
  assert.doesNotMatch(screen("?group=chambers-furnaces&category=unknown"), /data-testid="parts-tooling/);
});

test("chamber source metadata retains both categories across reload and rejects wrong path context", () => {
  for (const [index, category] of CHAMBER_CATEGORIES.entries()) {
    const source = sourceFromPart({ ...part, salesClassification1: index ? "EnvironC&F" : "Chamb_Fur", itemCategory: category.label });
    assert.deepEqual(source, { kind: "tooling", group: "chambers-furnaces", category: category.id,
      system: { quoteType: "tooling-accessories", classification1: null, classification3: null } });
    const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null,
      configurationName: null, quantity: 2, prices: part.gridPrices!, systemNumber: null, source };
    assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, category: "unknown" } }])));
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source,
      system: { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } } }])));
  }
});

test("Go to selection restores the original chamber category and focus without requiring machine selection", async () => {
  const previousFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ items: [part], total: 1, page: 1, pageSize: 200 }), {
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    for (const category of CHAMBER_CATEGORIES) {
      const source = sourceFromPart({ ...part, itemCategory: category.label });
      const result = await resolveQuoteLineSource({ itemNumber: part.itemNumber, description: part.description, configurationCode: null,
        configurationName: null, quantity: 1, prices: part.gridPrices!, source });
      const url = new URL(result.href, "https://example.test");
      assert.equal(url.pathname, "/quote/tooling-accessories");
      assert.equal(url.searchParams.get("group"), "chambers-furnaces");
      assert.equal(url.searchParams.get("category"), category.id);
      assert.equal(url.searchParams.get("item"), part.itemNumber);
      assert.equal(url.searchParams.get("page"), "1");
      assert.ok(chamberSelectionHref(category.id).includes(`category=${category.id}`));
      const request = new URL(requests.at(-1)!, "https://example.test");
      assert.equal(request.searchParams.get("toolingGroup"), "chambers-furnaces");
      assert.equal(request.searchParams.get("category"), category.label);
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("chamber category locations are offered only in Tooling Only, at Step 01", () => {
  const locations = PLACEMENT_STEPS["tooling-only"].filter((step) => step.id.startsWith("tooling-chambers-"));
  assert.equal(locations.length, 2);
  assert.ok(locations.every((step) => step.number === 1));
  for (const path of ["new-system", "software-only"] as const) {
    assert.ok(PLACEMENT_STEPS[path].every((step) => !step.id.startsWith("tooling-chambers-")));
  }
});
