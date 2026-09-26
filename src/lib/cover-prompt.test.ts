import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCoverPromptContext, buildCoverPromptSystemPrompt, buildCoverPromptUserPrompt, buildCoverStyleSystemPrompt, buildDeterministicCoverPrompt, coverOrientation, isCoverPromptObsolete } from './cover-prompt';

const input = {
  brandName: 'Emily Cartwright',
  brandDescription: 'Welcoming pastel covers for senior coloring books.',
  bookOverride: 'Keep the central subject large and easy to recognize.',
  coverStylePrompt: 'Soft pastel backgrounds, chunky rounded typography, thick black outlines, and sparse seasonal decoration.',
  bookTitle: 'Easy Winter Coloring Book for Seniors',
  coverSubject: 'a pair of cozy winter boots',
  coverBrief: 'Use a calm icy-blue and lavender winter backdrop with generous negative space.',
  coverWidth: 8.5,
  coverHeight: 11,
  coverUnit: 'in',
  safeMarginTop: 0.3,
  safeMarginRight: 0.3,
  safeMarginBottom: 0.3,
  safeMarginLeft: 0.3,
  safeMarginUnit: 'cm',
};

test('builds a complete cover prompt in the bridge replay shape', () => {
  const prompt = buildDeterministicCoverPrompt(input);
  for (const section of ['Use case:', 'Asset type:', 'Primary request:', 'Scene/backdrop:', 'Subject:', 'Style/medium:', 'Composition/framing:', 'Lighting/mood:', 'Color palette:', 'Materials/textures:', 'Text (verbatim):', 'Typography:', 'Constraints:', 'Avoid:']) {
    assert.ok(prompt.split('\n').some((line) => line.startsWith(section)), `missing prompt section: ${section}`);
  }
  assert.match(prompt, /Easy Winter Coloring Book for Seniors/);
  assert.match(prompt, /a pair of cozy winter boots/);
  assert.match(prompt, /8\.5 x 11 in/);
  assert.match(prompt, /portrait/);
  assert.match(prompt, /top 0\.3 cm/);
  assert.match(prompt, /bottom 0\.3 cm/);
  assert.match(prompt, /Soft pastel backgrounds/);
});

test('keeps the output contract in the system prompt', () => {
  const system = buildCoverPromptSystemPrompt();
  const user = buildCoverPromptUserPrompt(input);
  assert.match(system, /exactly one valid JSON object/);
  assert.match(system, /"prompt"/);
  assert.match(user, /BEGIN EXTRACTED VISUAL STYLE PROFILE/);
  assert.match(user, /"titleLines":\["Easy Winter Coloring Book for Seniors"\]/);
  assert.match(user, /Cover subject: a pair of cozy winter boots/);
  assert.match(user, /8\.5 x 11 in, portrait/);
});

test('tells the image-edit model to keep the attached drawing as the cover subject', () => {
  const prompt = buildDeterministicCoverPrompt(input);
  assert.match(prompt, /attached/i);
  assert.match(prompt, /drawing/i);
  assert.match(prompt, /color cover/i);
  assert.match(prompt, /line art/i);
  assert.match(prompt, /a pair of cozy winter boots/);

  const user = buildCoverPromptUserPrompt(input);
  assert.match(user, /attached/i);
  assert.match(buildCoverPromptSystemPrompt(), /attached subject drawing/);
});

test('marks a saved cover prompt obsolete when title, format, style or subject change', () => {
  const current = buildCoverPromptContext({
    brandId: 'brand-1',
    title: input.bookTitle,
    coverSubject: input.coverSubject,
    coverBrief: input.coverBrief,
    coverStylePrompt: input.coverStylePrompt,
    coverWidth: input.coverWidth,
    coverHeight: input.coverHeight,
    coverUnit: input.coverUnit,
    safeMarginTop: input.safeMarginTop,
    safeMarginRight: input.safeMarginRight,
    safeMarginBottom: input.safeMarginBottom,
    safeMarginLeft: input.safeMarginLeft,
    safeMarginUnit: input.safeMarginUnit,
    bookOverride: input.bookOverride,
    sourceCandidateIds: ['cand-1'],
    sourceSubjectNames: [input.coverSubject],
  });

  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current }), false);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, title: 'Easy Spring Coloring Book' } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, coverWidth: 9 } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, safeMarginTop: 0.5 } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, coverStylePrompt: '' } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, coverSubject: 'a steaming mug' } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: { ...current, sourceCandidateIds: ['cand-2'] } }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: 'Use case: ads-marketing', savedContext: current, current: null }), true);
  assert.equal(isCoverPromptObsolete({ coverPrompt: null, savedContext: current, current: { ...current, title: 'Changed' } }), false);
  assert.equal(coverOrientation(8.5, 11), 'portrait');
  assert.equal(coverOrientation(11, 8.5), 'landscape');
});

test('style extraction contract asks for reusable visual language rather than a subject', () => {
  const system = buildCoverStyleSystemPrompt();
  assert.match(system, /reusable visual style profile/);
  assert.match(system, /Do not name or reproduce a specific book title/);
  assert.match(system, /"style_prompt"/);
});
