import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { QuoteItems } from "../src/components/quote-items";
import { QuoteLineOptions } from "../src/components/quote-line-options";
import { addQuoteItem, parseQuoteItems, quoteItemKey, setQuoteItemDiscount, setQuoteItemQuantity, setQuoteItemOptional, type QuoteItem } from "../src/lib/quote-items";
import { summarizeOptionalQuote, summarizeQuote } from "../src/lib/quote-summary";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { serializeQuoteDraft, readQuoteLinePolicy, type QuoteLinePolicy } from "../src/lib/quote-line-policy";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { QuoteReviewEditor } from "../src/components/quote-review-editor";
import { getReviewGroups, type QuoteReviewLayout } from "../src/lib/quote-review-layout";

const line = (optional?: boolean): QuoteItem => ({
  itemNumber: "10011120", description: "Machine", configurationCode: "110V", configurationName: "Standard",
  quantity: 2, prices: { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null },
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
  systemNumber: 1, discount: { type: "percent", value: 10 }, ...(optional === undefined ? {} : { optional }),
});
const panel = (items: QuoteItem[], priceListId: "us" | "cn" = "us") => renderToStaticMarkup(createElement(QuoteSummaryPanel, {
  items, priceListId, error: null, onRemove: () => true, onMove: () => true,
  onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
}));

test("Optional corrections affect only the selected row without merging variants or changing any other line fields", () => {
  const target = line(false);
  const other = { ...line(true), lineId: "already-optional" };
  const items = [target, other];
  const before = structuredClone(items);
  const changed = setQuoteItemOptional(items, target, true);
  assert.deepEqual(changed[0], { ...target, optional: true });
  assert.equal(changed[1], other);
  assert.equal(changed.length, 2);
  assert.equal(quoteItemKey(changed[0]), quoteItemKey(target));
  assert.deepEqual(items, before);
  assert.deepEqual(parseQuoteItems(JSON.stringify(changed)), changed);
  assert.equal(summarizeQuote(changed, "unitedStates").currencyTotals.reduce((sum, total) => sum + total.amount, 0), 0);
  assert.deepEqual(summarizeOptionalQuote(changed, "unitedStates").currencyTotals, [{ currency: "USD", amount: 360 }]);
  assert.deepEqual(setQuoteItemOptional(changed, changed[0], false), items);
  assert.equal(setQuoteItemOptional(items, target, false), items);
  assert.throws(() => setQuoteItemOptional(items, { ...target, itemNumber: "missing" }, true), /not be found/);
  assert.throws(() => setQuoteItemOptional(items, target, "yes" as unknown as boolean), /Yes or No/);
});

