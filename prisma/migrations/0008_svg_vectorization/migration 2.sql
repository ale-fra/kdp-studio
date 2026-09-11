CREATE SCHEMA IF NOT EXISTS "kdp_image_studio";
SET search_path TO "kdp_image_studio";

ALTER TABLE "KdpCandidate"
  ADD COLUMN "vectorizationInputPath" TEXT,
  ADD COLUMN "vectorizationAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "vectorizationAvailableAt" TIMESTAMP(3),
  ADD COLUMN "vectorizationLockedAt" TIMESTAMP(3),
  ADD COLUMN "vectorizationLockExpiresAt" TIMESTAMP(3),
  ADD COLUMN "vectorizationWorkerId" TEXT,
  ADD COLUMN "vectorizationError" TEXT;

CREATE INDEX "KdpCandidate_status_vectorizationAvailableAt_idx"
  ON "KdpCandidate"("status", "vectorizationAvailableAt");

CREATE TABLE "KdpVectorizationAttempt" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "service" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "inputPath" TEXT NOT NULL,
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

    CONSTRAINT "KdpVectorizationAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "KdpVectorizationAttempt_candidateId_attemptNumber_key"
  ON "KdpVectorizationAttempt"("candidateId", "attemptNumber");

CREATE INDEX "KdpVectorizationAttempt_candidateId_createdAt_idx"
  ON "KdpVectorizationAttempt"("candidateId", "createdAt");

ALTER TABLE "KdpVectorizationAttempt"
  ADD CONSTRAINT "KdpVectorizationAttempt_candidateId_fkey"
  FOREIGN KEY ("candidateId") REFERENCES "KdpCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
