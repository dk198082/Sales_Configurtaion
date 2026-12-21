import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { inArray } from "drizzle-orm";
import { db, pool, appUsersTable, quoteTemplatesTable } from "@workspace/db";

// Integration test against the running development API; creates and removes only its own fixtures.
test("System template Price List persistence, filtering and edits preserve template contents and User-template access", async () => {
  const prefix = `Template availability test ${randomUUID()}`;
  const created: number[] = [];
  const users: number[] = [];
  const all = ["us", "sa", "eu-asia", "cn"];
  async function request(path: string, method = "GET", body?: unknown, status = 200) {
    const response = await fetch(`http://localhost:80/api${path}`, {
      method, ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const lines = [{ itemNumber: "21001201", configurationCode: null, quantity: 1, systemNumber: null }];
  async function create(scope: "system" | "user", priceListIds?: string[], ownerUserId?: number) {
    const result = await request("/templates", "POST", {
      name: `${prefix} ${created.length}`, scope, lines, ownerUserId,
      ...(priceListIds ? { priceListIds } : {}),
    }, 201);
    created.push(result.id);
    return result;
  }
  try {
    const directory = await db.insert(appUsersTable).values([
      { name: `${prefix} owner` }, { name: `${prefix} recipient` },
    ]).returning({ id: appUsersTable.id });
    users.push(...directory.map((user) => user.id));
    const regional = await create("system", ["us", "eu-asia"]);
    const china = await create("system", ["cn"]);
    const legacy = await create("system");
    const owned = await create("user", undefined, users[0]);
    await request(`/templates/${owned.id}/shares`, "PUT", { actingUserId: users[0], userIds: [users[1]] });
    assert.deepEqual(regional.priceListIds, ["us", "eu-asia"]);
    assert.deepEqual(legacy.priceListIds, all);
    assert.deepEqual(owned.priceListIds, []);

    for (const priceListId of all) {
      const visible = await request(`/templates?priceListId=${priceListId}`);
      assert.equal(visible.some((row: { id: number }) => row.id === regional.id), ["us", "eu-asia"].includes(priceListId));
      assert.equal(visible.some((row: { id: number }) => row.id === china.id), priceListId === "cn");
      assert.ok(visible.some((row: { id: number }) => row.id === legacy.id));
      assert.ok(!visible.some((row: { id: number }) => row.id === owned.id));
      for (const userId of users) {
        const userVisible = await request(`/templates?userId=${userId}&priceListId=${priceListId}`);
        assert.ok(userVisible.some((row: { id: number }) => row.id === owned.id));
      }
    }
    const management = await request("/templates");
    for (const id of [regional.id, china.id, legacy.id]) assert.ok(management.some((row: { id: number }) => row.id === id));

    const changed = await request(`/templates/${regional.id}`, "PATCH", { priceListIds: ["sa", "cn"] });
    assert.deepEqual(changed.priceListIds, ["sa", "cn"]);
    assert.deepEqual(changed.lines, regional.lines);
    assert.equal(changed.name, regional.name);
    const renamed = await request(`/templates/${regional.id}`, "PATCH", { name: `${prefix} renamed` });
    assert.deepEqual(renamed.priceListIds, ["sa", "cn"]);
    const withLines = await request(`/templates/${regional.id}`, "PATCH", { lines: [{ ...lines[0], quantity: 3 }] });
    assert.deepEqual(withLines.priceListIds, ["sa", "cn"]);
    assert.equal(withLines.lines[0].quantity, 3);
    await request(`/templates/${regional.id}`, "PATCH", { priceListIds: [] }, 400);
    await request(`/templates/${regional.id}`, "PATCH", { priceListIds: ["invalid"] }, 400);
    await request(`/templates/${owned.id}`, "PATCH", { actingUserId: users[0], priceListIds: ["us"] }, 400);
    await request(`/templates/${owned.id}`, "PATCH", { actingUserId: users[1], name: "Must not save" }, 403);
    await request("/templates?priceListId=invalid", "GET", undefined, 400);
    const preserved = await request(`/templates/${regional.id}`);
    assert.deepEqual(preserved.priceListIds, ["sa", "cn"]);
    assert.equal(preserved.lines[0].quantity, 3);
    const persisted = await db.select().from(quoteTemplatesTable).where(inArray(quoteTemplatesTable.id, [regional.id]));
    assert.deepEqual(persisted[0].priceListIds, ["sa", "cn"]);
    await request(`/templates/${china.id}`, "DELETE", {}, 204);
    assert.ok(!(await request("/templates?priceListId=cn")).some((row: { id: number }) => row.id === china.id));
  } finally {
    if (created.length) await db.delete(quoteTemplatesTable).where(inArray(quoteTemplatesTable.id, created));
    if (users.length) await db.delete(appUsersTable).where(inArray(appUsersTable.id, users));
    await pool.end();
  }
});
