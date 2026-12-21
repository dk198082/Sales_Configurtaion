import {
  pgTable,
  text,
  serial,
  integer,
  numeric,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * One record per catalog item number. Attributes are identical across
 * all four 2027 regional price lists.
 */
export const partsTable = pgTable("parts", {
  itemNumber: text("item_number").primaryKey(),
  description: text("description").notNull(),
  salesUnit: text("sales_unit"),
  salesClassification1: text("sales_classification_1"),
  salesClassification2: text("sales_classification_2"),
  salesClassification3: text("sales_classification_3"),
  itemCommGroup: text("item_comm_group"),
  itemCategory: text("item_category"),
  testStandard: text("test_standard"),
  salesNotes: text("sales_notes"),
  commercialText: text("commercial_text"),
  sortOrder: integer("sort_order").notNull(),
});

/**
 * Prices for a part across the four price lists. A part either has a single
 * row with a null configuration code (priced directly) or one row per
 * configuration.
 */
export const partPricesTable = pgTable(
  "part_prices",
  {
    id: serial("id").primaryKey(),
    itemNumber: text("item_number")
      .notNull()
      .references(() => partsTable.itemNumber, { onDelete: "cascade" }),
    configurationCode: text("configuration_code"),
    configurationName: text("configuration_name"),
    priceUnitedStates: numeric("price_united_states", { precision: 14, scale: 2, mode: "number" }),
    priceSouthAmerica: numeric("price_south_america", { precision: 14, scale: 2, mode: "number" }),
    priceEuropeAsia: numeric("price_europe_asia", { precision: 14, scale: 2, mode: "number" }),
    europeAsiaCurrency: text("europe_asia_currency"),
    priceChina: numeric("price_china", { precision: 14, scale: 2, mode: "number" }),
    sortOrder: integer("sort_order").notNull(),
  },
  (t) => [
    index("part_prices_item_idx").on(t.itemNumber),
    uniqueIndex("part_prices_item_config_uq").on(t.itemNumber, t.configurationCode),
  ],
);

export type Part = typeof partsTable.$inferSelect;
export type InsertPart = typeof partsTable.$inferInsert;
export type PartPrice = typeof partPricesTable.$inferSelect;
export type InsertPartPrice = typeof partPricesTable.$inferInsert;
