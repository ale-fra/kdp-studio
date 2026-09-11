import { NextResponse } from 'next/server';
import { createBrand, listBrands } from '@/lib/brand-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

export async function GET() {
  try {
    return NextResponse.json(await listBrands());
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const brand = await createBrand({
      name: typeof body.name === 'string' ? body.name : '',
      artDirectorPrompt: typeof body.artDirectorPrompt === 'string' ? body.artDirectorPrompt : '',
    });
    return NextResponse.json(brand, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 400 });
  }
}
