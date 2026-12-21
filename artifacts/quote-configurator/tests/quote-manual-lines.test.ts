import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetPartQueryKey, getListPartsQueryKey, type PartSummary, type PartDetail } from "@workspace/api-client-react";
import { QuoteManualLines, manualPartsQuery } from "../src/components/quote-manual-lines";
import { QuotePartConfigurations } from "../src/components/quote-manual-part-row";
import { QuotePartQuantityStatus } from "../src/components/quote-part-quantity-status";
import { QuoteCatalogParts } from "../src/components/quote-software-parts";
import { torsionToolingFilters } from "../src/lib/quote-tooling";
import { quoteSystemColor } from "../src/lib/quote-systems";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { parseQuoteItems, setQuoteItemServicePrice, type QuoteItem } from "../src/lib/quote-items";
import { applyQuoteLinePolicy } from "../src/lib/quote-line-policy";
import { MACHINE_PAGE_SIZE, resolveQuoteLineSource } from "../src/lib/quote-line-source";
import { templateLinesFromQuote, quoteItemsFromTemplate } from "../src/lib/quote-templates";
import { countCustomItems, createCustomQuoteItem, nextCustomItemNumber } from "../src/lib/quote-custom-items";
import { buildQuoteDocument, defaultQuoteDocumentDetails } from "../src/lib/quote-document";
import { QuoteDocument } from "../src/components/quote-document";

const prices = { unitedStates: 15, southAmerica: 18, europeAsia: 12, europeAsiaCurrency: "GBP", china: null };
const part: PartSummary = {
  itemNumber: "000123", description: "General catalog accessory", salesUnit: "ea",
  salesClassification1: "Other", salesClassification2: "Accessory", salesClassification3: null,
  itemCommGroup: null, itemCategory: "Other", testStandard: null, salesNotes: null,
  configurationCount: 0, basePrices: prices, gridPrices: prices, varyingPriceRegions: [],
};

function render(items: PartSummary[], total = items.length, region: "us" | "cn" = "us", quoteItems: QuoteItem[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(getListPartsQueryKey(manualPartsQuery("000", 1)), { items, total, page: 1, pageSize: 10 });
  const quote = { items: quoteItems, activeSystemNumber: 2 } as unknown as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Router, { ssrPath: "/quote/review?item=000" },
      createElement(QuoteDraftProvider, { value: {
        quote, priceListId: region, flow: { kind: "new" }, setTemplateQuote: () => {}, openSource: async () => {},
      } }, createElement(QuoteManualLines, { priceListId: region })))));
  client.clear();
  return html;
}

test("Review Quote searches the entire catalog without classification, category or price restrictions", () => {
  assert.deepEqual(manualPartsQuery(" 000 ", 2), { search: "000", page: 2, pageSize: 10 });
  assert.deepEqual(manualPartsQuery("", 1), { page: 1, pageSize: 10 });
  const html = render([part], 21);
  assert.match(html, /General catalog accessory/);
  assert.match(html, /review-part-000123/);
  assert.match(html, /button-review-add-000123/);
  assert.match(html, /Search Product Database/);
  assert.doesNotMatch(html, /select-review-system|button-review-search/);
  assert.match(html, /Page 1 \/ 3/);
  assert.match(html, /\$15\.00/);
});

test("manual search shows configuration pricing, missing regional prices and empty results explicitly", () => {
  assert.match(render([{ ...part, configurationCount: 2, varyingPriceRegions: ["unitedStates"] }]), /per config/);
  const unpriced = render([part], 1, "cn");
  assert.match(unpriced, /No price/);
  assert.match(unpriced, /button-review-add-000123/);
  assert.match(render([]), /No matching parts/);
});

