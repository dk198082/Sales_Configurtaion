import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClassificationStep } from "../src/components/quote-classification-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { QUOTE_LATER_STEPS, quoteStepNavigation, quoteTypeStartHref } from "../src/lib/quote-steps";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";
import { resolveQuoteLineSource, softwareQuoteSource } from "../src/lib/quote-line-source";
import { createServiceQuoteItem, SERVICE_OPTIONS } from "../src/lib/quote-services";
import { getListPartsQueryKey } from "@workspace/api-client-react";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const quote: ReturnType<typeof useQuoteItems> = {
  items: [], error: null, activeSystemNumber: null, ensureSystem: () => true,
  startAnotherSystem: () => true, activateSystem: () => true,
  add: () => true, remove: () => true, move: () => true,
  setQuantity: () => true, setPrice: () => true, setDiscount: () => true,
};

test("Tooling/Accessories Only starts at tooling and removes the two machine steps from numbering", () => {
  assert.equal(quoteTypeStartHref("tooling-accessories"), "/quote/tooling-accessories");
  assert.equal(quoteTypeStartHref("new-system"), "/quote/classification");
  assert.equal(quoteTypeStartHref("eto"), "/quote/eto");
  assert.equal(quoteTypeStartHref("software"), "/quote/software-license");
  assert.deepEqual(QUOTE_LATER_STEPS.map((step) => quoteStepNavigation(step, -2, "/quote/type").number), [1, 2, 2, 2, 3, 4, 5, 6, 7]);
  assert.equal(quoteStepNavigation(QUOTE_LATER_STEPS[0], -2, "/quote/type").back, "/quote/type");
  assert.equal(quoteStepNavigation(QUOTE_LATER_STEPS[1], -2, "/quote/type").back, "/quote/tooling-accessories");
  assert.equal(quoteStepNavigation(QUOTE_LATER_STEPS[0], 1).number, 4);
  assert.equal(quoteStepNavigation(QUOTE_LATER_STEPS[0]).number, 3);
});

test("all Tooling Only stages render without any machine classification or machine catalog data", () => {
  const toolingSteps = QUOTE_LATER_STEPS.filter((step) => step.id !== "another-system");
  for (const step of toolingSteps) {
    const expectedStep = quoteStepNavigation(step, -2, "/quote/type", false).number;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(Router, { ssrPath: `/quote/${step.id}` },
        createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
          createElement(ClassificationStep, {
            priceList: "United States · USD", priceListId: "us", quote,
            quoteType: "Tooling/Accessories Only", quoteTypeId: "tooling-accessories",
            isNewSystem: false, classification: null, classification3: null,
            selectingClassification3: false, next: true, laterStep: step, storageError: false,
            onChoose: () => {}, onChooseClassification3: () => {},
            onNavigate: () => {},
            onInvalidClassification3: () => {}, onInvalidSelection: () => {},
          })))));
    assert.ok(html.includes(`Step ${String(expectedStep).padStart(2, "0")}`));
    assert.doesNotMatch(html, /text-quote-type/);
    assert.doesNotMatch(html, /Loading classifications|Select Sales Classification|Machine Item Numbers|Could not load classifications/);
    assert.match(html, /data-testid="quote-summary"/);
    if (step.id === "tooling-accessories") {
      assert.match(html, /data-testid="tooling-option-chambers-furnaces"/);
      assert.match(html, /data-testid="tooling-option-misc"/);
      assert.match(html, /href="\/quote\/type"/);
      assert.match(html, /href="\/quote\/software"/);
    }
    if (step.id === "service-calibration") {
      assert.match(html, /Include Service Calibration\?/);
      assert.match(html, /data-testid="service-calibration-yes"/);
      assert.match(html, /data-testid="service-calibration-no"/);
    }
    if (step.id === "order-details") {
      assert.match(html, /href="\/quote\/service-calibration"/);
    }
    if (step.id === "review") assert.match(html, /data-testid="status-quote-flow-end"/);
    client.clear();
  }
});

