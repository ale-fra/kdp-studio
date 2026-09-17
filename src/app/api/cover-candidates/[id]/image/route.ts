import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { imageResponse } from '@/lib/image-response';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const cover = await prisma.kdpCoverCandidate.findUnique({ where: { id: (await params).id }, select: { outputPath: true, status: true, updatedAt: true } });
  if (!cover?.outputPath || cover.status !== 'succeeded') throw new ApiError(404, 'IMAGE_NOT_READY', 'Image is not available.');
  return imageResponse(request, { objectKey: cover.outputPath, version: String(cover.updatedAt.getTime()), permanent: true, contentType: 'image/png' });
});
