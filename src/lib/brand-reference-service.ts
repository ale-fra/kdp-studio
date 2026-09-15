import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { prisma } from './prisma';
import { brandReferenceStoragePath, removeStorageObject, writeStorageFile } from './storage';

export const MAX_BRAND_REFERENCE_BYTES = 50 * 1024 * 1024;
export const BRAND_REFERENCE_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const referenceSelect = {
  id: true,
  brandId: true,
  storagePath: true,
  originalName: true,
  contentType: true,
  width: true,
  height: true,
  bytes: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type BrandReference = {
  id: string;
  brandId: string;
  storagePath: string;
  originalName: string;
  contentType: string;
  width: number;
  height: number;
  bytes: number;
  position: number;
  createdAt: Date;
  updatedAt: Date;
};

function safeOriginalName(value: string) {
  const name = value.split(/[\\/]/).pop()?.trim() || 'reference-cover';
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 160) || 'reference-cover';
}

function imageFormat(format: string | undefined) {
  if (format === 'png') return { contentType: 'image/png', extension: 'png' };
  if (format === 'jpeg' || format === 'jpg') return { contentType: 'image/jpeg', extension: 'jpg' };
  if (format === 'webp') return { contentType: 'image/webp', extension: 'webp' };
  throw new Error('Reference covers must be PNG, JPEG or WebP images.');
}

export async function listBrandReferences(brandId: string) {
  return prisma.kdpBrandReference.findMany({
    where: { brandId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: referenceSelect,
  });
}

export async function getBrandReference(brandId: string, referenceId: string) {
  return prisma.kdpBrandReference.findFirst({
    where: { id: referenceId, brandId },
    select: referenceSelect,
  });
}

export async function createBrandReference(
  brandId: string,
  input: { originalName: string; buffer: Buffer },
) {
  const brand = await prisma.kdpBrand.findUnique({ where: { id: brandId }, select: { id: true } });
  if (!brand) throw new Error('Brand not found.');
  if (!input.buffer.byteLength) throw new Error('Reference cover is empty.');
  if (input.buffer.byteLength > MAX_BRAND_REFERENCE_BYTES) {
    throw new Error('Reference cover must be 50 MB or smaller.');
  }

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(input.buffer, { failOn: 'error' }).metadata();
  } catch {
    throw new Error('Reference cover is not a readable image.');
  }
  const format = imageFormat(metadata.format);
  if (!metadata.width || !metadata.height) throw new Error('Reference cover has no readable dimensions.');

  const lastReference = await prisma.kdpBrandReference.findFirst({
    where: { brandId },
    orderBy: { position: 'desc' },
    select: { position: true },
  });
  const referenceId = randomUUID();
  const storagePath = brandReferenceStoragePath(brandId, referenceId, format.extension);
  await writeStorageFile(storagePath, input.buffer, format.contentType);

  try {
    const created = await prisma.kdpBrandReference.create({
      data: {
        id: referenceId,
        brandId,
        storagePath,
        originalName: safeOriginalName(input.originalName),
        contentType: format.contentType,
        width: metadata.width,
        height: metadata.height,
        bytes: input.buffer.byteLength,
        position: (lastReference?.position ?? -1) + 1,
      },
      select: referenceSelect,
    });
    await prisma.kdpBrand.update({ where: { id: brandId }, data: { coverStylePrompt: null, coverStyleGeneratedAt: null } });
    return created;
  } catch (error) {
    await removeStorageObject(storagePath).catch(() => undefined);
    throw error;
  }
}

export async function deleteBrandReference(brandId: string, referenceId: string) {
  const reference = await getBrandReference(brandId, referenceId);
  if (!reference) throw new Error('Reference cover not found.');

  await prisma.kdpBrandReference.delete({ where: { id: reference.id } });
  await prisma.kdpBrand.update({ where: { id: brandId }, data: { coverStylePrompt: null, coverStyleGeneratedAt: null } });
  await removeStorageObject(reference.storagePath).catch(() => undefined);
}