test("Misc is a standalone Step 04 catalog list with normal addition controls and Back/Next navigation", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(getListPartsQueryKey({ columnFilters: "{}", toolingGroup: "misc", page: 1, pageSize: 50 }), {
    items: [{ itemNumber: "99-999-1040/19", description: "Load Cell", configurationCount: 0, varyingPriceRegions: [],
      gridPrices: { unitedStates: 100, southAmerica: 110, europeAsia: 120, europeAsiaCurrency: "USD", china: null } }],
    total: 1, page: 1, pageSize: 50,
  });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/tooling-accessories", ssrSearch: "group=misc" },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(ClassificationStep, {
          priceList: "United States", priceListId: "us", quote, quoteType: "Tooling/Accessories Only", quoteTypeId: "tooling-accessories",
          isNewSystem: false, classification: null, classification3: null, selectingClassification3: false, next: true,
          laterStep: QUOTE_LATER_STEPS[0], storageError: false, onChoose: () => {}, onChooseClassification3: () => {},
          onNavigate: () => {}, onInvalidClassification3: () => {}, onInvalidSelection: () => {},
        })))));
  assert.match(html, /Step 01/);
  assert.match(html, /data-testid="parts-tooling-misc"/);
  assert.match(html, /data-testid="add-to-quote-99-999-1040\/19"/);
  assert.match(html, /\$100\.00/);
  assert.match(html, /href="\/quote\/tooling-accessories"/);
  assert.match(html, /href="\/quote\/software"/);
  assert.doesNotMatch(html, /Loading classifications|Select Model Type|tooling-option-/);
  client.clear();
  assert.ok(PLACEMENT_STEPS["tooling-only"].some((s) => s.id === "tooling-misc" && s.number === 1));
  for (const path of ["new-system", "software-only"] as const) assert.ok(PLACEMENT_STEPS[path].every((s) => s.id !== "tooling-misc"));
});

test("Misc sources retain slashes, original list and standalone membership through reload and Go to selection", async () => {
  const source = { kind: "tooling", group: "misc", system: { quoteType: "tooling-accessories", classification1: null, classification3: null } } as const;
  const line: QuoteItem = { itemNumber: "99-999-1040/19", description: "Load Cell", configurationCode: null, configurationName: null,
    quantity: 3, systemNumber: null, source, prices: { unitedStates: 100, southAmerica: 110, europeAsia: 120, europeAsiaCurrency: "USD", china: null } };
  assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...source, system: { ...source.system, quoteType: "new-system" } } }])));
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const request = new URL(String(url), "https://example.test");
      assert.equal(request.searchParams.get("toolingGroup"), "misc");
      assert.equal(request.searchParams.get("classification"), null);
      return new Response(JSON.stringify({ items: [{ itemNumber: line.itemNumber }], total: 1, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
    };
    const resolved = await resolveQuoteLineSource(line);
    assert.deepEqual(resolved.source, source);
    const url = new URL(resolved.href, "https://example.test");
    assert.equal(url.pathname, "/quote/tooling-accessories");
    assert.equal(url.searchParams.get("group"), "misc");
    assert.equal(url.searchParams.get("item"), line.itemNumber);
    assert.equal(url.searchParams.get("page"), "1");
  } finally { globalThis.fetch = previousFetch; }
});

test("tooling software and service lines preserve their path without inventing a machine classification", async () => {
  const context = { quoteType: "tooling-accessories", classification1: null, classification3: null } as const;
  const service = createServiceQuoteItem(SERVICE_OPTIONS[0], context);
  assert.deepEqual(parseQuoteItems(JSON.stringify([service])), [service]);
  assert.deepEqual((await resolveQuoteLineSource(service)).source, service.source);
  const software: QuoteItem = { ...service, itemNumber: "21001197", source: softwareQuoteSource("software-license", context) };
  assert.deepEqual(parseQuoteItems(JSON.stringify([software])), [software]);
  const target = await resolveQuoteLineSource(software);
  assert.equal(new URL(target.href, "https://example.test").pathname, "/quote/software");
  for (const quoteType of ["new-system", "eto"]) {
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...service, source: { kind: "service", system: { ...context, quoteType } } }])));
  }
});

test("older tooling machine lines remain readable and return to tooling rather than removed machine steps", async () => {
  const legacy: QuoteItem = {
    ...createServiceQuoteItem(SERVICE_OPTIONS[0]),
    itemNumber: "02005261",
    source: { kind: "machine", quoteType: "tooling-accessories", classification1: "HDT", classification3: null },
  };
  assert.deepEqual(parseQuoteItems(JSON.stringify([legacy])), [legacy]);
  const target = await resolveQuoteLineSource(legacy);
  assert.equal(new URL(target.href, "https://example.test").pathname, "/quote/tooling-accessories");
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...legacy, source: { ...legacy.source, classification1: null } }])));
});
