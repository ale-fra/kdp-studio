CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

ALTER TABLE "KdpExport"
  ADD COLUMN "exportMode" TEXT NOT NULL DEFAULT 'finals';

DROP INDEX IF EXISTS "KdpExportItem_exportId_subjectId_key";

CREATE UNIQUE INDEX "KdpExportItem_exportId_candidateId_key"
  ON "KdpExportItem"("exportId", "candidateId");
