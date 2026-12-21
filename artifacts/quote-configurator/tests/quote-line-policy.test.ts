import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyQuoteLinePolicy, lineEntrySettings, readQuoteLinePolicy, serializeQuoteDraft, type LineMode, type QuoteLinePolicy } from "../src/lib/quote-line-policy";
import { parseQuoteItems, type QuoteItem } from "../src/lib/quote-items";
import { quoteLinePricing } from "../src/lib/quote-discounts";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteLineOptions } from "../src/components/quote-line-options";
import { QuoteSettingsBar } from "../src/components/quote-settings-bar";
import { canShowQuoteSettings } from "../src/lib/quote-steps";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { Router } from "wouter";
import { QuoteStepLayout } from "../src/components/quote-step-layout";

const item: QuoteItem = {
  lineId: "stable", systemNumber: 1, itemNumber: "10011120", description: "Machine",
  configurationCode: "A", configurationName: "110 V", quantity: 2,
  optional: false, discount: { type: "percent", value: 5 },
  prices: { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null },
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
};

test("all nine independent Discount/Optional combinations apply globally without losing line data", () => {
  for (const optional of ["all", "line", "none"] as LineMode[]) {
    for (const mode of ["all", "line", "none"] as LineMode[]) {
      const policy: QuoteLinePolicy = { optional, discount: mode === "all" ? { mode, discount: { type: "percent", value: 10 } } : { mode } };
      const changed = applyQuoteLinePolicy(item, policy, "unitedStates");
      assert.equal(changed.optional, optional === "all");
      assert.equal(changed.discount?.value, mode === "all" ? 10 : mode === "none" ? 0 : 5);
      assert.deepEqual(changed.prices, item.prices);
      assert.deepEqual(changed.source, item.source);
      assert.equal(changed.quantity, 2);
      assert.equal(changed.lineId, item.lineId);
      assert.equal(changed.systemNumber, 1);
      assert.equal(changed.configurationCode, "A");
      const entry = lineEntrySettings(policy);
      assert.equal(entry.askOptional, optional === "line");
      assert.equal(entry.askDiscount, mode === "line");
    }
  }
  assert.equal(item.discount?.value, 5);
  assert.equal(item.optional, false);
  const discounted = applyQuoteLinePolicy(item, { optional: "none", discount: { mode: "all", discount: { type: "percent", value: 10 } } }, "unitedStates");
  assert.equal(quoteLinePricing(discounted, "unitedStates").lineTotal, 180);
});

test("By Line preserves existing flags and discounts; None resets them; fixed amounts validate currencies and unit prices", () => {
  const optional = { ...item, optional: true };
  assert.deepEqual(applyQuoteLinePolicy(optional, { optional: "line", discount: { mode: "line" } }, "unitedStates"), optional);
  const zero = applyQuoteLinePolicy(optional, { optional: "none", discount: { mode: "none" } }, "unitedStates");
  assert.equal(zero.optional, false);
  assert.deepEqual(zero.discount, { type: "percent", value: 0 });
  const fixed: QuoteLinePolicy = { optional: "all", discount: { mode: "all", discount: { type: "amount", value: 20, currency: "USD" } } };
  assert.equal(quoteLinePricing(applyQuoteLinePolicy(item, fixed, "unitedStates"), "unitedStates").lineTotal, 160);
  assert.throws(() => applyQuoteLinePolicy(item, fixed, "europeAsia"), /currencies are not converted/);
  assert.throws(() => applyQuoteLinePolicy({ ...item, prices: { ...item.prices, unitedStates: 10 } }, fixed, "unitedStates"), /cannot exceed/);
});

test("line policy and items round trip atomically while legacy array drafts stay readable", () => {
  const policy: QuoteLinePolicy = { optional: "all", discount: { mode: "none" } };
  assert.deepEqual(parseQuoteItems(serializeQuoteDraft([item], policy)), [item]);
  assert.deepEqual(readQuoteLinePolicy(serializeQuoteDraft([item], policy)), policy);
  assert.deepEqual(parseQuoteItems(JSON.stringify([item])), [item]);
  assert.equal(readQuoteLinePolicy(JSON.stringify([item])), null);
  assert.equal(readQuoteLinePolicy(null), null);
  assert.throws(() => readQuoteLinePolicy(JSON.stringify({ items: [item], linePolicy: { optional: "bad" } })), /Invalid/);
});

