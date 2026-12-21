import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { QuoteSoftwareStep } from "../src/components/quote-software-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { COMPUTER_SYSTEM_ITEMS, softwareCatalogFilters, softwareStepNavigation } from "../src/lib/quote-software";
import { QUOTE_LATER_STEPS, quoteStepNavigation } from "../src/lib/quote-steps";
import { MACHINE_PAGE_SIZE, sourceFromPart, softwareQuoteSource, resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { parseQuoteItems, type QuoteItem, type QuoteSystemContext } from "../src/lib/quote-items";
import { PLACEMENT_STEPS, stepLabel } from "../src/lib/part-placements";

const part: PartSummary = {
  itemNumber: "computer-test", description: "Computer hardware", salesUnit: "ea",
  salesClassification1: "Any family", salesClassification2: "CPTRHardw", salesClassification3: null,
  itemCommGroup: null, itemCategory: null, testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: null,
  gridPrices: { unitedStates: 500, southAmerica: 600, europeAsia: 400, europeAsiaCurrency: "GBP", china: null },
  varyingPriceRegions: [],
};
const contexts: (QuoteSystemContext | undefined)[] = [
  { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
  { quoteType: "tooling-accessories", classification1: null, classification3: null },
  undefined,
];

test("Computer Systems use the requested starter display order", () => {
  assert.deepEqual(COMPUTER_SYSTEM_ITEMS, ["21001205", "21001207", "21001206", "21001201", "21001202"]);
});

test("Computer System follows AFMs in all three paths and leads to Service Calibration", () => {
  assert.deepEqual(softwareCatalogFilters("computer-system"), { salesClassification2: "=CPTRHardw" });
  const step = QUOTE_LATER_STEPS.find((entry) => entry.id === "computer-system")!;
  for (const [offset, number] of [[-1, 4], [-2, 3]]) {
    const navigation = quoteStepNavigation(step, offset);
    assert.equal(navigation.number, number);
    assert.equal(navigation.back, "/quote/software-afms");
    assert.equal(navigation.next, "/quote/service-calibration");
  }
  assert.deepEqual(softwareStepNavigation("computer-system"), {
    number: 2, title: "Include Computer System?", back: "/quote/software-afms",
    next: "/quote/service-calibration", nextTitle: "Include Service Calibration?",
  });
});

test("Computer System locations use the same step numbers as all three live quote paths", () => {
  const later = QUOTE_LATER_STEPS.find((step) => step.id === "computer-system")!;
  const numbers = {
    "new-system": quoteStepNavigation(later, -1).number,
    "tooling-only": quoteStepNavigation(later, -2).number,
    "software-only": softwareStepNavigation("computer-system").number,
  };
  for (const [path, steps] of Object.entries(PLACEMENT_STEPS)) {
    const computer = steps.find((step) => step.id === "computer-system");
    assert.ok(computer);
    assert.equal(computer.number, numbers[path as keyof typeof numbers]);
    assert.match(stepLabel(path as keyof typeof numbers, "computer-system"), /Select Computer System/);
  }
});

test("every path offers Yes/No, then exactly five systems, then Computer System Accessories without those systems", () => {
  for (const context of contexts) for (const stage of ["prompt", "systems", "all"]) {
    let writes = 0;
    const quote = { items: [], error: null, add: () => { writes++; return true; }, remove: () => true, move: () => true,
      setQuantity: () => true, setPrice: () => true, setDiscount: () => true };
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(getListPartsQueryKey({
      columnFilters: JSON.stringify(softwareCatalogFilters("computer-system")), page: 1, pageSize: MACHINE_PAGE_SIZE,
      computerSystemStage: stage === "systems" ? "systems" : "accessories",
    }), { items: stage === "systems" ? [...COMPUTER_SYSTEM_ITEMS].reverse().map((itemNumber) => ({ ...part, itemNumber, description: `System ${itemNumber}` })) : [part],
      total: stage === "systems" ? 5 : 1, page: 1, pageSize: MACHINE_PAGE_SIZE });
    const later = QUOTE_LATER_STEPS.find((entry) => entry.id === "computer-system")!;
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client,
      children: createElement(Router, { ssrPath: "/quote/computer-system", ssrSearch: stage === "all" ? "?items=1" : stage === "systems" ? "?systems=1" : "",
        children: createElement(QuoteDraftProvider, {
          value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } },
          children: createElement(QuoteSoftwareStep, {
            step: "computer-system", priceList: "United States", priceListId: "us", storageError: false, quote,
            systemContext: context,
            navigationOverride: context ? { ...quoteStepNavigation(later, context.quoteType === "new-system" ? 1 : -2), title: later.title } : undefined,
          }),
        }),
      }),
    }));
    assert.match(html, /data-testid="quote-summary"/);
    if (stage !== "prompt") {
      assert.match(html, stage === "all" ? /Computer System Accessories/ : /Select Computer System/);
      assert.match(html, /data-testid="parts-computer-system"/);
      const rows = [...html.matchAll(/data-testid="software-part-([^"]+)"/g)].map((match) => match[1]);
      assert.deepEqual(rows, stage === "all" ? [part.itemNumber] : [...COMPUTER_SYSTEM_ITEMS]);
      for (const id of COMPUTER_SYSTEM_ITEMS) {
        if (stage === "all") assert.doesNotMatch(html, new RegExp(`data-testid="add-to-quote-${id}"`));
        else assert.match(html, new RegExp(`data-testid="add-to-quote-${id}"`));
      }
      assert.match(html, /\$500\.00/);
      assert.match(html, /Add to Proposal/);
      if (stage === "all") {
        assert.match(html, /Computer hardware/);
        assert.match(html, /data-testid="button-quote-back"[^>]*href="\/quote\/computer-system\?systems=1"[^>]*>.*Back to Computer System/);
        assert.match(html, /href="\/quote\/service-calibration"/);
      } else {
        assert.doesNotMatch(html, /Computer hardware|data-testid="button-quote-next"/);
        assert.match(html, /href="\/quote\/computer-system"/);
      }
    } else {
      assert.match(html, /Include Computer System\?/);
      assert.match(html, /data-testid="computer-system-yes"/);
      assert.match(html, /data-testid="computer-system-no"/);
      assert.doesNotMatch(html, /data-testid="parts-computer-system"|data-testid="button-quote-next"/);
      assert.match(html, context ? /href="\/quote\/software"/ : /href="\/quote\/software-license"/);
    }
    assert.equal(writes, 0, "Showing the prompt or grid must not add anything");
    client.clear();
  }
});

