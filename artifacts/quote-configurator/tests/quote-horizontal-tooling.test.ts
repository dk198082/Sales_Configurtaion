import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, getGetQuoteClassificationsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { horizontalToolingFilters, torsionToolingFilters } from "../src/lib/quote-tooling";
import { QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const ids = ["08001038", "08007010", "08007016", "90004339"];
const parts: PartSummary[] = ids.map((itemNumber) => ({
  itemNumber, description: `Horizontal accessory ${itemNumber}`, salesUnit: "ea",
  salesClassification1: "Horizontal", salesClassification2: "Grips", salesClassification3: "Misc",
  itemCategory: "Tooling / Accessory", itemCommGroup: null, testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: null, varyingPriceRegions: [],
  gridPrices: { unitedStates: 300, southAmerica: 350, europeAsia: 280, europeAsiaCurrency: "GBP", china: null },
}));
const torsionIds = ["10005001", "10005002", "10005003", "10005004", "10006001", "10006002", "10006003", "10008003", "10011006", "90004215"];
const torsionParts = torsionIds.map((itemNumber) => ({ ...parts[0], itemNumber, description: `Torsion accessory ${itemNumber}`,
  salesClassification1: "Torsion", salesClassification2: "Misc" }));

function screen(family = "Horizontal", toolingOnly = false) {
  const model = family === "Torsion" ? "Torsion" : "MMHT";
  const filters = family === "Torsion" ? torsionToolingFilters() : horizontalToolingFilters();
  const selectedParts = family === "Torsion" ? torsionParts : parts;
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getGetQuoteClassificationsQueryKey(), [{ label: family, count: 2 }]);
  client.setQueryData(["quote-machine-classification3", family], [model]);
  client.setQueryData(getListPartsQueryKey({ columnFilters: JSON.stringify(filters), page: 1, pageSize: 50 }),
    { items: selectedParts, total: selectedParts.length, page: 1, pageSize: 50 });
  const quote = { items: [], activeSystemNumber: 2, add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setDiscount: () => true, setPrice: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/tooling-accessories" },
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

test("Horizontal Tooling directly lists all four parts with prices, addition controls and path-specific navigation", () => {
  const html = screen();
  assert.match(html, /Step 02/);
  assert.match(html, /data-testid="parts-horizontal-tooling"/);
  for (const id of ids) assert.ok(html.includes(`data-testid="add-to-quote-${id}"`));
  assert.match(html, /\$300\.00/);
  assert.match(html, /href="\/quote\/next"/);
  assert.match(html, /href="\/quote\/software"/);
  assert.deepEqual(horizontalToolingFilters(), { salesClassification1: "=Horizontal", itemCategory: "=Tooling / Accessory" });
  assert.doesNotMatch(screen("MFI"), /data-testid="parts-horizontal-tooling"/);
  assert.doesNotMatch(screen("Horizontal", true), /data-testid="parts-horizontal-tooling"/);
});

test("all Horizontal source records preserve System and model on reload and restore the tooling grid with focused rows", async () => {
  const previousFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ items: parts, total: 4, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const source: QuoteItemSource = { kind: "tooling", group: "horizontal",
      system: { quoteType: "new-system", classification1: "Horizontal", classification3: "MMHT" } };
    for (const part of parts) {
      const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null,
        configurationName: null, quantity: 2, prices: part.gridPrices!, systemNumber: 2, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      const href = new URL(result.href, "https://example.test");
      assert.equal(href.pathname, "/quote/tooling-accessories");
      assert.equal(href.searchParams.get("item"), part.itemNumber);
      assert.equal(href.searchParams.get("page"), "1");
      const request = new URL(requests.at(-1)!, "https://example.test");
      assert.deepEqual(JSON.parse(request.searchParams.get("columnFilters")!), horizontalToolingFilters());
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: {
        quoteType: "tooling-accessories", classification1: null, classification3: null,
      } } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("Horizontal location choice appears only in New System at Step 02", () => {
  assert.ok(PLACEMENT_STEPS["new-system"].some((step) => step.id === "tooling-horizontal" && step.number === 2));
  for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((step) => step.id !== "tooling-horizontal"));
});

test("Torsion lists the ten supplied accessories only in New System with normal price/Add and Back/Next controls", () => {
  const html = screen("Torsion");
  assert.match(html, /Step 02/);
  assert.match(html, /data-testid="parts-torsion-tooling"/);
  for (const id of torsionIds) assert.ok(html.includes(`data-testid="add-to-quote-${id}"`));
  assert.match(html, /\$300\.00/);
  assert.match(html, /href="\/quote\/next"/);
  assert.match(html, /href="\/quote\/software"/);
  assert.deepEqual(torsionToolingFilters(), { salesClassification1: "=Torsion", itemCategory: "=Tooling / Accessory" });
  assert.doesNotMatch(screen("Horizontal"), /data-testid="parts-torsion-tooling"/);
  assert.doesNotMatch(screen("Torsion", true), /data-testid="parts-torsion-tooling"/);
  assert.ok(PLACEMENT_STEPS["new-system"].some((step) => step.id === "tooling-torsion" && step.number === 2));
  for (const path of ["tooling-only", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((step) => step.id !== "tooling-torsion"));
});

test("all ten Torsion lines preserve System/model on reload and restore their original catalog selection", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const request = new URL(String(input), "https://example.test");
    assert.deepEqual(JSON.parse(request.searchParams.get("columnFilters")!), torsionToolingFilters());
    return new Response(JSON.stringify({ items: torsionParts, total: 10, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const source: QuoteItemSource = { kind: "tooling", group: "torsion",
      system: { quoteType: "new-system", classification1: "Torsion", classification3: "Torsion" } };
    for (const part of torsionParts) {
      const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null,
        configurationName: null, quantity: 2, prices: part.gridPrices!, systemNumber: 2, source };
      assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
      const result = await resolveQuoteLineSource(line);
      assert.deepEqual(result.source, source);
      const href = new URL(result.href, "https://example.test");
      assert.equal(href.pathname, "/quote/tooling-accessories");
      assert.equal(href.searchParams.get("item"), part.itemNumber);
      assert.equal(href.searchParams.get("page"), "1");
      assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: { ...source.system, classification1: "Horizontal" } } }])));
    }
  } finally { globalThis.fetch = previousFetch; }
});
