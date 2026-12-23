import { serial, text, integer, timestamp, index, uuid } from "drizzle-orm/pg-core";
import { crmSchema, d365foSchema } from "./schemas";

export const proposalsTable = d365foSchema.table(
  "proposals",
  {
    id: serial("id").primaryKey(),
    proposalNumber: text("proposal_number").notNull(),
    revisionId: integer("revision_id").notNull().default(1),
    opportunityid: uuid("opportunityid"),
    customerCompany: text("customer_company").notNull(),
    endUser: text("end_user"),
    preparedBy: text("prepared_by"),
    quoteDate: text("quote_date").notNull(),
    validUntil: text("valid_until"),
    priceListId: text("price_list_id").notNull(),
    priceListLabel: text("price_list_label").notNull(),
    quoteType: text("quote_type"),
    status: text("status").notNull().default("draft"),
    lineCount: integer("line_count").notNull().default(0),
    systemCount: integer("system_count").notNull().default(0),
    totalsJson: text("totals_json").notNull().default("[]"),
    detailsJson: text("details_json").notNull(),
    itemsJson: text("items_json").notNull(),
    layoutJson: text("layout_json"),
    shippingStreet1: text("shipping_street1"),
    shippingStreet2: text("shipping_street2"),
    shippingStreet3: text("shipping_street3"),
    shippingCity: text("shipping_city"),
    shippingState: text("shipping_state"),
    shippingPostalCode: text("shipping_postal_code"),
    shippingCountry: text("shipping_country"),
    createdByUserId: integer("created_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("proposals_number_idx").on(table.proposalNumber),
    index("proposals_updated_idx").on(table.updatedAt),
    index("proposals_opportunityid_idx").on(table.opportunityid),
  ],
);

export const proposalRevisionsTable = d365foSchema.table(
  "proposal_revisions",
  {
    id: serial("id").primaryKey(),
    proposalId: integer("proposal_id")
      .notNull()
      .references(() => proposalsTable.id, { onDelete: "cascade" }),
    revisionId: integer("revision_id").notNull(),
    summary: text("summary"),
    savedBy: text("saved_by"),
    status: text("status").notNull().default("draft"),
    totalsJson: text("totals_json").notNull().default("[]"),
    detailsJson: text("details_json").notNull(),
    itemsJson: text("items_json").notNull(),
    layoutJson: text("layout_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("proposal_revisions_proposal_idx").on(table.proposalId, table.revisionId),
  ],
);

export const proposalAttachmentsTable = d365foSchema.table(
  "proposal_attachments",
  {
    id: serial("id").primaryKey(),
    proposalId: integer("proposal_id")
      .notNull()
      .references(() => proposalsTable.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedBy: text("uploaded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("proposal_attachments_proposal_idx").on(table.proposalId),
  ],
);

export const proposalNotesTable = d365foSchema.table(
  "proposal_notes",
  {
    id: serial("id").primaryKey(),
    proposalId: integer("proposal_id")
      .notNull()
      .references(() => proposalsTable.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    author: text("author"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("proposal_notes_proposal_idx").on(table.proposalId),
  ],
);

export const quoteSalesOrderNotesTable = crmSchema.table(
  "quote_salesordernotes",
  {
    rowid: serial("rowid").primaryKey(),
    salesOrderNoteId: text("sales_order_note_id").notNull(),
    notesType: text("notes_type").notNull(),
    restrictions: text("restrictions"),
    details: text("details"),
    proposalNumberRef: text("proposalnumberref").notNull(),
    createdOn: timestamp("created_on", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("quote_salesordernotes_proposalnumberref_idx").on(table.proposalNumberRef),
  ],
);

export type ProposalRow = typeof proposalsTable.$inferSelect;
export type ProposalRevisionRow = typeof proposalRevisionsTable.$inferSelect;
export type ProposalAttachmentRow = typeof proposalAttachmentsTable.$inferSelect;
export type ProposalNoteRow = typeof proposalNotesTable.$inferSelect;
export type QuoteSalesOrderNoteRow = typeof quoteSalesOrderNotesTable.$inferSelect;
