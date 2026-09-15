import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readStorageObject } from '@/lib/storage';
import { coverDownloadFilename } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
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
  if (!cover) return NextResponse.json({ error: 'Cover not found.' }, { status: 404 });
  if (!cover.outputPath || cover.status !== 'succeeded') return NextResponse.json({ error: 'Image is not available.' }, { status: 404 });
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
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Image object is missing.' }, { status: 404 });
  }
}
