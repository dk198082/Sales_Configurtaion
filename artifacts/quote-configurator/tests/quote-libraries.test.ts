import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { firstLibraryDiscount, classifyQuoteLibrary, isHorizonLibrary, libraryClassificationKnown } from "../src/lib/quote-libraries";
import { applyQuoteLinePolicy, serializeQuoteDraft, type QuoteLinePolicy } from "../src/lib/quote-line-policy";
import { parseQuoteItems, setQuoteItemDiscount, type QuoteItem } from "../src/lib/quote-items";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { ReviewDiscountField } from "../src/components/quote-review-line-fields";
import { quoteLinePricing } from "../src/lib/quote-discounts";

const prices = { unitedStates: 294, southAmerica: 294, europeAsia: 208, europeAsiaCurrency: "GBP", china: 2709 };
const library = (systemNumber: number | null = 1): QuoteItem => ({
  itemNumber: "21001197H-L2", description: "Horizon Plastics Library", configurationCode: null,
  configurationName: null, quantity: 1, prices, systemNumber, horizonLibrary: true,
  discount: { type: "percent", value: 35 }, source: { kind: "catalog" },
});
const ordinary: QuoteItem = { ...library(), itemNumber: "OTHER", horizonLibrary: false, description: "Ordinary part" };
const none: QuoteLinePolicy = { discount: { mode: "none" }, optional: "none" };

test("library classification uses catalog metadata and legacy library sources, never descriptions or guessed P/N prefixes", () => {
  const legacy = { ...library(), horizonLibrary: undefined };
  assert.equal(libraryClassificationKnown(legacy), false);
  assert.equal(isHorizonLibrary(legacy), false);
  assert.equal(isHorizonLibrary(classifyQuoteLibrary(legacy, new Set([legacy.itemNumber]))), true);
  assert.equal(isHorizonLibrary(classifyQuoteLibrary(legacy, new Set())), false);
  assert.equal(isHorizonLibrary({ ...legacy, source: { kind: "software", step: "software-libraries" } }), true);
  assert.equal(isHorizonLibrary({ ...legacy, source: { kind: "software", step: "software-afms" } }), false);
});

test("the first library defaults to editable 100% per New System and once for the ungrouped Software Only order", () => {
  assert.equal(firstLibraryDiscount([], 1, "new-system").value, 100);
  assert.equal(firstLibraryDiscount([library(1)], 1, "new-system").value, 0);
  assert.equal(firstLibraryDiscount([library(1)], 2, "new-system").value, 100);
  assert.equal(firstLibraryDiscount([library(1)], null, "software").value, 100);
  assert.equal(firstLibraryDiscount([library(null)], null, "software").value, 0);
  assert.equal(firstLibraryDiscount([ordinary], null, "software").value, 100);
  assert.equal(firstLibraryDiscount([], null, "tooling-accessories").value, 0);
  assert.equal(firstLibraryDiscount([], null, "new-system").value, 0);
  assert.equal(firstLibraryDiscount([{ ...library(1), quantity: 5 }], 1, "new-system").value, 0);
});

test("None, All Lines and By Line preserve library discounts; Optional still applies and ordinary discounts still follow Step 4", () => {
  for (const mode of ["none", "line", "all"] as const) {
    const policy: QuoteLinePolicy = { optional: "all", discount: mode === "all"
      ? { mode, discount: { type: "percent", value: 20 } } : { mode } };
    const changed = applyQuoteLinePolicy(library(), policy, "unitedStates");
    assert.equal(changed.discount?.value, 35);
    assert.equal(changed.optional, true);
    assert.equal(applyQuoteLinePolicy(ordinary, policy, "unitedStates").discount?.value,
      mode === "none" ? 0 : mode === "all" ? 20 : 35);
  }
  const currencyBound = { ...library(), discount: { type: "amount" as const, value: 20, currency: "USD" } };
  const kept = applyQuoteLinePolicy(currencyBound, none, "europeAsia");
  assert.deepEqual(kept.discount, currencyBound.discount);
  assert.match(quoteLinePricing(kept, "europeAsia").problem!, /currencies are not converted/);
});

