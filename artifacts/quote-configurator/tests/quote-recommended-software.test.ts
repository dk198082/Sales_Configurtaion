import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetPartQueryKey, getListSoftwarePackagesQueryKey, type PartDetail, type SoftwarePackage } from "@workspace/api-client-react";
import { buildSoftwarePackageItems, missingRecommendedSoftware, softwarePackageHeading } from "../src/lib/quote-recommended-software";
import { addQuoteItem, parseQuoteItems, quoteItemKey, setQuoteItemDiscount, type QuoteItem, type QuoteSystemContext } from "../src/lib/quote-items";
import { applyQuoteLinePolicy, serializeQuoteDraft, type QuoteLinePolicy } from "../src/lib/quote-line-policy";
import { quoteLinePricing } from "../src/lib/quote-discounts";
import { templateLinesFromQuote, quoteItemsFromTemplate } from "../src/lib/quote-templates";
import { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteSoftwareStep } from "../src/components/quote-software-step";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import { ReviewDiscountField } from "../src/components/quote-review-line-fields";
import { QuoteSummaryPanel } from "../src/components/quote-summary-panel";

const prices = { unitedStates: 1465, southAmerica: 1465, europeAsia: 1289, europeAsiaCurrency: "GBP", china: null };
const libraryPrices = { unitedStates: 294, southAmerica: 294, europeAsia: 208, europeAsiaCurrency: "GBP", china: 2709 };
const context: QuoteSystemContext = { quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" };
const none: QuoteLinePolicy = { optional: "none", discount: { mode: "none" } };
const license: PartDetail = {
  itemNumber: "21001197", description: "Single Machine Horizon Software Package", salesUnit: "ea",
  salesClassification1: "Horizon", salesClassification2: "Software", salesClassification3: null,
  itemCommGroup: null, itemCategory: null, testStandard: null, salesNotes: null, commercialText: null,
  configurationCount: 2, basePrices: { ...prices, unitedStates: null, southAmerica: null, europeAsia: null },
  gridPrices: prices, varyingPriceRegions: ["unitedStates"],
  configurations: [{ code: "21001197-PP1", name: "Other platform", prices: { ...prices, unitedStates: 7852 } },
    { code: "21001197-PP3", name: "Melt Flow Primary Platform", prices }],
};
const library: PartDetail = { ...license, itemNumber: "21001197H-L2", description: "Horizon Plastics Library",
  salesClassification3: "Horiz-LIB", configurationCount: 0, basePrices: libraryPrices, gridPrices: libraryPrices,
  varyingPriceRegions: [], configurations: [] };
const pkg: SoftwarePackage = { id: 1, name: "MFI Software Package", sc1: "MFI", updatedAt: "2026-12-03T00:00:00Z", lines: [
  { id: 1, itemNumber: license.itemNumber, configurationCode: "21001197-PP3", configurationName: "Melt Flow Primary Platform",
    quantity: 1, description: license.description, prices, available: true, horizonLibrary: false, validationError: null, discountPercent: 0 },
  { id: 2, itemNumber: library.itemNumber, configurationCode: null, configurationName: null,
    quantity: 1, description: library.description, prices: libraryPrices, available: true, horizonLibrary: true, validationError: null, discountPercent: 100 },
] };
const recommended = () => buildSoftwarePackageItems(pkg, context, 2, []);
const machine = (number: number): QuoteItem => ({ itemNumber: `MACHINE-${number}`, lineId: `machine-${number}`,
  description: "MFI machine", configurationCode: null, configurationName: null, quantity: 1, prices,
  systemNumber: number, source: { kind: "machine", ...context, classification1: "MFI" } });

test("every package heading includes its current platform, library and AFM codes without duplicate variants", () => {
  assert.equal(softwarePackageHeading(pkg), "MFI Software Package — PP3 / L2");
  const retrofit = { ...pkg, name: "Retrofit Software Package — PP1 / L1 / AFM5", lines: [
    { ...pkg.lines[0], configurationCode: "21001197-PP1" },
    { ...pkg.lines[1], itemNumber: "21001197H-L1" },
    { ...pkg.lines[1], itemNumber: "21001197H-AFM5" },
  ] };
  assert.equal(softwarePackageHeading(retrofit), retrofit.name);
  assert.equal(softwarePackageHeading({ ...retrofit, lines: pkg.lines }), "Retrofit Software Package — PP3 / L2",
    "Edited package contents replace outdated variant text in the heading");
  assert.equal(softwarePackageHeading({ ...pkg, name: "Custom Package — Special Edition", lines: [
    { ...pkg.lines[0], configurationCode: "OTHER-CONFIG" },
    { ...pkg.lines[1], itemNumber: "OTHER-PART" },
  ] }), "Custom Package — Special Edition — OTHER-CONFIG / OTHER-PART", "Preserve custom names and unfamiliar catalog codes");
});

test("MFI recommendations resolve the exact PP3 catalog configuration and library into the active System", () => {
  const lines = recommended();
  assert.deepEqual(lines.map((line) => [line.itemNumber, line.configurationCode, line.quantity, line.systemNumber]), [
    ["21001197", "21001197-PP3", 1, 2], ["21001197H-L2", null, 1, 2],
  ]);
  assert.deepEqual(lines[0].prices, prices);
  assert.deepEqual(lines[1].prices, libraryPrices);
  assert.equal(lines[1].discount?.value, 100);
  assert.equal(lines[1].horizonLibrary, true);
  assert.deepEqual(lines[1].source, { kind: "software", system: context });
  assert.deepEqual(parseQuoteItems(JSON.stringify(lines)), lines);
  assert.throws(() => buildSoftwarePackageItems(pkg, { ...context, quoteType: "tooling-accessories" }, 2, []), /does not match/);
  assert.throws(() => buildSoftwarePackageItems(pkg, { ...context, classification1: "HDT" }, 2, []), /does not match/);
  assert.throws(() => buildSoftwarePackageItems({ ...pkg, lines: [{ ...pkg.lines[0], available: false, validationError: "Configuration removed" }] }, context, 2, []), /Configuration removed/);
});

test("package library discounts override quote-wide modes while 21001197/98/99 licenses follow global discount and Optional follows policy", () => {
  for (const policy of [null, none, { optional: "line", discount: { mode: "line" } },
    { optional: "all", discount: { mode: "all", discount: { type: "percent", value: 20 } } },
    { optional: "none", discount: { mode: "all", discount: { type: "amount", value: 300, currency: "USD" } } }] as (QuoteLinePolicy | null)[]) {
    const [base, included] = recommended().map((line) => applyQuoteLinePolicy(line, policy, "unitedStates"));
    assert.equal(included.discount?.value, 100);
    assert.equal(quoteLinePricing(included, "unitedStates").lineTotal, 0);
    assert.equal(included.optional, policy?.optional === "all");
    const expectedBase = policy?.discount.mode === "all" ? policy.discount.discount.value : 0;
    assert.equal(base.discount?.value, expectedBase);
    assert.deepEqual(included.prices, libraryPrices);
    assert.equal(included.systemNumber, 2);
  }
  assert.equal(quoteLinePricing(recommended()[0], "china").lineTotal, null, "Missing China price must remain unpriced");
  assert.equal(quoteLinePricing(recommended()[1], "europeAsia").lineTotal, 0);
});

test("recommended library discounts are editable and differing discounts remain separate variants", () => {
  const included = recommended()[1];
  assert.equal(setQuoteItemDiscount([included], included, "unitedStates", { type: "percent", value: 25 })[0].discount?.value, 25);
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...included, horizonLibrary: "yes" }])), /Invalid/);
  const ordinary = { ...included, discount: { type: "percent" as const, value: 25 } };
  const lines = addQuoteItem([ordinary], included);
  assert.equal(lines.length, 2);
  assert.equal(new Set(lines.map(quoteItemKey)).size, 2);
  const html = renderToStaticMarkup(createElement(ReviewDiscountField, {
    item: included, region: "unitedStates", onSave: () => true,
  }));
  assert.match(html, /100%/);
  assert.match(html, /button-review-discount/);
});