test("bulk settings update existing and future systems atomically, and failures leave settings and lines intact", () => {
  const savedWindow = globalThis.window;
  const storage = new Map<string, string>();
  let rejectWrite = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (rejectWrite) throw new Error("Storage full"); storage.set(key, value); },
  } } });
  const key = "to-quote:items:v1";
  storage.set(key, JSON.stringify([item, { ...item, lineId: "second", systemNumber: 2 }]));
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness));
    return quote;
  }
  try {
    const policy: QuoteLinePolicy = { optional: "all", discount: { mode: "all", discount: { type: "percent", value: 12 } } };
    assert.equal(load().setLinePolicy(policy), true);
    assert.ok(load().items.every((line) => line.optional && line.discount?.value === 12));
    assert.deepEqual(load().linePolicy, policy);
    const third = { ...item, lineId: "third", systemNumber: 3, quantity: 1, optional: false };
    assert.equal(load().add(third), true);
    assert.equal(load().items[2]!.optional, true);
    assert.equal(load().items[2]!.discount?.value, 12);
    assert.equal(load().items[2]!.systemNumber, 3);
    const before = storage.get(key);
    rejectWrite = true;
    assert.equal(load().setLinePolicy({ optional: "none", discount: { mode: "none" } }), false);
    assert.equal(storage.get(key), before);
    rejectWrite = false;
    assert.equal(load().setDiscount(load().items[0]!, "unitedStates", { type: "percent", value: 99 }), false);
    assert.equal(storage.get(key), before);
    assert.equal(load().setLinePolicy({ optional: "line", discount: { mode: "line" } }), true);
    assert.equal(load().setDiscount(load().items[0]!, "unitedStates", { type: "percent", value: 9 }), true);
    assert.equal(load().items[0]!.discount?.value, 9);
    assert.equal(load().items[1]!.discount?.value, 12);
  } finally {
    if (savedWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: savedWindow });
  }
});

test("line prompts render only By Line choices and discount-only prompts are unlocked", () => {
  const render = (showOptional: boolean, showDiscount: boolean) => renderToStaticMarkup(createElement(QuoteLineOptions, {
    optional: showOptional ? null : false, showOptional, showDiscount,
    onChooseOptional: () => {}, onChooseDiscount: () => {}, onCancel: () => {},
  }));
  assert.match(render(true, true), /option-optional-yes/);
  assert.match(render(true, true), /option-add-discount-yes/);
  assert.doesNotMatch(render(false, true), /option-optional-/);
  assert.doesNotMatch(render(false, true), /disabled=""/);
  assert.doesNotMatch(render(true, false), /option-add-discount-/);
});

test("quote settings use three dropdowns with None defaults and do not change the draft on render", () => {
  let saved = false;
  const quote = {
    items: [], linePolicy: null, error: null,
    setLinePolicy: () => { saved = true; return true; },
  } as unknown as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/quote/classification" },
    createElement(QuoteDraftProvider, { value: {
      quote, priceListId: "us", openSource: async () => {}, flow: { kind: "new" }, setTemplateQuote: () => {},
    } }, createElement(QuoteSettingsBar))));
  assert.equal((html.match(/<select /g) ?? []).length, 3);
  assert.equal((html.match(/value="none" selected=""/g) ?? []).length, 2);
  assert.match(html, /select-quote-price-list/);
  assert.match(html, /select-quote-discount/);
  assert.match(html, /select-quote-optional/);
  assert.equal(saved, false);
  assert.equal(quote.linePolicy, null);
});

test("dropdown updates change only their own setting and preserve independent line edits", () => {
  const policy: QuoteLinePolicy = { optional: "none", discount: { mode: "none" } };
  const corrected = { ...item, optional: true, discount: { type: "percent" as const, value: 35 } };
  const optionalOnly = applyQuoteLinePolicy(corrected, { ...policy, optional: "all" }, "unitedStates", { optional: true });
  assert.equal(optionalOnly.optional, true);
  assert.deepEqual(optionalOnly.discount, corrected.discount);
  const discountOnly = applyQuoteLinePolicy(corrected, policy, "unitedStates", { discount: true });
  assert.equal(discountOnly.optional, true);
  assert.deepEqual(discountOnly.discount, { type: "percent", value: 0 });
  assert.deepEqual(applyQuoteLinePolicy(corrected, policy, "unitedStates", {}), corrected);
});

