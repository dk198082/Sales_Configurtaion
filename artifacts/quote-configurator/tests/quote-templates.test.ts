import assert from "node:assert/strict";
import { QuoteTemplatePreview, TemplatePreviewLines } from "../src/components/quote-template-preview";
import { test } from "node:test";
import { getListTemplatesQueryKey, getListUsersQueryKey, type PartDetail, type TemplateSummary } from "@workspace/api-client-react";
import type { QuoteItem } from "../src/lib/quote-items";
import { mergeTemplateIntoQuote, quoteItemsFromTemplate, templateLinesFromQuote } from "../src/lib/quote-templates";
import { parseQuoteFlow, withTemplateQuote, isTemplateQuote } from "../src/lib/quote-flow";
import { QUOTE_SOURCES, quoteStepNavigation, QUOTE_LATER_STEPS } from "../src/lib/quote-steps";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteOrderDetails } from "../src/components/quote-order-details";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { TemplatePriceLists } from "../src/components/template-price-lists";
import { QuoteTemplateSelectStep, templateGroups } from "../src/components/quote-template-select-step";
import { QuoteSaveTemplate } from "../src/components/quote-save-template";
import TemplatesPage from "../src/pages/templates";
import { TEMPLATE_PRICE_LISTS, templateMatchesPriceList } from "../src/lib/template-price-lists";
import { setWorkingAs } from "../src/hooks/use-working-as";

const systemTemplate = (id: number, priceListIds: TemplateSummary["priceListIds"]): TemplateSummary => ({
  id, name: `System Template ${id}`, scope: "system", priceListIds, ownerUserId: null, ownerName: null,
  sharedWithUserIds: [], lineCount: 1, systemCount: 0, updatedAt: new Date("2026-12-07T12:00:00Z"),
});

test("System templates match every associated Price List without filtering owned or shared User templates", () => {
  const system = systemTemplate(100, ["us", "eu-asia"]);
  const mine: TemplateSummary = { ...systemTemplate(101, []), scope: "user", ownerUserId: 5 };
  const shared: TemplateSummary = { ...mine, id: 102, ownerUserId: 6, sharedWithUserIds: [5] };
  for (const { id } of TEMPLATE_PRICE_LISTS) {
    assert.equal(templateMatchesPriceList(system, id), id === "us" || id === "eu-asia");
    assert.equal(templateMatchesPriceList(mine, id), true);
    const groups = templateGroups([system, mine, shared], 5, id);
    assert.equal(groups[0].items.length, id === "us" || id === "eu-asia" ? 1 : 0);
    assert.deepEqual(groups[1].items, [mine]);
    assert.deepEqual(groups[2].items, [shared]);
  }
  assert.deepEqual(templateGroups([system], null)[0].items, [system], "Management must not filter by Price List");
});

test("System template associations expose all four checkboxes and support multiple selected regions", () => {
  const html = renderToStaticMarkup(createElement(TemplatePriceLists, { selected: ["us", "cn"], onChange: () => {} }));
  for (const { id, label } of TEMPLATE_PRICE_LISTS) {
    assert.ok(html.includes(`checkbox-template-price-list-${id}`));
    assert.ok(html.includes(label));
  }
  assert.equal((html.match(/checked=""/g) ?? []).length, 2);
});

test("quote template cards use the current Price List and defensively exclude unrelated cached System templates", () => {
  for (const { id: priceListId } of TEMPLATE_PRICE_LISTS) {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(getListUsersQueryKey(), []);
    const templates = [systemTemplate(100, ["us", "eu-asia"]), systemTemplate(101, ["sa", "cn"])];
    client.setQueryData(getListTemplatesQueryKey({ priceListId }), templates);
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(Router, { ssrPath: "/quote/template" },
        createElement(QuoteDraftProvider, { value: {
          quote: { items: [] } as unknown as ReturnType<typeof useQuoteItems>, priceListId, flow: { kind: "new" },
          openSource: async () => {}, setTemplateQuote: () => {},
        } }, createElement(QuoteTemplateSelectStep, { priceList: priceListId, storageError: false, onLoaded: () => {} })))));
    const expected = priceListId === "us" || priceListId === "eu-asia" ? 100 : 101;
    assert.ok(html.includes(`System Template ${expected}`));
    assert.ok(html.includes(`button-preview-template-${expected}`));
    assert.ok(!html.includes(`System Template ${expected === 100 ? 101 : 100}`));
    client.clear();
  }
});

