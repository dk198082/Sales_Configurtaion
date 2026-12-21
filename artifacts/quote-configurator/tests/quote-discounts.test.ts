import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDiscountForm } from "../src/components/quote-discount-form";
import { QuoteItems } from "../src/components/quote-items";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { parseQuoteDiscount, quoteLinePricing, quoteDiscountError } from "../src/lib/quote-discounts";
import { addQuoteItem, moveQuoteItem, parseQuoteItems, quoteItemKey, setQuoteItemDiscount, setQuoteItemQuantity, type QuoteItem } from "../src/lib/quote-items";
import { summarizeQuote } from "../src/lib/quote-summary";

const line = (quantity = 3): QuoteItem => ({
  itemNumber: "10011120", description: "Configured machine", configurationCode: "110V", configurationName: "Standard",
  quantity, prices: { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null },
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
});

test("discount inputs accept zero, 100 percent and two-decimal amounts, not invalid or excessive percentages", () => {
  assert.deepEqual(parseQuoteDiscount("percent", "10.25", "USD"), { type: "percent", value: 10.25 });
  assert.deepEqual(parseQuoteDiscount("percent", "100.00", "USD"), { type: "percent", value: 100 });
  assert.deepEqual(parseQuoteDiscount("amount", ".50", "GBP"), { type: "amount", value: 0.5, currency: "GBP" });
  for (const type of ["percent", "amount"] as const) {
    assert.equal(parseQuoteDiscount(type, "0", "USD").value, 0);
    for (const text of ["", "-1", "1.234", "1e2", "NaN", "Infinity", "10%"]) {
      assert.throws(() => parseQuoteDiscount(type, text, "USD"));
    }
  }
  assert.throws(() => parseQuoteDiscount("percent", "100.01", "USD"));
});

test("percentage and amount-per-quantity discounts use net prices consistently in line and quote totals", () => {
  const item = line();
  const percent = { ...item, discount: parseQuoteDiscount("percent", "10", "USD") };
  const amount = { ...item, discount: parseQuoteDiscount("amount", "15", "USD") };
  assert.equal(quoteLinePricing(percent, "unitedStates").unitPrice, 90);
  assert.equal(quoteLinePricing(percent, "unitedStates").lineTotal, 270);
  assert.equal(quoteLinePricing(amount, "unitedStates").unitPrice, 85);
  assert.equal(quoteLinePricing(amount, "unitedStates").lineTotal, 255);
  assert.deepEqual(summarizeQuote([percent, amount], "unitedStates").currencyTotals, [{ currency: "USD", amount: 525 }]);
  const quantity = setQuoteItemQuantity([amount], amount, 4);
  assert.equal(quoteLinePricing(quantity[0], "unitedStates").lineTotal, 340);
  assert.deepEqual(quantity[0].discount, amount.discount);
  const free = { ...item, discount: parseQuoteDiscount("percent", "100", "USD") };
  assert.equal(quoteLinePricing(free, "unitedStates").lineTotal, 0);
  assert.equal(summarizeQuote([free], "unitedStates").unpricedLines, 0);
  assert.deepEqual(summarizeQuote([free], "unitedStates").currencyTotals, [{ currency: "USD", amount: 0 }]);
});

test("round percentage discount to cents per unit before multiplying by quantity", () => {
  const item = line(3);
  item.prices.unitedStates = 89.95;
  item.discount = { type: "percent", value: 10 };
  assert.equal(quoteLinePricing(item, "unitedStates").unitPrice, 80.95);
  assert.equal(quoteLinePricing(item, "unitedStates").lineTotal, 242.85);
  assert.equal(summarizeQuote([item], "unitedStates").currencyTotals[0].amount, 242.85);
});

test("amount discounts never convert currencies or silently create negative totals after repricing", () => {
  const item = { ...line(), discount: parseQuoteDiscount("amount", "90", "USD") };
  assert.equal(quoteLinePricing(item, "unitedStates").lineTotal, 30);
  assert.match(quoteLinePricing(item, "europeAsia").problem!, /not converted/);
  assert.deepEqual(summarizeQuote([item], "europeAsia"), { totalQuantity: 3, unpricedLines: 1, currencyTotals: [] });
  const repriced = { ...item, prices: { ...item.prices, unitedStates: 50 } };
  assert.match(quoteLinePricing(repriced, "unitedStates").problem!, /cannot exceed/);
  assert.equal(quoteLinePricing(repriced, "unitedStates").lineTotal, null);
  assert.equal(quoteLinePricing(item, "china").lineTotal, null);
  assert.match(quoteDiscountError({ type: "amount", value: 101, currency: "USD" }, 100, "USD")!, /cannot exceed/);
  assert.equal(quoteDiscountError({ type: "amount", value: 100, currency: "USD" }, 100, "USD"), null);
});

