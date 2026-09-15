ALTER TABLE "kdp_image_studio"."KdpBook"
ADD COLUMN "coverSubject" TEXT,
ADD COLUMN "coverBrief" TEXT,
ADD COLUMN "coverPrompt" TEXT,
ADD COLUMN "coverPromptGeneratedAt" TIMESTAMP(3);

ALTER TABLE "kdp_image_studio"."KdpBrand"
ADD COLUMN "coverStylePrompt" TEXT,
ADD COLUMN "coverStyleGeneratedAt" TIMESTAMP(3);
