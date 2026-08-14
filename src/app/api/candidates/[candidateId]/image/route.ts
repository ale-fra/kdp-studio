import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readStorageObject } from '@/lib/storage';
import { candidateAssetPath } from '@/lib/candidate-image';

export const runtime = 'nodejs';

function contentType(path: string | null) {
  if (path?.endsWith('.jpg') || path?.endsWith('.jpeg')) return 'image/jpeg';
  if (path?.endsWith('.webp')) return 'image/webp';
  if (path?.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function GET(_request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const candidate = await prisma.kdpCandidate.findUnique({ where: { id: candidateId }, select: { normalizedPath: true, vectorizationInputPath: true, status: true, contentType: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found.' }, { status: 404 });
  const objectKey = candidateAssetPath(candidate);
  if (!objectKey) return NextResponse.json({ error: 'Image is not available.' }, { status: 404 });
  try {
    const object = await readStorageObject(objectKey);
    const buffer = object.buffer;
    return new Response(new Uint8Array(buffer), { headers: { 'Content-Type': candidate.contentType || object.contentType || contentType(objectKey), 'Content-Length': String(buffer.length), 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Image object is missing.' }, { status: 404 });
  }
}
