import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockProvider } from './ai/mock';
import { buildSubjectCreateData } from './book-service';

test('builds one database row for every imported subject', () => {
  const rows = buildSubjectCreateData([
    { position: 7, rawSubject: 'One pumpkin', constraints: 'No face' },
    { position: 8, rawSubject: 'One owl', variantNotes: 'Side view' },
  ], { bookId: 'book-1', importId: 'import-1', startingPosition: 3, defaultVariantCount: 3 });

  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => ({ position: row.position, rawSubject: row.rawSubject, importId: row.importId })), [
    { position: 3, rawSubject: 'One pumpkin', importId: 'import-1' },
    { position: 4, rawSubject: 'One owl', importId: 'import-1' },
  ]);
});

test('mock import adapter returns the structured interpretation contract', async () => {
  const draft = await createMockProvider().parseUnstructuredSubjects('One pumpkin\nOne owl');
  assert.deepEqual(draft.subjects.map((subject) => subject.rawSubject), ['One pumpkin', 'One owl']);
  assert.equal(draft.title, undefined);
});

test('mock editImage returns a color PNG instead of interior SVG', async () => {
  const image = await createMockProvider('gpt-image-2').editImage({
    prompt: 'cover',
    image: { buffer: Buffer.from('x'), contentType: 'image/png', filename: 'subject.png' },
  });
  assert.equal(image.contentType, 'image/png');
  assert.equal(image.extension, 'png');
  assert.notEqual(image.contentType, 'image/svg+xml');
});
