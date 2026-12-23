import assert from "node:assert/strict";
import test from "node:test";
import {
  comparePoDeliveryAddress,
  extractPoNumberFromText,
  extractShipToAddressFromText,
} from "./po-parser.js";

test("extractPoNumberFromText reads Purchase Order and P.O. numbers accurately", () => {
  const sample1 = `
    PURCHASE ORDER
    Purchase Order No: PO-2026-88412
    Date: 2026-12-22
  `;
  assert.equal(extractPoNumberFromText(sample1), "PO-2026-88412");

  const sample2 = `
    Customer P.O. #: 4500912345
    Vendor: Tinius Olsen
  `;
  assert.equal(extractPoNumberFromText(sample2), "4500912345");
});

test("extractShipToAddressFromText isolates right-hand Ship To column from two-column PO layout", () => {
  const twoColumnPo = [
    "Bill To:                              Ship To:",
    "Acme Corporate HQ                     Acme Testing Lab",
    "100 Main Street                       1065 Easton Road",
    "Newark, NJ 07102                      Horsham, PA 19044",
    "USA                                   US",
    "",
    "Item   Qty   Description              Unit Price",
  ].join("\n");

  const shipTo = extractShipToAddressFromText(twoColumnPo);
  assert.ok(shipTo, "Expected Ship To block to be extracted");
  assert.match(shipTo, /1065 Easton Road/i);
  assert.match(shipTo, /Horsham,\s*PA\s*19044/i);
  assert.doesNotMatch(shipTo, /100 Main Street/i);
});

test("comparePoDeliveryAddress reports match when shipping address matches PO", () => {
  const poText = "Ship To:\nAcme Lab\n1065 Easton Rd\nHorsham, PA 19044\nUSA";
  const shipTo = extractShipToAddressFromText(poText);
  const result = comparePoDeliveryAddress(poText, shipTo, {
    street1: "1065 Easton Road",
    city: "Horsham",
    state: "Pennsylvania",
    postalCode: "19044",
    country: "US",
  });
  assert.equal(result.status, "match");
  assert.deepEqual(result.mismatchedFields, []);
});

test("comparePoDeliveryAddress reports mismatch when shipping address differs from PO", () => {
  const poText = "Ship To:\nAcme West Coast\n500 Market St\nSan Francisco, CA 94105\nUSA";
  const shipTo = extractShipToAddressFromText(poText);
  const result = comparePoDeliveryAddress(poText, shipTo, {
    street1: "1065 Easton Road",
    city: "Horsham",
    state: "PA",
    postalCode: "19044",
    country: "US",
  });
  assert.equal(result.status, "mismatch");
  assert.ok(result.mismatchedFields.includes("Postal Code"));
  assert.ok(result.mismatchedFields.includes("City"));
  assert.ok(result.mismatchedFields.includes("Street"));
});