test("Select Computer System shows Next: Add Computer Accessories once a computer system is quoted", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const systems = COMPUTER_SYSTEM_ITEMS.map((itemNumber) => ({ ...part, itemNumber, description: `Computer ${itemNumber}` }));
  client.setQueryData(getListPartsQueryKey({ computerSystemStage: "systems", page: 1, pageSize: 50 }), {
    items: systems, total: systems.length, page: 1, pageSize: 50,
  });
  const quotedSystem: QuoteItem = {
    itemNumber: COMPUTER_SYSTEM_ITEMS[0], description: "Computer System",
    configurationCode: null, configurationName: null, quantity: 1, prices: part.gridPrices!,
    systemNumber: 2, source: softwareQuoteSource("computer-system", contexts[0]),
  };
  const quote = { items: [quotedSystem], activeSystemNumber: 2, add: () => true, remove: () => true, move: () => true,
    setQuantity: () => true, setDiscount: () => true, setPrice: () => true, error: null };
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/computer-system", ssrSearch: "?systems=1" },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
        createElement(QuoteSoftwareStep, { step: "computer-system", priceList: "United States", priceListId: "us",
          storageError: false, quote, systemContext: contexts[0], quoteTypeLabel: "New System" })))));
  assert.match(html, /data-testid="button-quote-next"[^>]*href="\/quote\/computer-system\?items=1"[^>]*>.*Next: Add Computer Accessories/);
  client.clear();
});

test("hardware source metadata survives reload and retains its path and System for Go to selection", () => {
  assert.deepEqual(sourceFromPart(part), { kind: "software", step: "computer-system" });
  for (const system of contexts) {
    const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description,
      configurationCode: null, configurationName: null, quantity: 2, prices: part.gridPrices!,
      ...(system?.quoteType === "new-system" ? { systemNumber: 3 } : {}),
      source: softwareQuoteSource("computer-system", system) };
    assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
  }
});

test("accessory Go to selection uses the accessories filter and skips the Yes/No prompt", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.equal(new URL(String(input), "https://example.test").searchParams.get("computerSystemStage"), "accessories");
    return new Response(JSON.stringify({ items: [part], total: 1, page: 1, pageSize: 200 }),
      { headers: { "Content-Type": "application/json" } });
  };
  try {
    for (const system of contexts) {
      const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description,
        configurationCode: null, configurationName: null, quantity: 1, prices: part.gridPrices!,
        source: softwareQuoteSource("computer-system", system) };
      const result = await resolveQuoteLineSource(line);
      const url = new URL(result.href, "https://example.test");
      assert.equal(url.pathname, "/quote/computer-system");
      assert.equal(url.searchParams.get("items"), "1");
      assert.equal(url.searchParams.get("item"), part.itemNumber);
      assert.deepEqual(result.source, line.source);
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("Go to selection for each computer system returns to the five-system stage in every path", async () => {
  const previousFetch = globalThis.fetch;
  try {
    for (const itemNumber of COMPUTER_SYSTEM_ITEMS) for (const system of contexts) {
      globalThis.fetch = async (input) => {
        assert.equal(new URL(String(input), "https://example.test").searchParams.get("computerSystemStage"), "systems");
        return new Response(JSON.stringify({ items: [{ ...part, itemNumber }], total: 1, page: 1, pageSize: 200 }),
          { headers: { "Content-Type": "application/json" } });
      };
      const line: QuoteItem = { itemNumber, description: part.description, configurationCode: null, configurationName: null,
        quantity: 2, prices: part.gridPrices!, source: softwareQuoteSource("computer-system", system) };
      const result = await resolveQuoteLineSource(line);
      const url = new URL(result.href, "https://example.test");
      assert.equal(url.pathname, "/quote/computer-system");
      assert.equal(url.searchParams.get("systems"), "1");
      assert.equal(url.searchParams.get("items"), null);
      assert.equal(url.searchParams.get("item"), itemNumber);
      assert.deepEqual(result.source, line.source);
    }
  } finally { globalThis.fetch = previousFetch; }
});
