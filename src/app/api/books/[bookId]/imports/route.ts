import { NextResponse } from 'next/server';
import { appendBookImport, parseBookImport } from '@/lib/book-service';
import type { InputFormat, ParsedSubject } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const sourceText = typeof body.sourceText === 'string' ? body.sourceText : '';
    let subjects = Array.isArray(body.subjects) ? body.subjects as ParsedSubject[] : [];
    let parsedWarnings = Array.isArray(body.warnings) ? body.warnings : [];
    let parsedErrors = Array.isArray(body.errors) ? body.errors : [];
    let sourceFormat = typeof body.sourceFormat === 'string' ? body.sourceFormat as InputFormat : 'text';
    let detectedDirections = typeof body.detectedDirections === 'string' ? body.detectedDirections : undefined;
    if (!subjects.length) {
      const parsed = await parseBookImport(sourceText, sourceFormat);
      subjects = parsed.subjects;
      parsedWarnings = parsed.warnings;
      parsedErrors = parsed.errors;
      sourceFormat = parsed.format;
      detectedDirections = parsed.detectedDirections;
    }
    const mode = body.mode === 'review' ? 'review' : 'append';
    if (mode === 'review') return NextResponse.json({ ok: true, mode, subjectCount: subjects.length, warnings: parsedWarnings, errors: parsedErrors });
    const result = await appendBookImport(bookId, { sourceText, sourceFormat, mode, detectedDirections, subjects, warnings: parsedWarnings, errors: parsedErrors });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Import failed.' }, { status: 400 });
  }
}
