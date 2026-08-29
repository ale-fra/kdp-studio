import { NextResponse } from 'next/server';
import { createBookExport, normalizeExportMode } from '@/lib/exporter';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  const exports = await prisma.kdpExport.findMany({ where: { bookId }, orderBy: { version: 'desc' }, take: 50 });
  return NextResponse.json(exports);
}

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  try {
    const body = await request.json().catch(() => ({})) as { profile?: unknown; exportMode?: unknown; pageSize?: unknown };
    const exportMode = normalizeExportMode(body.exportMode);
    const record = await createBookExport(bookId, typeof body.profile === 'string' ? body.profile : 'clean_line_art', exportMode, body.pageSize);
    return NextResponse.json({ id: record.id, version: record.version, exportMode: record.exportMode, includedCount: record.includedCount, missingCount: record.missingCount, bytes: record.bytes }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Export failed.' }, { status: 400 });
  }
}
