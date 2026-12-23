-- Sales Configurator (Quote Configurator): creates this app's own tables on a NEW, EMPTY database.
-- Safe to run more than once: it only creates what is missing and never drops or changes anything.
-- Do NOT use `drizzle-kit push` against the shared Azure d365crm database (see AZURE-BUILD-FIX.md).
-- The D365 / CRM views the app reads (d365fo.vw_crmfopricelist_commercialtext, d365fo.vw_sales_users,
-- crm.vw_open_opportunities, ...) are not created here; they belong to the data platform.

CREATE SCHEMA IF NOT EXISTS "app";

CREATE SCHEMA IF NOT EXISTS "crm";

CREATE SCHEMA IF NOT EXISTS "d365fo";

CREATE TABLE IF NOT EXISTS "part_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_number" text NOT NULL,
	"configuration_code" text,
	"configuration_name" text,
	"price_united_states" numeric(14, 2),
	"price_south_america" numeric(14, 2),
	"price_europe_asia" numeric(14, 2),
	"europe_asia_currency" text,
	"price_china" numeric(14, 2),
	"sort_order" integer NOT NULL
);

CREATE TABLE IF NOT EXISTS "parts" (
	"item_number" text PRIMARY KEY NOT NULL,
	"description" text NOT NULL,
	"sales_unit" text,
	"sales_classification_1" text,
	"sales_classification_2" text,
	"sales_classification_3" text,
	"item_comm_group" text,
	"item_category" text,
	"test_standard" text,
	"sales_notes" text,
	"commercial_text" text,
	"sort_order" integer NOT NULL
);

CREATE TABLE IF NOT EXISTS "app"."app_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."quote_template_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"template_id" integer NOT NULL,
	"position" integer NOT NULL,
	"item_number" text NOT NULL,
	"configuration_code" text,
	"quantity" integer NOT NULL,
	"system_number" integer,
	"source" jsonb
);

CREATE TABLE IF NOT EXISTS "d365fo"."quote_template_shares" (
	"template_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	CONSTRAINT "quote_template_shares_template_id_user_id_pk" PRIMARY KEY("template_id","user_id")
);

