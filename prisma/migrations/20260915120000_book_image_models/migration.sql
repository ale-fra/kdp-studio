BEGIN;

ALTER TABLE "kdp_image_studio"."KdpBook"
  ADD COLUMN "imageModels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "kdp_image_studio"."KdpGenerationBatch"
  ADD COLUMN "imageModels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- The same composition variant can be generated once by each selected model.
-- Historical candidate model values and prompt snapshots remain untouched.
CREATE UNIQUE INDEX "KdpCandidate_batchSubjectId_model_variantNumber_key"
  ON "kdp_image_studio"."KdpCandidate"("batchSubjectId", "model", "variantNumber");
DROP INDEX "kdp_image_studio"."KdpCandidate_batchSubjectId_variantNumber_key";

COMMIT;