test("legacy locked MFI libraries migrate without repricing or changing identities, then permit discount edits", () => {
  const old = { ...library(), lineId: "preserved", horizonLibrary: undefined,
    discount: { type: "percent", value: 100 }, discountOverride: "mfi-recommended-library" };
  const migrated = parseQuoteItems(JSON.stringify([old]))[0];
  assert.equal(migrated.horizonLibrary, true);
  assert.equal(migrated.lineId, "preserved");
  assert.doesNotMatch(JSON.stringify(migrated), /discountOverride/);
  assert.deepEqual(migrated.prices, prices);
  const edited = setQuoteItemDiscount([migrated], migrated, "unitedStates", { type: "percent", value: 45 })[0];
  assert.equal(applyQuoteLinePolicy(edited, none, "unitedStates").discount?.value, 45);
  assert.deepEqual(parseQuoteItems(JSON.stringify([edited])), [edited]);
});

test("legacy manually added libraries retain discounts across Step 4, reload, inline edits and failed writes", () => {
  const oldWindow = globalThis.window;
  const key = "to-quote:items:v1";
  const legacy = { ...library(), horizonLibrary: undefined };
  const original = serializeQuoteDraft([legacy, ordinary], none, null, { active: 1, next: 2, numbers: [1] });
  const storage = new Map([[key, original]]);
  let fail = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (fail) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  function load(ready = true) {
    let result!: ReturnType<typeof useQuoteItems>;
    function Harness() { result = useQuoteItems("us", { ready, error: !ready,
      partNumbers: ready ? new Set([legacy.itemNumber]) : undefined }); return null; }
    renderToStaticMarkup(createElement(Harness)); return result;
  }
  try {
    const pending = load(false);
    assert.equal(pending.libraryHistoryReady, false);
    assert.equal(pending.setLinePolicy(none), false);
    assert.equal(storage.get(key), original, "Unclassified legacy lines must never lose discounts while catalog metadata loads");
    let quote = load();
    assert.equal(quote.items[0].horizonLibrary, true);
    assert.equal(quote.setLinePolicy(none), true);
    quote = load();
    assert.equal(quote.items[0].discount?.value, 35);
    assert.equal(quote.items[1].discount?.value, 0);
    assert.equal(quote.setDiscount(quote.items[0], "unitedStates", { type: "percent", value: 65 }), true);
    quote = load();
    assert.equal(quote.setDiscount(quote.items[1], "unitedStates", { type: "percent", value: 65 }), false);
    assert.equal(quote.setLinePolicy({ optional: "all", discount: { mode: "all", discount: { type: "percent", value: 20 } } }), true);
    quote = load();
    assert.equal(quote.items[0].discount?.value, 65);
    assert.equal(quote.items[0].optional, true);
    assert.equal(quote.items[1].discount?.value, 20);
    const snapshot = storage.get(key);
    fail = true;
    assert.equal(quote.setDiscount(quote.items[0], "unitedStates", { type: "percent", value: 0 }), false);
    assert.equal(storage.get(key), snapshot);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: oldWindow }); }
});

test("Preview and Review expose library discount editing even when universal discounts are None", () => {
  const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: [library(), ordinary], priceListId: "us", error: null, discountEditable: false,
    onRemove: () => true, onMove: () => true, onOpenSource: async () => {},
    onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  assert.match(preview, /Change discount for 21001197H-L2/);
  assert.doesNotMatch(preview, /Change discount for OTHER/);
  const review = renderToStaticMarkup(createElement(ReviewDiscountField, {
    item: library(), region: "unitedStates", onSave: () => true,
  }));
  assert.match(review, /Change discount for 21001197H-L2/);
});
