ALTER TABLE "kdp_image_studio"."KdpBook"
ADD COLUMN "visualReferenceIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
