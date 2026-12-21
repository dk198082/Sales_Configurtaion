import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

function buildAppPool(): pg.Pool {
  const host = process.env.AZURE_PG_HOST?.trim();
  const database = process.env.AZURE_PG_DATABASE?.trim();
  const user = process.env.AZURE_PG_USER?.trim();
  const password = process.env.AZURE_PG_PASSWORD;
  if (host && database && user && password) {
    const port = Number(process.env.AZURE_PG_PORT || 5432);
    const sslmode = (process.env.AZURE_PG_SSLMODE || "require").toLowerCase();
    return new Pool({
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      database,
      user,
      password,
      ssl: sslmode === "disable" ? false : { rejectUnauthorized: false },
      max: Number(process.env.AZURE_PG_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      // Keeps idle connections alive through Azure's network so they are not cut silently.
      keepAlive: true,
    });
  }
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "AZURE_PG_* or DATABASE_URL must be set. Did you forget to provision a database?",
    );
  }
  return new Pool({ connectionString: process.env.DATABASE_URL, keepAlive: true });
}

export const pool = buildAppPool();

// Azure closes idle connections now and then (maintenance, failover, network blips). pg reports that
// as an "error" event on the pool; with no listener Node stops the whole API server, and every screen
// then shows "Could not load …" / "Failed to fetch". With this listener the pool drops the broken
// connection and opens a new one on the next query.
pool.on("error", (err) => {
  console.error("[db-pool] idle connection closed by the database; it will be replaced:", err.message);
});
export const db = drizzle(pool, { schema });

export * from "./schema";
export { getAzureCrmPool, getAzureCrmFallbackSchema } from "./azure-crm";
