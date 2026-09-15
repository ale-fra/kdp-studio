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
      description: body.description === null || typeof body.description === 'string' ? body.description : undefined,
      artDirectorPrompt: typeof body.artDirectorPrompt === 'string' ? body.artDirectorPrompt : undefined,
      coverWidth: body.coverWidth === null || typeof body.coverWidth === 'number' || typeof body.coverWidth === 'string' ? body.coverWidth : undefined,
      coverHeight: body.coverHeight === null || typeof body.coverHeight === 'number' || typeof body.coverHeight === 'string' ? body.coverHeight : undefined,
      coverUnit: body.coverUnit === null || typeof body.coverUnit === 'string' ? body.coverUnit : undefined,
      safeMarginTop: body.safeMarginTop === null || typeof body.safeMarginTop === 'number' || typeof body.safeMarginTop === 'string' ? body.safeMarginTop : undefined,
      safeMarginRight: body.safeMarginRight === null || typeof body.safeMarginRight === 'number' || typeof body.safeMarginRight === 'string' ? body.safeMarginRight : undefined,
      safeMarginBottom: body.safeMarginBottom === null || typeof body.safeMarginBottom === 'number' || typeof body.safeMarginBottom === 'string' ? body.safeMarginBottom : undefined,
      safeMarginLeft: body.safeMarginLeft === null || typeof body.safeMarginLeft === 'number' || typeof body.safeMarginLeft === 'string' ? body.safeMarginLeft : undefined,
      safeMarginUnit: body.safeMarginUnit === null || typeof body.safeMarginUnit === 'string' ? body.safeMarginUnit : undefined,
      coverStylePrompt: body.coverStylePrompt === null || typeof body.coverStylePrompt === 'string' ? body.coverStylePrompt : undefined,
    });
    return NextResponse.json(brand);
  } catch (error) {
    const errorMessage = message(error);
    return NextResponse.json({ error: errorMessage }, { status: errorMessage === 'Brand not found.' ? 404 : 400 });
  }
}
