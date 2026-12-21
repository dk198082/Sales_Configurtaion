import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";
import { QuoteItems } from "../src/components/quote-items";
import { addQuoteItem, moveQuoteItem, parseQuoteItems, quoteItemKey, setQuoteItemDiscount, setQuoteItemQuantity, type QuoteItem } from "../src/lib/quote-items";
import { compactQuoteSystems, groupQuoteItems, nextQuoteSystem, quoteItemSystemNumber, quoteSystemColor, readQuoteSystemState, selectQuoteSystem } from "../src/lib/quote-systems";
import { summarizeQuote } from "../src/lib/quote-summary";
import { softwareQuoteSource } from "../src/lib/quote-line-source";
import { createServiceQuoteItem, SERVICE_OPTIONS } from "../src/lib/quote-services";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { serializeQuoteDraft } from "../src/lib/quote-line-policy";
import { QuoteSystemSwitcher } from "../src/components/quote-system-switcher";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { canSwitchQuoteSystems } from "../src/lib/quote-steps";
import { REGIONS } from "../src/lib/format";
import QuotePage from "../src/pages/quote";
import { Route, Router } from "wouter";
import { formatProposalScope } from "../src/lib/proposals-api";

const context = { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } as const;
function machine(systemNumber?: number, itemNumber = "10011120"): QuoteItem {
  return {
    itemNumber, description: "Configured machine", configurationCode: "110V", configurationName: "Standard",
    quantity: 1, prices: { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null },
    source: { kind: "machine", ...context }, ...(systemNumber ? { systemNumber } : {}),
    discount: { type: "percent", value: 10 },
  };
}
const standalone = (): QuoteItem => ({ ...machine(), source: softwareQuoteSource("software-license") });

test("system allocation and selection remain stable until a System is removed and numbering is compacted", () => {
  const first = nextQuoteSystem(readQuoteSystemState(null, []));
  assert.deepEqual(first, { active: 1, next: 2 });
  const second = nextQuoteSystem(first);
  assert.deepEqual(second, { active: 2, next: 3 });
  const editingFirst = selectQuoteSystem(second, 1);
  assert.deepEqual(readQuoteSystemState(JSON.stringify(editingFirst), []), { active: 1, next: 3 });
  assert.deepEqual(nextQuoteSystem(editingFirst), { active: 3, next: 4 });
  assert.deepEqual(readQuoteSystemState(JSON.stringify(first), [machine(3)]), { active: 1, next: 4 });
  assert.deepEqual(readQuoteSystemState(JSON.stringify(nextQuoteSystem(second)), []), { active: 3, next: 4 });
});

test("removing an empty System compacts memberships and layout without changing line identity, values or source", () => {
  const original = { ...machine(2), lineId: "kept", optional: true, quantity: 4 };
  const other = { ...standalone(), lineId: "other", systemNumber: null };
  const layout = [{ id: "old-first", systemNumber: 1, lineIds: [] },
    { id: "old-second", systemNumber: 2, lineIds: ["kept"] },
    { id: "standalone", systemNumber: null, lineIds: ["other"] }];
  const next = compactQuoteSystems([original, other], { active: 2, next: 3 }, layout, 1);
  assert.deepEqual(next.systems, { active: 1, next: 2, numbers: [1] });
  assert.deepEqual(next.items, [{ ...original, systemNumber: 1 }, other]);
  assert.deepEqual(next.layout, [{ ...layout[1], systemNumber: 1 }, layout[2]]);
  assert.equal(original.systemNumber, 2);
  const emptyActive = compactQuoteSystems([original], { active: 3, next: 4 }, null, 1);
  assert.deepEqual(emptyActive.systems, { active: 2, next: 3, numbers: [1, 2] });
  assert.equal(emptyActive.items[0].systemNumber, 1);
  assert.deepEqual(compactQuoteSystems([], { active: 2, next: 3 }, null, 2).systems, { active: 1, next: 2, numbers: [1] });
});

