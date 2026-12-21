import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PartDetail } from "@workspace/api-client-react";
import { configurationReviewLayout, setQuoteItemConfiguration } from "../src/lib/quote-configurations";
import { addQuoteItem, parseQuoteItems, quoteItemKey, type QuoteItem } from "../src/lib/quote-items";
import { quoteLinePricing } from "../src/lib/quote-discounts";
import { getReviewGroups, readReviewLayout, type QuoteReviewLayout } from "../src/lib/quote-review-layout";
import { serializeQuoteDraft } from "../src/lib/quote-line-policy";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { QuoteReviewEditor } from "../src/components/quote-review-editor";
import { QuoteConfigurationEditor } from "../src/components/quote-configuration-editor";

const prices = { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null };
const replacementPrices = { unitedStates: 250, southAmerica: 280, europeAsia: 180, europeAsiaCurrency: "USD", china: 1500 };
const part: PartDetail = {
  itemNumber: "02002300", description: "Catalog machine", salesUnit: "ea", salesClassification1: "MFI",
  salesClassification2: "Machine", salesClassification3: "MP1200MAN", itemCommGroup: null, itemCategory: null,
  testStandard: null, salesNotes: null, commercialText: null, configurationCount: 2,
  basePrices: null, gridPrices: null, varyingPriceRegions: ["unitedStates"],
  configurations: [{ code: "A", name: "First", prices }, { code: "B", name: "Second", prices: replacementPrices }],
};
const line = (extra: Partial<QuoteItem> = {}): QuoteItem => ({
  itemNumber: part.itemNumber, description: "Quoted machine", configurationCode: "A", configurationName: "First",
  quantity: 2, prices, discount: { type: "percent", value: 10 }, optional: true, packageDiscount: true,
  systemNumber: 1, horizonLibrary: false,
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
  ...extra,
});

test("configuration edits replace all regional prices while preserving quantity, discounts, Optional, System, source and order", () => {
  const target = line({ lineId: "target" }), other = line({ lineId: "other", systemNumber: 2 });
  const items = [other, target];
  const original = structuredClone(items);
  const changed = setQuoteItemConfiguration(items, target, part, "B");
  assert.equal(changed.items[0], other);
  assert.deepEqual(changed.items[1], { ...target, configurationCode: "B", configurationName: "Second", prices: replacementPrices });
  assert.deepEqual(changed.items[1].prices, replacementPrices);
  assert.equal(changed.oldKey, "target");
  assert.equal(changed.newKey, "target");
  assert.equal(quoteLinePricing(changed.items[1], "unitedStates").lineTotal, 450);
  assert.deepEqual(items, original);
  assert.deepEqual(parseQuoteItems(JSON.stringify(changed.items)), changed.items);
});

test("editing to an already-quoted configuration never merges lines, and adding the old configuration remains safe", () => {
  const a = line(), b = line({ configurationCode: "B", configurationName: "Second", prices: replacementPrices });
  const changed = setQuoteItemConfiguration([a, b], a, part, "B");
  assert.equal(changed.items.length, 2);
  assert.equal(changed.items[0].quantity, 2);
  assert.equal(changed.items[1], b);
  assert.notEqual(quoteItemKey(changed.items[0]), quoteItemKey(b));
  const withOriginal = addQuoteItem(changed.items, a);
  assert.equal(withOriginal.length, 3);
  assert.deepEqual(parseQuoteItems(JSON.stringify(withOriginal)), withOriginal);
});

test("invalid, missing, cross-part and service configuration edits do not modify the quote; same configuration is a no-op", () => {
  const target = line();
  const items = [target];
  const before = JSON.stringify(items);
  assert.throws(() => setQuoteItemConfiguration(items, target, part, "missing"), /no longer available/);
  assert.throws(() => setQuoteItemConfiguration(items, line({ itemNumber: "missing" }), part, "B"), /not be found/);
  assert.throws(() => setQuoteItemConfiguration(items, target, { ...part, itemNumber: "different" }, "B"), /different part/);
  const service = line({ itemNumber: "Fee-Train", configurationCode: null, source: { kind: "service" } });
  assert.throws(() => setQuoteItemConfiguration([service], service, { ...part, itemNumber: service.itemNumber }, "B"), /Service lines/);
  assert.equal(setQuoteItemConfiguration(items, target, part, "A").items, items);
  assert.equal(JSON.stringify(items), before);
});

