import { apiHandler, readJson } from '@/lib/api';
import { brandSchema } from '@/lib/api-schemas';
import { createBrand, listBrands } from '@/lib/brand-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async () => Response.json(await listBrands()));
export const POST = apiHandler(async (request) => {
  const brand = await createBrand(await readJson(request, brandSchema));
  return Response.json(brand, { status: 201, headers: { Location: '/api/brands/' + brand.id } });
});