function withStoredQuote(items: QuoteItem[], action: (harness: {
  load: () => ReturnType<typeof useQuoteItems>; storage: Map<string, string>; fail: (value: boolean) => void;
}) => void) {
  const previous = globalThis.window;
  const storage = new Map([["to-quote:items:v1", serializeQuoteDraft(items, null)],
    ["to-quote:systems:v1", '{"active":2,"next":3}']]);
  let fail = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (fail) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try { action({ load, storage, fail: (value) => { fail = value; } }); }
  finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
}

test("adding a template to a quote with a reserved but empty System starts at 1 and persists atomically", () => {
  withStoredQuote([], ({ load, storage, fail }) => {
    storage.set("to-quote:systems:v1", '{"active":1,"next":2}');
    let quote = load();
    assert.equal(quote.ensureSystem(), true);
    quote = load();
    assert.equal(quote.items.length, 0);
    assert.deepEqual(quote.systemNumbers, [1]);
    const template = [machine(4, "TEMPLATE-A"), machine(9, "TEMPLATE-B")];
    const before = storage.get("to-quote:items:v1");
    fail(true);
    assert.equal(quote.addTemplate(template), false);
    assert.equal(storage.get("to-quote:items:v1"), before);
    fail(false);
    assert.equal(quote.addTemplate(template), true);
    quote = load();
    assert.deepEqual(quote.items.map((item) => item.systemNumber), [1, 2]);
    assert.deepEqual(quote.systemNumbers, [1, 2]);
    assert.equal(quote.activeSystemNumber, 2);
    assert.equal(quote.startAnotherSystem(), true);
    assert.equal(load().activeSystemNumber, 3);
  });
});

test("last-line deletion atomically renumbers the active System, reloads and allocates the next consecutive System", () => {
  const a = { ...machine(1, "A"), lineId: "a" }, b = { ...machine(1, "B"), lineId: "b" };
  const c = { ...machine(2, "C"), lineId: "c" };
  withStoredQuote([a, b, c], ({ load, storage }) => {
    let quote = load();
    assert.equal(quote.remove(a), true);
    quote = load();
    assert.equal(quote.activeSystemNumber, 2);
    assert.deepEqual(quote.systemNumbers, [1, 2]);
    assert.equal(quote.remove(b), true);
    quote = load();
    assert.equal(quote.activeSystemNumber, 1);
    assert.deepEqual(quote.items, [{ ...c, systemNumber: 1 }]);
    assert.deepEqual(JSON.parse(storage.get("to-quote:items:v1")!).systems, { active: 1, next: 2, numbers: [1] });
    // The old separate key is deliberately ignored after migrating the draft.
    storage.set("to-quote:systems:v1", "invalid legacy state");
    quote = load();
    assert.equal(quote.error, null);
    assert.equal(quote.startAnotherSystem(), true);
    quote = load();
    assert.equal(quote.activeSystemNumber, 2);
    assert.equal(quote.activateSystem(1), true);
    quote = load();
    assert.equal(quote.activeSystemNumber, 1);
    assert.deepEqual(quote.systemNumbers, [1, 2], "An empty new System must remain available after switching away and reloading");
    assert.equal(quote.activateSystem(2), true);
    quote = load();
    assert.equal(quote.activeSystemNumber, 2);
    assert.equal(quote.activateSystem(1), true);
    quote = load();
    assert.equal(quote.add(machine(undefined, "D")), true);
    assert.equal(load().items.find((item) => item.itemNumber === "D")!.systemNumber, 1);
  });
});

test("failed renumbering or System selection keeps the whole saved draft and active System unchanged", () => {
  const a = { ...machine(1, "A"), lineId: "a" }, b = { ...machine(2, "B"), lineId: "b" };
  withStoredQuote([a, b], ({ load, storage, fail }) => {
    const quote = load();
    const snapshot = [...storage];
    fail(true);
    assert.equal(quote.remove(a), false);
    assert.equal(quote.activateSystem(1), false);
    assert.deepEqual([...storage], snapshot);
    assert.equal(load().activeSystemNumber, 2);
    assert.deepEqual(load().items, [a, b]);
    fail(false);
    assert.equal(quote.remove(a), true);
    assert.deepEqual(load().systemNumbers, [1]);
  });
});

