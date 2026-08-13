import { NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ exportId: string }> }) {
  const { exportId } = await params;
  const record = await prisma.kdpExport.findUnique({ where: { id: exportId } });
  if (!record) return NextResponse.json({ error: 'Export not found.' }, { status: 404 });
  try {
    const buffer = await fs.readFile(record.archivePath);
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(buffer.length),
        'Content-Disposition': `attachment; filename="book-export-v${record.version}.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Export file is missing.' }, { status: 404 });
  }
}
