import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteReviewEditor } from "../src/components/quote-review-editor";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { QuoteReviewStep } from "../src/components/quote-review-step";
import { QuoteReviewTotals } from "../src/components/quote-review-totals";
import { ReviewDiscountField } from "../src/components/quote-review-line-fields";
import { QuoteQuantityEditor } from "../src/components/quote-quantity-editor";
import { PriceCell } from "../src/components/price";
import { getReviewGroups, insertReviewLine, readReviewLayout, reorderReviewLine, resizeReviewSystem, syncReviewLayout } from "../src/lib/quote-review-layout";
import { QuoteLinePosition } from "../src/components/quote-line-position";
import { parseQuoteItems, quoteItemKey, type QuoteItem } from "../src/lib/quote-items";
import { quoteItemSystemNumber } from "../src/lib/quote-systems";
import { serializeQuoteDraft } from "../src/lib/quote-line-policy";
import { summarizeQuote } from "../src/lib/quote-summary";
import { SERVICE_OPTIONS, createServiceQuoteItem } from "../src/lib/quote-services";
import { templateLinesFromQuote, quoteItemsFromTemplate } from "../src/lib/quote-templates";

const prices = { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null };
const fixture: QuoteItem[] = ["A", "B", "C", "D", "E"].map((itemNumber, index) => ({
  itemNumber, lineId: itemNumber, description: `Part ${itemNumber}`, configurationCode: "01", configurationName: "Config",
  quantity: index + 1, prices, discount: { type: "percent", value: 10 }, optional: index === 2,
  systemNumber: index < 2 ? 1 : index < 4 ? 2 : null,
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
}));
const memberships = (state: ReturnType<typeof resizeReviewSystem>) =>
  getReviewGroups(state.items, state.layout).map((group) => [group.systemNumber, group.items.map((item) => item.itemNumber)]);
const immutableValues = (items: QuoteItem[]) => items.map(({ systemNumber: _n, lineId: _id, ...rest }) => rest)
  .sort((a, b) => a.itemNumber.localeCompare(b.itemNumber));

test("manual insertion shifts lines down and inherits the destination System without modifying existing lines", () => {
  const snapshot = JSON.stringify(fixture);
  const incoming = { ...fixture[4]!, itemNumber: "NEW", source: { kind: "catalog" as const } };
  const inserted = insertReviewLine(fixture, null, incoming, quoteItemKey(fixture[2]!));
  assert.deepEqual(memberships(inserted), [[1, ["A", "B"]], [2, ["NEW", "C", "D"]], [null, ["E"]]]);
  assert.equal(inserted.items[2]!.systemNumber, 2);
  assert.deepEqual(inserted.items[2]!.prices, incoming.prices);
  assert.equal(inserted.items[2]!.quantity, incoming.quantity);
  assert.equal(JSON.stringify(fixture), snapshot);
  assert.deepEqual(inserted.items.filter((item) => item.itemNumber !== "NEW"), fixture);
  const duplicate = insertReviewLine(inserted.items, inserted.layout, inserted.items[3]!, quoteItemKey(inserted.items[3]!));
  assert.equal(duplicate.items.length, fixture.length + 2);
  assert.equal(new Set(duplicate.items.map(quoteItemKey)).size, duplicate.items.length);
  assert.equal(duplicate.items[3]!.itemNumber, "C");
  assert.equal(duplicate.items[4]!.itemNumber, "C");
  assert.equal(duplicate.items[3]!.quantity, fixture[2]!.quantity);
});

test("manual insertion supports first, last, standalone and empty quote destinations and rejects stale selections", () => {
  const incoming = { ...fixture[0]!, source: { kind: "catalog" as const } };
  assert.equal(insertReviewLine(fixture, null, incoming, "A").items[0]!.systemNumber, 1);
  assert.equal(insertReviewLine(fixture, null, incoming, "E").items[4]!.systemNumber, null);
  assert.equal(insertReviewLine(fixture.slice(0, 4), null, incoming, null).items.at(-1)!.systemNumber, null);
  const empty = insertReviewLine([], null, incoming, null);
  assert.equal(empty.items.length, 1);
  assert.equal(empty.items[0]!.systemNumber, null);
  assert.deepEqual(readReviewLayout(serializeQuoteDraft(empty.items, null, empty.layout), empty.items), empty.layout);
  assert.throws(() => insertReviewLine(fixture, null, incoming, "deleted"), /destination line/);
});