test("the System switcher shows clickable Systems and identifies the active one", () => {
  const quote = { items: [machine(1), machine(2)], activeSystemNumber: 2, systemNumbers: [1, 2] } as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
    quote, priceListId: "us", systemSwitchingEnabled: true, flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
  }, children: createElement(QuoteSystemSwitcher) }));
  assert.match(html, /Working on/);
  assert.match(html, /button-switch-system-1/);
  assert.match(html, /button-switch-system-2/);
  assert.match(html, /button-add-system/);
  assert.ok(html.indexOf("button-switch-system-2") < html.indexOf("button-add-system"));
  assert.match(html, /aria-pressed="true" disabled=""/);
  assert.match(html, /System 2/);
});

test("System switching starts at Select System Type and stays hidden on earlier screens", () => {
  for (const step of [undefined, "source", "template", "previous", "type", "line-options", "eto"]) {
    assert.equal(canSwitchQuoteSystems("new-system", step, true), false, `hidden at ${step ?? "Step 01"}`);
  }
  assert.equal(canSwitchQuoteSystems("new-system", "classification", false), true);
  for (const step of ["classification", "classification3", "next", "software", "service-calibration", "review"]) {
    assert.equal(canSwitchQuoteSystems("new-system", step, true), true);
    assert.equal(canSwitchQuoteSystems("software", step, true), false);
    assert.equal(canSwitchQuoteSystems("tooling-accessories", step, true), false);
    assert.equal(canSwitchQuoteSystems(null, step, true), false);
    assert.equal(canSwitchQuoteSystems("new-system", step, true, true), true);
  }
});

test("early quote screens hide System switching, Proposal mode hides manual Price List selection, and New Template Step 01 hides prior price list", () => {
  withStoredQuote([machine(1)], ({ storage }) => {
    const client = new QueryClient();
    storage.set("to-quote:price-list:v1", "us");
    storage.set("to-quote:type:v1", "new-system");
    storage.set("to-quote:items:v1", serializeQuoteDraft([machine(1)], { optional: "none", discount: { mode: "none" } }));
    const snapshot = [...storage];
    for (const path of ["/quote", "/quote/source", "/quote/type"]) {
      const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
        createElement(Router, { ssrPath: path }, createElement(Route, { path: "/quote/:step?", component: QuotePage }))));
      assert.doesNotMatch(html, /quote-system-switcher|Working on/, path);
      if (path === "/quote") {
        // Proposal mode does not show manual price list selection at /quote.
        assert.equal(html, "");
      } else {
        assert.match(html, /Price list: United States/);
      }
    }
    assert.deepEqual([...storage], snapshot, "Hiding prior selections must not clear or reprice the saved draft");

    // In New Template flow, /quote renders the four 2027 price-list cards cleanly without showing a prior price list.
    storage.set("to-quote:flow:v1", JSON.stringify({ kind: "template-create" }));
    const tplHtml = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(Router, { ssrPath: "/quote" }, createElement(Route, { path: "/quote/:step?", component: QuotePage }))));
    assert.match(tplHtml, /No price list selected/);
    assert.doesNotMatch(tplHtml, /Price list: United States|button-quote-review|button-quote-line-options/);
    for (const region of REGIONS) {
      assert.ok(tplHtml.includes(region.label));
      assert.match(tplHtml, new RegExp(`>${region.label}</span>[\\s\\S]*?<span class="mt-auto pt-3 text-sm font-semibold text-muted-foreground">2027</span>`));
    }
    for (const combinedLabel of ["United States 2027", "South America 2027", "Europe / Asia 2027", "China 2027"]) {
      assert.equal(tplHtml.includes(`>${combinedLabel}</span>`), false, combinedLabel);
    }
    client.clear();
  });
});

test("price-list cards keep the original names and display the year separately", () => {
  assert.deepEqual(REGIONS.map((region) => region.label), [
    "United States", "South America", "Europe / Asia", "China",
  ]);
});

