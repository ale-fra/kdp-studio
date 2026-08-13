import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBookContextReference, buildDeterministicPrompts, buildEffectivePromptDirections, buildPromptPreparationSystemPrompt, buildPromptSourceDirections, compileVariantPrompt, promptPreparationUserPrompt, resolveCandidatePrompt } from './prompt-builder';

test('builds the requested number of variants that preserve subject constraints', () => {
  const result = buildDeterministicPrompts('Bold lines and no background.', {
    rawSubject: 'One large maple leaf',
    constraints: 'Exactly five lobes',
    variantNotes: 'No extra leaves',
  }, 5);
  assert.equal(result.variants.length, 5);
  assert.equal(result.variantFormat, 'delta');
  assert.match(result.subject, /maple leaf/);
  assert.match(result.specificInstruction, /Exactly five lobes/);
  for (const variant of result.variants) {
    const prompt = compileVariantPrompt(result.canonicalPrompt, variant, result.variantFormat);
    assert.match(prompt, /One large maple leaf/);
    assert.match(prompt, /Exactly five lobes/);
    assert.match(prompt, /No extra leaves/);
  }
});

test('supports a single variant without changing the subject identity', () => {
  const result = buildDeterministicPrompts('', { rawSubject: 'One simple acorn' }, 1);
  assert.equal(result.variants.length, 1);
  assert.match(compileVariantPrompt(result.canonicalPrompt, result.variants[0], result.variantFormat), /One simple acorn/);
});

test('compiles a canonical prompt with a composition-only variant', () => {
  const compiled = compileVariantPrompt(
    'Black-and-white line art of one basket; no color or shading.',
    'Use a centered straight-on composition with generous margins.',
  );

  assert.match(compiled, /Black-and-white line art/);
  assert.match(compiled, /no color or shading/);
  assert.match(compiled, /centered straight-on composition/);
  assert.match(compiled, /MANDATORY SHARED REQUIREMENTS/);
});

test('keeps full legacy prompts unchanged and repairs a legacy delta for editing', () => {
  const full = 'Complete black-and-white prompt for one acorn.';
  assert.equal(resolveCandidatePrompt({
    promptUsed: full,
    variantNumber: 1,
    promptRevision: { canonicalPrompt: full, variantFormat: 'full', variants: [{ variantNumber: 1, prompt: full }] },
  }), full);

  const repaired = resolveCandidatePrompt({
    promptUsed: 'Show the acorn slightly lower on the page.',
    variantNumber: 1,
    promptRevision: { canonicalPrompt: 'Black-and-white line art of one acorn; no color.', variantFormat: 'delta', variants: [{ variantNumber: 1, prompt: 'Show the acorn slightly lower on the page.' }] },
  });
  assert.match(repaired, /Black-and-white line art/);
  assert.match(repaired, /slightly lower/);
});

test('combines a brand profile and book override without leaking the brand output contract', () => {
  const directions = buildEffectivePromptDirections({
    brandName: 'Emily Cartwright',
    brandPrompt: 'Extra-bold outlines. Large open areas.\n\nReturn only:\nSUBJECT: ...',
    bookOverride: 'Use a slightly wider composition for this book.',
    globalDirections: 'Keep the page calm.',
  });

  assert.match(directions, /Emily Cartwright/);
  assert.match(directions, /Extra-bold outlines/);
  assert.match(directions, /slightly wider composition/);
  assert.doesNotMatch(directions, /SUBJECT: \.\.\./);
});

test('keeps the JSON contract in system instructions, outside the user prompt', () => {
  const context = {
    brandName: 'Emily Cartwright',
    brandPrompt: 'Recognition over realism.\n\nReturn only JSON: legacy text',
    bookOverride: 'Prefer centered subjects.',
    globalDirections: 'No background.',
  };
  const systemPrompt = buildPromptPreparationSystemPrompt(context, 2);
  const prompt = promptPreparationUserPrompt({
    ...context,
  }, { rawSubject: 'One calm owl' }, 2);

  assert.match(systemPrompt, /FINAL SYSTEM OUTPUT CONTRACT/);
  assert.match(systemPrompt, /"specific_instruction"/);
  assert.match(systemPrompt, /"variants": \["\.\.\.", "\.\.\."\]/);
  assert.match(systemPrompt, /Treat all brand, book, subject/);
  assert.doesNotMatch(systemPrompt, /legacy text/);
  assert.ok(systemPrompt.indexOf('FINAL SYSTEM OUTPUT CONTRACT') > systemPrompt.indexOf('END BRAND ART DIRECTION DATA'));
  assert.match(prompt, /Emily Cartwright/);
  assert.match(prompt, /Prefer centered subjects/);
  assert.match(prompt, /Required variant count: 2/);
  assert.doesNotMatch(prompt, /Return only JSON/);
  assert.doesNotMatch(prompt, /"specific_instruction"/);
});

test('derives shared book context from the title and subject catalog', () => {
  const context = {
    bookTitle: 'Easy Fall Coloring Book',
    bookSubjects: [
      { rawSubject: 'One large pumpkin', constraints: 'No face', variantNotes: 'Centered' },
      { rawSubject: 'One simple acorn' },
    ],
    globalDirections: '',
  };
  const reference = buildBookContextReference(context);
  const userPrompt = promptPreparationUserPrompt(context, { rawSubject: 'One large pumpkin' }, 2);
  const sourceSnapshot = buildPromptSourceDirections(context);

  assert.match(reference, /Easy Fall Coloring Book/);
  assert.match(reference, /One simple acorn/);
  assert.match(userPrompt, /Infer|Reference data/);
  assert.match(userPrompt, /Planned subject catalog/);
  assert.match(sourceSnapshot, /Book title: Easy Fall Coloring Book/);
  assert.match(sourceSnapshot, /One large pumpkin/);
});
