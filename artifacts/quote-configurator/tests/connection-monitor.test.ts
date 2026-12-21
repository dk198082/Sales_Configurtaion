import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyProbe, createConnectionMonitor, isApiRequest, type ProbeResult } from "../src/lib/connection-monitor";

test("health check answers are read correctly", () => {
  assert.equal(classifyProbe({ type: "basic", status: 200 }), "ok");
  assert.equal(classifyProbe({ type: "opaqueredirect", status: 0 }), "signed-out");
  assert.equal(classifyProbe({ type: "basic", status: 401 }), "signed-out");
  assert.equal(classifyProbe({ type: "basic", status: 502 }), "offline");
  assert.equal(classifyProbe("network-error"), "offline");
});

test("only our own API calls are watched, not pictures or other sites", () => {
  const o = "https://app.example";
  assert.equal(isApiRequest("/api/proposals", o, "/"), true);
  assert.equal(isApiRequest("https://app.example/api/opportunities?x=1", o, "/"), true);
  assert.equal(isApiRequest("/api/part-images/sp/ABC/file?size=thumb", o, "/"), false);
  assert.equal(isApiRequest("https://other.example/api/x", o, "/"), false);
  assert.equal(isApiRequest("/assets/app.js", o, "/"), false);
});

test("a failed call with a healthy server shows nothing; a down server shows the notice until it is back", async () => {
  let answer: ProbeResult = { type: "basic", status: 200 };
  let recovered = 0;
  const m = createConnectionMonitor({ probe: async () => answer, onRecovered: () => recovered++, recheckMs: 10 });
  await m.reportFailure();
  assert.equal(m.getState(), "ok");

  answer = "network-error";
  await m.reportFailure();
  assert.equal(m.getState(), "offline");

  answer = { type: "basic", status: 200 };
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(m.getState(), "ok");
  assert.equal(recovered, 1, "screens reload once when the server is back");
});

test("expired sign-in stays until the page is reloaded", async () => {
  const m = createConnectionMonitor({ probe: async () => ({ type: "opaqueredirect", status: 0 }), onRecovered: () => {}, recheckMs: 10 });
  await m.reportFailure();
  assert.equal(m.getState(), "signed-out");
  m.reportSuccess();
  assert.equal(m.getState(), "signed-out");
});
