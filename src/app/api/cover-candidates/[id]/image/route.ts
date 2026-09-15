import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readStorageObject } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cover = await prisma.kdpCoverCandidate.findUnique({
    where: { id },
    select: { outputPath: true, status: true, contentType: true },
  });
  if (!cover) return NextResponse.json({ error: 'Cover not found.' }, { status: 404 });
  if (!cover.outputPath || cover.status !== 'succeeded') return NextResponse.json({ error: 'Image is not available.' }, { status: 404 });
  try {
    const object = await readStorageObject(cover.outputPath);
    return new Response(new Uint8Array(object.buffer), {
      headers: {
        'Content-Type': cover.contentType || object.contentType || 'image/png',
        'Content-Length': String(object.buffer.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Image object is missing.' }, { status: 404 });
  }
}