test("line-number choice defaults to append and previews adjacent lines with descriptions before Optional/Discount prompts", () => {
  const props = { lines: fixture, selected: null, error: null, needsOptions: false,
    onChoose: () => {}, onBack: () => {}, onCancel: () => {} };
  const end = renderToStaticMarkup(createElement(QuoteLinePosition, props));
  assert.match(end, /value="6"/);
  assert.match(end, /aria-valuenow="6"/);
  assert.doesNotMatch(end, /Insert at end of proposal \(line 6\), after:/);
  assert.match(end, /Part E/);
  assert.match(end, /Add to Proposal/);
  const middle = renderToStaticMarkup(createElement(QuoteLinePosition, { ...props,
    selected: { beforeLineKey: "C" }, needsOptions: true, error: "Storage full" }));
  assert.match(middle, /value="3"/);
  assert.match(middle, /aria-valuenow="3"/);
  assert.doesNotMatch(middle, /Insert between line 2 and line 3/);
  for (const label of ["Part A", "Part B", "Part C", "Part D", "Part E"]) assert.match(middle, new RegExp(label));
  assert.match(middle, /New line inserted here/);
  assert.doesNotMatch(middle, /Following lines move down/);
  assert.match(middle, /Continue to Line Options/);
  assert.match(middle, /Storage full/);
  const first = renderToStaticMarkup(createElement(QuoteLinePosition, { ...props,
    selected: { beforeLineKey: "A" } }));
  assert.match(first, /aria-valuenow="1"/);
  assert.doesNotMatch(first, /Insert at line 1, before:/);
  assert.match(first, /Part A/);
});

test("inserting a manual line atomically saves its position and quote-wide settings, and failed saves keep the draft unchanged", () => {
  const savedWindow = globalThis.window;
  const key = "to-quote:items:v1";
  const storage = new Map([[key, serializeQuoteDraft(fixture, { optional: "none", discount: { mode: "none" } })],
    ["to-quote:systems:v1", '{"active":2,"next":3}']]);
  let rejectWrite = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (rejectWrite) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try {
    const quote = load();
    const incoming = { ...fixture[0]!, itemNumber: "INSERT", optional: true, source: { kind: "catalog" as const } };
    const before = storage.get(key);
    rejectWrite = true;
    assert.equal(quote.insertLine(incoming, "C"), false);
    assert.equal(storage.get(key), before);
    rejectWrite = false;
    assert.equal(quote.insertLine(incoming, "C"), true);
    const reloaded = load();
    assert.deepEqual(reloaded.items.map((item) => item.itemNumber), ["A", "B", "INSERT", "C", "D", "E"]);
    assert.equal(reloaded.items[2]!.systemNumber, 2);
    assert.equal(reloaded.items[2]!.optional, false);
    assert.equal(reloaded.items[2]!.discount?.value, 0);
    assert.deepEqual(reloaded.linePolicy, quote.linePolicy);
    assert.ok(reloaded.reviewLayout);
    const snapshot = storage.get(key);
    assert.equal(reloaded.insertLine(incoming, "missing"), false);
    assert.equal(storage.get(key), snapshot);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: savedWindow }); }
});

test("Review line dragging reorders within and between Systems without merging duplicates or changing financial data", () => {
  const snapshot = JSON.stringify(fixture);
  const moved = reorderReviewLine(fixture, null, fixture[0]!, "system-2", fixture[2]!);
  assert.deepEqual(memberships(moved), [[1, ["B"]], [2, ["A", "C", "D"]], [null, ["E"]]]);
  assert.deepEqual(immutableValues(moved.items), immutableValues(fixture));
  assert.deepEqual(summarizeQuote(moved.items, "unitedStates"), summarizeQuote(fixture, "unitedStates"));
  assert.equal(JSON.stringify(fixture), snapshot);
  const ungrouped = reorderReviewLine(moved.items, moved.layout, moved.items[1]!, "standalone", null);
  assert.equal(quoteItemSystemNumber(ungrouped.items.at(-1)!), null);
  assert.deepEqual(memberships(ungrouped), [[1, ["B"]], [2, ["C", "D"]], [null, ["E", "A"]]]);
  assert.deepEqual(readReviewLayout(serializeQuoteDraft(ungrouped.items, null, ungrouped.layout), ungrouped.items), ungrouped.layout);

  const variants = [fixture[0]!, { ...fixture[0]!, lineId: "variant", systemNumber: 2, quantity: 9 }];
  const combined = reorderReviewLine(variants, null, variants[1]!, "system-1", null);
  assert.equal(combined.items.length, 2);
  assert.deepEqual(combined.items.map((item) => item.quantity), [1, 9]);
  assert.equal(new Set(combined.items.map(quoteItemKey)).size, 2);
  assert.equal(parseQuoteItems(serializeQuoteDraft(combined.items, null, combined.layout)).length, 2);
});

