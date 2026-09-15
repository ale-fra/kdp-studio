import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { brandReferenceStoragePath, brandStoragePath, bookStoragePath, coverStoragePath, fileExists, joinStorageKey, removeStoragePrefix, setStorageBackendForTests, type StorageBackend, writeStorageFile } from './storage';

class MemoryStorage implements StorageBackend {
  objects = new Map<string, { buffer: Buffer; contentType?: string }>();

  async ensureBucket() {}

  async put(key: string, contents: Uint8Array | string, contentType?: string) {
    this.objects.set(key, { buffer: Buffer.from(contents), contentType });
  }

  async get(key: string) {
    const object = this.objects.get(key);
    if (!object) throw new Error('NoSuchKey');
    return { buffer: Buffer.from(object.buffer), contentType: object.contentType, contentLength: object.buffer.length };
  }

  async head(key: string) {
    const object = this.objects.get(key);
    if (!object) throw new Error('NotFound');
    return { contentType: object.contentType, contentLength: object.buffer.length };
  }

  async removeObject(key: string) {
    this.objects.delete(key);
  }

  async removePrefix(prefix: string) {
    for (const key of this.objects.keys()) {
      if (key.startsWith(`${prefix}/`)) this.objects.delete(key);
    }
  }
}

const storage = new MemoryStorage();
setStorageBackendForTests(storage);

test('writes, reads and removes a complete book object prefix', async () => {
  const bookPath = bookStoragePath(`storage-test-${randomUUID()}`);
  const sourceKey = joinStorageKey(bookPath, 'imports', 'source.csv');
  const imageKey = joinStorageKey(bookPath, 'batches', 'batch-1', 'candidates', 'candidate-1', 'normalized.svg');
  const exportKey = joinStorageKey(bookPath, 'exports', 'book-v1.zip');

  await writeStorageFile(sourceKey, 'subject', 'text/csv');
  await writeStorageFile(imageKey, Buffer.from('<svg></svg>'), 'image/svg+xml');
  await writeStorageFile(exportKey, Buffer.from('zip'), 'application/zip');

  assert.equal(await fileExists(imageKey), true);
  await removeStoragePrefix(bookPath);
  assert.equal(await fileExists(sourceKey), false);
  assert.equal(await fileExists(imageKey), false);
  assert.equal(await fileExists(exportKey), false);
});

test('removes only the requested prefix and rejects unsafe prefixes', async () => {
  const firstBook = bookStoragePath(`storage-test-${randomUUID()}`);
  const secondBook = bookStoragePath(`storage-test-${randomUUID()}`);
  const firstKey = joinStorageKey(firstBook, 'asset.svg');
  const secondKey = joinStorageKey(secondBook, 'asset.svg');
  await writeStorageFile(firstKey, 'first');
  await writeStorageFile(secondKey, 'second');

  await removeStoragePrefix(firstBook);
  assert.equal(await fileExists(firstKey), false);
  assert.equal(await fileExists(secondKey), true);
  await assert.rejects(removeStoragePrefix('outside-prefix'), /outside the configured application prefix/);

  await removeStoragePrefix(secondBook);
});

test('keeps brand references under an isolated brand prefix', () => {
  const brandPath = brandStoragePath('brand-1');
  assert.equal(brandPath, 'kdp-image-studio/brands/brand-1');
  assert.equal(brandReferenceStoragePath('brand-1', 'reference-1', 'png'), 'kdp-image-studio/brands/brand-1/references/reference-1.png');
});

test('places cover PNGs under the book prefix so whole-book delete removes them', () => {
  const bookId = 'book-cover-path';
  const coverId = 'cover-1';
  const key = coverStoragePath(bookId, coverId);
  assert.equal(key, `${bookStoragePath(bookId)}/covers/${coverId}.png`);
  assert.ok(key.startsWith(`${bookStoragePath(bookId)}/`));
});

test.after(() => {
  setStorageBackendForTests(null);
});
