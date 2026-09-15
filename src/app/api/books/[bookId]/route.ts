import { NextResponse } from 'next/server';
import { deleteBook, getBookDetail, updateBook } from '@/lib/book-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  const book = await getBookDetail(bookId);
  return book ? NextResponse.json(book) : NextResponse.json({ error: 'Book not found.' }, { status: 404 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const book = await updateBook(bookId, {
      title: typeof body.title === 'string' ? body.title : undefined,
      audience: body.audience === null || typeof body.audience === 'string' ? body.audience : undefined,
      brandId: body.brandId === null || typeof body.brandId === 'string' ? body.brandId : undefined,
      brandOverride: body.brandOverride === null || typeof body.brandOverride === 'string' ? body.brandOverride : undefined,
      defaultVariantCount: typeof body.defaultVariantCount === 'number' ? body.defaultVariantCount : undefined,
      imageModels: body.imageModels,
      outputProfile: typeof body.outputProfile === 'string' ? body.outputProfile : undefined,
    });
    return NextResponse.json(book);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Book update failed.' }, { status: 400 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as unknown;
    if (!body || typeof body !== 'object' || (body as Record<string, unknown>).confirm !== true) {
      return NextResponse.json({ error: 'Explicit confirmation is required before deleting a book.' }, { status: 400 });
    }
    await deleteBook(bookId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Book deletion failed.';
    return NextResponse.json({ error: message }, { status: message === 'Book not found.' ? 404 : 500 });
  }
}
