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
