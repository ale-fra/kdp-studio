CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

ALTER TABLE "KdpPromptRevision"
ADD COLUMN "variantFormat" TEXT NOT NULL DEFAULT 'delta';

-- Deterministic and Generate-more revisions historically stored complete
-- prompts in each variant. LLM/editor revisions store composition deltas.
-- Keep that distinction explicit so old candidates can be replayed safely.
UPDATE "KdpPromptRevision"
SET "variantFormat" = 'full'
WHERE "preparationMethod" IN ('legacy_import', 'deterministic', 'deterministic_fallback', 'chat');
