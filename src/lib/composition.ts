import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DEFAULT_PAGE_HEIGHT_PX, DEFAULT_PAGE_WIDTH_PX, EXPORT_PAGE_DPI, type ResolvedExportSize } from './export-size';

export const CANVA_PAGE_PROFILE = 'canva_7x9_frame';
export const CANVA_PAGE_WIDTH = DEFAULT_PAGE_WIDTH_PX;
export const CANVA_PAGE_HEIGHT = DEFAULT_PAGE_HEIGHT_PX;

// The supplied Canva reference has a 7:9 composition area inset inside the
// 1533x2000 page. The SVG canvas is fitted into this box without distortion.
export const CANVA_ART_BOX = {
  width: 1232,
  height: 1596,
  centerX: 761,
  centerY: 999.5,
} as const;

const FRAME_ASSET_PATH = path.join(process.cwd(), 'src', 'lib', 'composition', 'assets', 'canva-frame-1533x2000.png');
let frameAssetPromise: Promise<Buffer> | null = null;

function readFrameAsset() {
  frameAssetPromise ??= readFile(FRAME_ASSET_PATH);
  return frameAssetPromise;
}

/**
 * Render one clean candidate SVG as the framed Canva-oriented page image.
 * The SVG viewBox is treated as the source canvas: it is never semantically
 * inspected or rewritten, and its aspect ratio is preserved with `inside`.
 */
export async function composeCanvaPage(
  svgBuffer: Uint8Array,
  pageSize: Pick<ResolvedExportSize, 'widthPx' | 'heightPx'> = { widthPx: CANVA_PAGE_WIDTH, heightPx: CANVA_PAGE_HEIGHT },
) {
  const scale = Math.min(pageSize.widthPx / CANVA_PAGE_WIDTH, pageSize.heightPx / CANVA_PAGE_HEIGHT);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Page dimensions must be positive.');
  const compositionWidth = Math.max(1, Math.round(CANVA_PAGE_WIDTH * scale));
  const compositionHeight = Math.max(1, Math.round(CANVA_PAGE_HEIGHT * scale));
  const artBoxWidth = Math.max(1, Math.round(CANVA_ART_BOX.width * scale));
  const artBoxHeight = Math.max(1, Math.round(CANVA_ART_BOX.height * scale));
  const rendered = await sharp(svgBuffer)
    .resize({
      width: artBoxWidth,
      height: artBoxHeight,
      fit: 'inside',
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.round(CANVA_ART_BOX.centerX * scale - rendered.info.width / 2);
  const top = Math.round(CANVA_ART_BOX.centerY * scale - rendered.info.height / 2);
  const frame = await sharp(await readFrameAsset())
    .resize({ width: compositionWidth, height: compositionHeight, fit: 'fill' })
    .png()
    .toBuffer();

  const composed = await sharp(frame)
    .composite([{ input: rendered.data, left, top }])
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .removeAlpha()
    .withMetadata({ density: EXPORT_PAGE_DPI })
    .png()
    .toBuffer();

  if (compositionWidth === pageSize.widthPx && compositionHeight === pageSize.heightPx) return composed;

  return sharp({
    create: {
      width: pageSize.widthPx,
      height: pageSize.heightPx,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite([{
      input: composed,
      left: Math.floor((pageSize.widthPx - compositionWidth) / 2),
      top: Math.floor((pageSize.heightPx - compositionHeight) / 2),
    }])
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .removeAlpha()
    .withMetadata({ density: EXPORT_PAGE_DPI })
    .png()
    .toBuffer();
}
