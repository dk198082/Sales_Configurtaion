-- Fills d365fo.proposals.opportunityid for proposals saved before that column existed, from the opportunity id
-- already kept in details_json ("opportunityId"). Safe to run more than once: only empty values are filled, and
-- the id is read as text (no JSON parsing), so a row with unusual details_json cannot stop the update.
--
-- Run against the database the app uses (Azure d365crm), e.g. in Azure Data Studio or psql.

BEGIN;

UPDATE "d365fo"."proposals"
   SET "opportunityid" = lower(substring("details_json" from '"opportunityId"\s*:\s*"\{?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\}?"'))::uuid
 WHERE "opportunityid" IS NULL
   AND "details_json" ~ '"opportunityId"\s*:\s*"\{?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}?"';

-- How many proposals still have no opportunity (created without one):
SELECT count(*) AS proposals_without_opportunity FROM "d365fo"."proposals" WHERE "opportunityid" IS NULL;

COMMIT;
