import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { QuoteSourceStep } from "../src/components/quote-source-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { distributorFromCustomerGroup, etoRequestPayload, initialEtoValues, isWholeBudget, validateEtoForm } from "../src/lib/eto-request";

test("Distributor is Yes only for the REP customer group", () => {
  for (const group of ["REP", "rep", " Rep ", "REP - Representative"]) assert.equal(distributorFromCustomerGroup(group), "Yes", group);
  for (const group of ["", null, undefined, "DIST", "REPAIR", "END USER", "OEM"]) assert.equal(distributorFromCustomerGroup(group), "No", String(group));
});

test("the form needs the same fields and budget rule as the ETO app", () => {
  const empty = initialEtoValues({ customerName: "", distributor: null });
  assert.deepEqual(Object.keys(validateEtoForm(empty)).sort(), [
    "customDetails", "customerName", "distributor", "expectedDisplacement", "expectedForceRange",
    "machineType", "materials", "requestType", "resultsRequired", "specimenDimensions",
  ]);
  for (const ok of ["", "1000", "1000 - 2000", "1,000–2,000"]) assert.equal(isWholeBudget(ok), true, ok);
  for (const bad of ["10.5k", "1000-", "abc"]) assert.equal(isWholeBudget(bad), false, bad);

  const filled = { ...initialEtoValues({ customerName: " Acme Labs ", distributor: "Yes" }, { expectedForceUnit: "kN" }),
    requestType: "Load Frame", machineType: "ST", expectedForceRange: "0-50", expectedDisplacement: "500",
    materials: "Steel", specimenDimensions: "10 mm", resultsRequired: "UTS", customDetails: "Grips" };
  assert.deepEqual(validateEtoForm(filled), {});
  const payload = etoRequestPayload(filled);
  assert.equal(payload.customerName, "Acme Labs");
  assert.equal(payload.expectedForceUnit, "kN");
  assert.equal(payload.budgetRange, undefined, "empty optional fields are left out");
  assert.equal("quoteNumber" in payload, false, "the server always uses the proposal number");
});

test("the start page's ETO card is active and opens the ETO form instead of a configurator page", () => {
  const quote = {
    items: [], error: null, activeSystemNumber: null, ensureSystem: () => true, startAnotherSystem: () => true,
    activateSystem: () => true, add: () => true, remove: () => true, move: () => true,
    setQuantity: () => true, setPrice: () => true, setDiscount: () => true,
  } as unknown as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(Router, { ssrPath: "/quote/source" },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } as never },
        createElement(QuoteSourceStep, { priceList: "United States · USD", priceListId: "us", storageError: false, onChoose: () => {} })))));
  const card = html.match(/<button\b[^>]*data-testid="option-quote-source-eto"[^>]*>/)?.[0] ?? "";
  assert.ok(card, "ETO card is a button");
  assert.doesNotMatch(card, /disabled/);
  assert.doesNotMatch(html, /Coming Soon/);
  assert.match(html, /Fill in here and submit to ART/);
  assert.doesNotMatch(html, /href="\/quote\/eto"/);
});
