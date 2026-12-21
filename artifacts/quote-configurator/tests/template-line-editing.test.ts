import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { getListTemplatesQueryKey, getListUsersQueryKey } from "@workspace/api-client-react";
import { appendTemplatePart, templateDraftInputs, templateDraftChanged, moveTemplateLine, type TemplateLineDraft } from "../src/lib/template-line-editing";
import { TemplateLineOrderControls } from "../src/components/template-line-order-controls";
import { TemplatePartAdder } from "../src/components/template-part-adder";
import TemplatesPage from "../src/pages/templates";
import { setWorkingAs } from "../src/hooks/use-working-as";

const existing: TemplateLineDraft = {
  itemNumber: "02002300", description: "Existing machine", configurationCode: "A",
  configurationName: "Original", quantity: 2, text: "003", systemNumber: 2,
  source: { kind: "machine", quoteType: "new-system", classification1: "MFI", classification3: "MP1200MAN" },
};
const part = { itemNumber: "99-991-1001/10", description: "ST machine", configurationCode: "STD", configurationName: "Standard" };

test("template line arrows reorder whole rows and save in that order without modifying quantities, configurations or Systems", () => {
  const original = [
    { ...existing, text: "2" },
    { ...existing, itemNumber: "00100", systemNumber: null, text: "7" },
    { ...existing, itemNumber: part.itemNumber, systemNumber: 4 },
  ];
  const snapshot = structuredClone(original);
  const moved = moveTemplateLine(original, 1, -1);
  assert.deepEqual(moved, [original[1], original[0], original[2]]);
  assert.equal(moved[0], original[1]);
  assert.deepEqual(original, snapshot);
  assert.equal(templateDraftChanged(moved, original), true);
  const saved = templateDraftInputs(moved);
  assert.deepEqual(saved.map((line) => [line.itemNumber, line.quantity, line.systemNumber]), [
    ["00100", 7, null], [existing.itemNumber, 2, 2], [part.itemNumber, 3, 4],
  ]);
  assert.deepEqual(saved.map((line) => line.source), original.map((line) => line.source));
  assert.deepEqual(moveTemplateLine(moved, 0, 1), original);
});

test("template reordering has no effect at boundaries or for invalid row indices", () => {
  const rows = [existing];
  assert.equal(moveTemplateLine(rows, 0, -1), rows);
  assert.equal(moveTemplateLine(rows, 0, 1), rows);
  for (const index of [-1, 1, 1.5, NaN]) assert.equal(moveTemplateLine(rows, index, -1), rows);
  const empty: TemplateLineDraft[] = [];
  assert.equal(moveTemplateLine(empty, 0, 1), empty);
  const clean = [{ ...existing, text: "2" }, { ...existing, itemNumber: "00100", text: "2" }];
  assert.equal(templateDraftChanged(moveTemplateLine(clean, 0, 1), clean), true);
  assert.equal(templateDraftChanged(moveTemplateLine(moveTemplateLine(clean, 0, 1), 1, -1), clean), false);
});

test("template line arrows have accessible labels and disable only the unavailable directions", () => {
  for (const [index, count, disabled] of [[0, 1, 2], [0, 3, 1], [1, 3, 0], [2, 3, 1]]) {
    const html = renderToStaticMarkup(createElement(TemplateLineOrderControls, {
      index, count, label: part.itemNumber, onMove: () => {},
    }));
    assert.ok(html.includes(`Move line ${index + 1}: ${part.itemNumber} up`));
    assert.ok(html.includes(`Move line ${index + 1}: ${part.itemNumber} down`));
    assert.equal((html.match(/disabled=""/g) ?? []).length, disabled);
    assert.ok(html.includes("button-template-line-up"));
    assert.ok(html.includes("button-template-line-down"));
  }
});

