import fs from 'node:fs/promises';
import path from 'node:path';
import { STORAGE_ROOT, slugify } from './config';

export async function ensureStorage() {
  await fs.mkdir(STORAGE_ROOT, { recursive: true });
  return STORAGE_ROOT;
}

export function bookStoragePath(bookId: string) {
  return path.join(STORAGE_ROOT, 'books', bookId);
}

export function bookStoragePaths(bookId: string, storedPath?: string | null) {
  return [...new Set([bookStoragePath(bookId), storedPath].filter((value): value is string => Boolean(value)).map((value) => path.resolve(value)))];
}

export function importStoragePath(bookId: string, importId: string) {
  return path.join(bookStoragePath(bookId), 'imports', importId);
}

export function batchStoragePath(bookId: string, batchId: string) {
  return path.join(bookStoragePath(bookId), 'batches', batchId);
}

export function candidateStoragePath(bookId: string, batchId: string, position: number, slug: string, candidateId: string) {
  return path.join(batchStoragePath(bookId, batchId), 'candidates', `${String(position).padStart(3, '0')}-${slugify(slug)}`, candidateId);
}

export function exportStoragePath(bookId: string) {
  return path.join(bookStoragePath(bookId), 'exports');
}

export async function writeStorageFile(filePath: string, contents: Uint8Array | string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, contents);
  return filePath;
}

export async function readStorageFile(filePath: string) {
  return fs.readFile(filePath);
}

export async function fileExists(filePath: string | null | undefined) {
  if (!filePath) return false;
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function removeStoragePath(storagePath: string) {
  const root = path.resolve(STORAGE_ROOT);
  const target = path.resolve(storagePath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Refusing to remove storage outside the configured root.');
  await fs.rm(storagePath, { recursive: true, force: true });
}

export function safeDownloadName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'download.zip';
}
