import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export type BrandInput = {
  name: string;
  artDirectorPrompt: string;
};

const brandPublicSelect = {
  id: true,
  name: true,
  artDirectorPrompt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { books: true } },
} as const;

export function normalizeBrandInput(input: BrandInput) {
  const name = input.name.trim();
  const artDirectorPrompt = input.artDirectorPrompt.trim();
  if (!name) throw new Error('Brand name is required.');
  if (!artDirectorPrompt) throw new Error('Brand art direction is required.');
  return {
    name,
    artDirectorPrompt,
  };
}

export async function listBrands() {
  return prisma.kdpBrand.findMany({
    orderBy: [{ name: 'asc' }],
    select: brandPublicSelect,
  });
}

export async function getBrand(brandId: string) {
  return prisma.kdpBrand.findUnique({
    where: { id: brandId },
    select: brandPublicSelect,
  });
}

export async function createBrand(input: BrandInput) {
  const data = normalizeBrandInput(input);
  return prisma.kdpBrand.create({
    data: { id: randomUUID(), ...data },
    select: brandPublicSelect,
  });
}

export async function updateBrand(brandId: string, input: Partial<BrandInput>) {
  const current = await prisma.kdpBrand.findUnique({ where: { id: brandId } });
  if (!current) throw new Error('Brand not found.');

  const data: Prisma.KdpBrandUpdateInput = {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.artDirectorPrompt !== undefined ? { artDirectorPrompt: input.artDirectorPrompt.trim() } : {}),
  };
  if (typeof data.name === 'string' && !data.name) throw new Error('Brand name is required.');
  if (typeof data.artDirectorPrompt === 'string' && !data.artDirectorPrompt) throw new Error('Brand art direction is required.');

  return prisma.kdpBrand.update({
    where: { id: brandId },
    data,
    select: brandPublicSelect,
  });
}
