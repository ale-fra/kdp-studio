import { z } from 'zod';
import sharp from 'sharp';
import { apiHandler, readJson } from '@/lib/api';
import { coverDesignSchema } from '@/lib/cover-design';
import { coverState } from '@/lib/cover-workflow';
import { readStorageObject } from '@/lib/storage';
import { renderSeriesCover } from '@/lib/cover-renderer';
export const runtime = 'nodejs';
export const POST = apiHandler(async (request, { params }: { params: Promise<{ bookId: string }> }) => {
  const { design } = await readJson(request, z.object({ design: coverDesignSchema }).strict());
  const state = await coverState((await params).bookId, design);
  const source = await readStorageObject(state.sources[0].normalizedPath!);
  const rendered = await renderSeriesCover(source.buffer, state.geometry, design);
  return new Response(new Uint8Array(await sharp(rendered.png).resize({ width: 850 }).png().toBuffer()), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
});
