import assert from 'node:assert/strict';
import test from 'node:test';
import { coverCanvas, coverRequestSize, coverDesignSchema, initialCoverDesign } from './cover-design';
import { buildDeterministicCoverPrompt, buildCoverPromptUserPrompt } from './cover-prompt';
const geometry = { coverWidth: 8.5, coverHeight: 11, coverUnit: 'in', safeMarginTop: 0.3, safeMarginRight: 0.3, safeMarginBottom: 0.3, safeMarginLeft: 0.3, safeMarginUnit: 'cm' };

test('cover canvas and generation proportions are independent of interior defaults', () => {
  assert.deepEqual(coverCanvas(geometry), { width: 2550, height: 3300, margins: { top: 36, right: 36, bottom: 36, left: 36 } });
  assert.equal(coverRequestSize(geometry, 'standard'), '1024x1328');
  assert.equal(coverRequestSize(geometry, 'large'), '1536x1984');
  assert.throws(() => coverCanvas({ ...geometry, safeMarginTop: 50 }), /margins/);
});

test('brand defaults supply only explicitly configured text and respect both book models', () => {
  const design = initialCoverDesign({ title: 'Easy Summer', imageModels: ['gpt-image-2', 'gpt-image-2.5-flare'] }, { references: [{ id: 'ref' }], coverDefaults: { subtitle: 'for Seniors', footer: 'LARGE PRINT', author: 'Emily Cartwright' } });
  assert.equal(design.settings.quality, 'high');
  assert.equal(design.settings.models.length, 2);
  assert.equal(design.content.author, 'Emily Cartwright');
  assert.equal(initialCoverDesign({ title: 'Book' }, { references: [{ id: 'ref' }] }).content.author, '');
  assert.throws(() => coverDesignSchema.parse({ ...design, settings: { ...design.settings, variantCount: 6 } }));
  assert.throws(() => coverDesignSchema.parse({ ...design, referenceIds: [] }));
});

test('normal and fallback preparation preserve explicit title lines, author and footer', () => {
  const content = { titleLines: ['EASY', 'SUMMER', 'COLORING BOOK'], subtitle: 'for Seniors', footer: 'LARGE PRINT', author: 'Emily Cartwright' };
  const input = { ...geometry, bookTitle: 'Easy Summer Coloring Book for Seniors', coverSubject: 'sundae', coverStylePrompt: 'Flat pastel colors', content };
  for (const prompt of [buildDeterministicCoverPrompt(input), buildCoverPromptUserPrompt(input)]) {
    assert.ok(prompt.includes(JSON.stringify(content)));
    assert.doesNotMatch(prompt, /Include no.*author|Avoid:.*author names/);
  }
  assert.match(buildDeterministicCoverPrompt({ ...input, mode: 'series' }), /no text/);
});
