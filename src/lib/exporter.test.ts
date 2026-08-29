import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync, zipSync } from 'fflate';
import { buildExportArchiveEntries, buildExportArchivePath, buildExportFileName, buildPageArchivePath, buildPageFileName, buildPdfArchivePath, buildPdfFileName, buildSvgArchivePath, getExportableCandidates, normalizeExportMode, type ExportMode } from './exporter';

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

test('builds matched SVG and page paths for both export modes', () => {
  const finalCandidate = candidate('final');
  const subjectRecord = subject([finalCandidate], finalCandidate);

  assert.equal(buildExportFileName(1, subjectRecord, finalCandidate, 'finals'), '001-one-pumpkin.svg');
  assert.equal(buildSvgArchivePath('001-one-pumpkin.svg'), 'svg/001-one-pumpkin.svg');
  assert.equal(buildPageFileName('001-one-pumpkin.svg'), '001-one-pumpkin.png');
  assert.equal(buildPageArchivePath('001-one-pumpkin.svg'), 'pages/001-one-pumpkin.png');
  assert.equal(buildPdfFileName('Winter Animals', 3), 'Winter-Animals-v3.pdf');
  assert.equal(buildPdfArchivePath('Winter-Animals-v3.pdf'), 'Winter-Animals-v3.pdf');
  assert.equal(buildExportArchivePath('001-one-pumpkin.svg'), 'svg/001-one-pumpkin.svg');
  assert.equal(buildExportFileName(2, subjectRecord, { variantNumber: 2 }, 'all'), '002-one-pumpkin-v02.svg');
});

test('builds a ZIP delivery with matched folders and a book PDF', () => {
  const entries = buildExportArchiveEntries([{
    svgPath: 'svg/001-one-pumpkin.svg',
    pagePath: 'pages/001-one-pumpkin.png',
    svgBytes: Buffer.from('<svg />'),
    pageBytes: Buffer.from('png'),
  }]);
  entries['book-v1.pdf'] = Buffer.from('%PDF-1.4');
  const archive = unzipSync(Buffer.from(zipSync(entries)));

  assert.deepEqual(Object.keys(archive).sort(), ['book-v1.pdf', 'pages/001-one-pumpkin.png', 'svg/001-one-pumpkin.svg']);
  assert.equal(Buffer.from(archive['svg/001-one-pumpkin.svg']).toString(), '<svg />');
  assert.equal(Buffer.from(archive['pages/001-one-pumpkin.png']).toString(), 'png');
  assert.equal(Buffer.from(archive['book-v1.pdf']).toString(), '%PDF-1.4');
});