test("manual search displays the actual configuration count between price and Add to Quote only for configured parts", () => {
  const html = render([{ ...part, configurationCount: 4 }]);
  assert.match(html, /4 configs/);
  assert.match(html, /aria-expanded="false"/);
  assert.ok(html.indexOf('button-review-configs-000123') < html.indexOf('button-review-add-000123'));
  assert.ok(html.indexOf("$15.00") < html.indexOf('button-review-configs-000123'));
  assert.doesNotMatch(render([part]), /button-review-configs-/);
  assert.match(render([{ ...part, configurationCount: 1 }]), /1 config</);
});

test("expanded configurations show every code, description and regional price together without clipping", () => {
  const detail: PartDetail = { ...part, configurationCount: 4, commercialText: null,
    configurations: [1, 2, 3, 4].map((n) => ({ code: `CFG-${n}`, name: `Configuration option ${n}`,
      prices: { ...prices, europeAsia: n * 10 } })) };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(getGetPartQueryKey(part.itemNumber), detail);
  const draw = (priceListId: "eu-asia" | "cn") => renderToStaticMarkup(createElement(QueryClientProvider, {
    client, children: createElement(QuotePartConfigurations, { itemNumber: part.itemNumber, priceListId }),
  }));
  const html = draw("eu-asia");
  for (const n of [1, 2, 3, 4]) {
    assert.match(html, new RegExp(`CFG-${n}`));
    assert.match(html, new RegExp(`Configuration option ${n}`));
    assert.ok(html.includes(`£${n * 10}.00`));
  }
  assert.equal((html.match(/data-testid="review-config-/g) ?? []).length, 4);
  assert.doesNotMatch(html, /max-h-|overflow-y-|GBP/);
  assert.equal((draw("cn").match(/No price/g) ?? []).length, 4);
  client.clear();
});

test("part rows show live quantities per System inside the line instead of an added-to-quote message", () => {
  const base: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: "CFG-1",
    configurationName: "First", prices, quantity: 1, systemNumber: 1 };
  const items = [base, { ...base, quantity: 2, optional: true }, { ...base, systemNumber: 2, quantity: 4 },
    { ...base, systemNumber: null, quantity: 5 }, { ...base, itemNumber: "different", quantity: 90 }];
  const html = render([part], 1, "us", items);
  const row = html.slice(html.indexOf('data-testid="review-part-000123"'), html.indexOf("</tr>", html.indexOf('data-testid="review-part-000123"')));
  assert.match(row, /Qty 3 in System 1/);
  assert.match(row, /Qty 4 in System 2/);
  assert.match(row, /Qty 5 in proposal/);
  assert.doesNotMatch(html, /added to quote|Qty 90/);
  assert.doesNotMatch(render([part]), /part-quote-quantity/);
  assert.match(render([part], 1, "us", [{ ...base, quantity: 7, systemNumber: 2 }]), /Qty 7 in System 2/);
});

test("Tooling/Accessories catalog rows show live per-System quantities", () => {
  const toolingPart: PartSummary = {
    ...part, itemNumber: "10005001", description: "T-Slotted Face Plates 60K in-lbf Torsion Tester",
    salesClassification1: "Torsion", salesClassification2: "Misc", itemCategory: "Tooling / Accessory",
  };
  const renderTooling = (quoteItems: QuoteItem[]) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const filters = torsionToolingFilters();
    client.setQueryData(getListPartsQueryKey({ columnFilters: JSON.stringify(filters), page: 1, pageSize: MACHINE_PAGE_SIZE }), {
      items: [toolingPart], total: 1, page: 1, pageSize: MACHINE_PAGE_SIZE,
    });
    const quote = { items: quoteItems, activeSystemNumber: 3 } as unknown as ReturnType<typeof useQuoteItems>;
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(Router, { ssrPath: "/quote/tooling-accessories" },
        createElement(QuoteDraftProvider, { value: {
          quote, priceListId: "us", flow: { kind: "new" }, setTemplateQuote: () => {}, openSource: async () => {},
        } }, createElement(QuoteCatalogParts, {
          id: "torsion-tooling", label: "Torsion Tooling/Accessories", priceListId: "us", filters, onChoose: () => {},
        })))));
    client.clear();
    return html;
  };
  assert.doesNotMatch(renderTooling([]), /part-quote-quantity/);
  const quoted = renderTooling([{
    itemNumber: "10005001", description: toolingPart.description, configurationCode: null, configurationName: null,
    prices, quantity: 1, systemNumber: 3,
  }]);
  const row = quoted.slice(quoted.indexOf('data-testid="software-part-10005001"'), quoted.indexOf("</tr>", quoted.indexOf('data-testid="software-part-10005001"')));
  assert.match(row, /Qty 1 in System 3/);
  assert.ok(row.includes(`color:${quoteSystemColor(3)}`));
});

