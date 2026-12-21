import { test } from "node:test";
import assert from "node:assert/strict";

// The sign-in code imports the database module, which needs a connection string (no connection is made).
if (!process.env.DATABASE_URL && !process.env.AZURE_PG_HOST) process.env.DATABASE_URL = "postgres://localhost:1/none";
const { accessFromAdminConsole, appRoleFor, hiddenRegionsFor } = await import("../src/lib/auth");
const { safeReturnTo } = await import("../src/routes/auth");

test("Admin Console level: Read / Write or Read Only", () => {
  assert.equal(accessFromAdminConsole(["Sales Configurator - Read / Write"]), "write");
  assert.equal(accessFromAdminConsole(["Read/Write"]), "write");
  assert.equal(accessFromAdminConsole(["Sales Configurator - Read Only"]), "read");
  assert.equal(accessFromAdminConsole([]), "read");
});

test("Admin needs Read / Write and an email in SALES_CONFIGURATOR_ADMIN_EMAILS", () => {
  process.env.SALES_CONFIGURATOR_ADMIN_EMAILS = "Boss@Example.com; other@example.com";
  assert.equal(appRoleFor("write", "boss@example.com"), "admin");
  assert.equal(appRoleFor("read", "boss@example.com"), "sales");
  assert.equal(appRoleFor("write", "someone@example.com"), "sales");
  delete process.env.SALES_CONFIGURATOR_ADMIN_EMAILS;
  assert.equal(appRoleFor("write", "boss@example.com"), "sales");
});

test("Worker roles hide Product Database price columns", () => {
  assert.deepEqual(hiddenRegionsFor(["CNRM"]), ["unitedStates", "southAmerica", "europeAsia"]);
  assert.deepEqual(hiddenRegionsFor(["USRM"]), ["europeAsia", "china"]);
  assert.deepEqual(hiddenRegionsFor(["UKRM"]), ["unitedStates", "southAmerica", "china"]);
  assert.deepEqual(hiddenRegionsFor(["inrm"]), ["unitedStates", "southAmerica", "china"]);
  assert.deepEqual(hiddenRegionsFor(["SALES"]), []);
  assert.deepEqual(hiddenRegionsFor([]), []);
  assert.deepEqual(hiddenRegionsFor(["USRM", "CNRM"]), ["europeAsia"]);
});

test("After sign-in, only a path on this site", () => {
  assert.equal(safeReturnTo("/proposals/12"), "/proposals/12");
  assert.equal(safeReturnTo("//evil.example"), "/");
  assert.equal(safeReturnTo("/\\evil.example"), "/");
  assert.equal(safeReturnTo("https://evil.example"), "/");
});
