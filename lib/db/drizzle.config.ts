import { defineConfig } from "drizzle-kit";
import path from "path";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

/**
 * `push` deliberately sees only the "public" schema (Replit's post-merge runs it on Replit's own database).
 *
 * Do NOT add "app", "d365fo" or "crm" to schemaFilter. On Azure those schemas are shared in the d365crm
 * database with the D365 views (vw_crmfopricelist_commercialtext, vw_sales_users, ...), crm.account and
 * the ETO app's tables. Tested: with schemaFilter ["public","app","d365fo","crm"], drizzle-kit plans to
 * DROP those views and tables. Even with a table list it still plans to drop sequences it does not know.
 *
 * To create this app's tables on a new, empty database, run deploy/azure-new-database.sql instead
 * (it only creates what is missing). The live Azure database already has them.
 */
export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
