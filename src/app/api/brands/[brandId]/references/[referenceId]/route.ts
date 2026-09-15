import { NextResponse } from 'next/server';
import { deleteBrandReference, getBrandReference } from '@/lib/brand-reference-service';
import { readStorageObject } from '@/lib/storage';
import sharp from 'sharp';

export const runtime = 'nodejs';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

export async function GET(request: Request, { params }: { params: Promise<{ brandId: string; referenceId: string }> }) {
  const { brandId, referenceId } = await params;
  const reference = await getBrandReference(brandId, referenceId);
  if (!reference) return NextResponse.json({ error: 'Reference cover not found.' }, { status: 404 });

  try {
    const object = await readStorageObject(reference.storagePath);
    const purpose = new URL(request.url).searchParams.get('purpose');
    let buffer = object.buffer;
    let contentType = reference.contentType || object.contentType || 'application/octet-stream';
    if (purpose === 'cover-style') {
      buffer = await sharp(object.buffer, { failOn: 'error' })
        .rotate()
        .flatten({ background: '#ffffff' })
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
      contentType = 'image/jpeg';
    }
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Reference cover object is missing.' }, { status: 404 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ brandId: string; referenceId: string }> }) {
  const { brandId, referenceId } = await params;
  try {
    await deleteBrandReference(brandId, referenceId);
    return new Response(null, { status: 204 });
  } catch (error) {
    const errorMessage = message(error);
    return NextResponse.json({ error: errorMessage }, { status: errorMessage === 'Reference cover not found.' ? 404 : 400 });
  }
}
