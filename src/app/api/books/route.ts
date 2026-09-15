import { NextResponse } from 'next/server';
import { createBook, listBooks } from '@/lib/book-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

export async function GET() {
  try {
    return NextResponse.json(await listBooks());
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const book = await createBook({
      title: typeof body.title === 'string' ? body.title : '',
      audience: typeof body.audience === 'string' ? body.audience : undefined,
      brandId: body.brandId === null || typeof body.brandId === 'string' ? body.brandId : undefined,
      brandOverride: body.brandOverride === null || typeof body.brandOverride === 'string' ? body.brandOverride : undefined,
      defaultVariantCount: typeof body.defaultVariantCount === 'number' ? body.defaultVariantCount : undefined,
      imageModels: body.imageModels,
      outputProfile: typeof body.outputProfile === 'string' ? body.outputProfile : undefined,
    });
    return NextResponse.json(book, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 400 });
  }
}
