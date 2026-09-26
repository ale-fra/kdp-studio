import { z } from 'zod';
import { apiHandler } from '@/lib/api';
import { getMaze } from '@/lib/maze-service';
export const runtime = 'nodejs';
export const GET = apiHandler(async (request, { params }: { params: Promise<{ mazeId: string }> }) => {
  const version = new URL(request.url).searchParams.get('version');
  return Response.json(await getMaze((await params).mazeId, version ? z.coerce.number().int().positive().parse(version) : undefined), { headers: { 'Cache-Control': 'no-store' } });
});
