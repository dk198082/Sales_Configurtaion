import test from "node:test";
import assert from "node:assert/strict";
import { calculateAgencyFee, findCommissionDiscount } from "../src/lib/quote-selling-entity";
import { effectiveUnitPrice, quoteLinePricing } from "../src/lib/quote-discounts";
import { addQuoteItem, parseQuoteItems, setQuoteItemQuantity, type QuoteItem } from "../src/lib/quote-items";
import { applyQuoteLinePolicy, DEFAULT_QUOTE_LINE_POLICY } from "../src/lib/quote-line-policy";
import type { SalesGroupCommissionRow } from "../src/lib/sales-groups-api";

const SAMPLE_ROWS: SalesGroupCommissionRow[] = [
  {
    salesgroup: "10010",
    salesgroupname: "Aimil Ltd",
    commissiongroup: "100",
    commissiongroupname: "Light Industrial - Machines",
    discount: 25,
  },
  {
    salesgroup: "10010",
    salesgroupname: "Aimil Ltd",
    commissiongroup: "200",
    commissiongroupname: "Heavy Industrial - Machines",
    discount: 15,
  },
  {
    salesgroup: "10010",
    salesgroupname: "Aimil Ltd",
    commissiongroup: "300",
    commissiongroupname: "No Commissions",
    discount: 0,
  },
];

const BASE_ITEM: QuoteItem = {
  itemNumber: "01011001",
  description: "Test Machine",
  configurationCode: null,
  configurationName: null,
  quantity: 2,
  prices: {
    unitedStates: 10000,
    southAmerica: 10000,
    europeAsia: 10000,
    europeAsiaCurrency: "USD",
    china: 70000,
  },
  discount: { type: "percent", value: 0 },
  optional: false,
};

test("findCommissionDiscount matches both commissiongroupname and commissiongroup code", () => {
  const byName = findCommissionDiscount(SAMPLE_ROWS, "Heavy Industrial - Machines");
  assert.equal(byName.found, true);
  assert.equal(byName.discount, 15);

  const byCode = findCommissionDiscount(SAMPLE_ROWS, "100");
  assert.equal(byCode.found, true);
  assert.equal(byCode.discount, 25);

  const missing = findCommissionDiscount(SAMPLE_ROWS, "Unknown Group");
  assert.equal(missing.found, false);
  assert.equal(missing.discount, 0);
});

test("calculateAgencyFee follows ((actualSalesPrice * (discount / 100)) + (agencySalesPrice - actualSalesPrice)) * quantity", () => {
  // ((10000 * 0.15) + (11000 - 10000)) * 2 = (1500 + 1000) * 2 = 5000
  assert.equal(
    calculateAgencyFee({ actualSalesPrice: 10000, agencySalesPrice: 11000, discountPercent: 15, quantity: 2 }),
    5000,
  );
  // Same as list price: ((10000 * 0.15) + 0) * 3 = 4500
  assert.equal(
    calculateAgencyFee({ actualSalesPrice: 10000, agencySalesPrice: 10000, discountPercent: 15, quantity: 3 }),
    4500,
  );
  // Below list price: ((10000 * 0.15) + (9500 - 10000)) * 2 = (1500 - 500) * 2 = 2000
  assert.equal(
    calculateAgencyFee({ actualSalesPrice: 10000, agencySalesPrice: 9500, discountPercent: 15, quantity: 2 }),
    2000,
  );
  // Zero agency sales price returns 0
  assert.equal(
    calculateAgencyFee({ actualSalesPrice: 10000, agencySalesPrice: 0, discountPercent: 15, quantity: 2 }),
    0,
  );
});

test("Agent line uses agencySalesPrice as Unit Sales Price for discount and Net Amount", () => {
  const agentItem: QuoteItem = {
    ...BASE_ITEM,
    quantity: 2,
    agencySalesPrice: 11000,
    agencyFee: 5000,
    agencyCommissionDiscount: 15,
    itemCommGroup: "Heavy Industrial - Machines",
  };
  assert.equal(effectiveUnitPrice(agentItem, "unitedStates"), 11000);
  const pricingNoDiscount = quoteLinePricing(agentItem, "unitedStates");
  assert.equal(pricingNoDiscount.unitPrice, 11000);
  assert.equal(pricingNoDiscount.lineTotal, 22000);

  const discountedAgent: QuoteItem = { ...agentItem, discount: { type: "percent", value: 10 } };
  const pricingWithDiscount = quoteLinePricing(discountedAgent, "unitedStates");
  assert.equal(pricingWithDiscount.unitPrice, 9900);
  assert.equal(pricingWithDiscount.lineTotal, 19800);
});

test("Distributor line preserves commission discount % under default None global policy and applies on pricelist price", () => {
  const distItem: QuoteItem = {
    ...BASE_ITEM,
    quantity: 2,
    discount: { type: "percent", value: 15 },
    distributorDiscount: true,
    itemCommGroup: "Heavy Industrial - Machines",
  };
  const applied = applyQuoteLinePolicy(distItem, DEFAULT_QUOTE_LINE_POLICY, "unitedStates");
  assert.deepEqual(applied.discount, { type: "percent", value: 15 });
  const pricing = quoteLinePricing(applied, "unitedStates");
  assert.equal(pricing.unitPrice, 8500);
  assert.equal(pricing.lineTotal, 17000);
});

test("Agent line quantity updates scale agencyFee proportionally and survive parseQuoteItems round-trip", () => {
  const agentItem: QuoteItem = {
    ...BASE_ITEM,
    quantity: 2,
    agencySalesPrice: 11000,
    agencyFee: 5000,
    agencyCommissionDiscount: 15,
    itemCommGroup: "Heavy Industrial - Machines",
  };
  const items = addQuoteItem([], agentItem);
  const updated = setQuoteItemQuantity(items, items[0]!, 5);
  assert.equal(updated[0]!.quantity, 5);
  assert.equal(updated[0]!.agencyFee, 12500);

  const roundTripped = parseQuoteItems(JSON.stringify(updated));
  assert.equal(roundTripped[0]!.agencySalesPrice, 11000);
  assert.equal(roundTripped[0]!.agencyFee, 12500);
  assert.equal(roundTripped[0]!.agencyCommissionDiscount, 15);
});