test("System lower edge captures another System's lines and releases trailing lines without moving the released rows", () => {
  const captured = resizeReviewSystem(fixture, null, "system-1", "end", 4);
  assert.deepEqual(memberships(captured), [[1, ["A", "B", "C", "D"]], [2, []], [null, ["E"]]]);
  const released = resizeReviewSystem(captured.items, captured.layout, "system-1", "end", 1);
  assert.deepEqual(memberships(released), [[1, ["A"]], [null, ["B", "C", "D"]], [2, []], [null, ["E"]]]);
  assert.deepEqual(immutableValues(released.items), immutableValues(fixture));
  assert.deepEqual(released.items.map((item) => item.itemNumber), ["A", "B", "C", "D", "E"]);
  const raw = serializeQuoteDraft(released.items, null, released.layout);
  assert.deepEqual(readReviewLayout(raw, parseQuoteItems(raw)), released.layout);
});

test("System upper edge captures preceding lines, shrinks to empty and can expand again", () => {
  const captured = resizeReviewSystem(fixture, null, "system-2", "start", 1);
  assert.deepEqual(memberships(captured), [[1, ["A"]], [2, ["B", "C", "D"]], [null, ["E"]]]);
  const released = resizeReviewSystem(fixture, null, "system-2", "start", 3);
  assert.deepEqual(memberships(released), [[1, ["A", "B"]], [null, ["C"]], [2, ["D"]], [null, ["E"]]]);
  const emptied = resizeReviewSystem(fixture, null, "system-1", "start", 2);
  assert.deepEqual(memberships(emptied), [[null, ["A", "B"]], [1, []], [2, ["C", "D"]], [null, ["E"]]]);
  const restored = resizeReviewSystem(emptied.items, emptied.layout, "system-1", "start", 0);
  assert.deepEqual(memberships(restored), [[1, ["A", "B"]], [2, ["C", "D"]], [null, ["E"]]]);
});

test("legacy drafts acquire stable independent line IDs only when editing their layout", () => {
  const legacy = fixture.map(({ lineId: _id, ...item }) => item);
  const result = resizeReviewSystem(legacy, null, "system-1", "end", 3);
  assert.ok(result.items.every((item) => !!item.lineId));
  assert.equal(new Set(result.items.map(quoteItemKey)).size, fixture.length);
  const after = reorderReviewLine(result.items, result.layout, result.items[0]!, "standalone", null);
  assert.deepEqual(new Set(after.items.map(quoteItemKey)), new Set(result.items.map(quoteItemKey)));
  assert.ok(legacy.every((item) => !item.lineId));
});

test("edited layouts survive subsequent additions, removal and explicit ungrouping of legacy machine sources", () => {
  const resized = resizeReviewSystem(fixture, null, "system-1", "end", 4);
  const extra = { ...fixture[0]!, lineId: "F", itemNumber: "F", systemNumber: null };
  const synced = syncReviewLayout([...resized.items.filter((item) => item.itemNumber !== "A"), extra], resized.layout);
  assert.deepEqual(memberships(synced), [[1, ["B", "C", "D"]], [2, []], [null, ["E", "F"]]]);
  assert.equal(quoteItemSystemNumber(parseQuoteItems(JSON.stringify([extra]))[0]!), null);
  const template = templateLinesFromQuote([extra]);
  const catalog = { itemNumber: "F", description: "Part F", configurationCount: 1,
    configurations: [{ code: "01", name: "Config", prices }], basePrices: null };
  const loaded = quoteItemsFromTemplate(template, { F: catalog } as Parameters<typeof quoteItemsFromTemplate>[1]);
  assert.equal(quoteItemSystemNumber(loaded[0]!), null);
});

