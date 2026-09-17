import { apiHandler, ApiError, boundedBody } from '@/lib/api';
import { createBrandReference, listBrandReferences, MAX_BRAND_REFERENCE_BYTES } from '@/lib/brand-reference-service';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ brandId: string }> }) => {
  const { brandId } = await params;
  if (!(await prisma.kdpBrand.count({ where: { id: brandId } }))) throw new ApiError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
  return Response.json(await listBrandReferences(brandId));
});
export const POST = apiHandler(async (request, { params }: { params: Promise<{ brandId: string }> }) => {
  const { brandId } = await params;
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.startsWith('multipart/form-data')) throw new ApiError(400, 'INVALID_UPLOAD', 'Send a multipart image upload.');
  const bytes = await boundedBody(request, MAX_BRAND_REFERENCE_BYTES + 1024 * 1024);
  let form: FormData;
  try { form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': contentType } }).formData(); }
  catch { throw new ApiError(400, 'INVALID_UPLOAD', 'The multipart upload is invalid.'); }
  const file = form.get('file');
  if (!file || typeof file === 'string' || form.getAll('file').length !== 1) throw new ApiError(400, 'INVALID_UPLOAD', 'Choose one image file to upload.');
  if (file.size > MAX_BRAND_REFERENCE_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Reference cover must be 50 MB or smaller.');
  return Response.json(await createBrandReference(brandId, { originalName: file.name, buffer: Buffer.from(await file.arrayBuffer()) }), { status: 201 });
});
