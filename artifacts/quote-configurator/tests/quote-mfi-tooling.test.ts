import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, getGetQuoteClassificationsQueryKey } from "@workspace/api-client-react";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { MFI_CATEGORIES, isMfiCategory, isMfiSc2, mfiToolingFilters, mfiToolingHref } from "../src/lib/quote-mfi-tooling";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const prices = { unitedStates: 123, southAmerica: 135, europeAsia: 130, europeAsiaCurrency: "USD", china: null };
const part = { itemNumber: "02001176", description: "MFI Weight", salesUnit: "ea", salesClassification1: "MFI",
  salesClassification2: "Weight", salesClassification3: "MFI", itemCategory: "Tooling / Accessory",
  itemCommGroup: null, testStandard: null, salesNotes: null, configurationCount: 0, basePrices: prices, gridPrices: prices, varyingPriceRegions: [] };
function screen(search = "", family = "MFI") {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: family, count: 12 }]);
  client.setQueryData(["quote-machine-classification3", family], ["MP1500"]);
  client.setQueryData(getListPartsQueryKey({ columnFilters: JSON.stringify(mfiToolingFilters("tooling-accessory", "Weight")), page: 1, pageSize: 50 }),
    { items: [part], total: 1, page: 1, pageSize: 50 });
  const quote = { items: [], activeSystemNumber: 2, add: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/tooling-accessories", ssrSearch: search },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, { priceList: "United States", priceListId: "us", quote, quoteType: "New System", quoteTypeId: "new-system",
          isNewSystem: true, classification: family, classification3: "MP1500", selectingClassification3: false, next: true,
          laterStep: QUOTE_LATER_STEPS[0], storageError: false, onChoose: () => {}, onChooseClassification3: () => {}, onNavigate: () => {},
          onInvalidClassification3: () => {}, onInvalidSelection: () => {} })))));
  client.clear();
  return html;
}
test("MFI starts with Category, then shows exactly that Category's SC2 options", () => {
  const root = screen();
  assert.match(root, /Step 02/);
  assert.match(root, /mfi-tooling-option-tooling-accessory/);
  assert.match(root, /mfi-tooling-option-consumables/);
  assert.deepEqual([...root.matchAll(/data-testid="mfi-tooling-option-([^"]+)"/g)].map((match) => match[1]), ["consumables", "tooling-accessory"]);
  assert.doesNotMatch(root, /mfi-tooling-option-Weight/);
  for (const category of MFI_CATEGORIES) {
    const html = screen(`category=${category.id}`);
    assert.deepEqual([...html.matchAll(/data-testid="mfi-tooling-option-([^"]+)"/g)].map((match) => match[1]),
      category.id === "consumables" ? ["Accessory", "Misc", "Orifice", "PistonFoot", "Tool"] : ["Accessory", "Tool", "Weight"]);
    for (const option of category.options) assert.ok(html.includes(`data-testid="mfi-tooling-option-${option}"`));
    assert.equal((html.match(/data-testid="mfi-tooling-option-/g) ?? []).length, category.options.length);
    assert.match(html, /href="\/quote\/tooling-accessories"/);
  }
  assert.doesNotMatch(screen("", "HDT"), /mfi-tooling-option-/);
});
test("MFI category/SC2 filters exclude machines, certificates and other families without model or price restrictions", () => {
  assert.equal(isMfiCategory("machines"), false);
  assert.equal(isMfiSc2("consumables", "Weight"), false);
  for (const category of MFI_CATEGORIES) for (const sc2 of category.options) {
    assert.deepEqual(mfiToolingFilters(category.id, sc2), {
      salesClassification1: "=MFI", itemCategory: `=${category.catalog}`, salesClassification2: `=${sc2}`,
    });
  }
  assert.doesNotMatch(screen("category=consumables&section=Weight"), /data-testid="parts-mfi-/);
  assert.match(screen("category=not-a-category&section=Tool"), /aria-label="MFI categories"/);
});
test("MFI leaf list uses normal catalog addition, regional price, nested Back and Next to Software", () => {
  const html = screen("category=tooling-accessory&section=Weight");
  assert.match(html, /data-testid="parts-mfi-tooling-accessory-Weight"/);
  assert.match(html, /data-testid="add-to-quote-02001176"/);
  assert.match(html, /\$123\.00/);
  assert.match(html, /href="\/quote\/tooling-accessories\?category=tooling-accessory"/);
  assert.match(html, /href="\/quote\/software"/);
});
test("all eight selections preserve original System/model and category/SC2 on reload and Go to selection", async () => {
  const previousFetch = globalThis.fetch;
  try {
    for (const category of MFI_CATEGORIES) for (const sc2 of category.options) {
      let query: URL | null = null;
      globalThis.fetch = async (url) => {
        query = new URL(String(url), "https://example.test");
        return new Response(JSON.stringify({ items: [part], total: 1, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
      };
      const source: QuoteItemSource = { kind: "tooling", group: "mfi", category: category.id, sc2,
        system: { quoteType: "new-system", classification1: "MFI", classification3: "MP1500" } };
      const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null, configurationName: null,
        quantity: 3, prices, systemNumber: 2, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      const url = new URL(result.href, "https://example.test");
      assert.equal(`${url.pathname}?category=${url.searchParams.get("category")}&section=${url.searchParams.get("section")}`, mfiToolingHref(category.id, sc2));
      assert.equal(url.searchParams.get("item"), part.itemNumber);
      assert.deepEqual(JSON.parse(query!.searchParams.get("columnFilters")!), mfiToolingFilters(category.id, sc2));
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, sc2: "Machine" } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});
test("MFI location choices match all eight leaf lists only at New System Step 02", () => {
  for (const category of MFI_CATEGORIES) for (const sc2 of category.options) {
    const id = `tooling-mfi-${category.id}-${sc2.toLowerCase()}`;
    assert.ok(PLACEMENT_STEPS["new-system"].some((s) => s.id === id && s.number === 2));
    for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((s) => s.id !== id));
  }
});