test("template detail previews display every line in saved order, with configurations, quantities, Systems and service names", () => {
  const html = renderToStaticMarkup(createElement(TemplatePreviewLines, { lines: [
    { itemNumber: "00100", description: "Machine <unsafe>", configurationCode: "110V", configurationName: "Standard", quantity: 2, systemNumber: 1 },
    { itemNumber: "00100", description: "Machine", configurationCode: "220V", configurationName: "Alternate", quantity: 5, systemNumber: 2 },
    { itemNumber: "Fee-Train", description: null, configurationCode: null, configurationName: null, quantity: 3, systemNumber: null },
    { itemNumber: "retired", description: null, configurationCode: null, configurationName: null, quantity: 1, systemNumber: null },
  ] }));
  assert.equal((html.match(/data-testid="template-preview-line"/g) ?? []).length, 4);
  for (const text of ["00100", "110V", "Standard", "220V", "Alternate", "System 1", "System 2", "Standalone", "Quantity", "Training by Salesperson", "Not in catalog"]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.indexOf("110V") < html.indexOf("220V"));
  assert.ok(html.includes("Machine &lt;unsafe&gt;"));
  assert.ok(!html.includes("<input"));
  assert.ok(!html.includes("<button"));
});

test("template detail previews open separately from adding and have an explicit empty state", () => {
  let additions = 0;
  const html = renderToStaticMarkup(createElement(QuoteTemplatePreview, {
    template: systemTemplate(100, ["us"]), priceListId: "us", busy: false, adding: false, addError: null,
    onOpen: () => {}, onAdd: () => { additions += 1; },
  }));
  assert.ok(html.includes('data-testid="button-preview-template-100"'));
  assert.ok(html.includes("View line details"));
  assert.equal(additions, 0);
  assert.ok(renderToStaticMarkup(createElement(TemplatePreviewLines, { lines: [] })).includes("This template has no lines."));
});

test("template management displays all System templates for Admin and hides them for Sales users", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const users = [{ id: 1, name: "Bobby Tait", email: "btait@tiniusolsen.com" }, { id: 2, name: "Admin", email: null }];
  client.setQueryData(getListUsersQueryKey(), users);
  client.setQueryData(getListTemplatesQueryKey({ userId: 2 }), [systemTemplate(100, ["us"]), systemTemplate(101, ["cn"])]);
  client.setQueryData(getListTemplatesQueryKey({ userId: 1 }), [systemTemplate(100, ["us"]), systemTemplate(101, ["cn"])]);

  setWorkingAs(2);
  const adminHtml = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/templates" }, createElement(TemplatesPage))));
  for (const id of [100, 101]) {
    assert.ok(adminHtml.includes(`template-row-${id}`));
    assert.ok(adminHtml.includes(`button-template-price-lists-${id}`));
  }
  assert.ok(adminHtml.includes("Price Lists: United States"));
  assert.ok(adminHtml.includes("Price Lists: China"));

  setWorkingAs(1);
  const salesHtml = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/templates" }, createElement(TemplatesPage))));
  assert.ok(salesHtml.includes("templates-group-system"));
  assert.ok(salesHtml.includes("template-row-100"));
  assert.ok(!salesHtml.includes("button-template-price-lists-100"));
  assert.ok(!salesHtml.includes("button-rename-template-100"));
  assert.ok(!salesHtml.includes("button-delete-template-100"));
  assert.ok(!salesHtml.includes("button-add-template-parts-100"));
  assert.ok(salesHtml.includes("templates-group-mine"));
  assert.ok(salesHtml.includes("templates-group-shared"));
  setWorkingAs(null);
  client.clear();
});

test("saving a new System template defaults its association to the quote's current Price List (Admin only)", () => {
  const users = [{ id: 1, name: "Bobby Tait", email: "btait@tiniusolsen.com" }, { id: 2, name: "Admin", email: null }];
  setWorkingAs(2);
  for (const { id: priceListId } of TEMPLATE_PRICE_LISTS) {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(getListUsersQueryKey(), users);
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(QuoteDraftProvider, { value: {
        quote: {} as ReturnType<typeof useQuoteItems>, priceListId, flow: { kind: "new" },
        openSource: async () => {}, setTemplateQuote: () => {},
      } }, createElement(QuoteSaveTemplate, { items: [] }))));
    assert.ok(new RegExp(`data-testid="checkbox-template-price-list-${priceListId}"[^>]*checked=""`).test(html));
    // The other checked input is the System template-scope radio.
    assert.equal((html.match(/checked=""/g) ?? []).length, 2);
    client.clear();
  }
  setWorkingAs(1);
  const salesClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  salesClient.setQueryData(getListUsersQueryKey(), users);
  const salesHtml = renderToStaticMarkup(createElement(QueryClientProvider, { client: salesClient },
    createElement(QuoteDraftProvider, { value: {
      quote: {} as ReturnType<typeof useQuoteItems>, priceListId: "us", flow: { kind: "new" },
      openSource: async () => {}, setTemplateQuote: () => {},
    } }, createElement(QuoteSaveTemplate, { items: [] }))));
  assert.ok(!salesHtml.includes("radio-template-scope-system"));
  assert.ok(salesHtml.includes("radio-template-scope-user"));
  setWorkingAs(null);
  salesClient.clear();
});

