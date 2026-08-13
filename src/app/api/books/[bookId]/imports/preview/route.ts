import { NextResponse } from 'next/server';
import { previewBookImport } from '@/lib/book-service';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const sourceText = typeof body.sourceText === 'string' ? body.sourceText : '';
    const inputFormat = typeof body.inputFormat === 'string' ? body.inputFormat : 'auto';
    const parsed = await previewBookImport(bookId, sourceText, inputFormat);
    return NextResponse.json({ bookId, ...parsed });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Import preview failed.' }, { status: 400 });
  }
}
