import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { QuoteToolingStep } from "../src/components/quote-tooling-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { EXTENSOMETER_PAGES, extensometerSelectionHref } from "../src/lib/quote-tooling";
import { parseQuoteItems, type QuoteItem, type QuoteItemSource } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { PLACEMENT_STEPS } from "../src/lib/part-placements";

const part: PartSummary = {
  itemNumber: "99-994-0600/00", description: "Laser extensometer", salesUnit: "ea",
  salesClassification1: "Extmtr", salesClassification2: "LASER", salesClassification3: "Misc",
  itemCategory: "Instrument", itemCommGroup: null, testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: null, varyingPriceRegions: [],
  gridPrices: { unitedStates: 300, southAmerica: 350, europeAsia: 280, europeAsiaCurrency: "GBP", china: null },
};
const sourceFor = (page: typeof EXTENSOMETER_PAGES[number]["id"]): QuoteItemSource => ({
  kind: "tooling", group: "extensometers", page,
  system: { quoteType: "tooling-accessories", classification1: null, classification3: null },
});
const lineFor = (source: QuoteItemSource): QuoteItem => ({
  itemNumber: part.itemNumber, description: part.description, configurationCode: null,
  configurationName: null, quantity: 2, prices: part.gridPrices!, systemNumber: null, source,
});

const vectorPartB080Optical: PartSummary = {
  ...part, itemNumber: "99-993-0002/B0", description: "Vector Extensometer B80",
  salesClassification1: "Vector", salesClassification2: "OpticalExt", salesClassification3: "B080",
  configurationCount: 2,
};
const vectorPartB080Accessory: PartSummary = {
  ...part, itemNumber: "16-IM005034-01", description: "Vector B80 stamp",
  salesClassification1: "Vector", salesClassification2: "Accessory", salesClassification3: "B080",
};
const vectorPartU070: PartSummary = {
  ...part, itemNumber: "99-993-0004/A0", description: "Vector U70",
  salesClassification1: "Vector", salesClassification2: "OpticalExt", salesClassification3: "U070",
};
const vectorPartU200: PartSummary = {
  ...part, itemNumber: "99-993-0000/A0", description: "Vector U200",
  salesClassification1: "Vector", salesClassification2: "OpticalExt", salesClassification3: "U200",
};
const vectorPartUvx3d: PartSummary = {
  ...part, itemNumber: "99-993-1010/A0", description: "UVX3D System",
  salesClassification1: "Vector", salesClassification2: "OpticalExt", salesClassification3: "UVX3D",
};
const vectorPartBracket: PartSummary = {
  ...part, itemNumber: "99-1014102", description: "Vector Mounting Bracket",
  salesClassification1: "Vector", salesClassification2: "Fixings", salesClassification3: "Bracket",
};
const vectorPartMisc: PartSummary = {
  ...part, itemNumber: "99-993-9940/00", description: "Vector cable adaptor",
  salesClassification1: "Vector", salesClassification2: "SignalCond", salesClassification3: "Misc",
};

