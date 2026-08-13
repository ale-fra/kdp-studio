CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

-- CreateTable
CREATE TABLE "KdpBook" (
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
CREATE TABLE "KdpImport" (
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
CREATE TABLE "KdpSubject" (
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
CREATE TABLE "KdpPromptRevision" (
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
CREATE TABLE "KdpPromptVariant" (
    "id" TEXT NOT NULL,
    "promptRevisionId" TEXT NOT NULL,
    "variantNumber" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KdpPromptVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KdpGenerationBatch" (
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
CREATE TABLE "KdpBatchSubject" (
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
CREATE TABLE "KdpCandidate" (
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
CREATE TABLE "KdpGenerationAttempt" (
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
CREATE TABLE "KdpFinalSelection" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KdpFinalSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KdpExport" (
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
CREATE TABLE "KdpExportItem" (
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
CREATE INDEX "KdpBook_status_lastActivityAt_idx" ON "KdpBook"("status", "lastActivityAt");

-- CreateIndex
CREATE INDEX "KdpImport_bookId_createdAt_idx" ON "KdpImport"("bookId", "createdAt");

-- CreateIndex
CREATE INDEX "KdpSubject_bookId_status_position_idx" ON "KdpSubject"("bookId", "status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "KdpSubject_bookId_position_key" ON "KdpSubject"("bookId", "position");

-- CreateIndex
CREATE INDEX "KdpPromptRevision_subjectId_createdAt_idx" ON "KdpPromptRevision"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpPromptRevision_subjectId_revisionNumber_key" ON "KdpPromptRevision"("subjectId", "revisionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "KdpPromptVariant_promptRevisionId_variantNumber_key" ON "KdpPromptVariant"("promptRevisionId", "variantNumber");

-- CreateIndex
CREATE INDEX "KdpGenerationBatch_bookId_createdAt_idx" ON "KdpGenerationBatch"("bookId", "createdAt");

-- CreateIndex
CREATE INDEX "KdpGenerationBatch_status_createdAt_idx" ON "KdpGenerationBatch"("status", "createdAt");

-- CreateIndex
CREATE INDEX "KdpBatchSubject_subjectId_createdAt_idx" ON "KdpBatchSubject"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpBatchSubject_batchId_subjectId_key" ON "KdpBatchSubject"("batchId", "subjectId");

-- CreateIndex
CREATE INDEX "KdpCandidate_subjectId_createdAt_idx" ON "KdpCandidate"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "KdpCandidate_batchId_status_availableAt_idx" ON "KdpCandidate"("batchId", "status", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpCandidate_batchSubjectId_variantNumber_key" ON "KdpCandidate"("batchSubjectId", "variantNumber");

-- CreateIndex
CREATE INDEX "KdpGenerationAttempt_candidateId_createdAt_idx" ON "KdpGenerationAttempt"("candidateId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpGenerationAttempt_candidateId_attemptNumber_key" ON "KdpGenerationAttempt"("candidateId", "attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "KdpFinalSelection_subjectId_key" ON "KdpFinalSelection"("subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "KdpFinalSelection_candidateId_key" ON "KdpFinalSelection"("candidateId");

-- CreateIndex
CREATE INDEX "KdpExport_bookId_createdAt_idx" ON "KdpExport"("bookId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpExport_bookId_version_key" ON "KdpExport"("bookId", "version");

-- CreateIndex
CREATE INDEX "KdpExportItem_subjectId_createdAt_idx" ON "KdpExportItem"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KdpExportItem_exportId_subjectId_key" ON "KdpExportItem"("exportId", "subjectId");

-- AddForeignKey
ALTER TABLE "KdpImport" ADD CONSTRAINT "KdpImport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_importId_fkey" FOREIGN KEY ("importId") REFERENCES "KdpImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpSubject" ADD CONSTRAINT "KdpSubject_currentPromptRevisionId_fkey" FOREIGN KEY ("currentPromptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpPromptRevision" ADD CONSTRAINT "KdpPromptRevision_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpPromptVariant" ADD CONSTRAINT "KdpPromptVariant_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpGenerationBatch" ADD CONSTRAINT "KdpGenerationBatch_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "KdpGenerationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpBatchSubject" ADD CONSTRAINT "KdpBatchSubject_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "KdpGenerationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_batchSubjectId_fkey" FOREIGN KEY ("batchSubjectId") REFERENCES "KdpBatchSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpCandidate" ADD CONSTRAINT "KdpCandidate_promptRevisionId_fkey" FOREIGN KEY ("promptRevisionId") REFERENCES "KdpPromptRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpGenerationAttempt" ADD CONSTRAINT "KdpGenerationAttempt_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpFinalSelection" ADD CONSTRAINT "KdpFinalSelection_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpFinalSelection" ADD CONSTRAINT "KdpFinalSelection_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpExport" ADD CONSTRAINT "KdpExport_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_exportId_fkey" FOREIGN KEY ("exportId") REFERENCES "KdpExport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "KdpSubject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KdpExportItem" ADD CONSTRAINT "KdpExportItem_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
