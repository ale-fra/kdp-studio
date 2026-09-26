import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { readStorageObject } from '@/lib/storage';
import type { CoverSnapshot } from '@/lib/cover-design';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ id: string; index: string }> }) => {
  const { id, index } = await params;
  const cover = await prisma.kdpCoverCandidate.findUnique({ where: { id }, select: { inputSnapshot: true } });
  const snapshot = cover?.inputSnapshot as unknown as CoverSnapshot | null;
  const asset = /^\d+$/.test(index) ? snapshot?.inputs[Number(index)] : null;
  if (!asset) throw new ApiError(404, 'COVER_INPUT_NOT_FOUND', 'Cover input not found.');
  const image = await readStorageObject(asset.path);
  return new Response(new Uint8Array(image.buffer), { headers: { 'Content-Type': asset.contentType, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
});
