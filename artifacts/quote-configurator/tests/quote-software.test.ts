import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getListPartsQueryKey, type PartSummary } from "@workspace/api-client-react";
import { QuoteSoftwareStep } from "../src/components/quote-software-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { SOFTWARE_STEPS, SOFTWARE_CATALOG_CLASSIFICATIONS, isSoftwareStep, softwareStepNavigation, softwareCatalogFilters } from "../src/lib/quote-software";
import { QUOTE_LATER_STEPS, quoteStepNavigation } from "../src/lib/quote-steps";
import { MACHINE_PAGE_SIZE, sourceFromPart, softwareQuoteSource, resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";

const catalogPart = (itemNumber: string, classification3: string): PartSummary => ({
  itemNumber, description: `Software item ${itemNumber}`, salesUnit: "ea",
  salesClassification1: "Software", salesClassification2: "Horizon", salesClassification3: classification3,
  itemCommGroup: null, itemCategory: "Software", testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: null,
  gridPrices: { unitedStates: 294, southAmerica: 294, europeAsia: 208, europeAsiaCurrency: "GBP", china: null },
  varyingPriceRegions: [],
});

test("Software Only includes Libraries and AFMs as extensions of step 01 with reciprocal navigation", () => {
  assert.equal(softwareStepNavigation("software-license").next, "/quote/software-libraries");
  assert.deepEqual(softwareStepNavigation("software-libraries"), {
    number: 1, title: "Add Libraries", back: "/quote/software-license",
    next: "/quote/software-afms", nextTitle: "Add AFMs",
  });
  assert.deepEqual(softwareStepNavigation("software-afms"), {
    number: 1, title: "Add AFMs", back: "/quote/software-libraries",
    next: "/quote/computer-system", nextTitle: "Include Computer System?",
  });
  assert.equal(softwareStepNavigation("service-calibration").back, "/quote/computer-system");
  assert.equal(softwareStepNavigation("service-calibration").next, "/quote/order-details");
  assert.equal(softwareStepNavigation("service-calibration").number, 3);
  assert.equal(softwareStepNavigation("order-details").back, "/quote/service-calibration");
  assert.equal(softwareStepNavigation("review").number, 5);
  assert.deepEqual(SOFTWARE_STEPS.map((step) => softwareStepNavigation(step.id).number), [1, 1, 1, 2, 3, 4, 5]);
  for (const step of SOFTWARE_STEPS) assert.ok(isSoftwareStep(step.id));
  assert.equal(isSoftwareStep("unknown"), false);
});

test("New System and Software Only share the same software stage sequence with path-specific navigation", () => {
  const first = QUOTE_LATER_STEPS.findIndex((step) => step.id === "software");
  const end = QUOTE_LATER_STEPS.findIndex((step) => step.id === "service-calibration");
  const shared = QUOTE_LATER_STEPS.slice(first, end);
  const only = SOFTWARE_STEPS.slice(0, SOFTWARE_STEPS.findIndex((step) => step.id === "service-calibration"));
  assert.equal(shared[0]!.title, "Include Software?");
  assert.equal(only[0]!.title, "Select Software");
  assert.deepEqual(shared.slice(1).map((step) => step.title), only.slice(1).map((step) => step.title));
  assert.deepEqual(shared.map((step) => step.id === "software" ? "software-license" : step.id), only.map((step) => step.id));
  assert.deepEqual(shared.map((step) => quoteStepNavigation(step, 1).number), [5, 5, 5, 6]);
  assert.equal(quoteStepNavigation(shared[0], 1).back, "/quote/tooling-accessories");
  assert.equal(quoteStepNavigation(shared[1], 1).back, "/quote/software");
  assert.equal(quoteStepNavigation(shared[2], 1).next, "/quote/computer-system");
  assert.equal(quoteStepNavigation(shared[3], 1).next, "/quote/service-calibration");
  const service = QUOTE_LATER_STEPS.find((step) => step.id === "service-calibration")!;
  assert.equal(quoteStepNavigation(service, 1).back, "/quote/computer-system");
  assert.equal(quoteStepNavigation(service, 1).number, 7);
});

test("both catalog steps render their filtered products, prices, Add to Quote, shared preview and Next links", () => {
  const quote = { items: [], error: null, add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setPrice: () => true, setDiscount: () => true };
  for (const step of ["software-libraries", "software-afms"] as const) for (const system of [false, true]) {
    const systemStep = QUOTE_LATER_STEPS.find((entry) => entry.id === step)!;
    const systemNavigation = { ...quoteStepNavigation(systemStep, 1), title: systemStep.title };
    const next = (system ? systemNavigation : softwareStepNavigation(step)).next!;
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } });
    const part = catalogPart(step === "software-libraries" ? "21001197H-L1" : "21001197H-AFM1", SOFTWARE_CATALOG_CLASSIFICATIONS[step]);
    const params = { columnFilters: JSON.stringify(softwareCatalogFilters(step)), page: 1, pageSize: MACHINE_PAGE_SIZE };
    const items = step === "software-afms"
      ? [10, 1, 11, 9, 2].map((number) => catalogPart(`21001197H-AFM${number}`, "Horiz-AFM"))
      : [part];
    client.setQueryData(getListPartsQueryKey(params), { items, total: items.length, page: 1, pageSize: MACHINE_PAGE_SIZE });
    const screen = createElement(QuoteDraftProvider, {
      value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } },
      children: createElement(QuoteSoftwareStep, {
        step, quote, priceList: "United States · USD", priceListId: "us", storageError: false,
        navigationOverride: system ? systemNavigation : undefined,
        quoteTypeLabel: system ? "New System" : "Software Only",
        systemContext: system ? { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } : undefined,
      }),
    });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, {
      client, children: createElement(Router, { ssrPath: `/quote/${step}`, children: screen }),
    }));
    assert.match(html, new RegExp(`data-testid="parts-${step}"`));
    assert.ok(html.indexOf('data-testid="button-quote-next"') < html.indexOf(`data-testid="parts-${step}"`));
    assert.equal((html.match(/data-testid="button-quote-next"/g) ?? []).length, 1);
    assert.ok(html.includes(part.itemNumber));
    assert.match(html, /Add to Proposal/);
    assert.match(html.replace(/<[^>]*>/g, ""), /\$294\.00\s*USD/);
    assert.doesNotMatch(html, /Details to be defined/);
    assert.match(html, /data-testid="quote-summary"/);
    assert.ok(html.includes(`href="${next}"`));
    assert.doesNotMatch(html, /option-software-single-machine/);
    assert.doesNotMatch(html, /text-quote-type|text-quote-sc3/);
    if (step === "software-afms") {
      const numbers = [...html.matchAll(/data-testid="software-part-21001197H-AFM(\d+)"/g)].map((match) => Number(match[1]));
      assert.deepEqual(numbers, [1, 2, 9, 10, 11]);
    }
    client.clear();
  }
});

