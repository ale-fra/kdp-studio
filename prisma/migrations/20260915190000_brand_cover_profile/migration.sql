CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

ALTER TABLE "KdpBrand"
  ADD COLUMN "coverWidth" DOUBLE PRECISION NOT NULL DEFAULT 8.5,
  ADD COLUMN "coverHeight" DOUBLE PRECISION NOT NULL DEFAULT 11,
  ADD COLUMN "coverUnit" TEXT NOT NULL DEFAULT 'in',
  ADD COLUMN "safeMarginTop" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
  ADD COLUMN "safeMarginRight" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
  ADD COLUMN "safeMarginBottom" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
  ADD COLUMN "safeMarginLeft" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
  ADD COLUMN "safeMarginUnit" TEXT NOT NULL DEFAULT 'cm';

CREATE TABLE "KdpBrandReference" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpBrandReference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "KdpBrandReference_brandId_position_key"
  ON "KdpBrandReference"("brandId", "position");
CREATE INDEX "KdpBrandReference_brandId_createdAt_idx"
  ON "KdpBrandReference"("brandId", "createdAt");

ALTER TABLE "KdpBrandReference"
  ADD CONSTRAINT "KdpBrandReference_brandId_fkey"
  FOREIGN KEY ("brandId") REFERENCES "KdpBrand"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
