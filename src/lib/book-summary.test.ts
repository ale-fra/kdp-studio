import test from 'node:test';
import assert from 'node:assert/strict';
import { bookNavDefaultSection, bookNavGroup, bookSectionUrl, getBookHomeState, isBookSection, isReadyForReview, subjectNeedsAttention, summarizeBookSubjects, type SubjectState } from './book-summary';

const ready = { status: 'succeeded', normalizedPath: 'private/book/candidate.svg' };
const failed = { status: 'failed', normalizedPath: null };
function subject(overrides: Partial<SubjectState> = {}): SubjectState {
  return { status: 'review', finalSelection: null, candidates: [ready], ...overrides };
}

test('review shortcuts include only subjects with usable images, while generation can continue', () => {
  const subjects = [
    subject({ candidates: [ready, { status: 'vectorization_queued', normalizedPath: null }] }),
    subject({ status: 'prompt_queued', candidates: [] }),
    subject({ finalSelection: { candidateId: 'chosen' } }),
    subject({ candidates: [{ status: 'succeeded', normalizedPath: null }] }),
  ];
  const progress = summarizeBookSubjects(subjects);
  assert.equal(progress.subjectCount, 4);
  assert.equal(progress.selectedCount, 1);
  assert.equal(progress.readyCandidateCount, 2);
  assert.equal(progress.reviewSubjectCount, 1);
  assert.equal(progress.activeSubjectCount, 2);
  assert.deepEqual(subjects.filter(isReadyForReview), [subjects[0]]);
  const state = getBookHomeState({ progress, exports: [] });
  assert.equal(state.label, 'Images in progress');
  assert.deepEqual(state.action, { label: 'Review 1 subject', tab: 'review', filter: 'ready' });
  assert.equal(bookSectionUrl('book-1', state.action.tab, state.action.filter), '/books/book-1?tab=review&filter=ready');
});

test('historical failed variants do not keep usable or selected subjects in need attention', () => {
  assert.equal(subjectNeedsAttention(subject({ candidates: [failed, ready] })), false);
  assert.equal(subjectNeedsAttention(subject({ status: 'needs_attention', finalSelection: { candidateId: 'chosen' }, candidates: [failed, ready] })), false);
  assert.equal(subjectNeedsAttention(subject({ status: 'needs_attention', candidates: [failed] })), true);
  assert.equal(subjectNeedsAttention(subject({ status: 'generating', candidates: [failed, { status: 'running', normalizedPath: null }] })), false);
});

test('current prompt errors remain visible even when older images are available', () => {
  const progress = summarizeBookSubjects([subject({ status: 'needs_attention', promptError: 'Prompt preparation failed' })]);
  assert.equal(progress.reviewSubjectCount, 1);
  assert.equal(progress.attentionCount, 1);
  assert.equal(progress.promptErrorCount, 1);
  assert.equal(getBookHomeState({ progress, exports: [] }).action.tab, 'prompts');
});

test('paused image work is not advertised as active, but independent SVG conversion is', () => {
  const paused = subject({ status: 'generating', candidates: [{ status: 'queued', normalizedPath: null, batch: { status: 'paused' } }] });
  const progress = summarizeBookSubjects([paused]);
  assert.equal(progress.activeSubjectCount, 0);
  assert.equal(progress.pausedSubjectCount, 1);
  assert.equal(progress.attentionCount, 0);
  assert.equal(getBookHomeState({ progress, exports: [] }).label, 'Generation paused');
  assert.equal(summarizeBookSubjects([subject({ candidates: [{ status: 'vectorizing', normalizedPath: null, batch: { status: 'paused' } }] })]).activeSubjectCount, 1);
});

test('candidate state detects new work even when the subject still has a final selection', () => {
  const progress = summarizeBookSubjects([subject({ status: 'selected', finalSelection: { candidateId: 'chosen' }, candidates: [ready, { status: 'running', normalizedPath: null }] })]);
  assert.equal(progress.selectedCount, 1);
  assert.equal(progress.activeSubjectCount, 1);
  assert.equal(getBookHomeState({ progress, exports: [] }).action.tab, 'generate');
});

test('an all-images export stays useful without treating the book as finished', () => {
  const progress = summarizeBookSubjects([subject(), subject(), subject({ finalSelection: { candidateId: 'chosen' } })]);
  const state = getBookHomeState({ progress, exports: [{ id: 'export-1', version: 1, exportMode: 'all', includedCount: 3, missingCount: 0, createdAt: '2026-09-15T12:00:00Z' }] });
  assert.equal(state.label, 'All-images export available');
  assert.deepEqual(state.action, { label: 'Open gallery', tab: 'review' });
  assert.equal(progress.reviewSubjectCount, 2);
});

test('empty books and complete books of any size have distinct actions', () => {
  const empty = getBookHomeState({ progress: summarizeBookSubjects([]), exports: [] });
  assert.equal(empty.action.tab, 'subjects');
  assert.equal(empty.label, 'No subjects yet');
  const complete = getBookHomeState({ progress: summarizeBookSubjects([subject({ finalSelection: { candidateId: 'chosen' } })]), exports: [] });
  assert.equal(complete.label, 'Final selections complete');
  assert.equal(complete.action.tab, 'exports');
});

test('automatic prompt work offers progress instead of asking for another generation', () => {
  const state = getBookHomeState({ progress: summarizeBookSubjects([subject({ status: 'prompt_queued', candidates: [] })]), exports: [] });
  assert.equal(state.label, 'Preparing prompts');
  assert.deepEqual(state.action, { label: 'View progress', tab: 'prompts' });
});

test('book workspace URLs keep cover and content sections in the tab query', () => {
  assert.equal(isBookSection('cover'), true);
  assert.equal(isBookSection('gallery'), false);
  assert.equal(bookSectionUrl('book-1', 'cover'), '/books/book-1?tab=cover');
  assert.equal(bookNavGroup('overview'), 'overview');
  assert.equal(bookNavGroup('cover'), 'cover');
  assert.equal(bookNavGroup('review'), 'content');
  assert.equal(bookNavDefaultSection('cover'), 'cover');
  assert.equal(bookNavDefaultSection('content'), 'subjects');
});
