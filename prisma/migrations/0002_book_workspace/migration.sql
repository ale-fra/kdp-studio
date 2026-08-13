-- Compatibility migration for installations that applied the original run-based prototype.
-- The legacy tables are renamed and retained; their rows are copied into the Book domain.
CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

DO $$
BEGIN
  IF to_regclass('kdp_image_studio."KdpRun"') IS NOT NULL
     AND to_regclass('kdp_image_studio."KdpRunLegacy"') IS NULL THEN
    ALTER TABLE "KdpRun" RENAME TO "KdpRunLegacy";
    ALTER TABLE "KdpSubject" RENAME TO "KdpSubjectLegacy";
    ALTER TABLE "KdpCandidate" RENAME TO "KdpCandidateLegacy";
    ALTER TABLE "KdpGenerationAttempt" RENAME TO "KdpGenerationAttemptLegacy";
    ALTER TABLE "KdpExport" RENAME TO "KdpExportLegacy";
    ALTER INDEX IF EXISTS "KdpRun_pkey" RENAME TO "KdpRunLegacy_pkey";
    ALTER INDEX IF EXISTS "KdpRun_status_createdAt_idx" RENAME TO "KdpRunLegacy_status_createdAt_idx";
    ALTER INDEX IF EXISTS "KdpSubject_pkey" RENAME TO "KdpSubjectLegacy_pkey";
    ALTER INDEX IF EXISTS "KdpSubject_runId_position_idx" RENAME TO "KdpSubjectLegacy_runId_position_idx";
    ALTER INDEX IF EXISTS "KdpSubject_runId_position_key" RENAME TO "KdpSubjectLegacy_runId_position_key";
    ALTER INDEX IF EXISTS "KdpCandidate_pkey" RENAME TO "KdpCandidateLegacy_pkey";
    ALTER INDEX IF EXISTS "KdpCandidate_status_availableAt_idx" RENAME TO "KdpCandidateLegacy_status_availableAt_idx";
    ALTER INDEX IF EXISTS "KdpCandidate_subjectId_selected_idx" RENAME TO "KdpCandidateLegacy_subjectId_selected_idx";
    ALTER INDEX IF EXISTS "KdpCandidate_subjectId_variantNumber_key" RENAME TO "KdpCandidateLegacy_subjectId_variantNumber_key";
    ALTER INDEX IF EXISTS "KdpGenerationAttempt_pkey" RENAME TO "KdpGenerationAttemptLegacy_pkey";
    ALTER INDEX IF EXISTS "KdpGenerationAttempt_candidateId_attemptNumber_key" RENAME TO "KdpGenerationAttemptLegacy_candidateId_attemptNumber_key";
    ALTER INDEX IF EXISTS "KdpGenerationAttempt_candidateId_createdAt_idx" RENAME TO "KdpGenerationAttemptLegacy_candidateId_createdAt_idx";
    ALTER INDEX IF EXISTS "KdpExport_pkey" RENAME TO "KdpExportLegacy_pkey";
    ALTER INDEX IF EXISTS "KdpExport_runId_createdAt_idx" RENAME TO "KdpExportLegacy_runId_createdAt_idx";
    ALTER INDEX IF EXISTS "KdpExport_runId_version_key" RENAME TO "KdpExportLegacy_runId_version_key";
  END IF;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpBook" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "audience" TEXT,
    "globalDirections" TEXT NOT NULL,
    "defaultVariantCount" INTEGER NOT NULL DEFAULT 3,
    "outputProfile" TEXT NOT NULL DEFAULT 'clean_line_art',
    "status" TEXT NOT NULL DEFAULT 'active',
    "storagePath" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpBook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpImport" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "sourceFormat" TEXT NOT NULL,
    "sourceText" TEXT NOT NULL,
    "detectedDirections" TEXT,
    "parseWarnings" JSONB,
    "parseErrors" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpSubject" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "importId" TEXT,
    "position" INTEGER NOT NULL,
    "rawSubject" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "constraints" TEXT,
    "variantNotes" TEXT,
    "warnings" JSONB,
    "status" TEXT NOT NULL DEFAULT 'needs_prompt',
    "promptRequestedVariantCount" INTEGER NOT NULL DEFAULT 3,
    "promptAvailableAt" TIMESTAMP(3),
    "promptLockedAt" TIMESTAMP(3),
    "promptLockExpiresAt" TIMESTAMP(3),
    "promptWorkerId" TEXT,
    "promptError" TEXT,
    "currentPromptRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpPromptRevision" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "sourceRawSubject" TEXT NOT NULL,
    "sourceDirections" TEXT NOT NULL,
    "canonicalPrompt" TEXT NOT NULL,
    "variantCount" INTEGER NOT NULL,
    "preparationMethod" TEXT NOT NULL DEFAULT 'deterministic',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpPromptRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpPromptVariant" (
    "id" TEXT NOT NULL,
    "promptRevisionId" TEXT NOT NULL,
    "variantNumber" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpPromptVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpGenerationBatch" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "variantCount" INTEGER NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "quality" TEXT,
    "subjectCount" INTEGER NOT NULL DEFAULT 0,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "completedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpGenerationBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpBatchSubject" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "promptRevisionId" TEXT NOT NULL,
    "variantCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "completedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpBatchSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpCandidate" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "batchSubjectId" TEXT NOT NULL,
    "promptRevisionId" TEXT NOT NULL,
    "variantNumber" INTEGER NOT NULL,
    "promptUsed" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "outputPath" TEXT,
    "normalizedPath" TEXT,
    "contentType" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "bytes" INTEGER,
    "provider" TEXT,
    "model" TEXT,
    "errorMessage" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockExpiresAt" TIMESTAMP(3),
    "workerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpGenerationAttempt" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "outputPath" TEXT,
    "contentType" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "bytes" INTEGER,
    "requestId" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpGenerationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpFinalSelection" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpFinalSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpExport" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "profile" TEXT NOT NULL DEFAULT 'clean_line_art',
    "archivePath" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "includedCount" INTEGER NOT NULL,
    "missingCount" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpExport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KdpExportItem" (
    "id" TEXT NOT NULL,
    "exportId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "subjectName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpExportItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpBook_status_lastActivityAt_idx" ON "KdpBook"("status", "lastActivityAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpImport_bookId_createdAt_idx" ON "KdpImport"("bookId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpSubject_bookId_status_position_idx" ON "KdpSubject"("bookId", "status", "position");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpSubject_bookId_position_key" ON "KdpSubject"("bookId", "position");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpPromptRevision_subjectId_createdAt_idx" ON "KdpPromptRevision"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpPromptRevision_subjectId_revisionNumber_key" ON "KdpPromptRevision"("subjectId", "revisionNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpPromptVariant_promptRevisionId_variantNumber_key" ON "KdpPromptVariant"("promptRevisionId", "variantNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpGenerationBatch_bookId_createdAt_idx" ON "KdpGenerationBatch"("bookId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpGenerationBatch_status_createdAt_idx" ON "KdpGenerationBatch"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpBatchSubject_subjectId_createdAt_idx" ON "KdpBatchSubject"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpBatchSubject_batchId_subjectId_key" ON "KdpBatchSubject"("batchId", "subjectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpCandidate_subjectId_createdAt_idx" ON "KdpCandidate"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpCandidate_batchId_status_availableAt_idx" ON "KdpCandidate"("batchId", "status", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpCandidate_batchSubjectId_variantNumber_key" ON "KdpCandidate"("batchSubjectId", "variantNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpGenerationAttempt_candidateId_createdAt_idx" ON "KdpGenerationAttempt"("candidateId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpGenerationAttempt_candidateId_attemptNumber_key" ON "KdpGenerationAttempt"("candidateId", "attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpFinalSelection_subjectId_key" ON "KdpFinalSelection"("subjectId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpFinalSelection_candidateId_key" ON "KdpFinalSelection"("candidateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpExport_bookId_createdAt_idx" ON "KdpExport"("bookId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpExport_bookId_version_key" ON "KdpExport"("bookId", "version");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KdpExportItem_subjectId_createdAt_idx" ON "KdpExportItem"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KdpExportItem_exportId_subjectId_key" ON "KdpExportItem"("exportId", "subjectId");



DO $$
BEGIN
  IF to_regclass('kdp_image_studio."KdpRunLegacy"') IS NOT NULL THEN
    INSERT INTO "KdpBook" (
      "id", "title", "description", "audience", "globalDirections",
      "defaultVariantCount", "outputProfile", "status", "storagePath",
      "createdAt", "updatedAt", "lastActivityAt"
    )
    SELECT
      "id",
      "name",
      NULL,
      NULL,
      "globalDirections",
      3,
      'clean_line_art',
      CASE WHEN lower("status") IN ('archived', 'deleted') THEN 'archived' ELSE 'active' END,
      "storagePath",
      "createdAt",
      "updatedAt",
      "updatedAt"
    FROM "KdpRunLegacy"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpImport" (
      "id", "bookId", "mode", "sourceFormat", "sourceText",
      "detectedDirections", "parseWarnings", "parseErrors", "createdAt"
    )
    SELECT
      md5('legacy-import:' || "id"),
      "id",
      'legacy_import',
      "inputFormat",
      "subjectsInput",
      NULL,
      "parseWarnings",
      "parseErrors",
      "createdAt"
    FROM "KdpRunLegacy"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpSubject" (
      "id", "bookId", "importId", "position", "rawSubject", "normalizedName",
      "slug", "constraints", "variantNotes", "warnings", "status",
      "promptRequestedVariantCount", "createdAt", "updatedAt"
    )
    SELECT
      "id",
      "runId",
      md5('legacy-import:' || "runId"),
      "position",
      "rawSubject",
      "normalizedName",
      "slug",
      "constraints",
      "variantNotes",
      "warnings",
      CASE WHEN nullif("canonicalPrompt", '') IS NULL THEN 'needs_prompt' ELSE 'ready' END,
      3,
      "createdAt",
      "updatedAt"
    FROM "KdpSubjectLegacy"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpPromptRevision" (
      "id", "subjectId", "revisionNumber", "sourceRawSubject",
      "sourceDirections", "canonicalPrompt", "variantCount",
      "preparationMethod", "status", "approvedAt", "createdAt"
    )
    SELECT
      md5('legacy-prompt:' || s."id"),
      s."id",
      1,
      s."rawSubject",
      b."globalDirections",
      s."canonicalPrompt",
      3,
      'legacy_import',
      CASE WHEN nullif(s."canonicalPrompt", '') IS NULL THEN 'draft' ELSE 'approved' END,
      CASE WHEN nullif(s."canonicalPrompt", '') IS NULL THEN NULL ELSE s."updatedAt" END,
      s."updatedAt"
    FROM "KdpSubjectLegacy" s
    JOIN "KdpBook" b ON b."id" = s."runId"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpPromptVariant" (
      "id", "promptRevisionId", "variantNumber", "prompt", "createdAt"
    )
    SELECT
      md5('legacy-variant:' || s."id" || ':' || v."variantNumber"),
      md5('legacy-prompt:' || s."id"),
      v."variantNumber",
      v."prompt",
      s."updatedAt"
    FROM "KdpSubjectLegacy" s
    CROSS JOIN LATERAL (
      VALUES
        (1, s."promptVariant1"),
        (2, s."promptVariant2"),
        (3, s."promptVariant3")
    ) AS v("variantNumber", "prompt")
    WHERE nullif(v."prompt", '') IS NOT NULL
    ON CONFLICT ("id") DO NOTHING;

    UPDATE "KdpSubject" target
    SET
      "currentPromptRevisionId" = md5('legacy-prompt:' || target."id"),
      "status" = CASE WHEN nullif(source."canonicalPrompt", '') IS NULL THEN 'needs_prompt' ELSE 'ready' END
    FROM "KdpSubjectLegacy" source
    WHERE target."id" = source."id";

    INSERT INTO "KdpGenerationBatch" (
      "id", "bookId", "name", "status", "variantCount",
      "provider", "subjectCount", "candidateCount", "completedCount",
      "failedCount", "createdAt", "updatedAt"
    )
    SELECT
      md5('legacy-batch:' || r."id"),
      r."id",
      'Imported legacy generation',
      CASE
        WHEN COUNT(c."id") = 0 THEN 'completed'
        WHEN COUNT(c."id") FILTER (WHERE c."outputPath" IS NOT NULL) = COUNT(c."id") THEN 'completed'
        ELSE 'partial'
      END,
      3,
      'legacy_import',
      COUNT(DISTINCT s."id"),
      COUNT(c."id"),
      COUNT(c."id") FILTER (WHERE c."outputPath" IS NOT NULL),
      COUNT(c."id") FILTER (WHERE c."status" = 'failed'),
      r."createdAt",
      r."updatedAt"
    FROM "KdpRunLegacy" r
    JOIN "KdpSubjectLegacy" s ON s."runId" = r."id"
    LEFT JOIN "KdpCandidateLegacy" c ON c."subjectId" = s."id"
    GROUP BY r."id", r."createdAt", r."updatedAt"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpBatchSubject" (
      "id", "batchId", "subjectId", "promptRevisionId", "variantCount",
      "status", "completedCount", "failedCount", "createdAt", "updatedAt"
    )
    SELECT
      md5('legacy-batch-subject:' || s."id"),
      md5('legacy-batch:' || s."runId"),
      s."id",
      md5('legacy-prompt:' || s."id"),
      3,
      CASE WHEN COUNT(c."id") = 0 THEN 'queued' WHEN COUNT(c."id") FILTER (WHERE c."outputPath" IS NOT NULL) = COUNT(c."id") THEN 'completed' ELSE 'partial' END,
      COUNT(c."id") FILTER (WHERE c."outputPath" IS NOT NULL),
      COUNT(c."id") FILTER (WHERE c."status" = 'failed'),
      s."createdAt",
      s."updatedAt"
    FROM "KdpSubjectLegacy" s
    LEFT JOIN "KdpCandidateLegacy" c ON c."subjectId" = s."id"
    GROUP BY s."id", s."runId", s."createdAt", s."updatedAt"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpCandidate" (
      "id", "subjectId", "batchId", "batchSubjectId", "promptRevisionId",
      "variantNumber", "promptUsed", "status", "outputPath", "normalizedPath",
      "contentType", "width", "height", "bytes", "provider", "model",
      "errorMessage", "attemptCount", "availableAt", "lockedAt", "lockExpiresAt",
      "workerId", "createdAt", "updatedAt"
    )
    SELECT
      c."id",
      c."subjectId",
      md5('legacy-batch:' || s."runId"),
      md5('legacy-batch-subject:' || s."id"),
      md5('legacy-prompt:' || s."id"),
      c."variantNumber",
      c."promptUsed",
      CASE
        WHEN c."status" IN ('failed', 'cancelled') THEN c."status"
        WHEN c."outputPath" IS NOT NULL THEN 'succeeded'
        ELSE 'queued'
      END,
      c."outputPath",
      c."normalizedPath",
      c."contentType",
      c."width",
      c."height",
      c."bytes",
      c."provider",
      c."model",
      c."errorMessage",
      c."attemptCount",
      c."availableAt",
      c."lockedAt",
      c."lockExpiresAt",
      c."workerId",
      c."createdAt",
      c."updatedAt"
    FROM "KdpCandidateLegacy" c
    JOIN "KdpSubjectLegacy" s ON s."id" = c."subjectId"
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpGenerationAttempt" (
      "id", "candidateId", "attemptNumber", "provider", "model", "status",
      "outputPath", "contentType", "width", "height", "bytes", "requestId",
      "errorMessage", "startedAt", "finishedAt", "createdAt"
    )
    SELECT
      a."id",
      a."candidateId",
      a."attemptNumber",
      a."provider",
      a."model",
      a."status",
      a."outputPath",
      a."contentType",
      a."width",
      a."height",
      a."bytes",
      a."requestId",
      a."errorMessage",
      a."startedAt",
      a."finishedAt",
      a."createdAt"
    FROM "KdpGenerationAttemptLegacy" a
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "KdpFinalSelection" (
      "id", "subjectId", "candidateId", "createdAt", "updatedAt"
    )
    SELECT
      md5('legacy-selection:' || c."id"),
      c."subjectId",
      c."id",
      c."createdAt",
      c."updatedAt"
    FROM "KdpCandidateLegacy" c
    JOIN "KdpCandidate" migrated ON migrated."id" = c."id" AND migrated."status" = 'succeeded'
    WHERE c."selected" = true
    ON CONFLICT ("subjectId") DO NOTHING;

    INSERT INTO "KdpExport" (
      "id", "bookId", "version", "status", "profile", "archivePath",
      "manifest", "includedCount", "missingCount", "bytes", "createdAt"
    )
    SELECT
      e."id",
      e."runId",
      e."version",
      e."status",
      'clean_line_art',
      e."archivePath",
      e."manifest",
      e."fileCount",
      0,
      e."bytes",
      e."createdAt"
    FROM "KdpExportLegacy" e
    ON CONFLICT ("id") DO NOTHING;

    UPDATE "KdpGenerationBatch" b
    SET
      "subjectCount" = counts."subjectCount",
      "candidateCount" = counts."candidateCount",
      "completedCount" = counts."completedCount",
      "failedCount" = counts."failedCount"
    FROM (
      SELECT
        bs."batchId",
        COUNT(DISTINCT bs."subjectId") AS "subjectCount",
        COUNT(c."id") AS "candidateCount",
        COUNT(c."id") FILTER (WHERE c."status" = 'succeeded') AS "completedCount",
        COUNT(c."id") FILTER (WHERE c."status" = 'failed') AS "failedCount"
      FROM "KdpBatchSubject" bs
      LEFT JOIN "KdpCandidate" c ON c."batchSubjectId" = bs."id"
      GROUP BY bs."batchId"
    ) counts
    WHERE b."id" = counts."batchId";
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpImport"'::regclass AND conname = 'KdpImport_bookId_fkey') THEN
    ALTER TABLE "KdpImport" ADD CONSTRAINT "KdpImport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpSubject"'::regclass AND conname = 'KdpSubject_bookId_fkey') THEN
    ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpSubject"'::regclass AND conname = 'KdpSubject_importId_fkey') THEN
    ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_importId_fkey" FOREIGN KEY ("importId") REFERENCES "KdpImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpSubject"'::regclass AND conname = 'KdpSubject_currentPromptRevisionId_fkey') THEN
    ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_currentPromptRevisionId_fkey" FOREIGN KEY ("currentPromptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpPromptRevision"'::regclass AND conname = 'KdpPromptRevision_subjectId_fkey') THEN
    ALTER TABLE "KdpPromptRevision" ADD CONSTRAINT "KdpPromptRevision_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpPromptVariant"'::regclass AND conname = 'KdpPromptVariant_promptRevisionId_fkey') THEN
    ALTER TABLE "KdpPromptVariant" ADD CONSTRAINT "KdpPromptVariant_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpGenerationBatch"'::regclass AND conname = 'KdpGenerationBatch_bookId_fkey') THEN
    ALTER TABLE "KdpGenerationBatch" ADD CONSTRAINT "KdpGenerationBatch_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpBatchSubject"'::regclass AND conname = 'KdpBatchSubject_batchId_fkey') THEN
    ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "KdpGenerationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpBatchSubject"'::regclass AND conname = 'KdpBatchSubject_subjectId_fkey') THEN
    ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpBatchSubject"'::regclass AND conname = 'KdpBatchSubject_promptRevisionId_fkey') THEN
    ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpCandidate"'::regclass AND conname = 'KdpCandidate_subjectId_fkey') THEN
    ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpCandidate"'::regclass AND conname = 'KdpCandidate_batchId_fkey') THEN
    ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "KdpGenerationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpCandidate"'::regclass AND conname = 'KdpCandidate_batchSubjectId_fkey') THEN
    ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_batchSubjectId_fkey" FOREIGN KEY ("batchSubjectId") REFERENCES "KdpBatchSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpCandidate"'::regclass AND conname = 'KdpCandidate_promptRevisionId_fkey') THEN
    ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpGenerationAttempt"'::regclass AND conname = 'KdpGenerationAttempt_candidateId_fkey') THEN
    ALTER TABLE "KdpGenerationAttempt" ADD CONSTRAINT "KdpGenerationAttempt_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpFinalSelection"'::regclass AND conname = 'KdpFinalSelection_subjectId_fkey') THEN
    ALTER TABLE "KdpFinalSelection" ADD CONSTRAINT "KdpFinalSelection_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpFinalSelection"'::regclass AND conname = 'KdpFinalSelection_candidateId_fkey') THEN
    ALTER TABLE "KdpFinalSelection" ADD CONSTRAINT "KdpFinalSelection_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpExport"'::regclass AND conname = 'KdpExport_bookId_fkey') THEN
    ALTER TABLE "KdpExport" ADD CONSTRAINT "KdpExport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpExportItem"'::regclass AND conname = 'KdpExportItem_exportId_fkey') THEN
    ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_exportId_fkey" FOREIGN KEY ("exportId") REFERENCES "KdpExport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpExportItem"'::regclass AND conname = 'KdpExportItem_subjectId_fkey') THEN
    ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"KdpExportItem"'::regclass AND conname = 'KdpExportItem_candidateId_fkey') THEN
    ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