test("recommendation completion is per System and only missing matching lines are added", () => {
  const lines = recommended();
  assert.equal(missingRecommendedSoftware([], lines).length, 2);
  assert.equal(missingRecommendedSoftware([lines[0]], lines).length, 1);
  assert.equal(missingRecommendedSoftware(lines, lines).length, 0);
  assert.equal(missingRecommendedSoftware(lines.map((line) => ({ ...line, discount: { type: "percent", value: 25 } })), lines).length, 0,
    "Editing discounts must not re-enable adding the same recommended package");
  assert.equal(missingRecommendedSoftware(lines.map((line) => ({ ...line, systemNumber: 1 })), lines).length, 2);
});

test("saving a template intentionally strips the included discount and its override", () => {
  const template = templateLinesFromQuote(recommended());
  assert.doesNotMatch(JSON.stringify(template), /discount|prices|optional/);
  const loaded = quoteItemsFromTemplate(template, { [license.itemNumber]: license, [library.itemNumber]: library });
  assert.equal(loaded[1].discountOverride, undefined);
  assert.equal(loaded[1].discount, undefined);
});

test("recommended lines save atomically, survive reloads and policy changes, and cannot duplicate on retry", () => {
  const previous = globalThis.window;
  const key = "to-quote:items:v1";
  const initialItems = [machine(1), machine(2)];
  const storage = new Map([[key, serializeQuoteDraft(initialItems, none, null, { active: 2, next: 3, numbers: [1, 2] })]]);
  let fail = false, writes = 0;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { if (fail) throw new Error("Storage full"); writes += 1; storage.set(key, value); },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try {
    let quote = load();
    const before = storage.get(key);
    fail = true;
    assert.equal(quote.addSoftwarePackage(pkg, context, 2), false);
    assert.equal(storage.get(key), before);
    assert.deepEqual(load().items, initialItems);
    fail = false;
    assert.equal(quote.addSoftwarePackage(pkg, context, 2), true);
    assert.equal(writes, 1, "The entire package must be one storage write");
    assert.equal(quote.addSoftwarePackage(pkg, context, 2), true);
    assert.equal(writes, 1, "A double-click/retry must not add duplicates or write again");
    quote = load();
    assert.equal(quote.items.length, 4);
    assert.deepEqual(quote.items.slice(0, 2), initialItems);
    assert.deepEqual(quote.items.slice(2).map((line) => line.systemNumber), [2, 2]);
    assert.equal(quote.items[3].discount?.value, 100);
    assert.equal(quote.setLinePolicy({ optional: "all", discount: { mode: "all", discount: { type: "percent", value: 20 } } }), true);
    quote = load();
    assert.equal(quote.items[2].discount?.value, 20);
    assert.equal(quote.items[3].discount?.value, 100);
    assert.equal(quote.items[3].optional, true);
    assert.equal(quote.setLinePolicy(none), true);
    quote = load();
    assert.equal(quote.items[2].discount?.value, 0);
    assert.equal(quote.items[3].discount?.value, 100);
    const snapshot = storage.get(key);
    assert.equal(quote.setDiscount(quote.items[2], "unitedStates", { type: "percent", value: 15 }), true);
    assert.equal(quote.setDiscount(quote.items[3], "unitedStates", { type: "percent", value: 5 }), true);
    assert.notEqual(storage.get(key), snapshot);
    quote = load();
    assert.equal(quote.setLinePolicy(none), true);
    assert.equal(load().items[3].discount?.value, 5);
    assert.equal(load().items[2].discount?.value, 0);
    assert.equal(quote.activateSystem(1), true);
    quote = load();
    const selectedFirst = storage.get(key);
    assert.equal(quote.addSoftwarePackage(pkg, context, 2), false, "Never add to a stale active System");
    assert.equal(storage.get(key), selectedFirst);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
});

test("Software Only and Tooling Only accept every package System Type as standalone software with stored discounts and correct source", () => {
  for (const system of [undefined, { quoteType: "tooling-accessories", classification1: null, classification3: null } as const]) {
  for (const sc1 of ["MFI", "HDT", "Hardness", "L-Series", "Met-Impact", "Plas-Impac", "Retrofit", "SL-Series", "ST-Series", "Torsion"]) {
    const lines = buildSoftwarePackageItems({ ...pkg, sc1 }, system, null);
    assert.deepEqual(lines.map((line) => line.systemNumber), [null, null]);
    const source = { kind: "software", ...(system ? { system } : {}) };
    assert.deepEqual(lines.map((line) => line.source), [source, source]);
    assert.deepEqual(lines.map((line) => line.discount?.value), [0, 100]);
    assert.deepEqual(parseQuoteItems(JSON.stringify(lines)), lines);
  }
  assert.throws(() => buildSoftwarePackageItems(pkg, system, 2), /does not match/);
  }
});

test("Software Only and Tooling Only packages save atomically, preserve existing Systems and do not duplicate on retry", () => {
  for (const system of [undefined, { quoteType: "tooling-accessories", classification1: null, classification3: null } as const]) {
  const previous = globalThis.window;
  const key = "to-quote:items:v1";
  const storage = new Map([[key, serializeQuoteDraft([machine(1)], none, null, { active: 1, next: 2 })]]);
  let fail = true, writes = 0;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => { if (fail) throw new Error("Storage full"); storage.set(name, value); writes++; },
  } } });
  function load() {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness)); return quote;
  }
  try {
    const quote = load(), before = storage.get(key);
    assert.equal(quote.addSoftwarePackage(pkg, system, null), false);
    assert.equal(storage.get(key), before);
    fail = false;
    assert.equal(quote.addSoftwarePackage(pkg, system, null), true);
    assert.equal(quote.addSoftwarePackage(pkg, system, null), true);
    assert.equal(writes, 1);
    const reloaded = load();
    assert.equal(reloaded.items.length, 3);
    assert.deepEqual(reloaded.items[0], machine(1));
    assert.equal(reloaded.activeSystemNumber, 1);
    assert.deepEqual(reloaded.items.slice(1).map((line) => [line.systemNumber, line.discount?.value]), [[null, 0], [null, 100]]);
    const source = { kind: "software", ...(system ? { system } : {}) };
    assert.deepEqual(reloaded.items.slice(1).map((line) => line.source), [source, source]);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
  }
});

