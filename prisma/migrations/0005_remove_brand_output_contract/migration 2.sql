CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

-- Brand records contain visual art direction only. Remove the legacy response
-- contract from the untouched seeded profile; the system owns that contract.
UPDATE "KdpBrand"
SET "artDirectorPrompt" = regexp_replace("artDirectorPrompt", E'(?s)\\nReturn only JSON:.*$', '')
WHERE "id" = '00000000-0000-4000-8000-000000000001'
  AND "updatedAt" = "createdAt"
  AND "artDirectorPrompt" LIKE '%Return only JSON:%';
