import { NextResponse } from 'next/server';
import { createBrandReference, listBrandReferences } from '@/lib/brand-reference-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

export async function GET(_request: Request, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  try {
    return NextResponse.json(await listBrandReferences(brandId));
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'Choose an image file to upload.' }, { status: 400 });
    }
    const reference = await createBrandReference(brandId, {
      originalName: typeof file.name === 'string' ? file.name : 'reference-cover',
      buffer: Buffer.from(await file.arrayBuffer()),
    });
    return NextResponse.json(reference, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 400 });
  }
}
