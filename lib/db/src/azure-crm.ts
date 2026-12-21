import pg from "pg";

const { Pool } = pg;

let azurePool: pg.Pool | null = null;

/**
 * Dedicated read-only PostgreSQL pool for Azure CRM views (e.g. crm.vw_open_opportunities).
 * Lazily constructed from AZURE_PG_* environment variables so the main app pool (DATABASE_URL)
 * remains completely separate and startup never blocks on external CRM connectivity.
 */
export function getAzureCrmPool(): pg.Pool | null {
  if (azurePool) return azurePool;

  const host = process.env.AZURE_PG_HOST?.trim();
  const database = process.env.AZURE_PG_DATABASE?.trim();
  const user = process.env.AZURE_PG_USER?.trim();
  const password = process.env.AZURE_PG_PASSWORD || process.env.PG_NATIVE_PASSWORD || "";

  if (!host || !database || !user) {
    return null;
  }

  const port = Number.parseInt(process.env.AZURE_PG_PORT ?? "5432", 10);
  const sslMode = (process.env.AZURE_PG_SSLMODE ?? "require").trim().toLowerCase();
  const ssl = sslMode === "disable" ? false : { rejectUnauthorized: false };

  azurePool = new Pool({
    host,
    port: Number.isFinite(port) && port > 0 ? port : 5432,
    database,
    user,
    password,
    ssl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    options: "-c default_transaction_read_only=on",
    keepAlive: true,
  });

  azurePool.on("error", (err) => {
    console.error("[azure-crm-pool] idle client error:", err.message);
  });

  return azurePool;
}

export function getAzureCrmFallbackSchema(): string | null {
  const schema = process.env.AZURE_PG_SCHEMA?.trim();
  return schema && schema.length > 0 ? schema : null;
}
