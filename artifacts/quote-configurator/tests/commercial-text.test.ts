import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CommercialText } from "../src/components/commercial-text";

test("commercial text has a bounded preview and a full-text dialog trigger", () => {
  const text = "Paragraph one\n\nParagraph two & technical specifications\n".repeat(100);
  const html = renderToStaticMarkup(createElement(CommercialText, { itemNumber: "02002301", text }));
  assert.match(html, /Commercial Text/);
  assert.match(html, /line-clamp-4/);
  assert.match(html, /whitespace-pre-wrap/);
  assert.match(html, /View full text/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /Paragraph one\n\nParagraph two &amp; technical specifications/);
});

test("missing and blank commercial text show an explicit empty state without an empty dialog", () => {
  for (const text of [null, "", " \n "]) {
    const html = renderToStaticMarkup(createElement(CommercialText, { itemNumber: "02002301", text }));
    assert.match(html, /No commercial text available/);
    assert.doesNotMatch(html, /View full text/);
  }
});

test("spreadsheet commercial text is rendered as text, never executable markup", () => {
  const html = renderToStaticMarkup(createElement(CommercialText, { itemNumber: "02002301", text: '<script>alert("test")</script><img src=x onerror=alert(1)>' }));
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|<img /);
});
