import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { STORAGE_ROOT } from './config';
import { bookStoragePath, fileExists, removeStoragePath, writeStorageFile } from './storage';

const bookId = `storage-test-${randomUUID()}`;
const bookPath = bookStoragePath(bookId);

test('removes the complete book asset tree, including generated images and exports', async () => {
  await writeStorageFile(path.join(bookPath, 'imports', 'source.csv'), 'subject');
  await writeStorageFile(path.join(bookPath, 'batches', 'batch-1', 'candidates', 'candidate-1', 'original.png'), Buffer.from('original'));
  await writeStorageFile(path.join(bookPath, 'batches', 'batch-1', 'candidates', 'candidate-1', 'normalized-1.png'), Buffer.from('normalized'));
  await writeStorageFile(path.join(bookPath, 'exports', 'book-v1.zip'), Buffer.from('zip'));

  await removeStoragePath(bookPath);

  assert.equal(await fileExists(bookPath), false);
});

test('refuses to remove a path outside the configured storage root', async () => {
  await assert.rejects(removeStoragePath(path.join(STORAGE_ROOT, '..', 'outside-book')), /outside the configured root/);
});

test.after(async () => {
  await fs.rm(bookPath, { recursive: true, force: true });
});