test("invalid boundaries and malformed layouts are rejected without dropping quote lines", () => {
  assert.throws(() => resizeReviewSystem(fixture, null, "system-1", "start", -1));
  assert.throws(() => resizeReviewSystem(fixture, null, "missing", "end", 1));
  assert.throws(() => reorderReviewLine(fixture, null, fixture[0]!, "system-1", fixture[2]!));
  const valid = resizeReviewSystem(fixture, null, "system-1", "end", 3);
  for (const layout of [
    [],
    [...valid.layout, valid.layout[0]],
    valid.layout.map((group, index) => index === 0 ? { ...group, lineIds: [] } : group),
    valid.layout.map((group, index) => index === 0 ? { ...group, lineIds: ["missing"] } : group),
    valid.layout.map((group, index) => index === 0 ? { ...group, systemNumber: 3 } : group),
  ]) assert.throws(() => readReviewLayout(JSON.stringify({ reviewLayout: layout }), valid.items));
  assert.equal(readReviewLayout(JSON.stringify(fixture), fixture), null);
});

test("reordering and System resizing save lines and layout atomically, and failed writes preserve the complete draft", () => {
  const savedWindow = globalThis.window;
  const key = "to-quote:items:v1";
  const storage = new Map([[key, serializeQuoteDraft(fixture, { optional: "line", discount: { mode: "line" } })],
    ["to-quote:systems:v1", '{"active":2,"next":3}']]);
  let rejectWrite = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (rejectWrite) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try {
    assert.equal(load().resizeSystem("system-1", "end", 4), true);
    let quote = load();
    assert.deepEqual(memberships({ items: quote.items, layout: quote.reviewLayout! }), [[1, ["A", "B", "C", "D"]], [2, []], [null, ["E"]]]);
    const before = storage.get(key);
    rejectWrite = true;
    assert.equal(quote.reorderLine(quote.items[0]!, "system-2", null), false);
    assert.equal(quote.resizeSystem("system-1", "start", 2), false);
    assert.equal(quote.setQuantity(quote.items[0]!, 9), false);
    assert.equal(quote.setDiscount(quote.items[0]!, "unitedStates", { type: "percent", value: 25 }), false);
    assert.equal(storage.get(key), before);
    rejectWrite = false;
    assert.equal(quote.reorderLine(quote.items[0]!, "system-2", null), true);
    quote = load();
    assert.deepEqual(memberships({ items: quote.items, layout: quote.reviewLayout! }), [[1, ["B", "C", "D"]], [2, ["A"]], [null, ["E"]]]);
    assert.equal(quote.move(quote.items[1]!, -1), true);
    assert.equal(load().items[0]!.itemNumber, "C");
    assert.equal(load().add({ ...fixture[0]!, lineId: "new", itemNumber: "new", source: { kind: "catalog" }, systemNumber: null }), true);
    const added = load();
    assert.equal(added.items.at(-1)!.itemNumber, "new");
    assert.deepEqual(added.linePolicy, { optional: "line", discount: { mode: "line" } });
    assert.equal(added.activeSystemNumber, 2);
    const layoutBefore = added.reviewLayout;
    const line = added.items[0]!;
    assert.equal(added.setQuantity(line, 7), true);
    assert.equal(load().setDiscount(load().items[0]!, "unitedStates", { type: "percent", value: 20 }), true);
    const edited = load();
    assert.equal(edited.items[0]!.quantity, 7);
    assert.equal(edited.items[0]!.discount?.value, 20);
    assert.deepEqual(edited.reviewLayout, layoutBefore);
    assert.deepEqual(edited.items[0]!.prices, line.prices);
    assert.deepEqual(edited.items[0]!.source, line.source);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: savedWindow }); }
});

