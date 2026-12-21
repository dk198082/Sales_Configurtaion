import { serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { d365foSchema } from "./schemas";

/**
 * Attached product pictures for items in the Product Database.
 * Intentionally no foreign key to parts so price-list reimports preserve attached pictures.
 * sortOrder = 0 is the primary image displayed on the Review Quote page.
 */
export const partImagesTable = d365foSchema.table("part_images", {
  id: serial("id").primaryKey(),
  itemNumber: text("item_number").notNull(),
  objectPath: text("object_path").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("part_images_item_sort_idx").on(table.itemNumber, table.sortOrder),
]);

export type PartImageRecord = typeof partImagesTable.$inferSelect;