function renderSoftware(
  systemContext?: QuoteSystemContext,
  step: "software-license" | "software-libraries" = "software-license",
  packages = false,
  itemsQuery = Boolean(systemContext) && step === "software-license" && !packages,
  quotedItems: QuoteItem[] = [],
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(getListSoftwarePackagesQueryKey({ sc1: "MFI" }), [pkg]);
  client.setQueryData(getListSoftwarePackagesQueryKey({ sc1: "HDT" }), []);
  client.setQueryData(getListSoftwarePackagesQueryKey(), [pkg, { ...pkg, id: 2, name: "HDT Software Package", sc1: "HDT" }]);
  for (const part of [license, library, { ...license, itemNumber: "21001198" }, { ...license, itemNumber: "21001199" }]) {
    client.setQueryData(getGetPartQueryKey(part.itemNumber), part);
  }
  const quote = { items: quotedItems, error: null, linePolicy: none, activeSystemNumber: 2, systemNumbers: [1, 2] } as unknown as ReturnType<typeof useQuoteItems>;
  const ssrSearch = packages ? "?packages=1" : itemsQuery ? "?items=1" : "";
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: `/quote/${step}`, ssrSearch },
      createElement(QuoteDraftProvider, { value: { quote, priceListId: "us", flow: { kind: "new" },
        openSource: async () => {}, setTemplateQuote: () => {} } },
        createElement(QuoteSoftwareStep, { step, priceList: "United States", priceListId: "us",
          storageError: false, quote, systemContext })))));
  client.clear(); return html;
}

