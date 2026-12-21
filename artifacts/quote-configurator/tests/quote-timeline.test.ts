import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { QuoteDraftProvider } from "../src/hooks/quote-draft-context";
import type { useQuoteItems } from "../src/hooks/use-quote-items";
import { QuoteStepLayout } from "../src/components/quote-step-layout";
import { getQuoteTimeline, isTimelineStepSelectable, routeStepFromPath } from "../src/lib/quote-timeline";

const quote = {
  items: [], activeSystemNumber: 1, systemNumbers: [1],
  linePolicy: { optional: "none", discount: { mode: "none" } }, error: null,
} as unknown as ReturnType<typeof useQuoteItems>;

test("timeline returns 1-based core steps for each quote path and maps conditional sub-steps", () => {
  assert.equal(routeStepFromPath("/quote"), undefined);
  assert.equal(routeStepFromPath("/quote/classification3"), "classification3");
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "type"), null);

  const newSys = getQuoteTimeline("new-system", { kind: "new" }, "classification3");
  assert.ok(newSys);
  assert.equal(newSys.steps.length, 8);
  assert.equal(newSys.activeIndex, 0);
  assert.equal(newSys.steps[0]!.stepNumber, 1);
  assert.equal(newSys.steps[0]!.label, "Select System");
  assert.equal(newSys.steps[1]!.stepNumber, 2);
  assert.equal(newSys.steps[1]!.label, "Tooling / Accessories");
  assert.equal(newSys.steps[2]!.stepNumber, 3);
  assert.equal(newSys.steps[2]!.label, "Software");
  assert.equal(newSys.steps[7]!.stepNumber, 8);
  assert.equal(newSys.steps[7]!.label, "Review Proposal");

  // Select System Type, Model Type, Machine, notcher, concrete-base all highlight Select System (index 0);
  // Libraries and AFMs highlight Software (index 2).
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "classification")?.activeIndex, 0);
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "next")?.activeIndex, 0);
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "notcher")?.activeIndex, 0);
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "concrete-base")?.activeIndex, 0);
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "software-libraries")?.activeIndex, 2);
  assert.equal(getQuoteTimeline("new-system", { kind: "new" }, "software-afms")?.activeIndex, 2);

  const tooling = getQuoteTimeline("tooling-accessories", { kind: "new" }, "tooling-accessories");
  assert.ok(tooling);
  assert.equal(tooling.steps.length, 6);
  assert.equal(tooling.steps[0]!.stepNumber, 1);
  assert.equal(tooling.activeIndex, 0);
  assert.equal(tooling.steps.some((step) => step.id === "another-system"), false);
  assert.equal(getQuoteTimeline("tooling-accessories", { kind: "new" }, "software-libraries")?.activeIndex, 1);
  assert.equal(getQuoteTimeline("tooling-accessories", { kind: "new" }, "software-afms")?.activeIndex, 1);

  const software = getQuoteTimeline("software", { kind: "new" }, "software-afms");
  assert.ok(software);
  assert.equal(software.steps.length, 5);
  assert.equal(software.steps[0]!.stepNumber, 1);
  assert.equal(software.activeIndex, 0);
  assert.equal(software.steps.some((step) => step.id === "another-system"), false);

  const template = getQuoteTimeline(null, { kind: "template-load", templateId: 1, templateName: "T" }, "order-details");
  assert.ok(template);
  assert.equal(template.steps.length, 3);
  assert.equal(template.steps[0]!.stepNumber, 1);
  assert.equal(template.activeIndex, 1);

  // Loaded Template Quote with System(s) uses the full 8-step New System timeline.
  const systemTemplate = getQuoteTimeline(null, { kind: "template-load", templateId: 1, templateName: "Sys" }, "order-details", true);
  assert.ok(systemTemplate);
  assert.equal(systemTemplate.pathLabel, "New System");
  assert.equal(systemTemplate.steps.length, 8);
  assert.equal(systemTemplate.activeIndex, 6);
  assert.equal(systemTemplate.steps[6]!.label, "Order Details");
  assert.equal(systemTemplate.steps[7]!.label, "Review Proposal");

  // New Template creation flow omits Order Details across all three quote types.
  const tplNewSys = getQuoteTimeline("new-system", { kind: "template-create" }, "review");
  assert.ok(tplNewSys);
  assert.equal(tplNewSys.steps.length, 7);
  assert.equal(tplNewSys.steps.some((step) => step.id === "order-details"), false);
  assert.equal(tplNewSys.steps[6]!.stepNumber, 7);
  assert.equal(tplNewSys.steps[6]!.id, "review");

  const tplTooling = getQuoteTimeline("tooling-accessories", { kind: "template-create" }, "review");
  assert.ok(tplTooling);
  assert.equal(tplTooling.steps.length, 5);
  assert.equal(tplTooling.steps.some((step) => step.id === "order-details"), false);

  const tplSoftware = getQuoteTimeline("software", { kind: "template-create" }, "review");
  assert.ok(tplSoftware);
  assert.equal(tplSoftware.steps.length, 4);
  assert.equal(tplSoftware.steps.some((step) => step.id === "order-details"), false);
});

