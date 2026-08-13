import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSubjectInput, validateParsedSubjects } from './parser';

test('parses newline subjects while preserving order', () => {
  const result = parseSubjectInput('One large pumpkin\nOne owl on a branch\nA basket of apples');
  assert.equal(result.format, 'text');
  assert.equal(result.subjects.length, 3);
  assert.equal(result.subjects[0].rawSubject, 'One large pumpkin');
  assert.equal(result.subjects[2].rawSubject, 'A basket of apples');
  assert.equal(result.errors.length, 0);
});

test('parses CSV with optional columns', () => {
  const rows = ['1,"One large pumpkin","No face","Centered"', '2,"One owl on a short branch","No feather detail","Left-facing"', '3,"A basket holding four apples","No extra fruit","Centered"'];
  const result = parseSubjectInput(['position,subject,constraints,variant_notes', ...rows].join('\n'));
  assert.equal(result.format, 'csv');
  assert.equal(result.subjects[0].position, 1);
  assert.equal(result.subjects[0].constraints, 'No face');
  assert.equal(result.errors.length, 0);
});

test('flags duplicate positions without imposing a fixed subject count', () => {
  const result = validateParsedSubjects({
    format: 'numbered',
    subjects: [{ position: 1, rawSubject: 'Leaf' }, { position: 1, rawSubject: 'Leaf' }],
    warnings: [], errors: [], needsLlmFallback: false,
  });
  assert.ok(result.errors.some((item) => item.code === 'duplicate_position'));
  assert.ok(result.warnings.some((item) => item.code === 'duplicate_subject'));
});

test('uses the explicit text hint when a subject contains commas', () => {
  const result = parseSubjectInput('Pumpkin, large and simple\nOwl, calm and upright', 'text');
  assert.equal(result.format, 'text');
  assert.equal(result.subjects[0].rawSubject, 'Pumpkin, large and simple');
  assert.equal(result.errors.length, 0);
});

test('parses general directions separately from a combined subject list', () => {
  const result = parseSubjectInput('Bold outlines, no background.\n--- subjects ---\n1. Pumpkin\n2. Owl', 'combined');
  assert.equal(result.format, 'combined');
  assert.equal(result.detectedDirections, 'Bold outlines, no background.');
  assert.deepEqual(result.subjects.map((subject) => subject.rawSubject), ['Pumpkin', 'Owl']);
});

test('parses markdown editorial orders into subjects and local constraints', () => {
  const result = parseSubjectInput([
    '# Easy Fall Coloring Book for Seniors',
    '',
    '## Final Interior Order',
    '',
    '**1. SUBJECT: One large traditional pumpkin with one broad leaf**',
    'Show five or six large pumpkin sections only; do not add a face, vines, grass, or extra pumpkins.',
    '',
    '**2. SUBJECT: One owl perched on a short branch**',
    'Use large clear eyes and simple wing shapes.',
  ].join('\n'));

  assert.equal(result.format, 'editorial_order');
  assert.equal(result.detectedTitle, 'Easy Fall Coloring Book for Seniors');
  assert.equal(result.subjects.length, 2);
  assert.deepEqual(result.subjects.map((subject) => subject.position), [1, 2]);
  assert.equal(result.subjects[0].rawSubject, 'One large traditional pumpkin with one broad leaf');
  assert.equal(result.subjects[0].constraints, 'Show five or six large pumpkin sections only; do not add a face, vines, grass, or extra pumpkins.');
  assert.equal(result.subjects[1].rawSubject, 'One owl perched on a short branch');
  assert.equal(result.subjects[1].constraints, 'Use large clear eyes and simple wing shapes.');
  assert.equal(result.errors.length, 0);
});

test('editorial order parsing does not impose a subject count', () => {
  const result = parseSubjectInput([
    '## Interior Order',
    '1. SUBJECT: A pumpkin',
    'Keep it simple.',
    '3. SUBJECT: A leaf',
    'Use broad lobes.',
  ].join('\n'));

  assert.equal(result.subjects.length, 2);
  assert.deepEqual(result.subjects.map((subject) => subject.position), [1, 3]);
  assert.equal(result.errors.length, 0);
});

test('marks mixed editorial prose for AI interpretation in auto mode', () => {
  const result = parseSubjectInput([
    '# Easy Fall Coloring Book',
    '',
    'Here is the final interior order.',
    '',
    '1. One pumpkin. Show broad sections and avoid small details.',
    '2. One owl perched on a branch. Use large clear eyes.',
  ].join('\n'));

  assert.equal(result.needsLlmFallback, true);
  assert.ok(result.warnings.some((item) => item.code === 'ambiguous_structure'));
});

test('marks a plain-text book title and order as ambiguous in auto mode', () => {
  const result = parseSubjectInput([
    'Easy Fall Coloring Book for Seniors',
    'Final Interior Order',
    '1. One pumpkin. Show broad sections.',
    '2. One owl. Use large clear eyes.',
  ].join('\n'));

  assert.equal(result.needsLlmFallback, true);
});

test('keeps an explicitly selected one-subject-per-line input deterministic', () => {
  const result = parseSubjectInput([
    '# This is intentionally a subject name',
    'One owl perched on a branch',
  ].join('\n'), 'text');

  assert.equal(result.needsLlmFallback, false);
});

test('rejects a blank subject after preview editing', () => {
  const result = validateParsedSubjects({ format: 'text', subjects: [{ rawSubject: '   ' }], warnings: [], errors: [], needsLlmFallback: false });
  assert.ok(result.errors.some((item) => item.code === 'empty_subject'));
});

test('flags empty rows and contradictory local constraints', () => {
  const result = validateParsedSubjects({
    format: 'csv',
    subjects: [{ position: 1, rawSubject: 'Object', constraints: 'No face, include a face' }],
    warnings: [{ code: 'empty_row', message: 'An empty row was found.' }],
    errors: [],
    needsLlmFallback: false,
  });
  assert.ok(result.warnings.some((item) => item.code === 'empty_row'));
  assert.ok(result.warnings.some((item) => item.code === 'generic_subject'));
  assert.ok(result.warnings.some((item) => item.code === 'contradictory_constraints'));
});

test('does not flag a normal negative phrase introduced by with', () => {
  const result = parseSubjectInput('12. SUBJECT: One large apple\nUse a smooth rounded shape with no spots, slices, or surrounding fruit.');
  assert.equal(result.warnings.filter((item) => item.code === 'contradictory_constraints').length, 0);
});