const context = { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } as const;
const prices = { unitedStates: 100, southAmerica: 120, europeAsia: 80, europeAsiaCurrency: "GBP", china: null };
const line = (systemNumber: number | undefined, extra: Partial<QuoteItem> = {}): QuoteItem => ({
  itemNumber: "10011120", description: "Machine", configurationCode: "110V", configurationName: "Standard", quantity: 2, prices,
  source: { kind: "machine", ...context }, ...(systemNumber ? { systemNumber } : {}), ...extra,
});

test("templates keep part numbers, configurations, quantities and System grouping, but never prices, discounts or Optional", () => {
  const lines = templateLinesFromQuote([
    line(3, { discount: { type: "percent", value: 10 } }),
    line(3, { optional: true, quantity: 1 }),
    line(5),
    { ...line(undefined), itemNumber: "Fee-Train", configurationCode: null, configurationName: null, quantity: 1, source: { kind: "service" } },
  ]);
  assert.deepEqual(lines.map((l) => [l.itemNumber, l.configurationCode, l.quantity, l.systemNumber]), [
    ["10011120", "110V", 3, 1], ["10011120", "110V", 2, 2], ["Fee-Train", null, 1, null],
  ]);
  const text = JSON.stringify(lines);
  for (const forbidden of ["prices", "discount", "optional", "unitedStates", "GBP"]) assert.ok(!text.includes(forbidden), forbidden);
});

const part = (overrides: Partial<PartDetail> = {}): PartDetail => ({
  itemNumber: "10011120", description: "Catalog machine", salesUnit: null, salesClassification1: "MFI", salesClassification2: "Machine",
  salesClassification3: "MP1200MAN", itemCommGroup: null, itemCategory: null, testStandard: null, salesNotes: null,
  configurationCount: 1, basePrices: null, gridPrices: null, varyingPriceRegions: [], commercialText: null,
  configurations: [{ code: "110V", name: "Standard", prices: { ...prices, unitedStates: 150 } }], ...overrides,
});

test("loading a template reprices from the current catalog with zero discounts and Optional = No", () => {
  const items = quoteItemsFromTemplate([
    { itemNumber: "10011120", configurationCode: "110V", quantity: 2, systemNumber: 1, source: { kind: "machine", ...context } },
    { itemNumber: "Fee-Calib", configurationCode: null, quantity: 3, systemNumber: null, source: null },
  ], { "10011120": part() });
  assert.equal(items[0]!.prices.unitedStates, 150);
  assert.equal(items[0]!.description, "Catalog machine");
  assert.equal(items[0]!.discount, undefined);
  assert.equal(items[0]!.optional, undefined);
  assert.equal(items[1]!.quantity, 3);
  assert.equal(items[1]!.prices.unitedStates, 0);
  assert.throws(() => quoteItemsFromTemplate([{ itemNumber: "10011120", configurationCode: "220V", quantity: 1, systemNumber: null }], { "10011120": part() }), /10011120 \/ 220V/);
  assert.throws(() => quoteItemsFromTemplate([{ itemNumber: "GONE", configurationCode: null, quantity: 1, systemNumber: null }], { GONE: null }), /GONE/);
});

test("templates start at System 1 in empty quotes even when a System was already reserved", () => {
  const template = [line(4), line(9), line(4, { quantity: 1 })];
  const original = structuredClone(template);
  for (const systems of [{ active: null, next: 1 }, { active: 1, next: 2 }, { active: 7, next: 8 }]) {
    const result = mergeTemplateIntoQuote([], systems, template);
    assert.deepEqual(result.items.map((item) => [item.systemNumber, item.quantity]), [[1, 3], [2, 2]]);
    assert.deepEqual(result.systems, { active: 2, next: 3 });
  }
  assert.deepEqual(template, original);
  assert.deepEqual(mergeTemplateIntoQuote([], { active: 1, next: 2 }, []).systems, { active: 1, next: 2 });
  const standalone = mergeTemplateIntoQuote([], { active: 1, next: 2 }, [{ ...line(undefined), systemNumber: null }]);
  assert.equal(standalone.items[0].systemNumber, null);
  assert.deepEqual(standalone.systems, { active: 1, next: 2 });
});

