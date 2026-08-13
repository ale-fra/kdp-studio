import { NextResponse } from 'next/server';
import { getBrand, updateBrand } from '@/lib/brand-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

export async function GET(_request: Request, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const brand = await getBrand(brandId);
  return brand ? NextResponse.json(brand) : NextResponse.json({ error: 'Brand not found.' }, { status: 404 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const brand = await updateBrand(brandId, {
      name: typeof body.name === 'string' ? body.name : undefined,
      artDirectorPrompt: typeof body.artDirectorPrompt === 'string' ? body.artDirectorPrompt : undefined,
    });
    return NextResponse.json(brand);
  } catch (error) {
    const errorMessage = message(error);
    return NextResponse.json({ error: errorMessage }, { status: errorMessage === 'Brand not found.' ? 404 : 400 });
  }
}