test("timeline steps are selectable forward and back only after a system is chosen", () => {
  const newSys = getQuoteTimeline("new-system", { kind: "new" }, "classification")!;
  // Before choosing a system, only Select System is selectable — even after picking System Type and Model Type.
  assert.equal(isTimelineStepSelectable(newSys.steps[0]!, 0, 0, "new-system", { kind: "new" }, "SL-Series", "300SL", false, false), true);
  for (let i = 1; i < newSys.steps.length; i++) {
    assert.equal(isTimelineStepSelectable(newSys.steps[i]!, i, 0, "new-system", { kind: "new" }, "SL-Series", "300SL", false, false), false);
  }

  // Once a system is chosen in the active system, every step is selectable forward and back.
  for (const [index, step] of newSys.steps.entries()) {
    assert.equal(isTimelineStepSelectable(step, index, 0, "new-system", { kind: "new" }, "SL-Series", "300SL", true, true), true);
  }

  // Tooling Only and Software Only allow navigating to any step immediately.
  const tooling = getQuoteTimeline("tooling-accessories", { kind: "new" }, "tooling-accessories")!;
  for (const [index, step] of tooling.steps.entries()) {
    assert.equal(isTimelineStepSelectable(step, index, 0, "tooling-accessories", { kind: "new" }, null, null), true);
  }
});

test("layout places settings at the top, clickable timeline beneath it, Return to Start, and blank initial steps", () => {
  const quoteWithSystem = { ...quote, items: [{ itemNumber: "300SL", description: "SL", configurationCode: null, configurationName: null, quantity: 1, prices: { unitedStates: 1000, southAmerica: 1000, europeAsia: 1000, europeAsiaCurrency: "USD" as const, china: 1000 }, discount: { type: "percent" as const, value: 0 }, optional: false, systemNumber: 1 }] } as unknown as ReturnType<typeof useQuoteItems>;
  const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/quote/classification3" },
    createElement(QuoteDraftProvider, { value: {
      quote: quoteWithSystem, quoteType: "new-system", classification: "SL-Series", classification3: "300SL",
      priceListId: "us", systemSwitchingEnabled: true,
      openSource: async () => {}, flow: { kind: "new" }, setTemplateQuote: () => {},
    } }, createElement(QuoteStepLayout, {
      step: 1, title: "Select Model Type", storageError: false,
      backHref: "/quote/classification", systemNumber: 1,
      children: createElement("div", { "data-testid": "step-body" }),
    }))));

  const settingsPos = html.indexOf('data-testid="quote-settings-bar"');
  const timelinePos = html.indexOf('data-testid="quote-path-timeline"');
  const headingPos = html.indexOf('data-testid="quote-step-heading"');
  const previewPos = html.indexOf('data-testid="quote-summary"');

  assert.ok(settingsPos > -1 && timelinePos > -1 && headingPos > -1 && previewPos > -1);
  assert.ok(settingsPos < timelinePos, "Settings bar should be above the timeline");
  assert.ok(timelinePos < headingPos, "Timeline should be above the step heading");
  assert.ok(timelinePos < previewPos, "Timeline should be above the quote preview");
  assert.match(html, /<a[^>]*data-testid="button-quote-first-step"[^>]*>Return to Start<\/a>/);
  assert.match(html, /data-testid="timeline-link-classification"[^>]*href="\/quote\/classification"/);
  assert.match(html, /data-testid="timeline-link-software"[^>]*href="\/quote\/software"/);
  assert.match(html, /data-testid="timeline-step-classification"[^>]*aria-current="step"/);

  const blankStepHtml = renderToStaticMarkup(createElement(Router, { ssrPath: "/quote" },
    createElement(QuoteDraftProvider, { value: {
      quote, priceListId: null, openSource: async () => {}, flow: { kind: "new" }, setTemplateQuote: () => {},
    } }, createElement(QuoteStepLayout, {
      step: null, title: "Which 2027 price list does this quote use?", storageError: false,
      children: createElement("div"),
    }))));
  assert.doesNotMatch(blankStepHtml, /Step \d{2}/);
});
