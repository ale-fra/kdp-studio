CREATE INDEX "KdpSubject_bookId_updatedAt_id_idx" ON "kdp_image_studio"."KdpSubject"("bookId", "updatedAt", "id");
CREATE INDEX "KdpGenerationBatch_bookId_createdAt_id_idx" ON "kdp_image_studio"."KdpGenerationBatch"("bookId", "createdAt", "id");
CREATE INDEX "KdpCandidate_subjectId_createdAt_id_idx" ON "kdp_image_studio"."KdpCandidate"("subjectId", "createdAt", "id");
CREATE INDEX "KdpCoverCandidate_bookId_createdAt_id_idx" ON "kdp_image_studio"."KdpCoverCandidate"("bookId", "createdAt", "id");
CREATE INDEX "KdpExport_bookId_createdAt_id_idx" ON "kdp_image_studio"."KdpExport"("bookId", "createdAt", "id");
