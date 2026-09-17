import { apiHandler, ApiError, readJson } from '@/lib/api';
import { brandSchema } from '@/lib/api-schemas';
import { getBrand, updateBrand } from '@/lib/brand-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async (_request, { params }: { params: Promise<{ brandId: string }> }) => {
  const brand = await getBrand((await params).brandId);
  if (!brand) throw new ApiError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
  return Response.json(brand);
});
export const PATCH = apiHandler(async (request, { params }: { params: Promise<{ brandId: string }> }) => Response.json(await updateBrand((await params).brandId, await readJson(request, brandSchema.partial()))));
