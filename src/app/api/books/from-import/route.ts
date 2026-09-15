import { NextResponse } from 'next/server';
import { createBookWithImport, parseBookImport } from '@/lib/book-service';
import type { InputFormat, ParsedSubject } from '@/lib/types';

export const runtime = 'nodejs';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Book creation failed.';
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const sourceText = typeof body.sourceText === 'string' ? body.sourceText : '';
    let subjects = Array.isArray(body.subjects) ? body.subjects as ParsedSubject[] : [];
    let warnings = Array.isArray(body.warnings) ? body.warnings : [];
    let errors = Array.isArray(body.errors) ? body.errors : [];
    let sourceFormat = typeof body.sourceFormat === 'string' ? body.sourceFormat as InputFormat : 'text';
    let detectedDirections = typeof body.detectedDirections === 'string' ? body.detectedDirections : undefined;

    if (!subjects.length) {
      const parsed = await parseBookImport(sourceText, sourceFormat);
      subjects = parsed.subjects;
      warnings = parsed.warnings;
      errors = parsed.errors;
      sourceFormat = parsed.format;
      detectedDirections = parsed.detectedDirections;
    }

    const result = await createBookWithImport({
      title: typeof body.title === 'string' ? body.title : '',
      audience: typeof body.audience === 'string' ? body.audience : undefined,
      brandId: body.brandId === null || typeof body.brandId === 'string' ? body.brandId : undefined,
      brandOverride: body.brandOverride === null || typeof body.brandOverride === 'string' ? body.brandOverride : undefined,
      globalDirections: typeof body.globalDirections === 'string' ? body.globalDirections : undefined,
      defaultVariantCount: typeof body.defaultVariantCount === 'number' ? body.defaultVariantCount : undefined,
      imageModels: body.imageModels,
      outputProfile: typeof body.outputProfile === 'string' ? body.outputProfile : undefined,
      sourceText,
      sourceFormat,
      detectedDirections,
      subjects,
      warnings,
      errors,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: message(error) }, { status: 400 });
  }
}