test("independent dropdown changes and initial defaults persist atomically without rewriting unrelated values", () => {
  const savedWindow = globalThis.window;
  const key = "to-quote:items:v1";
  const storage = new Map([[key, JSON.stringify([item])]]);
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
    assert.equal(load().setLinePolicy({ optional: "none", discount: { mode: "none" } }, {}), true);
    assert.deepEqual(load().items[0], item);
    assert.equal(load().setLinePolicy({ optional: "all", discount: { mode: "none" } }, { optional: true }), true);
    assert.equal(load().items[0]!.optional, true);
    assert.deepEqual(load().items[0]!.discount, item.discount);
    const policy: QuoteLinePolicy = { optional: "all", discount: { mode: "all", discount: { type: "percent", value: 20 } } };
    assert.equal(load().setLinePolicy(policy, { discount: true }), true);
    assert.equal(load().items[0]!.optional, true);
    assert.equal(load().items[0]!.discount?.value, 20);
    const before = storage.get(key);
    rejectWrite = true;
    assert.equal(load().setLinePolicy({ ...policy, optional: "none" }, { optional: true }), false);
    assert.equal(storage.get(key), before);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: savedWindow });
  }
});

test("quote shortcuts sit above the preview while Next remains above the selections", () => {
  const quote = { items: [], activeSystemNumber: 1, systemNumbers: [1], linePolicy: { optional: "none", discount: { mode: "none" } }, error: null } as unknown as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/quote/next" },
    createElement(QuoteDraftProvider, { value: {
      quote, priceListId: "us", systemSwitchingEnabled: true, openSource: async () => {}, flow: { kind: "new" }, setTemplateQuote: () => {},
    } }, createElement(QuoteStepLayout, {
      step: 7, title: "Select System", storageError: false,
      backHref: "/quote/classification3", systemNumber: 1,
      context: [{ label: "Sales Classification 1", value: "HDT", testId: "text-quote-sc1" }],
      nextAction: { href: "/quote/tooling-accessories", title: "Select Tooling/Accessories" },
      children: createElement("div", { "data-testid": "machine-selections" }),
    }))));
  const heading = html.slice(html.indexOf('data-testid="quote-step-heading"'), html.indexOf("</header>"));
  assert.match(heading, /button-quote-next/);
  assert.doesNotMatch(heading, /button-quote-review|button-quote-line-options/);
  assert.doesNotMatch(html, /button-quote-review|button-quote-line-options/);
  const summary = html.indexOf('data-testid="quote-summary"');
  assert.ok(summary > html.indexOf('data-testid="machine-selections"'));
  assert.ok(html.indexOf('data-testid="quote-system-switcher"') < summary);
  assert.ok(html.indexOf('data-testid="quote-settings-bar"') < html.indexOf('data-testid="quote-step-heading"'));
  assert.match(html, /button-quote-back/);
  assert.match(html, /button-quote-first-step/);
  assert.doesNotMatch(html, /text-quote-sc1|text-quote-system|overflow-x-auto whitespace-nowrap/);
});

test("Quote settings bar is enabled on New System, Tooling/Accessories Only, Software Only, and loaded templates", () => {
  for (const preStep of [undefined, "source", "template", "previous", "type", "line-options", "eto"]) {
    assert.equal(canShowQuoteSettings("new-system", preStep), false);
    assert.equal(canShowQuoteSettings("tooling-accessories", preStep), false);
    assert.equal(canShowQuoteSettings("software", preStep), false);
  }
  assert.equal(canShowQuoteSettings("new-system", "classification"), true);
  assert.equal(canShowQuoteSettings("tooling-accessories", "tooling-accessories"), true);
  assert.equal(canShowQuoteSettings("tooling-accessories", "software"), true);
  assert.equal(canShowQuoteSettings("software", "software-license"), true);
  assert.equal(canShowQuoteSettings("software", "computer-system"), true);
  assert.equal(canShowQuoteSettings(null, "order-details", true), true);
  assert.equal(canShowQuoteSettings(null, "review", true), true);
});
