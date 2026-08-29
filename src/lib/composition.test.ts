import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { CANVA_ART_BOX, CANVA_PAGE_HEIGHT, CANVA_PAGE_PROFILE, CANVA_PAGE_WIDTH, composeCanvaPage } from './composition';
import { EXPORT_PAGE_DPI } from './export-size';

test('composes any SVG canvas into the fixed Canva page profile without distortion', async () => {
  const source = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#000"/></svg>');
  const page = await composeCanvaPage(source);
  const metadata = await sharp(page).metadata();

  assert.equal(CANVA_PAGE_PROFILE, 'canva_7x9_frame');
  assert.equal(metadata.width, CANVA_PAGE_WIDTH);
  assert.equal(metadata.height, CANVA_PAGE_HEIGHT);
  assert.equal(metadata.channels, 3);
  assert.equal(metadata.hasAlpha, false);
  assert.equal(Math.round(metadata.density || 0), Math.round(EXPORT_PAGE_DPI));
  assert.equal(CANVA_ART_BOX.centerX, 761);

  const { data, info } = await sharp(page).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => data[(y * info.width + x) * info.channels];
  assert.equal(pixel(CANVA_ART_BOX.centerX, Math.round(CANVA_ART_BOX.centerY)), 0);
  assert.equal(pixel(0, 0), 255);
  assert.equal(pixel(110, 900), 0);
});

test('fits the frame proportionally inside a custom page size', async () => {
  const source = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#000"/></svg>');
  const page = await composeCanvaPage(source, { widthPx: 1000, heightPx: 1000 });
  const metadata = await sharp(page).metadata();

  assert.equal(metadata.width, 1000);
  assert.equal(metadata.height, 1000);
  assert.equal(metadata.channels, 3);
  assert.equal(metadata.hasAlpha, false);
  assert.equal(Math.round(metadata.density || 0), Math.round(EXPORT_PAGE_DPI));
});
