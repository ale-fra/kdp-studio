import assert from 'node:assert/strict';
import test from 'node:test';
import { candidateAssetPath, candidateImageUrl } from './candidate-image';

const baseCandidate = {
  id: 'candidate-1',
  status: 'vectorizing',
  normalizedPath: null,
  vectorizationInputPath: 'kdp-image/staging/book-1/batch-1/candidate-1/input.png',
  updatedAt: new Date('2026-08-14T10:00:00.000Z'),
};

test('serves the permanent SVG path when conversion has completed', () => {
  const candidate = { ...baseCandidate, status: 'succeeded', normalizedPath: 'kdp-image/books/book-1/candidate.svg' };
  assert.equal(candidateAssetPath(candidate), candidate.normalizedPath);
  assert.equal(candidateImageUrl(candidate), '/api/candidates/candidate-1/image?v=1786701600000');
});

test('serves the staged PNG while SVG conversion is in progress', () => {
  assert.equal(candidateAssetPath(baseCandidate), baseCandidate.vectorizationInputPath);
  assert.match(candidateImageUrl(baseCandidate) || '', /\/api\/candidates\/candidate-1\/image\?v=1786701600000$/);
});

test('does not expose a staging path after terminal failure', () => {
  const candidate = { ...baseCandidate, status: 'failed' };
  assert.equal(candidateAssetPath(candidate), null);
  assert.equal(candidateImageUrl(candidate), null);
});