test("Include Software? prompt appears in New System and Tooling Only, and Libraries/AFMs require a 97/98/99 license", () => {
  for (const source of [context, { ...context, quoteType: "tooling-accessories" as const }]) {
    const promptHtml = renderSoftware(source, "software-license", false, false);
    assert.match(promptHtml, /Include Software\?/);
    assert.match(promptHtml, /data-testid="software-include-yes"/);
    assert.match(promptHtml, /data-testid="software-include-no"/);
    assert.doesNotMatch(promptHtml, /option-software-single-machine|button-quote-next/);
  }
  // Without 21001197 / 21001198 / 21001199 quoted, Next: Add Libraries is hidden in all paths.
  for (const source of [undefined, context, { ...context, quoteType: "tooling-accessories" as const }]) {
    const withoutLicense = renderSoftware(source);
    assert.doesNotMatch(withoutLicense, /data-testid="button-quote-next"/);
    assert.doesNotMatch(withoutLicense, /status-software-license-required/);
  }
  // Once 21001197 is quoted in the active system (or standalone), Next: Add Libraries appears.
  const quotedLicense: QuoteItem = {
    itemNumber: "21001197", description: "Horizon", configurationCode: null, configurationName: null,
    quantity: 1, prices: { unitedStates: 1000, southAmerica: 1000, europeAsia: 800, europeAsiaCurrency: "GBP", china: 7000 },
    discount: { type: "percent", value: 0 }, optional: false, systemNumber: 2,
  };
  for (const source of [undefined, context, { ...context, quoteType: "tooling-accessories" as const }]) {
    const withLicense = renderSoftware(source, "software-license", false, Boolean(source), [quotedLicense]);
    assert.match(withLicense, /data-testid="button-quote-next"[^>]*href="\/quote\/software-libraries"/);
    assert.doesNotMatch(withLicense, /status-software-license-required/);
  }
});