test("software source metadata preserves New System context without breaking existing Software Only drafts", async () => {
  const context = { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } as const;
  const part = catalogPart("21001197", "Horiz-SW");
  const base: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: "PP8",
    configurationName: "Software", quantity: 1, prices: part.gridPrices! };
  for (const step of ["software-license", "software-libraries", "software-afms", "computer-system"] as const) {
    const source = softwareQuoteSource(step, context);
    assert.deepEqual(parseQuoteItems(JSON.stringify([{ ...base, source }]))[0].source, source);
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...base, source: { ...source, system: { quoteType: "new-system" } } }])));
  }
  const systemLine = { ...base, source: softwareQuoteSource("software-license", context) };
  const systemTarget = await resolveQuoteLineSource(systemLine);
  assert.equal(new URL(systemTarget.href, "https://example.test").pathname, "/quote/software");
  assert.deepEqual(systemTarget.source, systemLine.source);
  const legacy = { ...base, source: { kind: "software" } as const };
  assert.deepEqual(parseQuoteItems(JSON.stringify([legacy])), [legacy]);
  assert.equal(new URL((await resolveQuoteLineSource(legacy)).href, "https://example.test").pathname, "/quote/software-license");
});

test("Library and AFM filters use SC3 alone without Machine, SC1, license or price restrictions", () => {
  assert.deepEqual(softwareCatalogFilters("software-libraries"), { salesClassification3: "=Horiz-LIB" });
  assert.deepEqual(softwareCatalogFilters("software-afms"), { salesClassification3: "=Horiz-AFM" });
});

test("catalog lines retain their specific Software Only selection step across reloads", () => {
  for (const step of ["software-libraries", "software-afms"] as const) {
    const part = catalogPart("21001197H-example", SOFTWARE_CATALOG_CLASSIFICATIONS[step]);
    const source = sourceFromPart(part);
    assert.deepEqual(source, { kind: "software", step });
    const line: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: null,
      configurationName: null, quantity: 2, prices: part.gridPrices!, source };
    assert.deepEqual(parseQuoteItems(JSON.stringify([line])), [line]);
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line, source: { kind: "software", step: "review" } }])));
  }
  assert.deepEqual(sourceFromPart(catalogPart("21001198", "Horiz-SW")), { kind: "software" });
});