test("configuration row quantities match that exact configuration and update after removal", () => {
  const base: QuoteItem = { itemNumber: part.itemNumber, description: part.description, configurationCode: "CFG-1",
    configurationName: "First", prices, quantity: 1, systemNumber: 1 };
  const items = [base, { ...base, quantity: 2 }, { ...base, configurationCode: "CFG-2", systemNumber: 2, quantity: 4 }];
  const show = (configurationCode: string, quoteItems = items) => renderToStaticMarkup(createElement(QuotePartQuantityStatus, {
    items: quoteItems, itemNumber: part.itemNumber, configurationCode,
  }));
  assert.match(show("CFG-1"), /Qty 3 in System 1/);
  assert.match(show("CFG-1"), /font-bold/);
  assert.ok(show("CFG-1").includes(`color:${quoteSystemColor(1)}`));
  assert.ok(show("CFG-2").includes(`color:${quoteSystemColor(2)}`));
  assert.doesNotMatch(show("CFG-1"), /System 2/);
  assert.match(show("CFG-2"), /Qty 4 in System 2/);
  assert.equal(show("CFG-3"), "");
  assert.equal(show("CFG-1", []), "");

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(getGetPartQueryKey(part.itemNumber), { ...part, configurations: [
    { code: "CFG-1", name: "First", prices }, { code: "CFG-2", name: "Second", prices },
  ] });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client,
    children: createElement(QuotePartConfigurations, { itemNumber: part.itemNumber, priceListId: "us", quoteItems: items }),
  }));
  assert.match(html, /Qty 3 in System 1/);
  assert.match(html, /Qty 4 in System 2/);
  client.clear();
});

test("manually added catalog lines retain their identities, prices and search source after reload and template reuse", async () => {
  const item: QuoteItem = {
    itemNumber: part.itemNumber, description: part.description, configurationCode: null, configurationName: null,
    quantity: 3, prices, source: { kind: "catalog" }, systemNumber: 2,
  };
  assert.deepEqual(parseQuoteItems(JSON.stringify([item])), [item]);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Manual source navigation should not need a catalog classification lookup."); };
    const target = await resolveQuoteLineSource(item);
    assert.equal(new URL(target.href, "https://example.test").pathname, "/quote/review");
    assert.equal(new URL(target.href, "https://example.test").searchParams.get("item"), "000123");
    assert.deepEqual(target.source, { kind: "catalog" });
  } finally { globalThis.fetch = originalFetch; }
  const lines = templateLinesFromQuote([item]);
  const restored = quoteItemsFromTemplate(lines, { [part.itemNumber]: { ...part, configurations: [], commercialText: null } });
  assert.deepEqual(restored[0]!.source, { kind: "catalog" });
  assert.equal(restored[0]!.quantity, 3);
  assert.equal(restored[0]!.prices.china, null);
});

