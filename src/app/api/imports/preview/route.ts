import { NextResponse } from 'next/server';
import { parseBookImport } from '@/lib/book-service';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const sourceText = typeof body.sourceText === 'string' ? body.sourceText : '';
    const inputFormat = typeof body.inputFormat === 'string' ? body.inputFormat : 'auto';
    const parsed = await parseBookImport(sourceText, inputFormat);
    return NextResponse.json(parsed);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Source analysis failed.' }, { status: 400 });
  }
}
