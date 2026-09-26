import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ApiError, idempotent } from './api';
import { prisma } from './prisma';
import { getMaze, listMazes, mazeAsset, saveMaze } from './maze-service';
import { assertSafeMazeSvg } from './maze-svg';
import { INITIAL_MAZE_SETTINGS, mazeSettingsSchema, mazeSvgWithSolution, saveMazeSchema } from './maze/settings';
import { bookStoragePath, setStorageBackendForTests, type StorageBackend } from './storage';

const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><circle cx="200" cy="200" r="180" fill="black"/></svg>';
const output = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" data-artwork="native-svg" data-unique="true"><image id="source-artwork" href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}"/><g id="solution" display="none"><polyline points="10,10 390,390"/></g></svg>`;
const report = { ok: true as const, uniquePath: true as const, message: 'Unique path.', corridorWidth: 18, cells: 100, bridges: 0, leftOut: 0, outlineTraced: false };

test('maze snapshots accept the full settings and reject invalid saves', () => {
  assert.equal(mazeSettingsSchema.parse({ ...INITIAL_MAZE_SETTINGS, startLabel: '<GO>', finishLabel: '', seed: 4294967295 }).startLabel, '<GO>');
  for (const patch of [{ seed: -1 }, { corridorsAcross: 33 }, { startLabel: 'x'.repeat(25) }, { startColor: 'red" onclick="bad' }, { startPosition: { x: Infinity, y: 0 } }]) assert.equal(mazeSettingsSchema.safeParse({ ...INITIAL_MAZE_SETTINGS, ...patch }).success, false);
  assert.equal(saveMazeSchema.safeParse({ bookId: randomUUID(), mazeId: randomUUID(), title: 'Maze', sourceName: 'circle.svg', settings: INITIAL_MAZE_SETTINGS, report, sourceSvg: source, svg: output }).success, false, 'a revision requires the expected current version');
  const solution = mazeSvgWithSolution(output, true);
  assert.ok(solution.includes('id="solution" display="inline"'));
  assert.equal(mazeSvgWithSolution(solution, false), output, 'solution visibility is reversible without changing artwork');
});

test('maze SVG validation preserves native artwork, definitions and embedded vectors', () => {
  assert.doesNotThrow(() => assertSafeMazeSvg(output, true));
  for (const file of ['strawberry.svg', 'styled-line-art.svg']) assert.doesNotThrow(() => assertSafeMazeSvg(readFileSync(`test/fixtures/maze/${file}`, 'utf8')));
  const withMetadata = source.replace('<circle', '<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata><circle');
  assert.doesNotThrow(() => assertSafeMazeSvg(withMetadata));
  const embeddedFont = source.replace('<circle', '<style>@font-face { font-family: Local; src: url(data:font/woff2;base64,AAAB); }</style><circle');
  assert.doesNotThrow(() => assertSafeMazeSvg(embeddedFont));
});

test('maze SVG validation rejects active content, remote references, nested attacks and preview handles', () => {
  const unsafe = [
    source.replace('<circle', '<script>alert(1)</script><circle'),
    source.replace('<circle', '<circle onclick="alert(1)"'),
    source.replace('<circle', '<image href="https://example.com/tracker"/><circle'),
    source.replace('<circle', '<style>@import "https://example.com/a.css";</style><circle'),
    source.replace('<circle', '<style>path { fill: url(https://example.com/p.svg); }</style><circle'),
    source.replace('<circle', '<style>path { fill: u\\72l(https://example.com/p.svg); }</style><circle'),
    source.replace('<circle', '<g id="opening-choices"/><circle'),
    source.replace('<circle', '<foreignObject/><circle'),
    source.replace('<circle', '<image href="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Cscript%3Eevil()%3C%2Fscript%3E%3C%2Fsvg%3E"/><circle'),
    '<svg xmlns="http://www.w3.org/2000/svg"><path></svg>',
    '<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>',
  ];
  for (const svg of unsafe) assert.throws(() => assertSafeMazeSvg(svg), error => error instanceof ApiError && error.status === 400);
  assert.throws(() => assertSafeMazeSvg(source, true), error => error instanceof ApiError && error.status === 400);
});

test('PostgreSQL maze versions: rollback-only persistence, replay, conflict and storage failure', { skip: process.env.KDP_API_DB_TEST !== '1' }, async t => {
  t.after(() => prisma.$disconnect());
  const objects = new Map<string, Buffer>();
  let failSolution = false;
  const backend = {
    get: async (key: string) => { const buffer = objects.get(key); if (!buffer) throw new Error('Missing test asset'); return { buffer, contentType: 'image/svg+xml' }; },
    put: async (key: string, buffer: Uint8Array | string) => { if (failSolution && key.endsWith('/solution.svg')) throw new Error('Simulated storage failure'); objects.set(key, Buffer.from(buffer)); },
    removePrefix: async (prefix: string) => { for (const key of objects.keys()) if (key.startsWith(prefix + '/')) objects.delete(key); },
  } as unknown as StorageBackend;
  setStorageBackendForTests(backend);
  const rollback = new Error('Intentional maze regression rollback');
  const actualTransaction = prisma.$transaction.bind(prisma);
  try {
    await actualTransaction(async tx => {
      const bookId = randomUUID();
      await tx.kdpBook.create({ data: { id: bookId, title: `Maze QA rollback ${bookId}`, globalDirections: '', storagePath: bookStoragePath(bookId) } });
      const input = { bookId, title: 'Circle maze', sourceName: 'circle.svg', settings: INITIAL_MAZE_SETTINGS, report, sourceSvg: source, svg: output };
      const first = await saveMaze(input, tx);
      assert.equal(first.latestVersion, 1);
      assert.equal(objects.size, 3);
      assert.equal(await tx.kdpCandidate.count({ where: { subject: { bookId } } }), 0, 'maze saves do not enqueue image generations or alter candidates');
      assert.equal(await tx.kdpSubject.count({ where: { bookId } }), 0);
      const snapshot = await getMaze(first.id, 1, tx);
      assert.equal(snapshot.sourceSvg, source);
      assert.deepEqual(snapshot.saved.settings, INITIAL_MAZE_SETTINGS);
      assert.equal((await mazeAsset(first.id, 1, 'puzzle', tx)).buffer.toString(), output);
      assert.ok((await mazeAsset(first.id, 1, 'solution', tx)).buffer.toString().includes('display="inline"'));
      const second = await saveMaze({ ...input, mazeId: first.id, expectedVersion: 1, title: 'Circle revised', settings: { ...INITIAL_MAZE_SETTINGS, seed: 2, startPosition: { x: 10, y: 20 } } }, tx);
      assert.equal(second.latestVersion, 2);
      assert.equal((await getMaze(first.id, 1, tx)).saved.title, 'Circle maze');
      assert.equal((await getMaze(first.id, undefined, tx)).saved.title, 'Circle revised');
      assert.equal(objects.size, 6);
      const listed = await listMazes(new URL(`http://test/api/mazes?bookId=${bookId}`), tx);
      assert.equal(listed.items[0].versions[0].version, 2);
      assert.equal('sourcePath' in listed.items[0], false);
      assert.equal('sourceSvg' in listed.items[0], false);
      await assert.rejects(saveMaze({ ...input, mazeId: first.id, expectedVersion: 1 }, tx), error => error instanceof ApiError && error.code === 'MAZE_CHANGED');
      const otherId = randomUUID();
      await tx.kdpBook.create({ data: { id: otherId, title: 'Other rollback fixture', globalDirections: '', storagePath: bookStoragePath(otherId) } });
      await assert.rejects(saveMaze({ ...input, bookId: otherId, mazeId: first.id, expectedVersion: 2 }, tx), error => error instanceof ApiError && error.status === 404);
      await assert.rejects(saveMaze({ ...input, sourceCandidateId: randomUUID() }, tx), error => error instanceof ApiError && error.code === 'SOURCE_NOT_FOUND');
      failSolution = true;
      await assert.rejects(saveMaze({ ...input, mazeId: first.id, expectedVersion: 2 }, tx), /Simulated storage failure/);
      failSolution = false;
      assert.equal(objects.size, 6, 'failed writes clean only their own attempt');
      assert.equal(await tx.kdpMazeVersion.count({ where: { mazeId: first.id } }), 2);

      // Exercise the normal idempotency contract in this same invisible transaction.
      const target = prisma as unknown as Record<string, unknown>;
      const originalTransaction = target.$transaction;
      target.$transaction = (action: (value: typeof tx) => Promise<unknown>) => action(tx);
      try {
        const request = new Request('http://test/api/mazes', { method: 'POST', headers: { 'Idempotency-Key': randomUUID() } });
        const replayInput = { ...input, mazeId: first.id, expectedVersion: 2 };
        const saved = await idempotent(request, 'test:maze:save', replayInput, db => saveMaze(replayInput, db));
        const replayed = await idempotent(request, 'test:maze:save', replayInput, db => saveMaze(replayInput, db));
        assert.equal(saved.saved.id, replayed.saved.id);
        assert.equal(await tx.kdpMazeVersion.count({ where: { mazeId: first.id } }), 3);
        assert.equal(objects.size, 9);
      } finally { target.$transaction = originalTransaction; }
      await tx.kdpBook.update({ where: { id: bookId }, data: { status: 'deleting' } });
      await assert.rejects(saveMaze(input, tx), error => error instanceof ApiError && error.code === 'BOOK_INACTIVE');
      assert.ok([...objects.keys()].every(key => key.startsWith(bookStoragePath(bookId) + '/mazes/')), 'all maze assets belong to the normal whole-book cleanup prefix');
      await tx.kdpBook.delete({ where: { id: bookId } });
      assert.equal(await tx.kdpMaze.count({ where: { bookId } }), 0, 'book removal cascades to its mazes');
      assert.equal(await tx.kdpMazeVersion.count({ where: { mazeId: first.id } }), 0, 'book removal cascades to every maze version');
      throw rollback;
    }, { timeout: 60_000 });
  } catch (error) { if (error !== rollback) throw error; }
  finally { setStorageBackendForTests(null); }
});