test("manual template additions preserve existing lines, unsaved quantities, source contexts and order", () => {
  const before = structuredClone(existing);
  const original = [existing];
  const result = appendTemplatePart(original, part, 4, 2);
  assert.equal(result[0], existing);
  assert.deepEqual(existing, before);
  assert.deepEqual(original, [before]);
  assert.equal(templateDraftChanged(result, original), true);
  assert.equal(templateDraftChanged([{ ...existing, text: "2" }], original), false);
  assert.equal(templateDraftChanged([{ ...existing, text: "2", source: null }], original), true);
  assert.equal(templateDraftChanged([{ ...existing, text: "2", description: "Updated catalog description" }], original), false);
  assert.deepEqual(result[1], { ...part, quantity: 4, text: "4", systemNumber: 2, source: null });
  assert.deepEqual(templateDraftInputs(result), [
    { itemNumber: existing.itemNumber, configurationCode: "A", quantity: 3, systemNumber: 2, source: existing.source },
    { itemNumber: part.itemNumber, configurationCode: "STD", quantity: 4, systemNumber: 2, source: null },
  ]);
});

test("manual template additions support existing and new Systems, standalone lines and separate repeated selections", () => {
  for (const systemNumber of [null, 2, 3]) {
    const result = appendTemplatePart([existing], { ...part, itemNumber: "00100", configurationCode: null, configurationName: null }, 1, systemNumber);
    assert.equal(result[1].systemNumber, systemNumber);
    assert.equal(result[1].itemNumber, "00100");
    assert.equal(result[1].configurationCode, null);
  }
  const twice = appendTemplatePart(appendTemplatePart([], part, 2, 1), part, 3, 1);
  assert.equal(twice.length, 2);
  assert.deepEqual(twice.map((line) => line.quantity), [2, 3]);
});

test("template edits reject invalid quantities and Systems, and never persist quote pricing or flags", () => {
  for (const quantity of [0, -1, 1.5, NaN, Infinity, 1000001]) {
    assert.throws(() => appendTemplatePart([], part, quantity, 1), /quantity/);
  }
  for (const system of [0, -1, 1.5, NaN, 100001]) {
    assert.throws(() => appendTemplatePart([], part, 1, system), /System/);
  }
  for (const text of ["0", "-2", "1.5", "", "NaN", "1000001", "9007199254740992"]) {
    assert.throws(() => templateDraftInputs([{ ...existing, text }]), /quantity/);
  }
  assert.throws(() => templateDraftInputs([]), /at least one line/);
  const draft = { ...existing, text: "1000000", prices: { unitedStates: 123 }, discount: { type: "percent", value: 50 }, optional: true };
  const [saved] = templateDraftInputs([draft]);
  assert.equal(saved.quantity, 1000000);
  assert.deepEqual(Object.keys(saved).sort(), ["configurationCode", "itemNumber", "quantity", "source", "systemNumber"]);
});

test("template part search offers existing Systems, a new System and standalone placement without a price-list filter", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(TemplatePartAdder, { lines: [existing, { ...existing, systemNumber: 7 }], onAdd: () => true })));
  assert.ok(html.includes("input-template-part-search"));
  assert.ok(html.includes("Template destination System"));
  assert.ok(html.includes("Standalone"));
  assert.ok(html.includes('value="2" selected=""'));
  assert.ok(html.includes("System 7"));
  assert.ok(html.includes("New System (System 8)"));
  assert.ok(html.includes("Use Save changes"));
  client.clear();
});

test("the Proposal Templates tab exposes a direct Add parts action for System templates when Working as Admin", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(getListUsersQueryKey(), [{ id: 2, name: "Admin", email: null }]);
  client.setQueryData(getListTemplatesQueryKey({ userId: 2 }), [{
    id: 123, name: "Editable System template", scope: "system", ownerUserId: null, ownerName: null,
    sharedWithUserIds: [], priceListIds: ["us", "cn"], lineCount: 1, systemCount: 1, updatedAt: new Date(),
  }]);
  setWorkingAs(2);
  const html = renderToStaticMarkup(
    createElement(Router, { ssrPath: "/templates" },
      createElement(QueryClientProvider, { client }, createElement(TemplatesPage)),
    ),
  );
  assert.ok(html.includes("button-new-template"));
  assert.ok(html.includes("New Template"));
  assert.ok(html.includes("button-add-template-parts-123"));
  assert.ok(html.includes("Add parts"));
  assert.ok(html.includes("United States"));
  assert.ok(html.includes("China"));
  setWorkingAs(null);
  client.clear();
});
