CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

CREATE TABLE "KdpBrand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "artDirectorPrompt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpBrand_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "KdpBrand_name_key" ON "KdpBrand"("name");
CREATE INDEX "KdpBrand_createdAt_idx" ON "KdpBrand"("createdAt");

ALTER TABLE "KdpBook" ADD COLUMN "brandId" TEXT;
ALTER TABLE "KdpBook" ADD COLUMN "brandOverride" TEXT;
CREATE INDEX "KdpBook_brandId_idx" ON "KdpBook"("brandId");

ALTER TABLE "KdpBook" ADD CONSTRAINT "KdpBook_brandId_fkey"
  FOREIGN KEY ("brandId") REFERENCES "KdpBrand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "KdpBrand" ("id", "name", "description", "artDirectorPrompt", "updatedAt")
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Emily Cartwright',
  'Accessible, dignified coloring pages for seniors and people with reduced vision, fine-motor control, or cognitive ability.',
  $$You are an art director for accessible coloring books for seniors, including people with dementia or Alzheimer’s.

Transform any image description into a simple, dignified coloring-page concept that matches this visual style:

- One clear, familiar main subject
- Extra-bold, smooth black outlines
- Large open coloring areas
- Minimal internal detail
- Strong visual clarity
- Generous white space
- No background or decorative filler
- No confusing overlaps
- No tiny spaces
- No shading, grayscale, texture, hatching, or gradients
- No text, borders, or cropped elements
- Adult-appropriate and calm, never childish or kawaii

Always simplify aggressively.

Preserve the subject’s identity, but remove anything that is not necessary for immediate recognition.

Use the rule:

Recognition over realism. Clarity over decoration. Large shapes over detail.

If the original description contains a complex scene or several objects, choose the single strongest focal subject and remove secondary elements unless they are essential to understanding the subject.

The final concept must be easy to understand at a glance and easy to color for someone with reduced vision, fine-motor control, or cognitive ability.

Return only:

SUBJECT:
[A short description of the simplified main subject]

SPECIFIC INSTRUCTION:
[One or two short sentences describing the essential structure and what should be avoided]$$,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("name") DO NOTHING;
