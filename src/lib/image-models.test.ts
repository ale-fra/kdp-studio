import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultImageModels, resolveBookImageModels } from './config';
import { generationSummary, imageModelPresentation, parseImageModels } from './image-models';

test('accepts either model or both, and rejects empty or unsupported selections', () => {
  assert.deepEqual(parseImageModels(['gpt-image-2']), ['gpt-image-2']);
  assert.deepEqual(parseImageModels(['gpt-image-2.5-flare']), ['gpt-image-2.5-flare']);
  assert.deepEqual(parseImageModels(['gpt-image-2.5-flare', 'gpt-image-2']), ['gpt-image-2', 'gpt-image-2.5-flare']);
  assert.deepEqual(parseImageModels(['gpt-image-2', 'gpt-image-2']), ['gpt-image-2']);
  for (const input of [[], null, 'gpt-image-2', ['unknown'], ['gpt-image-2', null]]) {
    assert.throws(() => parseImageModels(input), /Select/);
  }
});

test('new books default to both models while legacy empty books keep the configured fallback', () => {
  const original = process.env.OPENAI_OAUTH_IMAGE_MODEL;
  try {
    process.env.OPENAI_OAUTH_IMAGE_MODEL = 'gpt-image-2.5-flare';
    assert.deepEqual(defaultImageModels(), ['gpt-image-2', 'gpt-image-2.5-flare']);
    assert.deepEqual(resolveBookImageModels([]), ['gpt-image-2.5-flare']);
    assert.deepEqual(resolveBookImageModels(['gpt-image-2']), ['gpt-image-2']);
  } finally {
    if (original === undefined) delete process.env.OPENAI_OAUTH_IMAGE_MODEL;
    else process.env.OPENAI_OAUTH_IMAGE_MODEL = original;
  }
});

test('review labels distinguish the models and do not invent missing historical metadata', () => {
  assert.deepEqual(imageModelPresentation('gpt-image-2'), { id: 'gpt-image-2', label: '2.0', tone: 'blue' });
  assert.equal(imageModelPresentation('gpt-image-2.5-flare').tone, 'violet');
  assert.equal(imageModelPresentation('old-model').label, 'old-model');
  assert.equal(imageModelPresentation(null).label, 'Model not recorded');
  assert.equal(generationSummary(['gpt-image-2', 'gpt-image-2.5-flare'], 3, 4), '3 × 2.0 + 3 × 2.5 Flare = 6 images per subject · 24 images in total.');
});
