import assert from 'node:assert/strict';
import test from 'node:test';
import { groupAutomaticGenerationSubjects } from './generation-service';

test('groups automatic generation subjects by book and requested variant count', () => {
  const groups = groupAutomaticGenerationSubjects([
    { id: 'subject-1', bookId: 'book-a', variantCount: 3 },
    { id: 'subject-2', bookId: 'book-a', variantCount: 3 },
    { id: 'subject-3', bookId: 'book-a', variantCount: 1 },
    { id: 'subject-4', bookId: 'book-b', variantCount: 3 },
  ]);

  assert.deepEqual(groups.map((group) => group.map((subject) => subject.id)), [
    ['subject-1', 'subject-2'],
    ['subject-3'],
    ['subject-4'],
  ]);
});