test("Review and preview render the same edited order, empty Systems and standalone segments", () => {
  const result = resizeReviewSystem(fixture, null, "system-1", "end", 4);
  const quote = { items: result.items, reviewLayout: result.layout, error: null } as ReturnType<typeof useQuoteItems>;
  const editor = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
    quote, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
  } }, createElement(QuoteReviewEditor, { priceListId: "us" })));
  assert.match(editor, /review-system-empty-2/);
  assert.match(editor, /review-system-edge-top-system-1/);
  assert.match(editor, /review-system-edge-bottom-system-1/);
  assert.match(editor, /draggable="true"/);
  assert.doesNotMatch(editor, /select-line-destination|Move to…/);
  assert.match(editor, /review-standalone-drop/);
  assert.match(editor, /review-line-optional/);
  const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: result.items, reviewLayout: result.layout, priceListId: "us", error: null,
    onRemove: () => true, onMove: () => true, onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  assert.ok(preview.indexOf("System 1") < preview.indexOf("System 2"));
  assert.match(preview, /No lines in System 2/);
  assert.equal((editor.match(/data-testid="quote-item"/g) ?? []).length, 5);
  assert.match(editor, /button-review-quantity-A/);
  assert.match(editor, /button-review-discount-A/);
  assert.equal((editor.match(/data-testid="quote-line-number"/g) ?? []).length, fixture.length);
});

test("Review Quote fills the page without a preview, retains settings access and displays editable quantities and discounts", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const quote = { items: fixture, reviewLayout: null, error: null,
    linePolicy: { optional: "line", discount: { mode: "line" } } } as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/review" },
      createElement(QuoteDraftProvider, { value: {
        quote, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
      } }, createElement(QuoteReviewStep, { priceList: "United States", priceListId: "us", storageError: false, step: 15, backHref: "/quote/order-details" })))));
  client.clear();
  assert.doesNotMatch(html, /data-testid="quote-summary"|data-testid="quote-preview-actions"|lg:grid-cols-/);
  assert.doesNotMatch(html, /button-quote-line-options/);
  assert.match(html, /button-review-quantity-A/);
  assert.match(html, /button-review-discount-A/);
  assert.match(html, /review-quote-totals/);
  assert.ok(html.indexOf('data-testid="quote-item"') < html.indexOf('data-testid="review-quote-totals"'));
  assert.match(html, /review-optional-totals/);
});

test("Review discounts are always editable and quantity editing offers explicit Save without changing the shared preview editor", () => {
  const editable = renderToStaticMarkup(createElement(ReviewDiscountField, {
    item: fixture[0]!, region: "unitedStates", onSave: () => true,
  }));
  assert.match(editable, /button-review-discount/);
  assert.doesNotMatch(editable, /quote-wide Discount settings/);
  const shared = { item: fixture[0]!, disabled: false, onSave: () => true, onCancel: () => {} };
  assert.match(renderToStaticMarkup(createElement(QuoteQuantityEditor, { ...shared, showSaveButton: true })), /Save quantity/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(QuoteQuantityEditor, shared)), /Save quantity/);
});

test("Review permits all line discounts under None/All and service repricing preserves manual corrections", () => {
  const savedWindow = globalThis.window;
  const key = "to-quote:items:v1";
  const service = { ...createServiceQuoteItem(SERVICE_OPTIONS[0]), lineId: "service",
    quantity: 2, prices: { ...prices }, systemNumber: 1 };
  const storage = new Map<string, string>();
  let rejectWrite = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (rejectWrite) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try {
    for (const discount of [{ mode: "none" as const }, { mode: "all" as const, discount: { type: "percent" as const, value: 5 } }]) {
      storage.set(key, serializeQuoteDraft([...fixture, service], { optional: "line", discount }));
      let quote = load();
      assert.equal(quote.setDiscount(quote.items[0]!, "unitedStates", { type: "percent", value: 25 }), false);
      assert.equal(quote.setReviewDiscount(quote.items[0]!, "unitedStates", { type: "percent", value: 25 }), true);
      quote = load();
      const unchanged = quote.items[0]!;
      assert.equal(unchanged.discount?.value, 25);
      assert.deepEqual(unchanged.prices, fixture[0]!.prices);
      assert.equal(quote.setReviewDiscount(quote.items.at(-1)!, "unitedStates", { type: "percent", value: 10 }), true);
      quote = load();
      assert.equal(quote.setPrice(quote.items.at(-1)!, "unitedStates", 250), true);
      quote = load();
      assert.equal(quote.items.at(-1)!.prices.unitedStates, 250);
      assert.equal(quote.items.at(-1)!.prices.southAmerica, prices.southAmerica);
      assert.equal(quote.items.at(-1)!.discount?.value, 10);
      assert.equal(quote.items.at(-1)!.quantity, 2);
      assert.deepEqual(quote.items[0], unchanged);
      assert.deepEqual(quote.linePolicy?.discount, discount);
      assert.equal(quote.setQuantity(quote.items[0]!, 7), true);
      assert.equal(load().items[0]!.discount?.value, 25);
      const before = storage.get(key);
      quote = load();
      assert.equal(quote.setReviewDiscount(quote.items[0]!, "unitedStates", { type: "percent", value: 101 }), false);
      rejectWrite = true;
      assert.equal(quote.setReviewDiscount(quote.items[0]!, "unitedStates", { type: "percent", value: 30 }), false);
      assert.equal(quote.setPrice(quote.items.at(-1)!, "unitedStates", 300), false);
      assert.equal(storage.get(key), before);
      rejectWrite = false;
    }
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: savedWindow }); }
});

