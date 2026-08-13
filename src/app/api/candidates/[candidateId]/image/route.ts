import { NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

function contentType(path: string | null) {
  if (path?.endsWith('.jpg') || path?.endsWith('.jpeg')) return 'image/jpeg';
  if (path?.endsWith('.webp')) return 'image/webp';
  if (path?.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function GET(_request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const candidate = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, select: { normalizedPath: true, outputPath: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found.' }, { status: 404 });
  const filePath = candidate.normalizedPath || candidate.outputPath;
  if (!filePath) return NextResponse.json({ error: 'Image is not available.' }, { status: 404 });
  try {
    const buffer = await fs.readFile(filePath);
    return new Response(new Uint8Array(buffer), { headers: { 'Content-Type': contentType(filePath), 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Image file is missing.' }, { status: 404 });
  }
}
