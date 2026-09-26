import { zipSync } from 'fflate';
import { mazeAsset } from '@/lib/maze-service';
import { mazeObjectName, mazeZipName } from '@/lib/maze/settings';
import { apiHandler } from '@/lib/api';
import { z } from 'zod';

export const runtime = 'nodejs';

export const GET = apiHandler(async (_request, { params }: { params: Promise<{ mazeId: string; version: string }> }) => {
  const { mazeId, version: rawVersion } = await params;
  const version = z.coerce.number().int().positive().parse(rawVersion);
  const [puzzle, solution] = await Promise.all([
    mazeAsset(mazeId, version, 'puzzle'),
    mazeAsset(mazeId, version, 'solution'),
  ]);
  const objectName = mazeObjectName(puzzle.title);
  const archive = zipSync({
    [`${objectName}-maze.svg`]: new Uint8Array(puzzle.buffer),
    [`${objectName}-solution.svg`]: new Uint8Array(solution.buffer),
  }, { level: 6 });
  return new Response(new Uint8Array(archive), { headers: {
    'Content-Type': 'application/zip',
    'Content-Length': String(archive.byteLength),
    'Content-Disposition': `attachment; filename="${mazeZipName(puzzle.title)}"`,
    'Cache-Control': 'private, max-age=31536000, immutable',
  } });
});