test("known legacy New System lines start in System 1; standalone lines remain separate", () => {
  assert.equal(quoteItemSystemNumber(machine()), 1);
  assert.deepEqual(readQuoteSystemState(null, [machine()]), { active: 1, next: 2 });
  assert.equal(quoteItemSystemNumber({ ...machine(), source: softwareQuoteSource("software-libraries", context) }), 1);
  assert.equal(quoteItemSystemNumber(createServiceQuoteItem(SERVICE_OPTIONS[0], context)), 1);
  assert.equal(quoteItemSystemNumber(standalone()), null);
  assert.equal(quoteItemSystemNumber({ ...machine(), source: undefined }), null);
  assert.equal(quoteItemSystemNumber(machine(2)), 2);
});

test("identical parts merge only within the same system and same discount", () => {
  let items = addQuoteItem([], machine(1));
  items = addQuoteItem(items, machine(2));
  assert.equal(items.length, 2);
  assert.notEqual(quoteItemKey(items[0]), quoteItemKey(items[1]));
  items = addQuoteItem(items, { ...machine(2), quantity: 3 });
  assert.deepEqual(items.map((item) => item.quantity), [1, 4]);
  items = addQuoteItem(items, { ...machine(2), discount: { type: "percent", value: 20 } });
  items = addQuoteItem(items, standalone());
  assert.equal(items.length, 4);
  assert.equal(new Set(items.map(quoteItemKey)).size, 4);
  assert.deepEqual(parseQuoteItems(JSON.stringify(items)), items);
  const updated = setQuoteItemDiscount(setQuoteItemQuantity(items, items[1], 2), items[1], "unitedStates", { type: "percent", value: 30 });
  assert.equal(updated[0], items[0]);
  assert.equal(updated[1].systemNumber, 2);
  assert.equal(updated[1].quantity, 2);
  assert.equal(updated[1].discount?.value, 30);
  assert.equal(updated.filter((item) => quoteItemKey(item) !== quoteItemKey(updated[1])).length, 3);
});

test("reordering cannot move a line into another system; groups stay in numerical order", () => {
  const a = machine(1, "A"), b = machine(1, "B"), c = machine(2, "C");
  const items = [a, c, b];
  assert.equal(moveQuoteItem(items, a, -1), items);
  assert.equal(moveQuoteItem(items, b, 1), items);
  assert.equal(moveQuoteItem(items, c, -1), items);
  assert.equal(moveQuoteItem(items, c, 1), items);
  const moved = moveQuoteItem(items, a, 1);
  assert.deepEqual(moved, [b, c, a]);
  assert.deepEqual(groupQuoteItems(moved).map((group) => [group.systemNumber, group.items.map((item) => item.itemNumber)]), [[1, ["B", "A"]], [2, ["C"]]]);
  assert.deepEqual(groupQuoteItems([c, b], 3).map((group) => group.systemNumber), [1, 2, 3]);
  assert.equal(groupQuoteItems([c, b], 3)[2].items.length, 0);
  assert.equal(quoteSystemColor(1), quoteSystemColor(1));
  assert.notEqual(quoteSystemColor(1), quoteSystemColor(2));
});

test("service identities and prices remain independent for the same service in two systems", () => {
  const first = { ...createServiceQuoteItem(SERVICE_OPTIONS[0], context), systemNumber: 1 };
  const second = { ...first, systemNumber: 2, prices: { ...first.prices, unitedStates: 500 } };
  const items = addQuoteItem(addQuoteItem([], first), second);
  assert.equal(items.length, 2);
  assert.equal(items[0].prices.unitedStates, 0);
  assert.equal(items[1].prices.unitedStates, 500);
  assert.notEqual(quoteItemKey(items[0]), quoteItemKey(items[1]));
  assert.deepEqual(summarizeQuote(items, "unitedStates").currencyTotals, [{ currency: "USD", amount: 500 }]);
});