test("TBC and ETO numbering increments sequentially, caps at 6 each, and reuses removed slots", () => {
  const tbcItems: QuoteItem[] = [];
  for (let i = 1; i <= 6; i++) {
    const next = nextCustomItemNumber(tbcItems, "tbc");
    assert.equal(next, `TBC-0${i}`);
    tbcItems.push(createCustomQuoteItem({
      kind: "tbc", itemNumber: next!, displayItemNumber: `DISP-TBC-${i}`, description: `Custom TBC ${i}`, quantity: i,
      region: "unitedStates", unitPrice: i === 1 ? 0 : i * 100, discount: { type: "percent", value: i === 1 ? 0 : 10 },
    }));
  }
  assert.equal(countCustomItems(tbcItems, "tbc"), 6);
  assert.equal(nextCustomItemNumber(tbcItems, "tbc"), null);
  assert.equal(nextCustomItemNumber(tbcItems.filter((item) => item.itemNumber !== "TBC-03"), "tbc"), "TBC-03");
  assert.equal(tbcItems[0]!.prices.unitedStates, 0);
  assert.deepEqual(tbcItems[0]!.discount, { type: "percent", value: 0 });
  assert.equal(tbcItems[1]!.prices.unitedStates, 200);
  assert.deepEqual(tbcItems[1]!.discount, { type: "percent", value: 10 });

  const etoItems: QuoteItem[] = [];
  for (let i = 1; i <= 6; i++) {
    const next = nextCustomItemNumber(etoItems, "eto");
    assert.equal(next, `ETO-${i}`);
    etoItems.push(createCustomQuoteItem({
      kind: "eto", itemNumber: next!, description: `Custom ETO ${i}`, quantity: 1,
      region: "unitedStates", unitPrice: 1500, discount: { type: "amount", value: 100, currency: "USD" },
      etoRequestNumber: i === 1 ? "REQ-2026-42" : `REQ-2026-${i}`,
    }));
  }
  assert.equal(countCustomItems(etoItems, "eto"), 6);
  assert.equal(nextCustomItemNumber(etoItems, "eto"), null);
  assert.equal(etoItems[0]!.etoRequestNumber, "REQ-2026-42");
  assert.equal(etoItems[0]!.displayItemNumber, "REQ-2026-42");
  assert.equal(etoItems[1]!.etoRequestNumber, "REQ-2026-2");
  assert.equal(etoItems[1]!.displayItemNumber, "REQ-2026-2");

  // Validation: required fields, non-negative price, valid discount
  assert.throws(() => createCustomQuoteItem({ kind: "tbc", itemNumber: "TBC-01", displayItemNumber: " ", description: "Desc", quantity: 1, region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 } }));
  assert.throws(() => createCustomQuoteItem({ kind: "eto", itemNumber: "ETO-1", etoRequestNumber: " ", description: "Desc", quantity: 1, region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 } }));
  assert.throws(() => createCustomQuoteItem({ kind: "tbc", itemNumber: "TBC-01", displayItemNumber: "X-1", description: " ", quantity: 1, region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 } }));
  assert.throws(() => createCustomQuoteItem({ kind: "eto", itemNumber: "ETO-1", etoRequestNumber: "REQ-1", description: "Desc", quantity: 0, region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 } }));
  assert.throws(() => createCustomQuoteItem({ kind: "tbc", itemNumber: "TBC-01", displayItemNumber: "X-1", description: "Desc", quantity: 1, region: "unitedStates", unitPrice: -5, discount: { type: "percent", value: 0 } }));
  assert.throws(() => createCustomQuoteItem({ kind: "eto", itemNumber: "ETO-1", etoRequestNumber: "REQ-1", description: "Desc", quantity: 1, region: "unitedStates", unitPrice: 50, discount: { type: "amount", value: 75, currency: "USD" } }));

  // Entered TBC/ETO discount is preserved under global None/All policies and unit price is editable
  const preserved = applyQuoteLinePolicy(etoItems[0]!, { optional: "none", discount: { mode: "none" } }, "unitedStates");
  assert.deepEqual(preserved.discount, { type: "amount", value: 100, currency: "USD" });
  const repriced = setQuoteItemServicePrice([etoItems[0]!], etoItems[0]!, "unitedStates", 2000);
  assert.equal(repriced[0]!.prices.unitedStates, 2000);

  const roundTripped = parseQuoteItems(JSON.stringify([tbcItems[0]!, etoItems[0]!]));
  assert.equal(roundTripped[0]!.itemNumber, "TBC-01");
  assert.equal(roundTripped[0]!.displayItemNumber, "DISP-TBC-1");
  assert.equal(roundTripped[0]!.prices.unitedStates, 0);
  assert.equal(roundTripped[1]!.itemNumber, "ETO-1");
  assert.equal(roundTripped[1]!.displayItemNumber, "REQ-2026-42");
  assert.equal(roundTripped[1]!.etoRequestNumber, "REQ-2026-42");
  assert.equal(roundTripped[1]!.prices.unitedStates, 1500);
});

