import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import path from 'node:path/posix';
import { STORAGE_PREFIX, slugify } from './config';

export type StorageObject = {
  buffer: Buffer;
  contentType?: string;
  contentLength?: number;
};

export type ObjectStorage = {
  ensureBucket(): Promise<void>;
  put(key: string, contents: Uint8Array | string, contentType?: string): Promise<void>;
  get(key: string): Promise<StorageObject>;
  head(key: string): Promise<{ contentType?: string; contentLength?: number }>;
  removeObject(key: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
};

/** Backwards-compatible test name; production code depends on ObjectStorage. */
export type StorageBackend = ObjectStorage;

type StorageConfig = {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

let testBackend: StorageBackend | null = null;
let s3Backend: StorageBackend | null = null;

function requiredStorageValue(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for MinIO storage.`);
  return value;
}

function booleanValue(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function storageConfig(): StorageConfig {
  return {
    endpoint: requiredStorageValue('KDP_STORAGE_ENDPOINT'),
    bucket: requiredStorageValue('KDP_STORAGE_BUCKET'),
    region: process.env.KDP_STORAGE_REGION?.trim() || 'us-east-1',
    accessKeyId: requiredStorageValue('KDP_STORAGE_ACCESS_KEY'),
    secretAccessKey: requiredStorageValue('KDP_STORAGE_SECRET_KEY'),
    forcePathStyle: booleanValue(process.env.KDP_STORAGE_FORCE_PATH_STYLE, true),
  };
}

function configuredBackend() {
  if (testBackend) return testBackend;
  if (s3Backend) return s3Backend;

  const config = storageConfig();
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  s3Backend = createS3Backend(client, config.bucket);
  return s3Backend;
}

function assertStorageKey(key: string) {
  const normalized = key.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').some((part) => part === '..' || part === '.')) {
    throw new Error('Invalid object-storage key.');
  }
  if (!normalized.startsWith(`${STORAGE_PREFIX}/`) && normalized !== STORAGE_PREFIX) {
    throw new Error('Object-storage key is outside the configured application prefix.');
  }
  return normalized;
}

function assertStoragePrefix(prefix: string) {
  const normalized = assertStorageKey(prefix).replace(/\/+$/, '');
  if (!normalized || normalized === STORAGE_PREFIX) throw new Error('Refusing to remove the complete storage bucket.');
  return normalized;
}

async function bodyToBuffer(body: unknown) {
  if (!body) throw new Error('Object storage returned an empty body.');
  const stream = body as {
    transformToByteArray?: () => Promise<Uint8Array>;
    [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
  };
  if (typeof stream.transformToByteArray === 'function') return Buffer.from(await stream.transformToByteArray());
  if (typeof stream[Symbol.asyncIterator] === 'function') {
    const chunks: Buffer[] = [];
    for await (const chunk of stream as AsyncIterable<Uint8Array | string>) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
  throw new Error('Object storage returned an unreadable body.');
}

function createS3Backend(client: S3Client, bucket: string): StorageBackend {
  return {
    async ensureBucket() {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    },
    async put(key, contents, contentType) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: assertStorageKey(key),
        Body: contents,
        ...(contentType ? { ContentType: contentType } : {}),
      }));
    },
    async get(key) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: assertStorageKey(key) }));
      return {
        buffer: await bodyToBuffer(result.Body),
        contentType: result.ContentType,
        contentLength: result.ContentLength,
      };
    },
    async head(key) {
      const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: assertStorageKey(key) }));
      return { contentType: result.ContentType, contentLength: result.ContentLength };
    },
    async removeObject(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: assertStorageKey(key) }));
    },
    async removePrefix(prefix) {
      const safePrefix = `${assertStoragePrefix(prefix)}/`;
      let continuationToken: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: safePrefix, ContinuationToken: continuationToken }));
        const keys = (page.Contents || []).map((item) => item.Key).filter((key): key is string => Boolean(key));
        if (keys.length) {
          await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
        }
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (continuationToken);
    },
  };
}

export function setStorageBackendForTests(backend: StorageBackend | null) {
  testBackend = backend;
  if (backend) s3Backend = null;
}

export function joinStorageKey(...parts: string[]) {
  return path.join(...parts.map((part) => part.replaceAll('\\', '/')));
}

export async function ensureStorage() {
  await configuredBackend().ensureBucket();
  return process.env.KDP_STORAGE_BUCKET?.trim() || '';
}

export function bookStoragePath(bookId: string) {
  return joinStorageKey(STORAGE_PREFIX, 'books', bookId);
}

export function brandStoragePath(brandId: string) {
  return joinStorageKey(STORAGE_PREFIX, 'brands', brandId);
}

export function brandReferenceStoragePath(brandId: string, referenceId: string, extension = 'bin') {
  return joinStorageKey(brandStoragePath(brandId), 'references', `${referenceId}.${extension}`);
}

export function coverStoragePath(bookId: string, coverCandidateId: string) {
  return joinStorageKey(bookStoragePath(bookId), 'covers', `${coverCandidateId}.png`);
}

export function bookStoragePaths(bookId: string, storedPath?: string | null) {
  const canonical = bookStoragePath(bookId);
  const paths = [canonical, stagingBookStoragePath(bookId)];
  if (storedPath && (storedPath === canonical || storedPath.startsWith(`${canonical}/`))) paths.push(storedPath);
  return [...new Set(paths)];
}

export function importStoragePath(bookId: string, importId: string) {
  return joinStorageKey(bookStoragePath(bookId), 'imports', importId);
}

export function batchStoragePath(bookId: string, batchId: string) {
  return joinStorageKey(bookStoragePath(bookId), 'batches', batchId);
}

export function candidateStoragePath(bookId: string, batchId: string, position: number, slug: string, candidateId: string) {
  return joinStorageKey(batchStoragePath(bookId, batchId), 'candidates', `${String(position).padStart(3, '0')}-${slugify(slug)}`, candidateId);
}

export function stagingStoragePath(bookId: string, batchId: string, candidateId: string, extension = 'png') {
  return joinStorageKey(STORAGE_PREFIX, 'staging', bookId, batchId, candidateId, `input.${extension}`);
}

export function stagingBookStoragePath(bookId: string) {
  return joinStorageKey(STORAGE_PREFIX, 'staging', bookId);
}

export function exportStoragePath(bookId: string) {
  return joinStorageKey(bookStoragePath(bookId), 'exports');
}

export async function writeStorageFile(key: string, contents: Uint8Array | string, contentType?: string) {
  const safeKey = assertStorageKey(key);
  await configuredBackend().put(safeKey, contents, contentType);
  return safeKey;
}

export async function readStorageFile(key: string) {
  return (await configuredBackend().get(assertStorageKey(key))).buffer;
}

export async function readStorageObject(key: string) {
  return configuredBackend().get(assertStorageKey(key));
}

export async function fileExists(key: string | null | undefined) {
  if (!key) return false;
  try {
    await configuredBackend().head(assertStorageKey(key));
    return true;
  } catch {
    return false;
  }
}

export async function removeStorageObject(key: string) {
  await configuredBackend().removeObject(assertStorageKey(key));
}

export async function removeStoragePrefix(prefix: string) {
  await configuredBackend().removePrefix(assertStoragePrefix(prefix));
}

export function safeDownloadName(value: string, fallback = 'download.zip') {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || fallback;
}
