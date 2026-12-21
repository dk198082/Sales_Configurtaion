import { sql } from "drizzle-orm";
import {
  text,
  serial,
  integer,
  jsonb,
  timestamp,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";
import { appSchema, d365foSchema } from "./schemas";

/**
 * Placeholder user directory for the "Working as" selector. This is not a
 * login; it will be replaced by the Entra ID-backed admin console later.
 */
export const appUsersTable = appSchema.table("app_users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Quote templates. "system" templates have regional availability; "user" templates belong
 * to one owner and can be shared. Templates never store currency, prices,
 * discounts or Optional flags — only part numbers, configurations,
 * quantities and System grouping.
 */
export const quoteTemplatesTable = d365foSchema.table(
  "quote_templates",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    scope: text("scope", { enum: ["system", "user"] }).notNull(),
    // Existing System templates retain their previous worldwide availability.
    priceListIds: text("price_list_ids", { enum: ["us", "sa", "eu-asia", "cn"] }).array().notNull()
      .default(sql`ARRAY['us', 'sa', 'eu-asia', 'cn']::text[]`),
    ownerUserId: integer("owner_user_id").references(() => appUsersTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index("quote_templates_owner_idx").on(t.ownerUserId)],
);

export const quoteTemplateLinesTable = d365foSchema.table(
  "quote_template_lines",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id")
      .notNull()
      .references(() => quoteTemplatesTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    itemNumber: text("item_number").notNull(),
    configurationCode: text("configuration_code"),
    quantity: integer("quantity").notNull(),
    systemNumber: integer("system_number"),
    /** Quote-flow navigation context (quote type, classifications); never pricing. */
    source: jsonb("source"),
  },
  (t) => [index("quote_template_lines_template_idx").on(t.templateId)],
);

export const quoteTemplateSharesTable = d365foSchema.table(
  "quote_template_shares",
  {
    templateId: integer("template_id")
      .notNull()
      .references(() => quoteTemplatesTable.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => appUsersTable.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.templateId, t.userId] }), index("quote_template_shares_user_idx").on(t.userId)],
);

export type AppUser = typeof appUsersTable.$inferSelect;
export type QuoteTemplate = typeof quoteTemplatesTable.$inferSelect;
export type QuoteTemplateLine = typeof quoteTemplateLinesTable.$inferSelect;
