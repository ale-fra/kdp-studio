ALTER TABLE "kdp_image_studio"."KdpBook"
ADD COLUMN "coverSourceCandidateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "selectedCoverId" TEXT;

CREATE UNIQUE INDEX "KdpBook_selectedCoverId_key" ON "kdp_image_studio"."KdpBook"("selectedCoverId");

CREATE TABLE "kdp_image_studio"."KdpCoverCandidate" (
  "id" TEXT NOT NULL,
  "bookId" TEXT NOT NULL,
  "sourceCandidateId" TEXT NOT NULL,
  "sourceSubjectName" TEXT NOT NULL,
  "promptUsed" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "outputPath" TEXT,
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
  CONSTRAINT "KdpCoverCandidate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "kdp_image_studio"."KdpCoverAttempt" (
  "id" TEXT NOT NULL,
  "coverId" TEXT NOT NULL,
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
  CONSTRAINT "KdpCoverAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KdpCoverCandidate_bookId_createdAt_idx" ON "kdp_image_studio"."KdpCoverCandidate"("bookId", "createdAt");
CREATE INDEX "KdpCoverCandidate_status_availableAt_idx" ON "kdp_image_studio"."KdpCoverCandidate"("status", "availableAt");
CREATE INDEX "KdpCoverCandidate_sourceCandidateId_idx" ON "kdp_image_studio"."KdpCoverCandidate"("sourceCandidateId");
CREATE UNIQUE INDEX "KdpCoverAttempt_coverId_attemptNumber_key" ON "kdp_image_studio"."KdpCoverAttempt"("coverId", "attemptNumber");
CREATE INDEX "KdpCoverAttempt_coverId_createdAt_idx" ON "kdp_image_studio"."KdpCoverAttempt"("coverId", "createdAt");

ALTER TABLE "kdp_image_studio"."KdpCoverCandidate"
ADD CONSTRAINT "KdpCoverCandidate_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "kdp_image_studio"."KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpCoverCandidate"
ADD CONSTRAINT "KdpCoverCandidate_sourceCandidateId_fkey" FOREIGN KEY ("sourceCandidateId") REFERENCES "kdp_image_studio"."KdpCandidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpCoverAttempt"
ADD CONSTRAINT "KdpCoverAttempt_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "kdp_image_studio"."KdpCoverCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "kdp_image_studio"."KdpBook"
ADD CONSTRAINT "KdpBook_selectedCoverId_fkey" FOREIGN KEY ("selectedCoverId") REFERENCES "kdp_image_studio"."KdpCoverCandidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