test("software choices keep Single Machine, Multiple Machine, Add-on order in every quote path", () => {
  for (const source of [undefined, context, { ...context, quoteType: "tooling-accessories" as const }]) {
    const html = renderSoftware(source);
    const ids = [...html.matchAll(/data-testid="option-software-([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(ids, source?.quoteType === "new-system" ? ["single-machine", "multiple-machine", "add-on"] :
      ["single-machine", "multiple-machine", "add-on", "packages"]);
  }
});

test("Software Only offers Software Packages and displays packages across all System Types", () => {
  assert.match(renderSoftware(), /data-testid="option-software-packages"/);
  assert.doesNotMatch(renderSoftware(context), /data-testid="option-software-packages"/);
  const html = renderSoftware(undefined, "software-license", true);
  assert.match(html, /Software packages for all System Types/);
  assert.match(html, /MFI Software Package — PP3 \/ L2/);
  assert.match(html, /HDT Software Package — PP3 \/ L2/);
  assert.doesNotMatch(html, /· MFI|· HDT/, "Do not repeat the System Type after the package contents");
  assert.match(html, /View line details/);
  assert.match(html, /Add to Proposal/);
  assert.match(html, /data-testid="button-preview-software-package-1"/);
  assert.match(html, /data-testid="button-preview-software-package-2"/);
  assert.match(html, /href="\/quote\/software-license"/);
  assert.doesNotMatch(html, /System null|System 2|Recommended Software/);
});

test("Tooling/Accessories Only offers all Software Packages without machine prerequisites and returns to its software choices", () => {
  const tooling: QuoteSystemContext = { quoteType: "tooling-accessories", classification1: null, classification3: null };
  assert.match(renderSoftware(tooling), /data-testid="option-software-packages"/);
  const html = renderSoftware(tooling, "software-license", true);
  for (const text of ["Software packages for all System Types", "MFI Software Package", "HDT Software Package", "View line details", "Add to Proposal"]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /href="\/quote\/software\?items=1"/);
  assert.doesNotMatch(html, /href="\/quote\/software-license"|does not match|System 2|Recommended Software/);
});

test("Recommended Software is below Select Software choices only in New System, never Software Only or Libraries", () => {
  const html = renderSoftware(context);
  assert.match(html, /Recommended Software/);
  assert.doesNotMatch(html, /data-testid="software-package-details-/, "New System recommendations retain their expanded presentation");
  assert.match(html, /21001197-PP3/);
  assert.match(html, /21001197H-L2/);
  assert.match(html, /100% discount/);
  assert.match(html, /Net: \$0\.00/);
  assert.ok(html.indexOf("recommended-software-heading") > html.indexOf("option-software-multiple-machine"));
  assert.doesNotMatch(renderSoftware(), /recommended-software|Recommended Software/);
  assert.doesNotMatch(renderSoftware({ ...context, quoteType: "tooling-accessories" }), /recommended-software/);
  assert.doesNotMatch(renderSoftware(context, "software-libraries"), /recommended-software/);
  const otherFamily = renderSoftware({ ...context, classification1: "HDT" });
  assert.match(otherFamily, /No recommended software is configured/);
  assert.doesNotMatch(otherFamily, /recommended-part-/);
});

test("managed packages support other System Types, ordered quantities and independently editable library defaults", () => {
  const other = { ...pkg, sc1: "HDT", lines: [
    { ...pkg.lines[0], quantity: 3 },
    pkg.lines[1],
    { ...pkg.lines[1], id: 3, itemNumber: "21001197H-L1", description: "Second catalog library", discountPercent: 0 },
  ] };
  const lines = buildSoftwarePackageItems(other, { ...context, classification1: "HDT" }, 2, []);
  assert.equal(lines[0].quantity, 3);
  assert.deepEqual(lines.slice(1).map((line) => line.discount?.value), [100, 0]);
  const edited = { ...other, lines: other.lines.map((line) => ({ ...line, discountPercent: line.id === 2 ? 40 : line.id === 3 ? 25 : 0 })) };
  const editable = buildSoftwarePackageItems(edited, { ...context, classification1: "HDT" }, 2);
  assert.deepEqual(editable.slice(1).map((line) => line.discount?.value), [40, 25]);
  const previousSystem = { ...lines[1], systemNumber: 1 };
  assert.equal(buildSoftwarePackageItems(other, { ...context, classification1: "HDT" }, 2, [previousSystem])[1].discount?.value, 100);
  assert.equal(buildSoftwarePackageItems(other, { ...context, classification1: "HDT" }, 2, [lines[1]])[1].discount?.value, 100);
});

test("package requirements count quantities across edited-discount variants without changing existing lines", () => {
  const target = recommended().map((line) => ({ ...line, quantity: 4 }));
  const existing = [
    { ...target[0], quantity: 1, discount: { type: "percent" as const, value: 10 } },
    { ...target[0], quantity: 2, discount: { type: "percent" as const, value: 25 } },
    { ...target[1], quantity: 4, discount: { type: "percent" as const, value: 35 } },
  ];
  const snapshot = JSON.stringify(existing);
  const missing = missingRecommendedSoftware(existing, target);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].itemNumber, "21001197");
  assert.equal(missing[0].quantity, 1);
  assert.equal(JSON.stringify(existing), snapshot);
  assert.equal(missingRecommendedSoftware([...existing, ...missing], target).length, 0);
});

