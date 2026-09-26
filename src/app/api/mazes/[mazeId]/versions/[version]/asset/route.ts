import { z } from 'zod';
import { apiHandler } from '@/lib/api';
import { mazeAsset } from '@/lib/maze-service';
import { safeDownloadName } from '@/lib/storage';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ mazeId: string; version: string }> }) => {
  const path = await params;
  const version = z.coerce.number().int().positive().parse(path.version);
  const url = new URL(request.url);
  const kind = z.enum(['source', 'puzzle', 'solution']).parse(url.searchParams.get('kind') || 'puzzle');
  const asset = await mazeAsset(path.mazeId, version, kind);
  return new Response(new Uint8Array(asset.buffer), { headers: {
    'Content-Type': 'image/svg+xml', 'Content-Length': String(asset.buffer.length),
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
    ...(url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="${safeDownloadName(asset.title, 'maze')}-v${version}-${kind}.svg"` } : {}),
  } });
});
