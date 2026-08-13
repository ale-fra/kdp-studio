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
      description: body.description === null || typeof body.description === 'string' ? body.description : undefined,
      audience: body.audience === null || typeof body.audience === 'string' ? body.audience : undefined,
      globalDirections: typeof body.globalDirections === 'string' ? body.globalDirections : undefined,
      defaultVariantCount: typeof body.defaultVariantCount === 'number' ? body.defaultVariantCount : undefined,
      outputProfile: typeof body.outputProfile === 'string' ? body.outputProfile : undefined,
    });
    return NextResponse.json(book);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Book update failed.' }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    await deleteBook(bookId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Book deletion failed.' }, { status: 404 });
  }
}
