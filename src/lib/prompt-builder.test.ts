import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeterministicPrompts } from './prompt-builder';

test('builds the requested number of variants that preserve subject constraints', () => {
  const result = buildDeterministicPrompts('Bold lines and no background.', {
    rawSubject: 'One large maple leaf',
    constraints: 'Exactly five lobes',
    variantNotes: 'No extra leaves',
  }, 5);
  assert.equal(result.variants.length, 5);
  for (const prompt of result.variants) {
    assert.match(prompt, /One large maple leaf/);
    assert.match(prompt, /Exactly five lobes/);
    assert.match(prompt, /No extra leaves/);
  }
});

test('supports a single variant without changing the subject identity', () => {
  const result = buildDeterministicPrompts('', { rawSubject: 'One simple acorn' }, 1);
  assert.equal(result.variants.length, 1);
  assert.match(result.variants[0], /One simple acorn/);
});
