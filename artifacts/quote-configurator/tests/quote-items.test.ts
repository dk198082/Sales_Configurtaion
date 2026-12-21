import assert from "node:assert/strict";
import { test } from "node:test";
import { addQuoteItem, moveQuoteItem, parseQuoteItems, setQuoteItemQuantity, type QuoteItem } from "../src/lib/quote-items";

const line = (code: string): QuoteItem => ({
  itemNumber: "02002300", description: "Machine", configurationCode: code, configurationName: code,
  quantity: 2, prices: { unitedStates: 10, southAmerica: 12, europeAsia: 8, europeAsiaCurrency: "GBP", china: null },
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
});

test("move controls reorder only the requested configuration and preserve all line data", () => {
  const items = [line("110V"), line("220V"), { ...line("PP1"), itemNumber: "21001197", source: { kind: "software" } as const }];
  const before = JSON.stringify(items);
  const moved = moveQuoteItem(items, items[1], -1);
  assert.deepEqual(moved.map((item) => item.configurationCode), ["220V", "110V", "PP1"]);
  assert.deepEqual(moved[0], items[1]);
  assert.equal(JSON.stringify(items), before);
  assert.deepEqual(moveQuoteItem(moved, moved[0], 1), items);
  assert.equal(moveQuoteItem(items, items[0], -1), items);
  assert.equal(moveQuoteItem(items, items[2], 1), items);
  assert.equal(moveQuoteItem(items, line("missing"), 1), items);
});

test("saved line order and source metadata survive a browser-draft round trip", () => {
  const items = [line("110V"), line("220V")];
  const moved = moveQuoteItem(items, items[1], -1);
  assert.deepEqual(parseQuoteItems(JSON.stringify(moved)), moved);
  const { source: _source, ...legacy } = items[0];
  assert.deepEqual(parseQuoteItems(JSON.stringify([legacy])), [legacy]);
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...items[0], source: { kind: "unknown" } }])));
});

test("merging a duplicate preserves its sorted position and first known selection source", () => {
  const items = [line("220V"), line("110V")];
  const added = addQuoteItem(items, { ...line("110V"), quantity: 3, source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: null } });
  assert.deepEqual(added.map((item) => item.configurationCode), ["220V", "110V"]);
  assert.equal(added[1].quantity, 5);
  assert.deepEqual(added[1].source, items[1].source);
});

test("quantity editing replaces only the requested line's quantity, preserving its order and source", () => {
  const items = [line("220V"), line("110V")];
  const before = JSON.stringify(items);
  const updated = setQuoteItemQuantity(items, items[1], 7);
  assert.deepEqual(updated.map((item) => item.configurationCode), ["220V", "110V"]);
  assert.deepEqual(updated.map((item) => item.quantity), [2, 7]);
  assert.deepEqual(updated[1], { ...items[1], quantity: 7 });
  assert.equal(updated[0], items[0]);
  assert.equal(JSON.stringify(items), before);
  assert.deepEqual(parseQuoteItems(JSON.stringify(updated)), updated);
});

test("invalid quantities and missing lines cannot modify the quote", () => {
  const items = [line("110V")];
  for (const invalid of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => setQuoteItemQuantity(items, items[0], invalid));
  }
  assert.throws(() => setQuoteItemQuantity(items, line("missing"), 2));
  assert.equal(items[0].quantity, 2);
});