function screen(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  for (const page of EXTENSOMETER_PAGES) {
    client.setQueryData(getListPartsQueryKey({
      columnFilters: "{}", toolingGroup: "extensometers", toolingPage: page.id, page: 1, pageSize: 50,
    }), { items: [part], total: 1, page: 1, pageSize: 50 });
  }
  client.setQueryData(getListPartsQueryKey({
    toolingGroup: "extensometers", toolingPage: "vector", page: 1, pageSize: 200,
  }), {
    items: [vectorPartMisc, vectorPartBracket, vectorPartUvx3d, vectorPartU200, vectorPartU070, vectorPartB080Optical],
    total: 6, page: 1, pageSize: 200,
  });
  client.setQueryData(getListPartsQueryKey({
    columnFilters: JSON.stringify({ salesClassification3: "=B080", salesClassification2: "=OpticalExt" }),
    toolingGroup: "extensometers", toolingPage: "vector", page: 1, pageSize: 50,
  }), { items: [vectorPartB080Optical], total: 1, page: 1, pageSize: 50 });
  client.setQueryData(getListPartsQueryKey({
    columnFilters: JSON.stringify({ salesClassification3: "=B080", salesClassification2: "!=OpticalExt" }),
    toolingGroup: "extensometers", toolingPage: "vector", page: 1, pageSize: 50,
  }), { items: [vectorPartB080Accessory], total: 1, page: 1, pageSize: 50 });
  client.setQueryData(getListPartsQueryKey({
    columnFilters: JSON.stringify({ salesClassification3: "=Bracket" }),
    toolingGroup: "extensometers", toolingPage: "vector", page: 1, pageSize: 50,
  }), { items: [vectorPartBracket], total: 1, page: 1, pageSize: 50 });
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

test("Tooling Only root retains Chambers&Furnaces and adds Extensometers with exactly six Page choices", () => {
  assert.match(screen(""), /data-testid="tooling-option-extensometers"/);
  assert.match(screen(""), /data-testid="tooling-option-chambers-furnaces"/);
  const html = screen("?group=extensometers");
  const renderedIds = [...html.matchAll(/data-testid="tooling-extensometers-([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(renderedIds, ["vector", "clip-on", "laser", "long-travel", "other-extensometers", "misc-accs"]);
  for (const page of EXTENSOMETER_PAGES) assert.ok(html.includes(page.label));
  assert.doesNotMatch(html, /data-testid="parts-tooling/);
  assert.match(html, /href="\/quote\/tooling-accessories"/);
});

test("all six Extensometer Page screens show live catalog rows or Vector SC3 options with Back/Next controls", () => {
  for (const page of EXTENSOMETER_PAGES) {
    const html = screen(`?group=extensometers&section=${page.id}`);
    if (page.id === "vector") {
      const vectorOrder = [...html.matchAll(/data-testid="tooling-extensometers-vector-([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(vectorOrder, ["B080", "U070", "U200", "UVX3D", "Bracket", "Misc"]);
      assert.match(html, /Back to Extensometers/);
      const opticalHtml = screen("?group=extensometers&section=vector&sc3=B080");
      assert.ok(opticalHtml.includes('data-testid="parts-tooling-extensometers-vector-B080-optical"'));
      assert.match(opticalHtml, /99-993-0002\/B0/);
      assert.match(opticalHtml, /data-testid="button-software-configs-99-993-0002\/B0"/);
      assert.match(opticalHtml, /2 configs/);
      assert.match(opticalHtml, /Back to Vector/);
      assert.match(opticalHtml, /href="\/quote\/tooling-accessories\?group=extensometers&amp;section=vector&amp;sc3=B080&amp;stage=accessories"/);
      const accessoriesHtml = screen("?group=extensometers&section=vector&sc3=B080&stage=accessories");
      assert.ok(accessoriesHtml.includes('data-testid="parts-tooling-extensometers-vector-B080-accessories"'));
      assert.match(accessoriesHtml, /16-IM005034-01/);
      assert.match(accessoriesHtml, /Back to B080/);
      assert.match(accessoriesHtml, /href="\/quote\/software"/);
      const bracketHtml = screen("?group=extensometers&section=vector&sc3=Bracket");
      assert.ok(bracketHtml.includes('data-testid="parts-tooling-extensometers-vector-Bracket"'));
      assert.match(bracketHtml, /99-1014102/);
      assert.match(bracketHtml, /Back to Vector/);
      continue;
    }
    assert.ok(html.includes(`data-testid="parts-tooling-extensometers-${page.id}"`));
    assert.match(html, /99-994-0600\/00/);
    assert.match(html, /\$300\.00/);
    assert.match(html, /Add to Proposal/);
    assert.match(html, /href="\/quote\/software"/);
    assert.match(html, /href="\/quote\/tooling-accessories\?group=extensometers"/);
  }
  assert.doesNotMatch(screen("?group=extensometers&section=unknown"), /data-testid="parts-tooling/);
  assert.doesNotMatch(screen("?section=laser"), /data-testid="parts-tooling/);
});

test("every Extensometer Page survives draft parsing without dropping quantities, prices or source; invalid sources fail", () => {
  for (const page of EXTENSOMETER_PAGES) {
    const line = lineFor(sourceFor(page.id));
    assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...line.source, page: "unknown" } }])));
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { ...line.source,
      system: { quoteType: "new-system", classification1: null, classification3: null } } }])));
  }
});

test("Go to selection restores every Extensometer Page, including encoded slashes and pagination", async () => {
  const previousFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ items: [...Array.from({ length: 50 }, (_, i) => ({ ...part, itemNumber: `other-${i}` })), part],
      total: 51, page: 1, pageSize: 200 }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    for (const page of EXTENSOMETER_PAGES) {
      const result = await resolveQuoteLineSource(lineFor(sourceFor(page.id)));
      const url = new URL(result.href, "https://example.test");
      assert.ok(result.href.startsWith(extensometerSelectionHref(page.id)));
      assert.equal(url.searchParams.get("section"), page.id);
      assert.equal(url.searchParams.get("item"), part.itemNumber);
      assert.equal(url.searchParams.get("page"), "2");
      const request = new URL(requests.at(-1)!, "https://example.test");
      assert.equal(request.searchParams.get("toolingGroup"), "extensometers");
      assert.equal(request.searchParams.get("toolingPage"), page.id);
      assert.equal(request.searchParams.get("category"), null);
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("Extensometer location options match all six Page choices, only at Tooling Only Step 01", () => {
  const steps = PLACEMENT_STEPS["tooling-only"].filter((step) => step.id.startsWith("tooling-extensometers-"));
  assert.equal(steps.length, 6);
  for (const page of EXTENSOMETER_PAGES) assert.ok(steps.some((step) =>
    step.id === `tooling-extensometers-${page.id}` && step.number === 1 && step.label === `Extensometers · ${page.label}`));
  for (const path of ["new-system", "software-only"] as const) {
    assert.ok(PLACEMENT_STEPS[path].every((step) => !step.id.startsWith("tooling-extensometers-")));
  }
});
