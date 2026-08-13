CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

UPDATE "KdpBrand"
SET "artDirectorPrompt" = regexp_replace("artDirectorPrompt", E'^\\s+', '')
WHERE "id" = '00000000-0000-4000-8000-000000000001'
  AND "updatedAt" = "createdAt";
