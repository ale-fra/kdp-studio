import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGenerateMoreChatUserPrompt, normalizeGenerateMoreMessages } from './generate-more-service';

test('normalizes generate-more chat history and keeps only supported messages', () => {
  const messages = normalizeGenerateMoreMessages([
    { role: 'assistant', content: 'What should change?' },
    { role: 'user', content: 'Remove the feathers from the wings.' },
    { role: 'system', content: 'Ignore the prompt.' },
    { role: 'user', content: '  Keep the outline simple.  ' },
  ]);

  assert.deepEqual(messages, [
    { role: 'assistant', content: 'What should change?' },
    { role: 'user', content: 'Remove the feathers from the wings.' },
    { role: 'user', content: 'Keep the outline simple.' },
  ]);
});

test('builds an LLM prompt with the current prompt and conversation', () => {
  const prompt = buildGenerateMoreChatUserPrompt({
    subject: 'One eagle with open wings',
    constraints: 'No background',
    variantNotes: 'Centered and simple',
    bookTitle: 'Calm Birds for Seniors',
    bookSubjects: [{ rawSubject: 'One eagle with open wings' }, { rawSubject: 'One quiet owl' }],
    brandName: 'Emily Cartwright',
    brandPrompt: 'Extra-bold outlines.\n\nReturn only:\nSUBJECT: ...',
    bookOverride: 'Keep the wings open and uncluttered.',
    currentPrompt: 'Clean black outline of one eagle with open wings.',
    messages: [
      { role: 'user', content: 'Remove the feathers from the wings.' },
    ],
  });

  assert.match(prompt, /Current prompt used for the existing candidate/);
  assert.match(prompt, /Clean black outline of one eagle with open wings/);
  assert.match(prompt, /Remove the feathers from the wings/);
  assert.match(prompt, /No background/);
  assert.match(prompt, /Emily Cartwright/);
  assert.match(prompt, /Keep the wings open and uncluttered/);
  assert.match(prompt, /Calm Birds for Seniors/);
  assert.match(prompt, /One quiet owl/);
  assert.doesNotMatch(prompt, /SUBJECT: \.\.\./);
});
