import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QuoteServiceOptions } from "../src/components/quote-service-options";
import { QuoteSoftwareStep } from "../src/components/quote-software-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { SERVICE_OPTIONS, createServiceQuoteItem, parseServicePrice } from "../src/lib/quote-services";
import { parseQuoteItems, setQuoteItemQuantity, setQuoteItemServicePrice, type QuoteItem } from "../src/lib/quote-items";
import { resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { summarizeQuote } from "../src/lib/quote-summary";
import { quoteSystemColor } from "../src/lib/quote-systems";

const system = { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } as const;
const mockQuote = (items: QuoteItem[] = []) => ({
  items, error: null, add: () => true, remove: () => true, move: () => true, setQuantity: () => true, setPrice: () => true, setDiscount: () => true,
});

test("service rows show live quantities in each System's color like catalog parts", () => {
  const service = createServiceQuoteItem(SERVICE_OPTIONS[0], system);
  const items = [
    { ...service, systemNumber: 1, quantity: 2 },
    { ...service, systemNumber: 1, quantity: 3, optional: true },
    { ...service, systemNumber: 2, quantity: 4 },
    { ...service, systemNumber: null, quantity: 1 },
  ];
  const render = (lines: QuoteItem[]) => renderToStaticMarkup(createElement(Router, {
    ssrPath: "/quote/service-calibration",
    children: createElement(QuoteServiceOptions, { priceListId: "us", quote: mockQuote(lines), systemContext: system }),
  }));
  const html = render(items);
  assert.ok(html.includes(`style="color:${quoteSystemColor(1)}">Qty 5 in System 1</p>`));
  assert.ok(html.includes(`style="color:${quoteSystemColor(2)}">Qty 4 in System 2</p>`));
  assert.match(html, /<p>Qty 1 in proposal<\/p>/);
  assert.match(html, /text-xs font-bold text-foreground/);
  assert.doesNotMatch(html, />In quote</);
  const removed = render([]);
  assert.doesNotMatch(removed, /part-quote-quantity|Qty \d+ in/);
});

test("all six screenshot services start at zero and preserve both source contexts across reload", async () => {
  assert.deepEqual(SERVICE_OPTIONS.map((option) => option.itemNumber), [
    "SRVTO-Comm_Calib", "SRVTO-Install", "SRVTO-Automation", "Fee-Calib", "Fee-Train", "Fee-Rigging",
  ]);
  for (const context of [undefined, system]) for (const option of SERVICE_OPTIONS) {
    const item = createServiceQuoteItem(option, context);
    assert.equal(item.description, option.title);
    assert.equal(item.quantity, 1);
    assert.equal(item.configurationCode, null);
    assert.deepEqual(item.prices, { unitedStates: 0, southAmerica: 0, europeAsia: 0, europeAsiaCurrency: "USD", china: 0 });
    assert.deepEqual(parseQuoteItems(JSON.stringify([item])), [item]);
    const target = await resolveQuoteLineSource(item);
    const url = new URL(target.href, "https://example.test");
    assert.equal(url.pathname, "/quote/service-calibration");
    assert.equal(url.searchParams.get("item"), option.itemNumber);
    assert.deepEqual(target.source, item.source);
  }
});

test("manual service prices accept zero and decimal amounts, not negatives, exponents or extra decimal places", () => {
  for (const [text, expected] of [["0", 0], ["0.00", 0], ["123.45", 123.45], [".5", 0.5], ["1.", 1], [" 12.50 ", 12.5]] as const) {
    assert.equal(parseServicePrice(text), expected);
  }
  for (const text of ["", " ", "-1", "1.234", "abc", "NaN", "Infinity", "1e3", "1,000", "999999999999999999999999"]) {
    assert.throws(() => parseServicePrice(text));
  }
});

test("changing a service price retains quantity, order, source and all other regional prices", () => {
  const first = createServiceQuoteItem(SERVICE_OPTIONS[0], system);
  const second = createServiceQuoteItem(SERVICE_OPTIONS[1]);
  const items = setQuoteItemQuantity([first, second], first, 3);
  const snapshot = JSON.stringify(items);
  const priced = setQuoteItemServicePrice(items, first, "unitedStates", 125.5);
  assert.equal(JSON.stringify(items), snapshot);
  assert.equal(priced[0].quantity, 3);
  assert.deepEqual(priced[0].source, first.source);
  assert.deepEqual(priced[0].prices, { ...first.prices, unitedStates: 125.5 });
  assert.equal(priced[1], second);
  assert.deepEqual(summarizeQuote(priced, "unitedStates"), {
    totalQuantity: 4, unpricedLines: 0, currencyTotals: [{ currency: "USD", amount: 376.5 }],
  });
  const euro = setQuoteItemServicePrice(priced, first, "europeAsia", 200, "GBP");
  const china = setQuoteItemServicePrice(euro, first, "china", 500);
  assert.deepEqual(china[0].prices, { unitedStates: 125.5, southAmerica: 0, europeAsia: 200, europeAsiaCurrency: "GBP", china: 500 });
  assert.deepEqual(parseQuoteItems(JSON.stringify(china)), china);
  const free = setQuoteItemServicePrice(china, first, "unitedStates", 0);
  assert.equal(summarizeQuote(free, "unitedStates").unpricedLines, 0);
  assert.deepEqual(summarizeQuote(free, "unitedStates").currencyTotals, [{ currency: "USD", amount: 0 }]);
});

test("manual price updates reject invalid values and never override catalog pricing", () => {
  const service = createServiceQuoteItem(SERVICE_OPTIONS[0]);
  const catalog = { ...service, itemNumber: "10011120", source: undefined };
  for (const price of [-1, NaN, Infinity, 1.234, 1e20]) {
    assert.throws(() => setQuoteItemServicePrice([service], service, "unitedStates", price));
  }
  assert.throws(() => setQuoteItemServicePrice([catalog], catalog, "unitedStates", 123), /Only service/);
  assert.throws(() => setQuoteItemServicePrice([], service, "unitedStates", 123), /could not be found/);
  assert.throws(() => setQuoteItemServicePrice([service], service, "bad" as never, 123), /valid Price List/);
  assert.throws(() => setQuoteItemServicePrice([service], service, "europeAsia", 123, "CNY" as never), /USD or GBP/);
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...service, source: { kind: "service", system: {} } }])));
});

