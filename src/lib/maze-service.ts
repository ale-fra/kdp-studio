import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { activeBook, ApiError, jsonValue, transaction, type Database } from './api';
import { prisma } from './prisma';
import { bookStoragePath, joinStorageKey, readStorageFile, removeStoragePrefix, writeStorageFile } from './storage';
import { MAZE_ENGINE_VERSION, mazeSvgWithSolution, saveMazeSchema, type SaveMazeInput } from './maze/settings';
import { assertSafeMazeSvg } from './maze-svg';

const versionSelect = { id: true, version: true, title: true, sourceName: true, sourceCandidateId: true, engineVersion: true, settings: true, report: true, createdAt: true } satisfies Prisma.KdpMazeVersionSelect;
const uuid = z.string().uuid();
export function mazeAssetUrl(mazeId: string, version: number, kind = 'puzzle') {
  return `/api/mazes/${mazeId}/versions/${version}/asset?kind=${kind}`;
}

export async function saveMaze(value: SaveMazeInput, db: Database = prisma) {
  const input = saveMazeSchema.parse(value);
  assertSafeMazeSvg(input.sourceSvg);
  assertSafeMazeSvg(input.svg, true);
  const mazeId = input.mazeId || randomUUID();
  const versionId = randomUUID();
  const prefix = joinStorageKey(bookStoragePath(input.bookId), 'mazes', mazeId, versionId);
  let wroteAssets = false;
  try {
    return await transaction(db, async tx => {
      await activeBook(tx, input.bookId, true);
      const existing = input.mazeId ? await tx.kdpMaze.findFirst({ where: { id: mazeId, bookId: input.bookId }, include: { versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } } } }) : null;
      if (input.mazeId && !existing) throw new ApiError(404, 'MAZE_NOT_FOUND', 'Maze not found in this book.');
      if (existing && existing.versions[0]?.version !== input.expectedVersion) throw new ApiError(409, 'MAZE_CHANGED', 'A newer version was saved. Reopen the maze before saving your changes, or save a copy.');
      if (input.sourceCandidateId && !await tx.kdpCandidate.findFirst({ where: { id: input.sourceCandidateId, subject: { bookId: input.bookId }, status: 'succeeded', normalizedPath: { not: null } }, select: { id: true } })) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Source image not found in this book.');
      const version = (existing?.versions[0]?.version || 0) + 1;
      const sourcePath = joinStorageKey(prefix, 'source.svg');
      const puzzlePath = joinStorageKey(prefix, 'puzzle.svg');
      const solutionPath = joinStorageKey(prefix, 'solution.svg');
      // A version is visible only after all three immutable assets are durable.
      wroteAssets = true;
      await writeStorageFile(sourcePath, input.sourceSvg, 'image/svg+xml');
      await writeStorageFile(puzzlePath, mazeSvgWithSolution(input.svg, false), 'image/svg+xml');
      await writeStorageFile(solutionPath, mazeSvgWithSolution(input.svg, true), 'image/svg+xml');
      if (!existing) await tx.kdpMaze.create({ data: { id: mazeId, bookId: input.bookId, title: input.title } });
      else await tx.kdpMaze.update({ where: { id: mazeId }, data: { title: input.title } });
      const saved = await tx.kdpMazeVersion.create({ data: {
        id: versionId, mazeId, version, title: input.title, sourceName: input.sourceName,
        sourceCandidateId: input.sourceCandidateId || null, engineVersion: MAZE_ENGINE_VERSION,
        settings: jsonValue(input.settings), report: jsonValue(input.report), sourcePath, puzzlePath, solutionPath,
      }, select: versionSelect });
      await tx.kdpBook.update({ where: { id: input.bookId }, data: { lastActivityAt: new Date(), readVersion: { increment: 1 } } });
      return { id: mazeId, bookId: input.bookId, title: input.title, latestVersion: version, saved };
    });
  } catch (error) {
    // Only this attempted version owns the prefix; earlier versions are untouched.
    if (wroteAssets) await removeStoragePrefix(prefix).catch(() => {});
    throw error;
  }
}

export async function listMazes(url: URL, db: Database = prisma) {
  const bookId = url.searchParams.get('bookId');
  const cursor = url.searchParams.get('cursor');
  if (bookId) uuid.parse(bookId);
  if (cursor) uuid.parse(cursor);
  const rows = await db.kdpMaze.findMany({ where: { ...(bookId ? { bookId } : {}), book: { status: 'active' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 21,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, bookId: true, title: true, updatedAt: true, book: { select: { title: true } },
      versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true, sourceName: true, createdAt: true } } },
  });
  return { items: rows.slice(0, 20).map(row => ({ ...row, imageUrl: mazeAssetUrl(row.id, row.versions[0].version) })), nextCursor: rows.length > 20 ? rows[19].id : null };
}

export async function getMaze(mazeId: string, version?: number, db: Database = prisma) {
  uuid.parse(mazeId);
  const maze = await db.kdpMaze.findFirst({ where: { id: mazeId, book: { status: 'active' } }, select: { id: true, title: true, bookId: true, book: { select: { title: true } }, versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } } } });
  if (!maze) throw new ApiError(404, 'MAZE_NOT_FOUND', 'Maze not found.');
  const selected = version ?? maze.versions[0].version;
  const saved = await db.kdpMazeVersion.findUnique({ where: { mazeId_version: { mazeId, version: selected } }, select: { ...versionSelect, sourcePath: true } });
  if (!saved) throw new ApiError(404, 'MAZE_VERSION_NOT_FOUND', 'Maze version not found.');
  const { sourcePath, ...snapshot } = saved;
  const { versions, ...summary } = maze;
  return { ...summary, latestVersion: versions[0].version, saved: snapshot, sourceSvg: (await readStorageFile(sourcePath)).toString('utf8') };
}

export async function mazeAsset(mazeId: string, version: number, kind: 'source' | 'puzzle' | 'solution', db: Database = prisma) {
  uuid.parse(mazeId);
  const row = await db.kdpMazeVersion.findFirst({ where: { mazeId, version, maze: { book: { status: 'active' } } }, select: { title: true, sourcePath: true, puzzlePath: true, solutionPath: true } });
  if (!row) throw new ApiError(404, 'MAZE_VERSION_NOT_FOUND', 'Maze version not found.');
  return { title: row.title, buffer: await readStorageFile(row[`${kind}Path`]) };
}

export async function listMazeSources(url: URL, db: Database = prisma) {
  const bookId = uuid.parse(url.searchParams.get('bookId'));
  await activeBook(db, bookId);
  const cursor = url.searchParams.get('cursor');
  if (cursor) uuid.parse(cursor);
  const rows = await db.kdpCandidate.findMany({ where: { subject: { bookId }, status: 'succeeded', normalizedPath: { not: null } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 25, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, variantNumber: true, model: true, subject: { select: { normalizedName: true } }, finalSelection: { select: { id: true } } },
  });
  return { items: rows.slice(0, 24).map(row => ({ id: row.id, name: row.subject.normalizedName, model: row.model, variantNumber: row.variantNumber, final: Boolean(row.finalSelection), imageUrl: `/api/candidates/${row.id}/image` })), nextCursor: rows.length > 24 ? rows[23].id : null };
}