test("editing a discount retains line identity, quantity, prices, order and source without mutating inputs", () => {
  const items = [line(), { ...line(), configurationCode: "220V" }];
  const before = JSON.stringify(items);
  const discounted = setQuoteItemDiscount(items, items[0], "unitedStates", { type: "percent", value: 25 });
  assert.equal(JSON.stringify(items), before);
  assert.equal(quoteItemKey(discounted[0]), quoteItemKey(items[0]));
  assert.equal(discounted[0].quantity, 3);
  assert.equal(discounted[0].prices, items[0].prices);
  assert.equal(discounted[0].source, items[0].source);
  assert.equal(discounted[1], items[1]);
  assert.throws(() => setQuoteItemDiscount(items, items[0], "unitedStates", { type: "amount", value: 101, currency: "USD" }));
  assert.throws(() => setQuoteItemDiscount([], items[0], "unitedStates", { type: "percent", value: 10 }));
  assert.deepEqual(parseQuoteItems(JSON.stringify(discounted)), discounted);
  assert.deepEqual(parseQuoteItems(JSON.stringify(items)), items);
});

test("same part with different discounts keeps separate stable lines; identical discounts alone merge", () => {
  const first = { ...line(1), discount: parseQuoteDiscount("percent", "10", "USD") };
  const second = { ...line(2), discount: parseQuoteDiscount("percent", "20", "USD") };
  const amount = { ...line(1), discount: parseQuoteDiscount("amount", "10", "USD") };
  let items = addQuoteItem(addQuoteItem([first], second), amount);
  assert.equal(items.length, 3);
  assert.equal(new Set(items.map(quoteItemKey)).size, 3);
  const secondKey = quoteItemKey(items[1]);
  const thirdKey = quoteItemKey(items[2]);
  items = addQuoteItem(items, { ...line(4), discount: { value: 10, type: "percent" } });
  assert.deepEqual(items.map((entry) => entry.quantity), [5, 2, 1]);
  assert.deepEqual(items.map((entry) => entry.discount?.value), [10, 20, 10]);
  items = setQuoteItemDiscount(items, items[1], "unitedStates", { type: "percent", value: 10 });
  assert.equal(quoteItemKey(items[1]), secondKey);
  assert.equal(quoteItemKey(items[2]), thirdKey);
  assert.equal(items.length, 3);
  assert.equal(quoteItemKey(moveQuoteItem(items, items[2], -1)[1]), thirdKey);
  assert.deepEqual(parseQuoteItems(JSON.stringify(items)), items);
  const zero = addQuoteItem([line(1)], { ...line(2), discount: { type: "amount", value: 0, currency: "USD" } });
  assert.equal(zero.length, 1);
  assert.equal(zero[0].quantity, 3);
});

test("invalid saved discounts or duplicate line identities cannot overwrite an older draft", () => {
  for (const discount of [{ type: "percent", value: 101 }, { type: "percent", value: -1 }, { type: "amount", value: 1 }, { type: "other", value: 1 }]) {
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line(), discount }])));
  }
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line(), lineId: "" }])));
  assert.throws(() => parseQuoteItems(JSON.stringify([line(), line()])));
});

test("shared discount form offers two modes and currency-safe entry with no spinner input", () => {
  const props = { currency: "USD", unitPrice: 100, onSave: () => true, onCancel: () => {} };
  const html = renderToStaticMarkup(createElement(QuoteDiscountForm, props));
  assert.match(html, /Percent \(%\)/);
  assert.match(html, /Amount per quantity \(USD\)/);
  assert.match(html, /value="0"/);
  assert.doesNotMatch(html, /type="number"/);
  assert.match(html, /input-discount-value/);
  const stale = renderToStaticMarkup(createElement(QuoteDiscountForm, { ...props, discount: { type: "amount", value: 10, currency: "GBP" }, compact: true }));
  assert.match(stale, /value=""/);
  assert.match(stale, /currencies are not converted/);
});

test("preview and Review Quote display the same discounted total and explicit discount controls", () => {
  const item = { ...line(2), discount: parseQuoteDiscount("percent", "25", "USD") };
  const html = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: [item], priceListId: "us", error: null, onRemove: () => true, onMove: () => true,
    onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  assert.match(html, /Change discount for 10011120/);
  assert.match(html, /quote-summary-discount[^>]*>25%/);
  const row = html.match(/<li\b.*?<\/li>/s)![0];
  assert.match(row, /\$150\.00/);
  assert.doesNotMatch(row.replace(/<[^>]*>/g, ""), /\bUSD\b/);
  assert.doesNotMatch(row, /\$100\.00/);
  const review = renderToStaticMarkup(createElement(QuoteItems, { items: [item], priceListId: "us", error: null, onRemove: () => true }));
  assert.match(review, /Discount/);
  assert.match(review, /25%/);
  assert.match(review, /\$150\.00/);
});
