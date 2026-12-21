import { serial, integer, text, timestamp, index, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { d365foSchema } from "./schemas";

export const softwarePackagesTable = d365foSchema.table("software_packages", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  sc1: text("sc1").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("software_packages_sc1_idx").on(table.sc1)]);

export const softwarePackageLinesTable = d365foSchema.table("software_package_lines", {
  id: serial("id").primaryKey(),
  packageId: integer("package_id").notNull().references(() => softwarePackagesTable.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  itemNumber: text("item_number").notNull(),
  configurationCode: text("configuration_code"),
  quantity: integer("quantity").notNull(),
  discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
}, (table) => [index("software_package_lines_package_idx").on(table.packageId)]);

/** Separate from the package so deleting the example cannot cause it to reappear. */
export const softwarePackageSeedsTable = d365foSchema.table("software_package_seeds", {
  key: text("key").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertSoftwarePackageSchema = createInsertSchema(softwarePackagesTable).omit({ id: true, updatedAt: true });
export const insertSoftwarePackageLineSchema = createInsertSchema(softwarePackageLinesTable).omit({ id: true });
export type SoftwarePackageRecord = typeof softwarePackagesTable.$inferSelect;
export type SoftwarePackageLineRecord = typeof softwarePackageLinesTable.$inferSelect;
