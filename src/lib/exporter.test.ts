import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExportArchivePath, buildExportFileName, getExportableCandidates, normalizeExportMode, type ExportMode } from './exporter';

function candidate(id: string, overrides: Partial<Parameters<typeof getExportableCandidates>[0]['candidates'][number]> = {}) {
  return {
    id,
    batchId: `batch-${id}`,
    variantNumber: 1,
    promptUsed: `prompt-${id}`,
    status: 'succeeded',
    normalizedPath: `books/book/candidates/${id}.svg`,
    width: 1024,
    height: 1328,
    batch: { name: `Batch ${id}` },
    ...overrides,
  };
}

function subject(candidates: ReturnType<typeof candidate>[], finalCandidate: ReturnType<typeof candidate> | null) {
  return {
    id: 'subject-1',
    position: 1,
    rawSubject: 'One pumpkin',
    slug: 'one-pumpkin',
    candidates,
    finalSelection: finalCandidate ? { candidateId: finalCandidate.id, candidate: finalCandidate } : null,
  };
}

test('final export includes only the current final candidate', () => {
  const finalCandidate = candidate('final');
  const alternative = candidate('alternative', { variantNumber: 2 });

  assert.deepEqual(
    getExportableCandidates(subject([finalCandidate, alternative], finalCandidate), 'finals').map((item) => item.id),
    ['final'],
  );
});

test('all export includes ready non-final candidates and skips unavailable ones', () => {
  const finalCandidate = candidate('final');
  const alternative = candidate('alternative', { variantNumber: 2 });
  const converting = candidate('converting', { status: 'vectorizing', normalizedPath: null });
  const failed = candidate('failed', { status: 'failed', normalizedPath: null });

  assert.deepEqual(
    getExportableCandidates(subject([finalCandidate, alternative, converting, failed], finalCandidate), 'all').map((item) => item.id),
    ['final', 'alternative'],
  );
  assert.deepEqual(
    getExportableCandidates(subject([alternative], null), 'all').map((item) => item.id),
    ['alternative'],
  );
});

test('export mode defaults to finals and rejects unknown values', () => {
  assert.equal(normalizeExportMode(undefined), 'finals');
  assert.equal(normalizeExportMode('all'), 'all' satisfies ExportMode);
  assert.throws(() => normalizeExportMode('selected'), /finals or all/);
});

test('builds a flat numbered SVG download path for both export modes', () => {
  const finalCandidate = candidate('final');
  const subjectRecord = subject([finalCandidate], finalCandidate);

  assert.equal(buildExportFileName(1, subjectRecord, finalCandidate, 'finals'), '001-one-pumpkin.svg');
  assert.equal(buildExportArchivePath('001-one-pumpkin.svg'), 'download/001-one-pumpkin.svg');
  assert.equal(buildExportFileName(2, subjectRecord, { variantNumber: 2 }, 'all'), '002-one-pumpkin-v02.svg');
});
