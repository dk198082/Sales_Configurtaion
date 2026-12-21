import { serial, text, timestamp, index } from "drizzle-orm/pg-core";
import { d365foSchema } from "./schemas";

/**
 * Where a Product Database item is listed within the Quote Configurator process.
 * Intentionally no foreign key to parts: catalog reimports replace every part row,
 * and placements must survive that. Templates and Software Packages are not placements.
 */
export const partPlacementsTable = d365foSchema.table("part_placements", {
  id: serial("id").primaryKey(),
  itemNumber: text("item_number").notNull(),
  quotePath: text("quote_path").notNull(),
  step: text("step").notNull(),
  systemType: text("system_type"),
  modelType: text("model_type"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("part_placements_item_idx").on(table.itemNumber),
]);

/** One-time seed markers, so deliberate removals are never recreated on restart. */
export const partPlacementSeedsTable = d365foSchema.table("part_placement_seeds", {
  key: text("key").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PartPlacementRecord = typeof partPlacementsTable.$inferSelect;
