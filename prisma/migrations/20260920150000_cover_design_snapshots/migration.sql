ALTER TABLE "kdp_image_studio"."KdpBrand"
  ADD COLUMN "coverDefaults" JSONB,
  ADD COLUMN "coverLayout" JSONB;
ALTER TABLE "kdp_image_studio"."KdpBook"
  ADD COLUMN "coverDesign" JSONB,
  ADD COLUMN "coverPreparationId" TEXT;
ALTER TABLE "kdp_image_studio"."KdpCoverCandidate"
  ADD COLUMN "inputSnapshot" JSONB,
  ADD COLUMN "outputMetadata" JSONB,
  ADD COLUMN "variantNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "artworkPath" TEXT,
  ADD COLUMN "renderedSvgPath" TEXT;
