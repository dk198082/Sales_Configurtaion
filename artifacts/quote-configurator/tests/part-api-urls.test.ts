import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getPart, getGetPartUrl, getListPartPlacementsUrl, getCreatePartPlacementUrl,
  getUpdatePartPlacementUrl, getDeletePartPlacementUrl, getGetTemplateUrl, getGetSoftwarePackageUrl,
} from "@workspace/api-client-react";

const itemNumbers = [
  "99-991-1050/10", "99-991-1001/10", "99-991-1005/10",
  "02002300", "99-1007865/01", "part with spaces", "part#section?x=1&y=2",
  "literal%2Ftext", "100%/capacity", "測定/10",
];

test("generated part URLs encode raw identifiers exactly once, preserving slashes, leading zeros and reserved characters", () => {
  for (const itemNumber of itemNumbers) {
    const url = getGetPartUrl(itemNumber);
    assert.equal(url, `/api/parts/${encodeURIComponent(itemNumber)}`);
    assert.equal(url.split("/").length, 4, "The entire part number must occupy one path segment");
    assert.equal(decodeURIComponent(url.slice("/api/parts/".length)), itemNumber);
    assert.equal(new URL(url, "https://example.test").search, "");
    assert.equal(new URL(url, "https://example.test").hash, "");
  }
  assert.equal(getGetPartUrl("02002300"), "/api/parts/02002300");
});

test("all placement URL helpers encode the part number without encoding route suffixes or changing numeric IDs", () => {
  for (const itemNumber of itemNumbers) {
    const base = `/api/parts/${encodeURIComponent(itemNumber)}/placements`;
    assert.equal(getListPartPlacementsUrl(itemNumber), base);
    assert.equal(getCreatePartPlacementUrl(itemNumber), base);
    assert.equal(getUpdatePartPlacementUrl(itemNumber, 17), `${base}/17`);
    assert.equal(getDeletePartPlacementUrl(itemNumber, 17), `${base}/17`);
  }
  assert.equal(getGetTemplateUrl(12), "/api/templates/12");
  assert.equal(getGetSoftwarePackageUrl(3), "/api/software-packages/3");
});

test("the shared part client sends encoded requests but keeps catalog identifiers and configurations unchanged", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    requested.push(url);
    assert.equal(options?.method, "GET");
    const itemNumber = decodeURIComponent(url.slice("/api/parts/".length));
    return new Response(JSON.stringify({ itemNumber, configurations: [{ code: `${itemNumber}-STD`, name: "Standard" }] }),
      { headers: { "Content-Type": "application/json" } });
  };
  try {
    for (const itemNumber of itemNumbers) {
      const detail = await getPart(itemNumber);
      assert.equal(detail.itemNumber, itemNumber);
      assert.equal(detail.configurations[0].code, `${itemNumber}-STD`);
    }
    assert.deepEqual(requested, itemNumbers.map((itemNumber) => `/api/parts/${encodeURIComponent(itemNumber)}`));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
