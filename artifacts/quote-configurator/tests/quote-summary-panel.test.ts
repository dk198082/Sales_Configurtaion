import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { addQuoteItem, type QuoteItem, type PriceListId } from "../src/lib/quote-items";
import { SERVICE_OPTIONS, createServiceQuoteItem } from "../src/lib/quote-services";

const item: QuoteItem = {
  itemNumber: "02002300", description: "Configured Machine", configurationCode: "110V",
  configurationName: "Machine configuration", quantity: 1,
  prices: { unitedStates: 10, southAmerica: 11, europeAsia: 12, europeAsiaCurrency: "GBP", china: null },
};
const render = (items: QuoteItem[], priceListId: PriceListId | null = "us", error: string | null = null) =>
  renderToStaticMarkup(createElement(QuoteSummaryPanel, { items, priceListId, error, onRemove: () => true, onMove: () => true, onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true }));

test("summary renders live lines and new quantities from the existing draft merge", () => {
  const original = [item];
  const updated = addQuoteItem(original, { ...item, quantity: 2 });
  const html = render(updated);
  assert.match(html, /Configured Machine/);
  assert.match(html, /110V/);
  assert.match(html, /quote-summary-quantity[^>]*>3</);
  assert.match(html, /\$30\.00/);
  assert.ok(html.indexOf('data-testid="quote-summary-totals"') < html.indexOf('data-testid="quote-summary-line"'));
  const lineHtml = html.match(/<li\b.*?<\/li>/s)![0];
  assert.doesNotMatch(lineHtml, /\$10\.00/);
  assert.equal((lineHtml.match(/\$30\.00/g) ?? []).length, 1);
  assert.match(lineHtml, /Go to selection/);
  assert.match(lineHtml, /Move up/);
  assert.match(lineHtml, /Move down/);
  assert.match(lineHtml, /Remove/);
  assert.match(lineHtml, /Change quantity for 02002300 configuration 110V/);
  assert.ok(lineHtml.indexOf('data-testid="quote-summary-line-total"') < lineHtml.indexOf('data-testid="quote-summary-quantity"'));
  assert.match(lineHtml, /flex-col items-end/);
  assert.equal((html.match(/data-testid="quote-summary-line"/g) ?? []).length, 1);
  assert.equal(original[0].quantity, 1);
  assert.match(render([]), /No lines yet/);
});

test("changing price lists rerenders both line prices and totals", () => {
  const items = [item];
  assert.match(render(items, "us"), /\$10\.00/);
  assert.doesNotMatch(render(items, "us").replace(/<[^>]*>/g, ""), /\bUSD\b/);
  const euro = render(items, "eu-asia");
  assert.match(euro, /£12\.00/);
  assert.doesNotMatch(euro.replace(/<[^>]*>/g, ""), /\bGBP\b/);
  assert.match(euro, /quote-summary-total-GBP/);
  assert.doesNotMatch(euro, /quote-summary-total-USD/);
  assert.match(render(items, "cn"), /Total unavailable/);
});

test("mixed-currency totals remain separate and missing prices are explicit", () => {
  const html = render([item, { ...item, configurationCode: "220V", prices: { ...item.prices, europeAsiaCurrency: "USD" } }], "eu-asia");
  assert.match(html, /quote-summary-total-GBP/);
  assert.match(html, /quote-summary-total-USD/);
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ""), /\b(?:USD|GBP)\b/);
  const missing = render([item], "cn");
  assert.match(missing, /Unpriced/);
  assert.match(missing, /no price/);
  assert.doesNotMatch(missing, /quote-summary-total-CNY/);
});

test("pricing waits for a price list and storage failures are not disguised as empty quotes", () => {
  const pending = render([item], null);
  assert.match(pending, /Choose a price list to display pricing/);
  assert.doesNotMatch(pending, /quote-summary-total/);
  assert.match(pending, /02002300/);
  const error = render([], "us", "Saved quote items could not be read.");
  assert.match(error, /role="alert"/);
  assert.match(error, /Saved quote items could not be read/);
  assert.doesNotMatch(error, /No lines yet/);
});

test("only service prices are editable in Quote Preview, retaining line totals and quantity", () => {
  const service = { ...createServiceQuoteItem(SERVICE_OPTIONS[0]), quantity: 3,
    prices: { ...item.prices, unitedStates: 1000 } };
  const html = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: [item, service], priceListId: "us", error: null,
    onRemove: () => true, onMove: () => true, onOpenSource: async () => {},
    onSetQuantity: () => true, onSetDiscount: () => true, onSetPrice: () => true,
  }));
  assert.match(html, new RegExp(`Change service price for ${service.itemNumber}`));
  assert.doesNotMatch(html, /Change service price for 02002300/);
  assert.match(html, /title="Change service unit price"/);
  assert.match(html, /\$3,000\.00/);
  assert.match(html, /quote-summary-quantity[^>]*>3</);
});
