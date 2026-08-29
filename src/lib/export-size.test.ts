import assert from 'node:assert/strict';
import test from 'node:test';
import { convertExportSize, DEFAULT_EXPORT_SIZE, EXPORT_PAGE_DPI, formatExportSizeValue, normalizeExportSize, resolveExportSize } from './export-size';

test('uses the Canva screenshot dimensions as the default export size', () => {
  const size = resolveExportSize();

  assert.deepEqual(normalizeExportSize(undefined), DEFAULT_EXPORT_SIZE);
  assert.equal(size.width, 8.625);
  assert.equal(size.height, 11.25);
  assert.equal(size.unit, 'in');
  assert.equal(size.widthPx, 1533);
  assert.equal(size.heightPx, 2000);
  assert.equal(size.widthPoints, 621);
  assert.equal(size.heightPoints, 810);
  assert.equal(EXPORT_PAGE_DPI, 2000 / 11.25);
});

test('converts px, mm and cm inputs to the same raster and PDF dimensions', () => {
  const inches = resolveExportSize({ width: 8.625, height: 11.25, unit: 'in' });
  const pixels = resolveExportSize({ width: 1533, height: 2000, unit: 'px' });
  const millimeters = resolveExportSize({ width: 219.075, height: 285.75, unit: 'mm' });
  const centimeters = resolveExportSize({ width: 21.9075, height: 28.575, unit: 'cm' });

  for (const size of [pixels, millimeters, centimeters]) {
    assert.equal(size.widthPx, inches.widthPx);
    assert.equal(size.heightPx, inches.heightPx);
    assert.ok(Math.abs(size.widthPoints - inches.widthPoints) < 0.01);
    assert.ok(Math.abs(size.heightPoints - inches.heightPoints) < 0.01);
  }
});

test('converts displayed values when switching units', () => {
  const pixels = convertExportSize(DEFAULT_EXPORT_SIZE, 'px');
  assert.deepEqual(pixels, { width: 1533, height: 2000, unit: 'px' });

  const millimeters = convertExportSize(DEFAULT_EXPORT_SIZE, 'mm');
  assert.ok(Math.abs(millimeters.width - 219.075) < 0.000001);
  assert.ok(Math.abs(millimeters.height - 285.75) < 0.000001);

  const centimeters = convertExportSize(millimeters, 'cm');
  assert.ok(Math.abs(centimeters.width - 21.9075) < 0.000001);
  assert.ok(Math.abs(centimeters.height - 28.575) < 0.000001);

  const inches = convertExportSize(pixels, 'in');
  assert.deepEqual(inches, DEFAULT_EXPORT_SIZE);
  assert.equal(formatExportSizeValue(pixels.width, 'px'), '1533');
  assert.equal(formatExportSizeValue(millimeters.width, 'mm'), '219.075');
});

test('rejects missing, invalid or unsupported export dimensions', () => {
  assert.throws(() => normalizeExportSize({ width: 0, height: 10, unit: 'in' }), /width must be a positive number/);
  assert.throws(() => normalizeExportSize({ width: 10, height: -1, unit: 'in' }), /height must be a positive number/);
  assert.throws(() => normalizeExportSize({ width: 10, height: 10, unit: 'pt' }), /units must be px, in, mm or cm/);
});