test("Optional corrections bypass every global mode, save atomically, preserve latest edits and survive reload", () => {
  const previous = globalThis.window;
  try {
    for (const mode of ["none", "line", "all"] as const) {
      const policy: QuoteLinePolicy = { optional: mode, discount: mode === "all"
        ? { mode: "all", discount: { type: "percent", value: 5 } } : { mode } };
      const target = { ...line(mode === "all"), lineId: "target" };
      const other = { ...line(mode === "all"), lineId: "other", systemNumber: 2 };
      const layout: QuoteReviewLayout = [
        { id: "first", systemNumber: 1, lineIds: [quoteItemKey(target)] },
        { id: "second", systemNumber: 2, lineIds: ["other"] },
        { id: "empty", systemNumber: 3, lineIds: [] },
      ];
      const initial = serializeQuoteDraft([target, other], policy, layout, { active: 1, next: 4, numbers: [1, 2, 3] });
      const storage = new Map([["to-quote:items:v1", initial]]);
      let fail = false;
      Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { if (fail) throw new Error("Storage full"); storage.set(key, value); },
      } } });
      function load() {
        let quote!: ReturnType<typeof useQuoteItems>;
        function Harness() { quote = useQuoteItems("us"); return null; }
        renderToStaticMarkup(createElement(Harness));
        return quote;
      }
      let quote = load();
      assert.equal(quote.error, null, `${mode}: the saved fixture must load successfully`);
      fail = true;
      assert.equal(quote.setOptional(target, !target.optional), false);
      assert.equal(storage.get("to-quote:items:v1"), initial);
      fail = false;
      assert.equal(quote.setQuantity(target, 7), true, `${mode}: quantity edit should save`);
      assert.equal(quote.setReviewDiscount(target, "unitedStates", { type: "percent", value: 25 }), true, `${mode}: discount edit should save`);
      assert.equal(quote.setOptional(target, !target.optional), true, `${mode}: Optional correction should save`);
      quote = load();
      const updated = quote.items.find((item) => quoteItemKey(item) === quoteItemKey(target))!;
      assert.equal(updated.optional, !target.optional);
      assert.equal(updated.quantity, 7);
      assert.deepEqual(updated.discount, { type: "percent", value: 25 });
      assert.deepEqual(updated.prices, target.prices);
      assert.deepEqual(updated.source, target.source);
      assert.equal(updated.systemNumber, 1);
      assert.equal(quote.items[1].optional, other.optional);
      assert.deepEqual(quote.reviewLayout, layout);
      assert.deepEqual(quote.systemNumbers, [1, 2, 3]);
      assert.deepEqual(readQuoteLinePolicy(storage.get("to-quote:items:v1")!), policy);
      assert.equal(quote.setLinePolicy({ ...policy, discount: { mode: "none" } }, { discount: true }), true, `${mode}: global Discount edit should save`);
      quote = load();
      assert.equal(quote.items[0].optional, !target.optional, "Changing Discount must not reset an Optional correction");
      assert.equal(quote.setOptional(quote.items[0], target.optional === true), true, `${mode}: Optional correction should save in both directions`);
      assert.equal(load().items[0].optional, target.optional === true);
    }
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: previous });
  }
});

test("Optional corrections preserve custom row order when saving legacy lines without stable IDs", () => {
  const target = line(false);
  const legacy = { ...line(false), itemNumber: "02002300" };
  const fixed = { ...line(false), itemNumber: "01011001", lineId: "fixed" };
  const layout: QuoteReviewLayout = [{ id: "custom", systemNumber: 1,
    lineIds: [quoteItemKey(legacy), "fixed", quoteItemKey(target)] }];
  const storage = new Map([["to-quote:items:v1", serializeQuoteDraft([target, legacy, fixed], null, layout, { active: 1, next: 2 })]]);
  const previous = globalThis.window;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } } });
  try {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness));
    assert.equal(quote.setOptional(target, true), true);
    renderToStaticMarkup(createElement(Harness));
    assert.deepEqual(getReviewGroups(quote.items, quote.reviewLayout)[0].items.map((item) => item.itemNumber),
      [legacy.itemNumber, fixed.itemNumber, target.itemNumber]);
    assert.equal(quote.items.find((item) => item.itemNumber === target.itemNumber)!.optional, true);
    assert.equal(quote.items.find((item) => item.lineId === "fixed")!.optional, false);
    assert.ok(quote.items.every((item) => !!item.lineId));
    assert.equal(quote.items.length, 3);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: previous });
  }
});

