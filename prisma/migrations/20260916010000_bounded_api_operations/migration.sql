ALTER TABLE "kdp_image_studio"."KdpBook" ADD COLUMN "readVersion" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "kdp_image_studio"."KdpSubject" ADD COLUMN "promptOperationId" TEXT;
CREATE INDEX "KdpSubject_promptOperationId_idx" ON "kdp_image_studio"."KdpSubject"("promptOperationId");
ALTER TABLE "kdp_image_studio"."KdpExport"
  ADD COLUMN "snapshot" JSONB,
  ADD COLUMN "errorMessage" TEXT,
  ADD COLUMN "leaseToken" TEXT,
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "KdpExport_status_availableAt_idx" ON "kdp_image_studio"."KdpExport"("status", "availableAt");
CREATE TABLE "kdp_image_studio"."KdpApiRequest" (
  "scope" TEXT NOT NULL, "key" TEXT NOT NULL, "fingerprint" TEXT NOT NULL,
  "response" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KdpApiRequest_pkey" PRIMARY KEY ("scope", "key")
);
CREATE TABLE "kdp_image_studio"."KdpOperation" (
  "id" TEXT NOT NULL, "kind" TEXT NOT NULL, "entityId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued', "input" JSONB NOT NULL, "result" JSONB,
  "errorMessage" TEXT, "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KdpOperation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "KdpOperation_kind_status_createdAt_idx" ON "kdp_image_studio"."KdpOperation"("kind", "status", "createdAt");
CREATE INDEX "KdpOperation_entityId_createdAt_idx" ON "kdp_image_studio"."KdpOperation"("entityId", "createdAt");

-- The status endpoint reads this one row; it never reconstructs the book.
-- Database triggers also cover worker writes and selection-only changes.
CREATE FUNCTION "kdp_image_studio".bump_book_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."readVersion" := OLD."readVersion" + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER book_version BEFORE UPDATE ON "kdp_image_studio"."KdpBook"
  FOR EACH ROW EXECUTE FUNCTION "kdp_image_studio".bump_book_version();

CREATE FUNCTION "kdp_image_studio".touch_book_read_version() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data JSONB; book_id TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN row_data := to_jsonb(OLD); ELSE row_data := to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME = 'KdpBrand' THEN
    UPDATE "kdp_image_studio"."KdpBook" SET "readVersion" = "readVersion" + 1 WHERE "brandId" = row_data->>'id';
    RETURN NULL;
  ELSIF row_data ? 'bookId' THEN book_id := row_data->>'bookId';
  ELSIF row_data ? 'subjectId' THEN
    SELECT "bookId" INTO book_id FROM "kdp_image_studio"."KdpSubject" WHERE id = row_data->>'subjectId';
  END IF;
  UPDATE "kdp_image_studio"."KdpBook" SET "readVersion" = "readVersion" + 1 WHERE id = book_id;
  RETURN NULL;
END $$;
DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['KdpSubject','KdpCandidate','KdpGenerationBatch','KdpImport','KdpFinalSelection','KdpPromptRevision','KdpCoverCandidate','KdpExport','KdpBrand'] LOOP
    EXECUTE format('CREATE TRIGGER book_read_version AFTER INSERT OR UPDATE OR DELETE ON "kdp_image_studio".%I FOR EACH ROW EXECUTE FUNCTION "kdp_image_studio".touch_book_read_version()', table_name);
  END LOOP;
END $$;
