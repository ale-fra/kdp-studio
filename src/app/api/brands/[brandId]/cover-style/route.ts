import { NextResponse } from 'next/server';
import { generateBrandCoverStyle } from '@/lib/cover-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Cover style generation failed.';
}

export async function POST(_request: Request, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  try {
    return NextResponse.json(await generateBrandCoverStyle(brandId));
  } catch (error) {
    const errorMessage = message(error);
    return NextResponse.json({ error: errorMessage }, { status: errorMessage === 'Brand not found.' ? 404 : 400 });
  }
}