test("Preview and the Review Optional column stay editable under None, By Line and All Lines", () => {
  const yes = () => true;
  const items = [{ ...line(false), lineId: "regular" }, { ...line(true), lineId: "optional" }];
  for (const mode of ["none", "line", "all"] as const) {
    const policy: QuoteLinePolicy = { optional: mode, discount: mode === "all"
      ? { mode: "all", discount: { type: "percent", value: 5 } } : { mode } };
    const quote = {
      items, linePolicy: policy, reviewLayout: [{ id: "main", systemNumber: 1, lineIds: ["regular", "optional"] },
        { id: "empty", systemNumber: 2, lineIds: [] }], error: null,
      setOptional: yes, setQuantity: yes, setDiscount: yes, setReviewDiscount: yes, remove: yes, move: yes,
    } as unknown as ReturnType<typeof useQuoteItems>;
    const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
      items, priceListId: "us", error: null, discountEditable: mode === "line", onRemove: yes, onMove: yes,
      onOpenSource: async () => {}, onSetQuantity: yes, onSetDiscount: yes, onSetOptional: yes,
    }));
    const review = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
      quote, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
    } }, createElement(QuoteReviewEditor, { priceListId: "us" })));
    for (const html of [preview, review]) {
      const fields = html.match(/<button[^>]*data-testid="button-change-optional"[^>]*>/g) ?? [];
      assert.equal(fields.length, 2);
      for (const field of fields) assert.doesNotMatch(field, /disabled/);
      assert.match(html, />Yes<\/span>/);
      assert.match(html, />No<\/span>/);
      assert.doesNotMatch(html, /data-testid="select-quote-line-optional"/);
      for (const field of fields) assert.match(field, /aria-expanded="false"/);
    }
    assert.match(review, /<th[^>]*scope="col">Optional<\/th>/);
    assert.equal((review.match(/data-testid="review-line-optional-field"/g) ?? []).length, 2);
    assert.doesNotMatch(review, /colspan="7"/i);
    assert.match(review, /colspan="8"/i);
  }
});

test("optional identity persists and never merges a regular line with an optional variant", () => {
  let items = addQuoteItem([], line());
  items = addQuoteItem(items, line(true));
  assert.equal(items.length, 2);
  assert.notEqual(quoteItemKey(items[0]), quoteItemKey(items[1]));
  items = addQuoteItem(items, line(false));
  assert.deepEqual(items.map((item) => item.quantity), [4, 2]);
  items = addQuoteItem(items, line(true));
  assert.deepEqual(items.map((item) => item.quantity), [4, 4]);
  assert.deepEqual(parseQuoteItems(JSON.stringify(items)), items);
  for (const value of [null, "yes", 0, 1]) {
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...line(), optional: value }])));
    assert.throws(() => addQuoteItem([], { ...line(), optional: value } as unknown as QuoteItem));
  }
});

test("main and optional totals are separate and use net discounted cents multiplied by quantity", () => {
  const regular = line(false);
  const optional = { ...line(true), quantity: 3, prices: { ...line().prices, unitedStates: 50 }, discount: { type: "amount", value: 5, currency: "USD" } as const };
  const items = addQuoteItem(addQuoteItem([], regular), optional);
  assert.deepEqual(summarizeQuote(items, "unitedStates"), { totalQuantity: 5, unpricedLines: 0, currencyTotals: [{ currency: "USD", amount: 180 }] });
  assert.deepEqual(summarizeOptionalQuote(items, "unitedStates"), { totalQuantity: 3, unpricedLines: 0, currencyTotals: [{ currency: "USD", amount: 135 }] });
  const qty = setQuoteItemQuantity(items, items[1], 4);
  const edited = setQuoteItemDiscount(qty, qty[1], "unitedStates", { type: "percent", value: 20 });
  assert.equal(edited[1].optional, true);
  assert.equal(edited[1].systemNumber, 1);
  assert.equal(quoteItemKey(edited[1]), quoteItemKey(items[1]));
  assert.deepEqual(summarizeQuote(edited, "unitedStates").currencyTotals, [{ currency: "USD", amount: 180 }]);
  assert.deepEqual(summarizeOptionalQuote(edited, "unitedStates").currencyTotals, [{ currency: "USD", amount: 160 }]);
});

test("optional missing prices and currency review never make an otherwise complete main amount incomplete", () => {
  const regular = line(false);
  const optional = { ...line(true), prices: { ...line().prices, unitedStates: null } };
  const items = [regular, { ...optional, lineId: "optional" }];
  assert.equal(summarizeQuote(items, "unitedStates").unpricedLines, 0);
  assert.equal(summarizeOptionalQuote(items, "unitedStates").unpricedLines, 1);
  const mismatch = { ...line(true), discount: { type: "amount", value: 10, currency: "USD" } as const };
  assert.equal(summarizeQuote([regular, mismatch], "europeAsia").unpricedLines, 0);
  assert.equal(summarizeOptionalQuote([regular, mismatch], "europeAsia").unpricedLines, 1);
  const free = { ...line(true), discount: { type: "percent", value: 100 } as const };
  assert.deepEqual(summarizeOptionalQuote([free], "unitedStates").currencyTotals, [{ currency: "USD", amount: 0 }]);
  assert.equal(summarizeOptionalQuote([free], "unitedStates").unpricedLines, 0);
});