test("Review Add Line shows Lookup Item, TBC, and ETO boxes and disables TBC/ETO at the 6-item cap", () => {
  const renderOpen = (quoteItems: QuoteItem[]) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const quote = { items: quoteItems, activeSystemNumber: null } as unknown as ReturnType<typeof useQuoteItems>;
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(Router, { ssrPath: "/quote/review" },
        createElement(QuoteDraftProvider, { value: {
          quote, priceListId: "us", flow: { kind: "new" }, setTemplateQuote: () => {}, openSource: async () => {},
        } }, createElement(QuoteManualLines, { priceListId: "us", open: true, hideTrigger: true })))));
    client.clear();
    return html;
  };
  const emptyHtml = renderOpen([]);
  assert.match(emptyHtml, /button-add-line-lookup/);
  assert.match(emptyHtml, /Lookup Item/);
  assert.match(emptyHtml, /button-add-line-tbc/);
  assert.match(emptyHtml, /Add TBC-01/);
  assert.match(emptyHtml, /button-add-line-eto/);
  assert.match(emptyHtml, /Add ETO-1/);
  assert.doesNotMatch(emptyHtml, /input-review-part-search/);

  const sixTbc = [1, 2, 3, 4, 5, 6].map((n) => createCustomQuoteItem({
    kind: "tbc", itemNumber: `TBC-0${n}`, displayItemNumber: `D-${n}`, description: `Item ${n}`, quantity: 1,
    region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 },
  }));
  const cappedHtml = renderOpen(sixTbc);
  assert.match(cappedHtml, /Maximum of 6 TBC items reached/);
  assert.match(cappedHtml, /data-testid="button-add-line-tbc"[^>]*disabled/);
  assert.match(cappedHtml, /Add ETO-1/);
});

test("QuoteDocument shows Display Item Number for TBC and ETO Request Number for ETO on main and Commercial Text pages", () => {
  const tbc = createCustomQuoteItem({
    kind: "tbc", itemNumber: "TBC-01", displayItemNumber: "CUST-PN-900", description: "Custom Fixture Assembly", quantity: 2,
    region: "unitedStates", unitPrice: 0, discount: { type: "percent", value: 0 },
  });
  const eto = createCustomQuoteItem({
    kind: "eto", itemNumber: "ETO-1", description: "Custom High-Temp Furnace", quantity: 1,
    region: "unitedStates", unitPrice: 1200, discount: { type: "percent", value: 10 },
    etoRequestNumber: "ETO-REQ-778",
  });
  const model = buildQuoteDocument([tbc, eto], null, "unitedStates");
  const details = { ...defaultQuoteDocumentDetails(), customerCompany: "Acme Testing", quoteNumber: "Q-2026-TEST", includeImages: false, includeCommercialText: true };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(QuoteDocument, { model, details, priceListLabel: "United States" })));
  client.clear();

  assert.match(html, /CUST-PN-900/);
  assert.match(html, /ETO-REQ-778/);
  assert.doesNotMatch(html, /ETO Request #/);
  assert.match(html, /\$0\.00/);
  assert.match(html, /\$1,080\.00/);
  assert.doesNotMatch(html, /TBC-01/);
  assert.doesNotMatch(html, />ETO-1</);
});
