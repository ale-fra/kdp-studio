import sharp from 'sharp';
import { createAiProvider } from './ai/openai-oauth';
import { ApiError } from './api';
import { assertSafeMazeSvg } from './maze-svg';

export async function suggestMazeObjectName(input: { sourceSvg: string; sourceName: string }) {
  assertSafeMazeSvg(input.sourceSvg);
  let preview: Buffer;
  try {
    preview = await sharp(Buffer.from(input.sourceSvg), { failOn: 'error', density: 120, limitInputPixels: 30_000_000 })
      .flatten({ background: '#ffffff' })
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    throw new ApiError(400, 'MAZE_PREVIEW_FAILED', 'This SVG could not be rendered for object-name suggestion.');
  }
  const imageDataUrl = `data:image/png;base64,${preview.toString('base64')}`;
  return createAiProvider().suggestMazeName({ imageDataUrl, sourceName: input.sourceName });
}