test("packages add stored discounts in one write without prompts and reject invalid definitions atomically", () => {
  const previous = globalThis.window;
  const key = "to-quote:items:v1";
  const original = serializeQuoteDraft([machine(1), machine(2)], none, null, { active: 2, next: 3, numbers: [1, 2] });
  let stored = original, writes = 0;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (name: string) => name === key ? stored : null, setItem: (_key: string, value: string) => { stored = value; writes++; },
  } } });
  try {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness));
    const invalid = { ...pkg, lines: [pkg.lines[0], { ...pkg.lines[1], discountPercent: 101 }] };
    assert.equal(quote.addSoftwarePackage(invalid, context, 2), false);
    assert.equal(writes, 0);
    assert.equal(stored, original);
    const twoLibraries = { ...pkg, lines: [...pkg.lines, { ...pkg.lines[1], id: 3, itemNumber: "21001197H-L1", discountPercent: 20 }] };
    assert.equal(quote.addSoftwarePackage(twoLibraries, context, 2), true);
    assert.equal(writes, 1);
    const added = parseQuoteItems(stored)!;
    assert.deepEqual(added.filter((line) => line.horizonLibrary).map((line) => line.discount?.value), [100, 20]);
    assert.equal(added.length, 5);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
});

test("edited package quantities add only the shortfall, retaining previously quoted prices and library discounts", () => {
  const previous = globalThis.window;
  const key = "to-quote:items:v1";
  const initial = recommended();
  initial[1].discount = { type: "percent", value: 35 };
  let stored = serializeQuoteDraft([machine(1), ...initial], none, null, { active: 2, next: 3, numbers: [1, 2] });
  let writes = 0;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (name: string) => name === key ? stored : null, setItem: (_key: string, value: string) => { stored = value; writes++; },
  } } });
  try {
    let quote!: ReturnType<typeof useQuoteItems>;
    function Harness() { quote = useQuoteItems("us"); return null; }
    renderToStaticMarkup(createElement(Harness));
    const edited = { ...pkg, lines: [{ ...pkg.lines[0], quantity: 3 }, pkg.lines[1]] };
    assert.equal(quote.addSoftwarePackage(edited, context, 2), true, "An already quoted library needs no new prompt");
    const saved = parseQuoteItems(stored)!;
    assert.equal(writes, 1);
    assert.equal(saved.length, 3);
    assert.equal(saved[1].quantity, 3);
    assert.deepEqual(saved[1].prices, initial[0].prices);
    assert.deepEqual(saved[2], initial[1]);
    assert.equal(quote.addSoftwarePackage(edited, context, 2), true);
    assert.equal(writes, 1);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
});

