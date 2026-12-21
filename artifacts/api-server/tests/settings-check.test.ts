import { test } from "node:test";
import assert from "node:assert/strict";

if (!process.env.DATABASE_URL && !process.env.AZURE_PG_HOST) process.env.DATABASE_URL = "postgres://localhost:1/none";
const { missingProductionSettings } = await import("../src/lib/settings-check");

test("lists missing production settings by name only", () => {
  const names = missingProductionSettings({ DATABASE_URL: "x" }).map((m) => m.name);
  assert.ok(names.includes("AZURE_STORAGE_*"));
  assert.ok(names.includes("ETO_APP_API_KEY"));
  assert.ok(names.includes("ETO_APP_URL"));
});

test("nothing about storage or ETO once they are set", () => {
  const names = missingProductionSettings({
    DATABASE_URL: "x",
    AZURE_STORAGE_CONNECTION_STRING: "UseDevelopmentStorage=true",
    AZURE_STORAGE_CONTAINER_NAME: "c",
    ETO_APP_API_KEY: "k".repeat(40),
    ETO_APP_URL: "https://eto.example.com",
  }).map((m) => m.name);
  assert.ok(!names.includes("AZURE_STORAGE_*") && !names.includes("ETO_APP_API_KEY") && !names.includes("ETO_APP_URL"));
});
