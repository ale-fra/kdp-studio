import { apiHandler, ApiError } from '@/lib/api';
import { deleteBrandReference, getBrandReference } from '@/lib/brand-reference-service';
import { readStorageObject } from '@/lib/storage';
import sharp from 'sharp';

export const runtime = 'nodejs';


export const GET = apiHandler(async (request: Request, { params }: { params: Promise<{ brandId: string; referenceId: string }> }) => {
  const { brandId, referenceId } = await params;
  const reference = await getBrandReference(brandId, referenceId);
  if (!reference) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Reference cover not found.');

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
        'Cache-Control': 'private, no-cache',
      },
    });
  } catch {
    throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Reference cover object is missing.');
  }
});

export const DELETE = apiHandler(async (_request: Request, { params }: { params: Promise<{ brandId: string; referenceId: string }> }) => {
  const { brandId, referenceId } = await params;
  await deleteBrandReference(brandId, referenceId);
  return new Response(null, { status: 204 });
});
