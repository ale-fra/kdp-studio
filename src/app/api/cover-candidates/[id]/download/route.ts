import { apiHandler, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { readStorageObject } from '@/lib/storage';
import { coverDownloadFilename } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = apiHandler(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const cover = await prisma.kdpCoverCandidate.findUnique({
    where: { id },
    select: {
      id: true,
      outputPath: true,
      status: true,
      contentType: true,
      book: { select: { title: true, selectedCoverId: true } },
    },
  });
  if (!cover) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Cover not found.');
  if (!cover.outputPath || cover.status !== 'succeeded') throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Image is not available.');
  try {
    const object = await readStorageObject(cover.outputPath);
    const filename = coverDownloadFilename({
      bookTitle: cover.book.title,
      coverId: cover.id,
      selected: cover.book.selectedCoverId === cover.id,
    });
    return new Response(new Uint8Array(object.buffer), {
      headers: {
        'Content-Type': cover.contentType || object.contentType || 'image/png',
        'Content-Length': String(object.buffer.length),
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-cache',
      },
    });
  } catch {
    throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Image object is missing.');
  }
});
