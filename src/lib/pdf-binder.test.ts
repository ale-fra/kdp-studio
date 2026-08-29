import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { bindCanvaPagesToPdf } from './pdf-binder';
import { CANVA_PAGE_HEIGHT, CANVA_PAGE_WIDTH } from './composition';
import { resolveExportSize } from './export-size';

test('binds composed pages in order without changing their aspect ratio', async () => {
  const page = await sharp({
    create: {
      width: CANVA_PAGE_WIDTH,
      height: CANVA_PAGE_HEIGHT,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  }).png().toBuffer();

  const pageSize = resolveExportSize();
  const pdf = await bindCanvaPagesToPdf([page, page], pageSize);
  const source = pdf.toString('latin1');
  const expectedMediaBox = `/MediaBox [0 0 ${pageSize.widthPoints.toString()} ${pageSize.heightPoints.toString()}]`;

  assert.match(source, /^%PDF-1\.4/);
  assert.match(source, /\/Count 2/);
  assert.equal(source.match(/\/Subtype \/Image/g)?.length, 2);
  assert.equal(source.match(/\/Type \/Page /g)?.length, 2);
  assert.match(source, new RegExp(expectedMediaBox.replace(/[.[\]{}()*+?$^|\\]/g, '\\$&')));
  assert.match(source, /startxref\n\d+\n%%EOF/);
});

test('rejects pages that do not match the Canva page raster', async () => {
  const page = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer();

  await assert.rejects(() => bindCanvaPagesToPdf([page]), /must be 1533x2000 px/);
});

test('binds custom pixel pages using the selected physical PDF size', async () => {
  const pageSize = resolveExportSize({ width: 1000, height: 1200, unit: 'px' });
  const page = await sharp({
    create: {
      width: pageSize.widthPx,
      height: pageSize.heightPx,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  }).png().toBuffer();

  const pdf = await bindCanvaPagesToPdf([page], pageSize);
  const source = pdf.toString('latin1');
  const width = pageSize.widthPoints.toFixed(4).replace(/\.?0+$/, '');
  const height = pageSize.heightPoints.toFixed(4).replace(/\.?0+$/, '');
  assert.match(source, new RegExp(`/MediaBox \\[0 0 ${width} ${height}\\]`));
});