test("regular and optional currencies remain separate, with no invented conversions", () => {
  const usd = { ...line(true), prices: { ...line().prices, europeAsiaCurrency: "USD" } };
  const gbp = { ...line(true), prices: { ...line().prices, europeAsiaCurrency: "GBP" } };
  assert.deepEqual(summarizeOptionalQuote([usd, gbp], "europeAsia").currencyTotals, [{ currency: "USD", amount: 144 }, { currency: "GBP", amount: 144 }]);
  assert.deepEqual(summarizeQuote([usd, gbp], "europeAsia").currencyTotals, []);
});

test("Line Options requires an Optional answer before either Discount action is enabled", () => {
  const props = { onChooseOptional: () => {}, onChooseDiscount: () => {}, onCancel: () => {} };
  const locked = renderToStaticMarkup(createElement(QuoteLineOptions, { ...props, optional: null }));
  const ready = renderToStaticMarkup(createElement(QuoteLineOptions, { ...props, optional: false }));
  for (const choice of ["yes", "no"]) {
    const selector = new RegExp(`<button[^>]*data-testid="option-add-discount-${choice}"[^>]*>`);
    assert.match(locked.match(selector)![0], / disabled=""/);
    assert.doesNotMatch(ready.match(selector)![0], / disabled=""/);
  }
  const failed = renderToStaticMarkup(createElement(QuoteLineOptions, { ...props, optional: true, error: "Save failed; retry." }));
  assert.match(failed, /data-testid="error-line-options"/);
  assert.match(failed, /Save failed; retry/);
  assert.doesNotMatch(failed.match(/<button[^>]*data-testid="option-add-discount-no"[^>]*>/)![0], / disabled=""/);
});

test("preview and Review mark optional rows and display only their own separate discounted totals", () => {
  const optional = { ...line(true), quantity: 3, prices: { ...line().prices, unitedStates: 50 }, discount: { type: "amount", value: 5, currency: "USD" } as const };
  const items = addQuoteItem(addQuoteItem([], line(false)), optional);
  const preview = panel(items);
  assert.match(preview, /data-testid="quote-summary-total-USD"[^>]*>\$180\.00</);
  assert.match(preview, /data-testid="quote-optional-total-USD"[^>]*>\$135\.00</);
  assert.equal((preview.match(/data-testid="quote-line-optional"/g) ?? []).length, 2);
  assert.match(preview, /data-testid="quote-line-optional"[^>]*>Optional: <span[^>]*>Yes<\/span>/);
  assert.match(preview, /data-testid="quote-line-optional"[^>]*>Optional: <span[^>]*>No<\/span>/);
  assert.match(panel([line()]), /data-testid="quote-line-optional"[^>]*>Optional: <span[^>]*>No<\/span>/);
  const review = renderToStaticMarkup(createElement(QuoteItems, { items, priceListId: "us", error: null, onRemove: () => true }));
  assert.equal((review.match(/data-testid="review-line-optional"/g) ?? []).length, 1);
  assert.match(review, /data-testid="review-system-1"/);
  assert.doesNotMatch(panel([line()]), /data-testid="quote-optional-totals"/);
});

test("an optional-only quote has a zero main total, including when optional prices are unavailable", () => {
  assert.match(panel([line(true)]), /data-testid="quote-summary-total-USD"[^>]*>\$0\.00</);
  const missing = panel([line(true)], "cn");
  assert.match(missing, /data-testid="quote-summary-total-CNY"[^>]*>.*?0\.00</);
  assert.match(missing, /data-testid="status-optional-unpriced"/);
  assert.match(missing, /Optional total unavailable/);
});
