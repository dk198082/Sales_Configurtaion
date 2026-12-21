import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeQuote } from "../src/lib/quote-summary";
import type { QuoteItem } from "../src/lib/quote-items";

function line(quantity = 1, prices: Partial<QuoteItem["prices"]> = {}): QuoteItem {
  return {
    itemNumber: "02002300", description: "Machine", configurationCode: null,
    configurationName: null, quantity,
    prices: { unitedStates: 10.25, southAmerica: 11, europeAsia: 12, europeAsiaCurrency: "USD", china: 20, ...prices },
  };
}

test("running totals use each line's quantity and retain the source draft", () => {
  const items = [line(2), { ...line(3, { unitedStates: 5.5 }), configurationCode: "110V" }];
  const before = JSON.stringify(items);
  assert.deepEqual(summarizeQuote(items, "unitedStates"), {
    totalQuantity: 5, unpricedLines: 0, currencyTotals: [{ currency: "USD", amount: 37 }],
  });
  assert.equal(JSON.stringify(items), before);
});

test("Europe/Asia USD and GBP amounts are totaled separately", () => {
  const result = summarizeQuote([
    line(2, { europeAsia: 10, europeAsiaCurrency: "USD" }),
    line(3, { europeAsia: 20, europeAsiaCurrency: "GBP" }),
  ], "europeAsia");
  assert.deepEqual(result.currencyTotals, [{ currency: "USD", amount: 20 }, { currency: "GBP", amount: 60 }]);
});

test("missing regional prices are excluded and counted, never treated as zero", () => {
  const result = summarizeQuote([line(2, { china: null }), line(3)], "china");
  assert.deepEqual(result, { totalQuantity: 5, unpricedLines: 1, currencyTotals: [{ currency: "CNY", amount: 60 }] });
  assert.deepEqual(summarizeQuote([line(1, { china: null })], "china"), {
    totalQuantity: 1, unpricedLines: 1, currencyTotals: [],
  });
});

test("prices follow the selected region without changing quote quantities", () => {
  const items = [line(2, { europeAsiaCurrency: "GBP" })];
  assert.deepEqual(summarizeQuote(items, "unitedStates").currencyTotals, [{ currency: "USD", amount: 20.5 }]);
  assert.deepEqual(summarizeQuote(items, "southAmerica").currencyTotals, [{ currency: "USD", amount: 22 }]);
  assert.deepEqual(summarizeQuote(items, "europeAsia").currencyTotals, [{ currency: "GBP", amount: 24 }]);
  assert.deepEqual(summarizeQuote(items, "china").currencyTotals, [{ currency: "CNY", amount: 40 }]);
});

test("no selected price list shows quantities without invented pricing", () => {
  assert.deepEqual(summarizeQuote([line(2), line(3)], null), {
    totalQuantity: 5, unpricedLines: 0, currencyTotals: [],
  });
  assert.deepEqual(summarizeQuote([], "unitedStates"), { totalQuantity: 0, unpricedLines: 0, currencyTotals: [] });
});

test("decimal sums use minor units and a genuine zero price is still priced", () => {
  assert.deepEqual(summarizeQuote([line(3, { unitedStates: 0.1 }), line(3, { unitedStates: 0.29 })], "unitedStates").currencyTotals, [
    { currency: "USD", amount: 1.17 },
  ]);
  assert.deepEqual(summarizeQuote([line(1, { china: 0 })], "china"), {
    totalQuantity: 1, unpricedLines: 0, currencyTotals: [{ currency: "CNY", amount: 0 }],
  });
});