test("malformed system identifiers or metadata never silently replace a saved draft", () => {
  for (const value of [0, -1, 1.5, "2", Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => parseQuoteItems(JSON.stringify([{ ...machine(), systemNumber: value }])));
  }
  for (const raw of ["null", "{}", "[]", '{"active":0,"next":2}', '{"active":1,"next":"2"}']) {
    assert.throws(() => readQuoteSystemState(raw, [machine(1)]));
  }
  assert.throws(() => selectQuoteSystem({ active: 1, next: 2 }, 0));
});

test("preview and Review Quote label the same color-coded systems without changing discounted totals", () => {
  const items = addQuoteItem(addQuoteItem([], machine(1)), machine(2));
  const common = { items, priceListId: "us" as const, error: null, onRemove: () => true };
  const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    ...common, activeSystemNumber: 2, onMove: () => true, onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  const review = renderToStaticMarkup(createElement(QuoteItems, common));
  for (const number of [1, 2]) {
    assert.match(preview, new RegExp(`data-testid="quote-system-${number}"`));
    assert.match(review, new RegExp(`data-testid="review-system-${number}"`));
    assert.ok(preview.includes(quoteSystemColor(number)));
    assert.ok(review.includes(quoteSystemColor(number)));
  }
  assert.equal((preview.match(/data-testid="quote-summary-line"/g) ?? []).length, 2);
  assert.equal((review.match(/data-testid="quote-item"/g) ?? []).length, 2);
  assert.deepEqual(summarizeQuote(items, "unitedStates").currencyTotals, [{ currency: "USD", amount: 180 }]);
  const empty = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    ...common, items: [], activeSystemNumber: 1, onMove: () => true, onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  assert.match(empty, /data-testid="quote-system-1"/);
});

test("System switcher shows delete controls when deletable and deleteSystem removes all lines and compacts remaining Systems", () => {
  const twoSystems = { items: [machine(1), machine(2)], activeSystemNumber: 2, systemNumbers: [1, 2] } as ReturnType<typeof useQuoteItems>;
  const htmlTwo = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
    quote: twoSystems, priceListId: "us", systemSwitchingEnabled: true, flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
  }, children: createElement(QuoteSystemSwitcher) }));
  assert.match(htmlTwo, /button-delete-system-1/);
  assert.match(htmlTwo, /button-delete-system-2/);

  const oneEmpty = { items: [], activeSystemNumber: 1, systemNumbers: [1] } as ReturnType<typeof useQuoteItems>;
  const htmlOneEmpty = renderToStaticMarkup(createElement(QuoteDraftProvider, { value: {
    quote: oneEmpty, priceListId: "us", systemSwitchingEnabled: true, flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {},
  }, children: createElement(QuoteSystemSwitcher) }));
  assert.doesNotMatch(htmlOneEmpty, /button-delete-system-1/);

  const standalone = { ...createServiceQuoteItem(SERVICE_OPTIONS[0]) };
  const sys1Service = { ...createServiceQuoteItem(SERVICE_OPTIONS[1], context), systemNumber: 1 };
  const all = [machine(1), sys1Service, machine(2), standalone];
  const remaining = all.filter((entry) => quoteItemSystemNumber(entry) !== 1);
  const compacted = compactQuoteSystems(remaining, { active: 1, next: 3, numbers: [1, 2] }, null, 1);
  assert.equal(compacted.items.length, 2);
  assert.equal(quoteItemSystemNumber(compacted.items[0]!), 1);
  assert.equal(quoteItemSystemNumber(compacted.items[1]!), null);
  assert.deepEqual(compacted.systems, { active: 1, next: 2, numbers: [1] });
});

test("proposal scope shows System Type names with system and line counts", () => {
  assert.equal(formatProposalScope({
    systemCount: 1,
    lineCount: 7,
    systemTypes: [{ type: "MFI", count: 1 }],
  }), "1 MFI System · 7 lines");
  assert.equal(formatProposalScope({
    systemCount: 2,
    lineCount: 8,
    systemTypes: [{ type: "MFI", count: 1 }, { type: "SL-Series", count: 1 }],
  }), "1 MFI System, 1 SL-Series System · 8 lines");
});