test("configuration edits preserve missing prices and fixed discounts, flagging currency mismatches rather than converting or resetting them", () => {
  const target = line({ discount: { type: "amount", value: 10, currency: "GBP" } });
  const changed = setQuoteItemConfiguration([target], target, part, "B").items[0];
  assert.deepEqual(changed.discount, target.discount);
  assert.match(quoteLinePricing(changed, "europeAsia").problem!, /GBP.*USD/);
  const unpriced = { ...part, configurations: [{ ...part.configurations[1], prices: { ...replacementPrices, unitedStates: null } }] };
  assert.equal(setQuoteItemConfiguration([target], target, unpriced, "B").items[0].prices.unitedStates, null);
});

test("legacy configuration edits remap review references without changing System groups or line placement", () => {
  const target = line(), other = line({ lineId: "other", systemNumber: 1 });
  const layout: QuoteReviewLayout = [
    { id: "first", systemNumber: 1, lineIds: ["other", quoteItemKey(target)] },
    { id: "empty", systemNumber: 2, lineIds: [] },
  ];
  const changed = setQuoteItemConfiguration([target, other], target, part, "B");
  const next = configurationReviewLayout(layout, changed.oldKey, changed.newKey)!;
  assert.deepEqual(next[0].lineIds, ["other", changed.newKey]);
  assert.deepEqual(next[1], layout[1]);
  assert.deepEqual(getReviewGroups(changed.items, next)[0].items.map((item) => item.lineId), ["other", changed.newKey]);
  assert.deepEqual(readReviewLayout(JSON.stringify({ reviewLayout: next }), changed.items), next);
  assert.equal(configurationReviewLayout(null, changed.oldKey, changed.newKey), null);
});

test("configuration edits persist atomically, retain review order and empty Systems, and use the latest line quantity", () => {
  const target = line(), other = line({ lineId: "other", configurationCode: "B", configurationName: "Second", prices: replacementPrices });
  const layout: QuoteReviewLayout = [
    { id: "first", systemNumber: 1, lineIds: ["other", quoteItemKey(target)] },
    { id: "empty", systemNumber: 2, lineIds: [] },
  ];
  const initial = serializeQuoteDraft([target, other], null, layout, { active: 1, next: 3, numbers: [1, 2] });
  const storage = new Map([["to-quote:items:v1", initial]]);
  const previous = globalThis.window;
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
  try {
    let quote = load();
    fail = true;
    assert.equal(quote.setConfiguration(target, part, "B"), false);
    assert.equal(storage.get("to-quote:items:v1"), initial);
    fail = false;
    assert.equal(quote.setConfiguration(target, part, "B"), true);
    quote = load();
    assert.deepEqual(quote.systemNumbers, [1, 2]);
    assert.equal(quote.activeSystemNumber, 1);
    assert.deepEqual(getReviewGroups(quote.items, quote.reviewLayout)[0].items.map((item) => item.configurationCode), ["B", "B"]);
    const updated = quote.items.find((item) => item.lineId !== "other")!;
    const stableId = updated.lineId;
    assert.equal(updated.configurationCode, "B");
    assert.deepEqual(updated.prices, replacementPrices);
    assert.equal(quote.setQuantity(updated, 7), true);
    assert.equal(quote.setConfiguration(updated, part, "A"), true);
    quote = load();
    assert.equal(quote.items.find((item) => item.lineId === stableId)!.quantity, 7);
    assert.equal(quote.items.find((item) => item.lineId === stableId)!.configurationCode, "A");
    assert.equal(quote.reviewLayout![1].id, "empty");
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: previous });
  }
});

test("both Quote Preview and Review Quote expose the configuration editor without eager catalog requests", () => {
  const target = line({ lineId: "editable" });
  const yes = () => true;
  const quote = { items: [target], reviewLayout: null, error: null, setConfiguration: yes, remove: yes,
    move: yes, setQuantity: yes, setReviewDiscount: yes, setDiscount: yes } as unknown as ReturnType<typeof useQuoteItems>;
  const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: [target], priceListId: "us", error: null, onRemove: yes, onMove: yes, onOpenSource: async () => {},
    onSetQuantity: yes, onSetDiscount: yes, onSetConfiguration: yes,
  }));
  const review = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
    quote, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
  } }, createElement(QuoteReviewEditor, { priceListId: "us" })));
  for (const html of [preview, review]) {
    assert.match(html, /data-testid="button-change-configuration"/);
    assert.match(html, /Change configuration for 02002300 configuration A/);
  }
  const plain = renderToStaticMarkup(createElement(QuoteConfigurationEditor, {
    item: line({ configurationCode: null }), priceListId: "us", onSave: yes,
  }));
  assert.equal(plain, "");
});