test("package license discounts remain editable in Preview and Review under universal None", () => {
  const item = recommended()[0];
  assert.equal(item.horizonLibrary, false);
  assert.equal(item.packageDiscount, true);
  const review = renderToStaticMarkup(createElement(ReviewDiscountField, {
    item, region: "unitedStates", onSave: () => true,
  }));
  assert.match(review, /button-review-discount/);
  const preview = renderToStaticMarkup(createElement(QuoteSummaryPanel, {
    items: [item], priceListId: "us", error: null, activeSystemNumber: 2, discountEditable: false,
    onRemove: () => true, onMove: () => true, onOpenSource: async () => {}, onSetQuantity: () => true, onSetDiscount: () => true,
  }));
  assert.match(preview, /Change discount for/);
  assert.throws(() => parseQuoteItems(JSON.stringify([{ ...item, packageDiscount: "yes" }])), /Invalid/);
  const ordinary = { ...item, packageDiscount: false };
  const variants = addQuoteItem([ordinary], item);
  assert.equal(variants.length, 2, "Global and package discounts must not silently change each other's editing rules");
  assert.equal(variants[0].packageDiscount, false);
  assert.equal(variants[1].packageDiscount, true);
});

test("global All Lines and None apply to 21001197/98/99 licenses while library package percentages remain independent", () => {
  const custom = { ...pkg, lines: pkg.lines.map((line) => ({ ...line, discountPercent: line.horizonLibrary ? 75 : 25 })) };
  const all: QuoteLinePolicy = { optional: "all", discount: { mode: "all", discount: { type: "percent", value: 30 } } };
  const items = buildSoftwarePackageItems(custom, context, 2).map((line) => applyQuoteLinePolicy(line, all, "unitedStates"));
  assert.deepEqual(items.map((line) => line.discount?.value), [30, 75]);
  assert.ok(items.every((line) => line.optional));
  assert.deepEqual(items.map((line) => applyQuoteLinePolicy(line, none, "unitedStates").discount?.value), [0, 75]);
});