test("template Systems get new numbers after existing ones and never merge into existing Systems", () => {
  const existing = [line(1), line(2)];
  const result = mergeTemplateIntoQuote(existing, { active: 2, next: 3 }, [line(1), line(2), line(1, { quantity: 1 })]);
  assert.deepEqual(result.items.map((i) => [i.systemNumber, i.quantity]), [[1, 2], [2, 2], [3, 3], [4, 2]]);
  assert.deepEqual(result.systems, { active: 4, next: 5 });
  const none = mergeTemplateIntoQuote(existing, { active: 2, next: 3 }, []);
  assert.deepEqual(none.systems, { active: 2, next: 3 });
});

test("Order Details omits the Template Proposal checkbox and template-create skips Order Details", () => {
  assert.deepEqual(parseQuoteFlow(null), { kind: "new" });
  assert.deepEqual(parseQuoteFlow("bad"), { kind: "new" });
  assert.deepEqual(parseQuoteFlow(JSON.stringify({ kind: "template-create" })), { kind: "template-create" });
  assert.deepEqual(parseQuoteFlow(JSON.stringify({ kind: "template-load", templateId: 4, templateName: "A" })), { kind: "template-load", templateId: 4, templateName: "A" });
  assert.ok(!QUOTE_SOURCES.some((source) => source.id === ("template-create" as string)));
  const checked = withTemplateQuote({ kind: "new" }, true);
  assert.equal(isTemplateQuote(parseQuoteFlow(JSON.stringify(checked))), true);
  assert.deepEqual(withTemplateQuote(checked, false), { kind: "new" });

  // Normal proposal flow retains Order Details before Review.
  const reviewNormal = quoteStepNavigation(QUOTE_LATER_STEPS.find((step) => step.id === "review"));
  assert.equal(reviewNormal.back, "/quote/order-details");

  // New Template flow (includeOrderDetails = false) skips Order Details straight to Review.
  const anotherSystemTemplate = quoteStepNavigation(
    QUOTE_LATER_STEPS.find((step) => step.id === "another-system"),
    -1,
    "/quote/next",
    true,
    false,
  );
  assert.equal(anotherSystemTemplate.next, "/quote/review");
  const reviewTemplate = quoteStepNavigation(
    QUOTE_LATER_STEPS.find((step) => step.id === "review"),
    -1,
    "/quote/next",
    true,
    false,
  );
  assert.equal(reviewTemplate.back, "/quote/another-system");
  assert.equal(reviewTemplate.number, 7);

  // Order Details always renders the fields without a Template Proposal checkbox.
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(QuoteDraftProvider, {
    value: { quote: {} as ReturnType<typeof useQuoteItems>, priceListId: "us", flow: { kind: "new" }, openSource: async () => {}, setTemplateQuote: () => {} },
  }, createElement(QuoteOrderDetails))));
  assert.doesNotMatch(html, /checkbox-template-quote/);
  assert.doesNotMatch(html, /Template Proposal/);
  for (const name of ["quoteNumber", "customerCompany", "contactName", "contactEmail", "contactPhone", "preparedBy",
    "addressStreet1", "addressStreet2", "addressStreet3", "addressCity", "addressState", "addressPostalCode", "addressCountry",
    "shipMethod", "namedPlace", "paymentTerms", "deliveryTerms", "endUser"]) {
    assert.match(html, new RegExp(`input-order-${name}`));
  }
  assert.match(html, /Customer Address/);
  for (const option of [
    "Air", "Sea", "Road",
    "CIP : Carriage and Insurance Paid To", "DAP : Delivery at Place", "DDP : Delivered Duty Paid", "EXW : Ex-Works",
    "Net 30 Days", "Net 45 Days", "Net 60 Days", "Cash in Advance",
  ]) {
    assert.ok(html.includes(`<option value="${option}">${option}</option>`), `Missing dropdown option: ${option}`);
  }
  assert.doesNotMatch(html, /input-order-shipToAddress|input-order-billToAddress|Ship To Address|Bill To Address/);
  assert.match(html, /readOnly=""/);
});
