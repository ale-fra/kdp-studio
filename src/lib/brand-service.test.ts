import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_BRAND_COVER_SPEC, normalizeBrandInput } from './brand-service';

test('normalizes brand cover defaults and preserves the reusable description', () => {
  assert.deepEqual(normalizeBrandInput({
    name: '  Winter line  ',
    description: '  Soft pastel covers for seniors.  ',
    artDirectorPrompt: '  Use clear outlines.  ',
  }), {
    name: 'Winter line',
    description: 'Soft pastel covers for seniors.',
    artDirectorPrompt: 'Use clear outlines.',
    ...DEFAULT_BRAND_COVER_SPEC,
  });
});

test('normalizes explicit cover geometry and safe margins', () => {
  const result = normalizeBrandInput({
    name: 'Winter line',
    description: null,
    artDirectorPrompt: 'Use clear outlines.',
    coverWidth: '210',
    coverHeight: 297,
    coverUnit: 'mm',
    safeMarginTop: '5',
    safeMarginRight: 4,
    safeMarginBottom: 5,
    safeMarginLeft: 4,
    safeMarginUnit: 'mm',
  });
  assert.deepEqual(result, {
    name: 'Winter line',
    description: null,
    artDirectorPrompt: 'Use clear outlines.',
    coverWidth: 210,
    coverHeight: 297,
    coverUnit: 'mm',
    safeMarginTop: 5,
    safeMarginRight: 4,
    safeMarginBottom: 5,
    safeMarginLeft: 4,
    safeMarginUnit: 'mm',
  });
});

test('rejects invalid cover units and negative safe margins', () => {
  assert.throws(() => normalizeBrandInput({ name: 'Winter line', artDirectorPrompt: 'Use clear outlines.', coverUnit: 'pt' }), /Cover unit/);
  assert.throws(() => normalizeBrandInput({ name: 'Winter line', artDirectorPrompt: 'Use clear outlines.', safeMarginBottom: -1 }), /Bottom safe margin/);
});