test("Review exposes service unit prices but keeps catalog prices read-only", () => {
  const service = { ...createServiceQuoteItem(SERVICE_OPTIONS[0]), systemNumber: 1 };
  for (const mode of ["none", "all"] as const) {
    const quote = { items: [...fixture, service], reviewLayout: null, error: null,
      linePolicy: { optional: "line", discount: { mode, discount: { type: "percent", value: 5 } } },
    } as unknown as ReturnType<typeof useQuoteItems>;
    const html = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
      quote, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
    } }, createElement(QuoteReviewEditor, { priceListId: "us" })));
    assert.equal((html.match(/aria-label="Change quantity for /g) ?? []).length, 6);
    assert.equal((html.match(/aria-label="Change discount for /g) ?? []).length, 6);
    assert.match(html, new RegExp(`Change service price for ${service.itemNumber}`));
    assert.doesNotMatch(html, /Change service price for A/);
  }
});

test("Review totals keep regular and Optional values separate and flag incomplete prices", () => {
  const html = renderToStaticMarkup(createElement(QuoteReviewTotals, { items: fixture, priceListId: "us" }));
  assert.match(html, /\$1,080\.00/);
  assert.match(html, /\$270\.00/);
  assert.match(html, /Qty 15/);
  const missing = renderToStaticMarkup(createElement(QuoteReviewTotals, { items: fixture, priceListId: "cn" }));
  assert.match(missing, /Incomplete Total/);
  assert.match(missing, /Incomplete Optional Total/);
  assert.match(missing, /excluded from this total/);
  const onlyOptional = renderToStaticMarkup(createElement(QuoteReviewTotals, { items: fixture.map((item) => ({ ...item, optional: true })), priceListId: "us" }));
  assert.match(onlyOptional, /\$0\.00/);
  assert.match(onlyOptional, /\$1,350\.00/);
});

test("Review prices, fixed discounts and totals use currency symbols only without changing database price labels", () => {
  for (const [priceListId, currency, symbol] of [["us", "USD", "$"], ["eu-asia", "GBP", "£"], ["cn", "CNY", "¥"]] as const) {
    const item: QuoteItem = { ...fixture[0]!, prices: { ...prices, china: 150 },
      discount: { type: "amount", value: 2, currency } };
    const quote = { items: [item], reviewLayout: null, error: null } as ReturnType<typeof useQuoteItems>;
    const editor = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
      quote, priceListId, flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
    } }, createElement(QuoteReviewEditor, { priceListId })));
    const totals = renderToStaticMarkup(createElement(QuoteReviewTotals, { items: [item, { ...item, optional: true }], priceListId }));
    const visible = (editor + totals).replace(/<[^>]*>/g, "");
    assert.ok(visible.includes(symbol));
    assert.ok(visible.includes(`${symbol}2.00 / unit`));
    assert.doesNotMatch(visible, /\b(?:USD|GBP|CNY)\b/);
    const database = renderToStaticMarkup(createElement(PriceCell, { prices: item.prices, region: "unitedStates" }));
    assert.match(database, /USD/);
  }
});