test("service selection renders item rows with notes and right-side Add buttons, without upfront price entry", () => {
  for (const priceListId of ["us", "eu-asia", "cn"] as const) {
    const html = renderToStaticMarkup(createElement(Router, {
      ssrPath: "/quote/service-calibration",
      children: createElement(QuoteServiceOptions, { priceListId, quote: mockQuote(), systemContext: system }),
    }));
    const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map((match) => match[0]).filter((tag) => tag.includes('data-testid="service-price-'));
    assert.equal(inputs.length, 0);
    assert.match(html, /grid-cols-\[minmax\(0,1fr\)_auto\]/);
    for (const option of SERVICE_OPTIONS) {
      assert.ok(html.includes(option.itemNumber));
      assert.ok(html.includes(option.title.replaceAll("&", "&amp;")));
      assert.ok(html.includes(option.salesNotes.replaceAll("&", "&amp;")));
      assert.ok(html.includes(`data-testid="add-service-${option.itemNumber}"`));
    }
    assert.equal((html.match(/data-testid="service-currency-/g) ?? []).length, 0);
  }
});

test("service-calibration route first asks Include Service Calibration? Yes/No before showing service options", () => {
  const quote = mockQuote([]);
  const promptHtml = renderToStaticMarkup(createElement(Router, {
    ssrPath: "/quote/service-calibration",
    children: createElement(QuoteDraftProvider, {
      value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } },
      children: createElement(QuoteSoftwareStep, { step: "service-calibration", quote, priceList: "United States · USD", priceListId: "us", storageError: false }),
    }),
  }));
  assert.match(promptHtml, /Include Service Calibration\?/);
  assert.match(promptHtml, /data-testid="service-calibration-yes"/);
  assert.match(promptHtml, /data-testid="service-calibration-no"/);
  assert.doesNotMatch(promptHtml, /data-testid="button-quote-next"/);
  assert.doesNotMatch(promptHtml, /data-testid="service-option-/);
});

test("selected service renders its saved unit price and editing controls, not another Add button", () => {
  const item = createServiceQuoteItem(SERVICE_OPTIONS[0]);
  const priced = setQuoteItemServicePrice([item], item, "unitedStates", 125.5);
  const quote = mockQuote(priced);
  const html = renderToStaticMarkup(createElement(Router, {
    ssrPath: "/quote/service-calibration",
    ssrSearch: "items=1",
    children: createElement(QuoteDraftProvider, {
      value: { quote, priceListId: "us", openSource: async () => {}, setTemplateQuote: () => {}, flow: { kind: "new" } },
      children: createElement(QuoteSoftwareStep, { step: "service-calibration", quote, priceList: "United States · USD", priceListId: "us", storageError: false }),
    }),
  }));
  assert.match(html, /Add Service Calibration/);
  assert.match(html, /href="\/quote\/service-calibration"/);
  assert.match(html, new RegExp(`data-testid="save-service-price-${item.itemNumber}"`));
  assert.doesNotMatch(html, new RegExp(`data-testid="add-service-${item.itemNumber}"`));
  assert.deepEqual(
    [...html.matchAll(/data-testid="service-option-([^"]+)"/g)].map((m) => m[1]),
    ["SRVTO-Comm_Calib", "SRVTO-Install", "SRVTO-Automation", "Fee-Calib", "Fee-Train", "Fee-Rigging"],
  );
  assert.match(html, /value="125.5"/);
  assert.match(html, /data-testid="quote-summary"/);
  assert.match(html, /<a[^>]*href="\/quote\/source"[^>]*>Return to Start<\/a>/);
  assert.ok(html.indexOf('data-testid="button-quote-first-step"') < html.indexOf('data-testid="button-quote-back"'));
  assert.ok(html.indexOf('data-testid="button-quote-next"') < html.indexOf('data-testid="service-option-Fee-Train"'));
  assert.equal((html.match(/data-testid="button-quote-next"/g) ?? []).length, 1);
  assert.match(html, /href="\/quote\/order-details"/);
  assert.doesNotMatch(html, /Details to be defined/);
});
