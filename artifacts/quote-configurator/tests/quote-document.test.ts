import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDocument, formatDocumentDate } from "../src/components/quote-document";
import {
  buildQuoteDocument, defaultQuoteDocumentDetails, generateQuoteNumber, quoteDocumentDetailsErrors, readQuoteDocumentDetails, type QuoteDocumentDetails,
} from "../src/lib/quote-document";
import type { QuoteItem } from "../src/lib/quote-items";
import type { QuoteReviewLayout } from "../src/lib/quote-review-layout";

const prices = (us: number | null, eu: number | null = us, euCurrency = "USD") =>
  ({ unitedStates: us, southAmerica: us, europeAsia: eu, europeAsiaCurrency: euCurrency, china: null });
const machine: QuoteItem = { lineId: "m", itemNumber: "MP1200", description: "Melt Flow Indexer MP1200", configurationCode: "110V", configurationName: "110 Volt",
  quantity: 1, prices: prices(10000), systemNumber: 1, discount: { type: "percent", value: 10 },
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" } };
const tool: QuoteItem = { lineId: "t", itemNumber: "02001030", description: "Orifice", configurationCode: null, configurationName: null,
  quantity: 3, prices: prices(50), systemNumber: 1, discount: { type: "amount", value: 5, currency: "USD" } };
const optional: QuoteItem = { lineId: "o", itemNumber: "02001505", description: "PPDT", configurationCode: null, configurationName: null,
  quantity: 2, prices: prices(400), systemNumber: 1, optional: true };
const standalone: QuoteItem = { lineId: "s", itemNumber: "99-999-1040/13", description: "Load Cell", configurationCode: null, configurationName: null,
  quantity: 1, prices: prices(null), systemNumber: null };
const layout: QuoteReviewLayout = [{ id: "sys1", systemNumber: 1, lineIds: ["t", "m", "o"] }, { id: "rest", systemNumber: null, lineIds: ["s"] }];

test("document follows Review order, separates Optional items and totals list, discount and net amounts", () => {
  const model = buildQuoteDocument([machine, tool, optional, standalone], layout, "unitedStates");
  assert.deepEqual(model.sections.map((s) => [s.title, s.subtitle, s.lines.map((l) => l.itemNumber)]), [
    ["System 1", "Melt Flow Indexer MP1200", ["02001030", "MP1200"]],
    ["Additional Items", null, ["99-999-1040/13"]],
  ]);
  assert.deepEqual(model.optionalLines.map((l) => [l.itemNumber, l.position, l.systemNumber]), [["02001505", 4, 1]]);
  assert.deepEqual(model.totals, [{ currency: "USD", listCents: 1015000, discountCents: 101500, netCents: 913500 }]);
  assert.deepEqual(model.sections[0]!.totals, [{ currency: "USD", listCents: 1015000, discountCents: 101500, netCents: 913500 }]);
  assert.deepEqual(model.optionalTotals, [{ currency: "USD", listCents: 80000, discountCents: 0, netCents: 80000 }]);
  assert.equal(model.unpricedLines, 1);
  assert.equal(model.sections[1]!.lines[0]!.problem, "Price to be confirmed");
  assert.equal(model.systemCount, 1);
  assert.equal(model.lineCount, 4);
  assert.equal(buildQuoteDocument([machine, optional], layout.slice(0, 1).map((g) => ({ ...g, lineIds: ["m", "o"] })), "unitedStates",
    { includeOptional: false }).optionalLines.length, 0);
});

test("mixed Europe/Asia currencies are totalled separately and mismatched discounts are flagged, never converted", () => {
  const gbp = { ...tool, lineId: "g", prices: prices(50, 40, "GBP"), discount: undefined };
  const model = buildQuoteDocument([machine, tool, gbp], null, "europeAsia");
  assert.deepEqual(model.totals.map((t) => [t.currency, t.netCents]), [["USD", 913500], ["GBP", 12000]]);
  const mismatch = buildQuoteDocument([{ ...gbp, discount: { type: "amount", value: 5, currency: "USD" } }], null, "europeAsia");
  assert.equal(mismatch.sections[0]!.lines[0]!.problem, "Discount requires review");
  assert.equal(mismatch.unpricedLines, 1);
  assert.deepEqual(mismatch.totals, []);
});

test("details validation requires the customer and sensible dates, and storage restores only valid fields", () => {
  const base = defaultQuoteDocumentDetails(new Date(2026, 11, 7));
  assert.equal(base.quoteDate, "2026-12-07");
  assert.equal(base.validUntil, "2027-01-06");
  assert.ok(quoteDocumentDetailsErrors(base).customerCompany);
  const valid = { ...base, customerCompany: "Acme Labs" };
  assert.deepEqual(quoteDocumentDetailsErrors(valid), {});
  assert.ok(quoteDocumentDetailsErrors({ ...valid, validUntil: "2026-01-01" }).validUntil);
  assert.ok(quoteDocumentDetailsErrors({ ...valid, contactEmail: "nope" }).contactEmail);
  const restored = readQuoteDocumentDetails(JSON.stringify({ customerCompany: "Acme", paperSize: "a4", showDiscounts: "yes", extra: 1 }), base);
  assert.equal(restored.customerCompany, "Acme");
  assert.equal(restored.paperSize, "a4");
  assert.equal(restored.showDiscounts, true);
  assert.equal(readQuoteDocumentDetails("{bad", base), base);
  assert.equal(formatDocumentDate("2026-12-07"), "December 7, 2026");
});

test("rendered document shows header, escaped customer text, net-only mode and the Optional exclusion note", () => {
  const details: QuoteDocumentDetails = { ...defaultQuoteDocumentDetails(new Date(2026, 11, 7)), quoteNumber: "Q-1001",
    customerCompany: "<Acme & Co>", customerAddress: "1 Main St\nHorsham, PA", paymentTerms: "Net 30" };
  const model = buildQuoteDocument([machine, tool, optional, standalone], layout, "unitedStates");
  const html = renderToStaticMarkup(createElement(QuoteDocument, { model, details, priceListLabel: "United States · USD" }));
  assert.match(html, /data-testid="quote-document-number">Q-1001</);
  assert.match(html, /&lt;Acme &amp; Co&gt;/);
  assert.doesNotMatch(html, /<Acme/);
  assert.match(html, /List Price/);
  assert.match(html, /\$9,135\.00 USD/);
  assert.match(html, /Not included in the proposal total/);
  assert.match(html, /Price to be confirmed/);
  assert.match(html, /Net 30/);
  assert.equal((html.match(/data-testid="quote-document-line"/g) ?? []).length, 4);
  const net = renderToStaticMarkup(createElement(QuoteDocument, { model, details: { ...details, showDiscounts: false }, priceListLabel: "United States · USD" }));
  assert.doesNotMatch(net, /List Price|Discount</);
  assert.match(net, /Unit Price/);
  const draft = renderToStaticMarkup(createElement(QuoteDocument, { model, details: { ...details, quoteNumber: " " }, priceListLabel: "US" }));
  assert.match(draft, /Draft Proposal/);
});

test("order details round-trip, migrate legacy billing address and print all commercial fields safely", () => {
  const details = {
    ...defaultQuoteDocumentDetails(), quoteNumber: "Q-2026-1234567890ABCDEF", customerCompany: "Order Customer",
    contactName: "Jane Buyer", contactEmail: "jane@ordercustomer.com", contactPhone: "+1 (215) 555-0199",
    preparedBy: "Sales Engineer",
    addressStreet1: "1065 Easton Road", addressStreet2: "Suite 200", addressStreet3: "Building B",
    addressCity: "Horsham", addressState: "PA", addressPostalCode: "19044", addressCountry: "United States",
    shipMethod: "Air", namedPlace: "Philadelphia Airport", paymentTerms: "Net 45 Days",
    deliveryTerms: "CIP : Carriage and Insurance Paid To",
    endUser: "<End User & Lab>",
  };
  assert.deepEqual(readQuoteDocumentDetails(JSON.stringify(details), defaultQuoteDocumentDetails()), details);
  const legacy = readQuoteDocumentDetails(JSON.stringify({ customerAddress: "Old address" }), defaultQuoteDocumentDetails());
  assert.equal(legacy.billToAddress, "Old address");
  const cleared = readQuoteDocumentDetails(JSON.stringify({ customerAddress: "Old address", billToAddress: "" }), defaultQuoteDocumentDetails());
  assert.equal(cleared.billToAddress, "");
  const html = renderToStaticMarkup(createElement(QuoteDocument, {
    details, model: buildQuoteDocument([machine], null, "unitedStates"), priceListLabel: "US",
  }));
  for (const text of ["Order Customer", "Attn: Jane Buyer", "jane@ordercustomer.com", "+1 (215) 555-0199",
    "Sales Engineer", "Customer Address", "1065 Easton Road", "Suite 200", "Building B", "Horsham, PA 19044", "United States",
    "Air", "Philadelphia Airport", "Net 45 Days", "CIP : Carriage and Insurance Paid To", "&lt;End User &amp; Lab&gt;"]) {
    assert.ok(html.includes(text), `Missing printed detail: ${text}`);
  }
  assert.doesNotMatch(html, /Bill To Address|Ship To Address/);
});

test("auto-generated quote numbers distinguish drafts and remain unchanged when restored", () => {
  const number = generateQuoteNumber(new Date(2026, 11, 7), "b27daeba-770f-44e2-85f7-6bcd11339a25");
  assert.equal(number, "P-B27DAE");
  assert.notEqual(generateQuoteNumber(), generateQuoteNumber());
  assert.equal(readQuoteDocumentDetails(JSON.stringify({ quoteNumber: number }), defaultQuoteDocumentDetails()).quoteNumber, number);
});

test("QuoteDocument renders the ACCEPTED stamp in the header only when accepted is true", () => {
  const model = buildQuoteDocument([machine, tool], layout, "unitedStates", { includeOptional: false });
  const details = { ...defaultQuoteDocumentDetails(), customerCompany: "Acme", quoteNumber: "Q-2026-100", quoteDate: "2026-12-16" };
  const normalHtml = renderToStaticMarkup(createElement(QuoteDocument, { model, details, priceListLabel: "United States" }));
  assert.doesNotMatch(normalHtml, /quote-document-accepted-stamp/);
  const acceptedHtml = renderToStaticMarkup(createElement(QuoteDocument, { model, details, priceListLabel: "United States", accepted: true }));
  assert.match(acceptedHtml, /quote-document-accepted-stamp/);
  assert.match(acceptedHtml, />ACCEPTED</);
});
