import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { candidateAssetPath } from '@/lib/candidate-image';
import { imageResponse } from '@/lib/image-response';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ candidateId: string }> }) => {
  const candidate = await prisma.kdpCandidate.findUnique({ where: { id: (await params).candidateId }, select: { normalizedPath: true, vectorizationInputPath: true, status: true, updatedAt: true, contentType: true } });
  if (!candidate) throw new ApiError(404, 'CANDIDATE_NOT_FOUND', 'Candidate not found.');
  const objectKey = candidateAssetPath(candidate);
  if (!objectKey) throw new ApiError(404, 'IMAGE_NOT_READY', 'Image is not available.');
  return imageResponse(request, { objectKey, version: String(candidate.updatedAt.getTime()), permanent: Boolean(candidate.normalizedPath), contentType: candidate.normalizedPath ? 'image/svg+xml' : 'image/png' });
});
