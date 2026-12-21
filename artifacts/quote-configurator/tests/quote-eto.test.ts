import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QuoteEtoStep, QuoteTypeStep, QUOTE_TYPES } from "../src/components/quote-type-step";
import { QuoteSourceStep } from "../src/components/quote-source-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { quoteTypeStartHref } from "../src/lib/quote-steps";
import { createServiceQuoteItem, SERVICE_OPTIONS } from "../src/lib/quote-services";

const context = { quoteType: "eto", classification1: "MFI", classification3: null } as const;
const service = createServiceQuoteItem(SERVICE_OPTIONS[0], context);

test("New ETO Request opens the deferred-details screen with Back and the existing quote preview, but no next or machine choices", () => {
  assert.equal(QUOTE_TYPES.find((type) => type.id === "eto")?.label, "New ETO Request");
  assert.equal(quoteTypeStartHref("eto"), "/quote/eto");
  const quote: ReturnType<typeof useQuoteItems> = {
    items: [service], error: null, activeSystemNumber: null, ensureSystem: () => true,
    startAnotherSystem: () => true, activateSystem: () => true,
    add: () => true, remove: () => true, move: () => true,
    setQuantity: () => true, setPrice: () => true, setDiscount: () => true,
  };
  const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/quote/eto" },
    createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } } },
      createElement(QuoteEtoStep, { priceList: "United States · USD", storageError: false }))));
  assert.doesNotMatch(html, /Step \d{2}/);
  assert.match(html, /New ETO Request/);
  assert.match(html, /placeholder-eto/);
  assert.match(html, /Details to be defined/i);
  assert.match(html, /href="\/quote\/source"/);
  assert.match(html, /quote-summary/);
  assert.match(html, new RegExp(service.itemNumber));
  assert.doesNotMatch(html, /button-quote-next|option-sc1-|option-sc3-|Machine Item Numbers|Sales Classification/);
  assert.deepEqual(quote.items, [service]);
  for (const kind of ["new", "template-create"] as const) {
    const render = (child: ReturnType<typeof createElement>) => renderToStaticMarkup(
      createElement(Router, { ssrPath: "/quote/source" },
        createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind } } }, child)));
    const source = render(createElement(QuoteSourceStep, { priceList: "United States · USD", storageError: false, onChoose: () => {} }));
    assert.doesNotMatch(source, /Step \d{2}/);
    assert.match(source, /Create a New ETO Request/);
    assert.deepEqual([...source.matchAll(/data-testid="option-quote-source-([^"]+)"/g)].map((match) => match[1]),
      ["new", "template", "previous", "eto"]);
    const sourceLinks = [...source.matchAll(/<a\b[^>]*data-testid="option-quote-source-[^"]+"[^>]*>/g)]
      .map((match) => match[0].match(/href="([^"]+)"/)?.[1]);
    assert.deepEqual(sourceLinks, ["/quote/type", "/quote/template", "/quote/previous"]);
    // Without a price list the ETO card cannot save the proposal, so it stays inactive here;
    // with one it opens the ETO Request app (see eto-request.test.ts).
    assert.match(source, /<button\b[^>]*disabled[^>]*data-testid="option-quote-source-eto"/);
    assert.doesNotMatch(source, /href="\/quote\/eto"/);
    assert.doesNotMatch(source, /data-testid="button-quote-review"/);
    const types = render(createElement(QuoteTypeStep, { priceList: "United States · USD", storageError: false, onChoose: () => {} }));
    assert.doesNotMatch(types, /option-quote-type-eto/);
    assert.match(types, /option-quote-type-new-system/);
    assert.match(types, /option-quote-type-software/);
    assert.deepEqual([...types.matchAll(/data-testid="option-quote-type-([^"]+)"/g)].map((match) => match[1]),
      ["new-system", "tooling-accessories", "software"]);
  }
});

test("existing ETO machine, software and service lines remain readable and return to the deferred screen without catalog requests", async () => {
  const items: QuoteItem[] = [
    service,
    { ...service, itemNumber: "10011120", source: { ...context, kind: "machine" } },
    { ...service, itemNumber: "21001197", source: { kind: "software", system: context } },
  ];
  const raw = JSON.stringify(items);
  assert.deepEqual(parseQuoteItems(raw), items);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("ETO placeholders must not require a catalog fetch"); };
    for (const item of items) {
      const target = await resolveQuoteLineSource(item);
      assert.equal(target.href, "/quote/eto");
      assert.deepEqual(target.source, item.source);
    }
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(JSON.stringify(items), raw);
});
