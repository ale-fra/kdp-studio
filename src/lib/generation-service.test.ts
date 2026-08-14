import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { KDP_HEIGHT, KDP_WIDTH, SVG_TRACE_INPUT_HEIGHT, SVG_TRACE_INPUT_WIDTH } from './config';
import { buildCandidatePrompt, groupAutomaticGenerationSubjects, hasSignificantColor, isImageGenerationPendingStatus, normalizeImageForTracing } from './generation-service';

test('keeps automatic generation groups subject-scoped', () => {
  const groups = groupAutomaticGenerationSubjects([
    { id: 'subject-1', bookId: 'book-a', variantCount: 3 },
    { id: 'subject-2', bookId: 'book-a', variantCount: 3 },
    { id: 'subject-3', bookId: 'book-a', variantCount: 1 },
    { id: 'subject-4', bookId: 'book-b', variantCount: 3 },
  ]);

  assert.deepEqual(groups.map((group) => group.map((subject) => subject.id)), [
    ['subject-1'],
    ['subject-2'],
    ['subject-3'],
    ['subject-4'],
  ]);
});

test('does not hold the subject gate for SVG-only work', () => {
  assert.equal(isImageGenerationPendingStatus('queued'), true);
  assert.equal(isImageGenerationPendingStatus('running'), true);
  assert.equal(isImageGenerationPendingStatus('vectorization_queued'), false);
  assert.equal(isImageGenerationPendingStatus('vectorizing'), false);
});

test('builds every candidate prompt from the canonical base and variant instruction', () => {
  const prompt = buildCandidatePrompt(
    { canonicalPrompt: 'Black-and-white line art of one basket; no color or shading.', variantFormat: 'delta' },
    { prompt: 'Use a three-quarter composition with all apples separated.' },
  );

  assert.match(prompt, /Black-and-white line art/);
  assert.match(prompt, /no color or shading/);
  assert.match(prompt, /three-quarter composition/);
});

test('flags colored pixels without rejecting grayscale anti-aliasing', () => {
  assert.equal(hasSignificantColor(Uint8Array.from([0, 0, 0, 255, 255, 255, 240, 20, 20]), 3), true);
  assert.equal(hasSignificantColor(Uint8Array.from([0, 0, 0, 128, 128, 128, 240, 240, 240]), 3), false);
});

test('bounds the temporary tracer raster separately from the KDP canvas', async () => {
  const source = await sharp({
    create: { width: 1024, height: 1024, channels: 3, background: '#ffffff' },
  }).png().toBuffer();

  const normalized = await normalizeImageForTracing(source);

  assert.equal(normalized.width, SVG_TRACE_INPUT_WIDTH);
  assert.equal(normalized.height, SVG_TRACE_INPUT_HEIGHT);
  assert.ok(normalized.width < KDP_WIDTH);
  assert.ok(normalized.height < KDP_HEIGHT);
});
