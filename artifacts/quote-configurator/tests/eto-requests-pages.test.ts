import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import EtoRequestsPage from "../src/pages/eto-requests";
import { ETO_GRID_COLUMNS } from "../src/lib/eto-grid-columns";

test("ETO Requests sits between Opportunities and Product Database in the menu", () => {
  const shell = readFileSync(new URL("../src/components/shell.tsx", import.meta.url), "utf8");
  const at = (label: string) => shell.indexOf(`label: "${label}"`);
  assert.ok(at("Opportunities") > 0 && at("ETO Requests") > at("Opportunities") && at("Product Database") > at("ETO Requests"));
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<Route path="\/eto-requests" component=\{EtoRequestsPage\} \/>/);
  assert.match(app, /<Route path="\/eto-requests\/:id" component=\{EtoRequestDetailPage\} \/>/);
});

test("the grid has the ETO app's columns and a search box, and no New Request button", () => {
  assert.deepEqual(ETO_GRID_COLUMNS.filter((c) => c.visible).map((c) => c.label), ["ETO #", "Customer", "System Type", "Stage", "Assignee", "Created", "Due Date"]);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(Router, { ssrPath: "/eto-requests" }, createElement(EtoRequestsPage))));
  assert.match(html, /<h1[^>]*>ETO Requests<\/h1>/);
  assert.match(html, /data-testid="input-search-eto-requests"/);
  assert.match(html, /placeholder="Search ETO requests, including descriptions"/);
  assert.doesNotMatch(html, /New Request/);
});

test("the home page shows the ETO app's User Dashboard cards in the same format", async () => {
  const { HomeEtoDashboard } = await import("../src/components/eto/home-eto-dashboard");
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(Router, { ssrPath: "/" }, createElement(HomeEtoDashboard))));
  assert.match(html, /Your own ETO work, across every stage\./);
  assert.match(html, /data-testid="panel-report-assigned"/);
  assert.match(html, /Assigned to me/);
  assert.match(html, /data-testid="panel-report-submitted"/);
  assert.match(html, /Submitted by me/);
  assert.match(html, /href="\/eto-requests\?view=assigned"/);
  assert.match(html, /href="\/eto-requests\?view=submitted"/);
  const home = readFileSync(new URL("../src/pages/home.tsx", import.meta.url), "utf8");
  assert.ok(home.indexOf("<HomeEtoDashboard />") < home.indexOf("Recent Proposals"), "between the summary tiles and Recent Proposals");
});