CREATE TABLE IF NOT EXISTS "d365fo"."quote_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"scope" text NOT NULL,
	"price_list_ids" text[] DEFAULT ARRAY['us', 'sa', 'eu-asia', 'cn']::text[] NOT NULL,
	"owner_user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."software_package_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"position" integer NOT NULL,
	"item_number" text NOT NULL,
	"configuration_code" text,
	"quantity" integer NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."software_package_seeds" (
	"key" text PRIMARY KEY NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."software_packages" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sc1" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."part_placement_seeds" (
	"key" text PRIMARY KEY NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."part_placements" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_number" text NOT NULL,
	"quote_path" text NOT NULL,
	"step" text NOT NULL,
	"system_type" text,
	"model_type" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."part_images" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_number" text NOT NULL,
	"object_path" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."proposal_attachments" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_id" integer NOT NULL,
	"storage_path" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."proposal_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_id" integer NOT NULL,
	"body" text NOT NULL,
	"author" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."proposal_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_id" integer NOT NULL,
	"revision_id" integer NOT NULL,
	"summary" text,
	"saved_by" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"totals_json" text DEFAULT '[]' NOT NULL,
	"details_json" text NOT NULL,
	"items_json" text NOT NULL,
	"layout_json" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "d365fo"."proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_number" text NOT NULL,
	"revision_id" integer DEFAULT 1 NOT NULL,
	"opportunityid" uuid,
	"customer_company" text NOT NULL,
	"end_user" text,
	"prepared_by" text,
	"quote_date" text NOT NULL,
	"valid_until" text,
	"price_list_id" text NOT NULL,
	"price_list_label" text NOT NULL,
	"quote_type" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"line_count" integer DEFAULT 0 NOT NULL,
	"system_count" integer DEFAULT 0 NOT NULL,
	"totals_json" text DEFAULT '[]' NOT NULL,
	"details_json" text NOT NULL,
	"items_json" text NOT NULL,
	"layout_json" text,
	"shipping_street1" text,
	"shipping_street2" text,
	"shipping_street3" text,
	"shipping_city" text,
	"shipping_state" text,
	"shipping_postal_code" text,
	"shipping_country" text,
	"created_by_user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "crm"."quote_salesordernotes" (
	"rowid" serial PRIMARY KEY NOT NULL,
	"sales_order_note_id" text NOT NULL,
	"notes_type" text NOT NULL,
	"restrictions" text,
	"details" text,
	"proposalnumberref" text NOT NULL,
	"created_on" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "part_prices" ADD CONSTRAINT "part_prices_item_number_parts_item_number_fk" FOREIGN KEY ("item_number") REFERENCES "public"."parts"("item_number") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."quote_template_lines" ADD CONSTRAINT "quote_template_lines_template_id_quote_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "d365fo"."quote_templates"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."quote_template_shares" ADD CONSTRAINT "quote_template_shares_template_id_quote_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "d365fo"."quote_templates"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."quote_template_shares" ADD CONSTRAINT "quote_template_shares_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."app_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."quote_templates" ADD CONSTRAINT "quote_templates_owner_user_id_app_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "app"."app_users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."software_package_lines" ADD CONSTRAINT "software_package_lines_package_id_software_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "d365fo"."software_packages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."proposal_attachments" ADD CONSTRAINT "proposal_attachments_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "d365fo"."proposals"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."proposal_notes" ADD CONSTRAINT "proposal_notes_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "d365fo"."proposals"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "d365fo"."proposal_revisions" ADD CONSTRAINT "proposal_revisions_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "d365fo"."proposals"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "part_prices_item_idx" ON "part_prices" USING btree ("item_number");

CREATE UNIQUE INDEX IF NOT EXISTS "part_prices_item_config_uq" ON "part_prices" USING btree ("item_number","configuration_code");

CREATE INDEX IF NOT EXISTS "quote_template_lines_template_idx" ON "d365fo"."quote_template_lines" USING btree ("template_id");

CREATE INDEX IF NOT EXISTS "quote_template_shares_user_idx" ON "d365fo"."quote_template_shares" USING btree ("user_id");

CREATE INDEX IF NOT EXISTS "quote_templates_owner_idx" ON "d365fo"."quote_templates" USING btree ("owner_user_id");

CREATE INDEX IF NOT EXISTS "software_package_lines_package_idx" ON "d365fo"."software_package_lines" USING btree ("package_id");

CREATE INDEX IF NOT EXISTS "software_packages_sc1_idx" ON "d365fo"."software_packages" USING btree ("sc1");

CREATE INDEX IF NOT EXISTS "part_placements_item_idx" ON "d365fo"."part_placements" USING btree ("item_number");

CREATE INDEX IF NOT EXISTS "part_images_item_sort_idx" ON "d365fo"."part_images" USING btree ("item_number","sort_order");

CREATE INDEX IF NOT EXISTS "proposal_attachments_proposal_idx" ON "d365fo"."proposal_attachments" USING btree ("proposal_id");

CREATE INDEX IF NOT EXISTS "proposal_notes_proposal_idx" ON "d365fo"."proposal_notes" USING btree ("proposal_id");

CREATE INDEX IF NOT EXISTS "proposal_revisions_proposal_idx" ON "d365fo"."proposal_revisions" USING btree ("proposal_id","revision_id");

CREATE INDEX IF NOT EXISTS "proposals_number_idx" ON "d365fo"."proposals" USING btree ("proposal_number");

CREATE INDEX IF NOT EXISTS "proposals_updated_idx" ON "d365fo"."proposals" USING btree ("updated_at");

CREATE INDEX IF NOT EXISTS "quote_salesordernotes_proposalnumberref_idx" ON "crm"."quote_salesordernotes" USING btree ("proposalnumberref");

-- Sign-in sessions (also created by the API server at start-up if its user may create tables).
CREATE TABLE IF NOT EXISTS app.user_sessions (
  sid varchar NOT NULL PRIMARY KEY,
  sess json NOT NULL,
  expire timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS user_sessions_expire_idx ON app.user_sessions (expire);

-- d365fo.proposals.opportunityid (added after the first Azure script): also for a database made from an earlier script.
ALTER TABLE "d365fo"."proposals" ADD COLUMN IF NOT EXISTS "opportunityid" uuid;
CREATE INDEX IF NOT EXISTS "proposals_opportunityid_idx" ON "d365fo"."proposals" USING btree ("opportunityid");

-- app.fo_sales_orders: progress of each F&O sales order created from a proposal (one row per proposal and F&O
-- environment). The app also creates it at first use; having it here means the app's database user does not need
-- the right to create tables.
CREATE TABLE IF NOT EXISTS "app"."fo_sales_orders" (
	"proposal_id" integer NOT NULL,
	"base_url" text NOT NULL,
	"environment" text NOT NULL,
	"data_area_id" text,
	"sales_order_number" text,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"done" jsonb DEFAULT '{"notes":[],"charges":[],"lines":[],"files":[]}'::jsonb NOT NULL,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("proposal_id", "base_url")
);
