import assert from 'node:assert/strict';
import test from 'node:test';
import { bookPreviewImageUrl, coverDownloadFilename, coverImageUrl, isReadyCoverSource, mapCoverSources, normalizeCoverSourceCandidateIds } from './cover-service';

test('accepts only succeeded same-book candidates with an SVG', () => {
  assert.equal(isReadyCoverSource({ status: 'succeeded', normalizedPath: 'books/a/x.svg', subjectBookId: 'book-1' }, 'book-1'), true);
  assert.equal(isReadyCoverSource({ status: 'vectorizing', normalizedPath: null, subjectBookId: 'book-1' }, 'book-1'), false);
  assert.equal(isReadyCoverSource({ status: 'succeeded', normalizedPath: 'books/a/x.svg', subjectBookId: 'book-2' }, 'book-1'), false);
});

test('dedupes cover sources and preserves requested order', () => {
  assert.deepEqual(
    normalizeCoverSourceCandidateIds(['b', 'a', 'b', 'c'], ['a', 'b', 'c']),
    ['b', 'a', 'c'],
  );
});

test('rejects non-ready ids in the requested list', () => {
  assert.throws(() => normalizeCoverSourceCandidateIds(['missing'], ['a']), /ready/);
});

test('cover image URL is empty until a PNG exists', () => {
  assert.equal(coverImageUrl({ id: 'c1', status: 'queued', outputPath: null }), null);
  assert.match(coverImageUrl({ id: 'c1', status: 'succeeded', outputPath: 'covers/c1.png', updatedAt: new Date('2026-09-15T00:00:00Z') }) || '', /\/api\/cover-candidates\/c1\/image/);
});

test('download filename uses the short id unless the cover is selected', () => {
  assert.equal(coverDownloadFilename({ bookTitle: 'Easy Winter!', coverId: 'abcdef123456', selected: true }), 'easy-winter-cover.png');
  assert.equal(coverDownloadFilename({ bookTitle: 'Easy Winter!', coverId: 'abcdef123456', selected: false }), 'easy-winter-cover-abcdef12.png');
});

test('home preview prefers the selected cover over an interior image', () => {
  const interior = { id: 'int-1', status: 'succeeded', normalizedPath: 'x.svg', vectorizationInputPath: null };
  const cover = { id: 'cov-1', status: 'succeeded', outputPath: 'covers/cov-1.png', updatedAt: '2026-09-15' };
  assert.match(bookPreviewImageUrl({ selectedCover: cover, interiorPreview: interior }) || '', /cover-candidates\/cov-1/);
  assert.match(bookPreviewImageUrl({ selectedCover: null, interiorPreview: interior }) || '', /candidates\/int-1/);
  assert.equal(bookPreviewImageUrl({ selectedCover: { ...cover, outputPath: null }, interiorPreview: interior })?.includes('int-1'), true);
});

test('maps cover sources in working-set order and drops missing rows', () => {
  const mapped = mapCoverSources([
    { id: 'b', subjectId: 's2', subjectName: 'Owl', imageUrl: '/b' },
    { id: 'a', subjectId: 's1', subjectName: 'Pumpkin', imageUrl: '/a' },
  ], ['a', 'missing', 'b']);
  assert.deepEqual(mapped.map((row) => row.candidateId), ['a', 'b']);
});
