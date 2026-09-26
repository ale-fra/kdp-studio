import { randomUUID } from 'node:crypto';
import { prisma } from './prisma';
import { jsonValue } from './api';
import { coverDefaultsSchema, coverLayoutSchema, type CoverLayout } from './cover-design';

export const COVER_UNITS = ['in', 'cm', 'mm', 'px'] as const;
export type CoverUnit = (typeof COVER_UNITS)[number];

export const DEFAULT_BRAND_COVER_SPEC = {
  coverWidth: 8.5,
  coverHeight: 11,
  coverUnit: 'in' as CoverUnit,
  safeMarginTop: 0.3,
  safeMarginRight: 0.3,
  safeMarginBottom: 0.3,
  safeMarginLeft: 0.3,
  safeMarginUnit: 'cm' as CoverUnit,
};

export type BrandInput = {
  coverDefaults?: { subtitle: string; footer: string; author: string };
  coverLayout?: CoverLayout;
  name: string;
  description?: string | null;
  artDirectorPrompt: string;
  coverWidth?: number | string | null;
  coverHeight?: number | string | null;
  coverUnit?: string | null;
  safeMarginTop?: number | string | null;
  safeMarginRight?: number | string | null;
  safeMarginBottom?: number | string | null;
  safeMarginLeft?: number | string | null;
  safeMarginUnit?: string | null;
  coverStylePrompt?: string | null;
};

const brandPublicSelect = {
  coverDefaults: true,
  coverLayout: true,
  id: true,
  name: true,
  description: true,
  artDirectorPrompt: true,
  coverWidth: true,
  coverHeight: true,
  coverUnit: true,
  safeMarginTop: true,
  safeMarginRight: true,
  safeMarginBottom: true,
  safeMarginLeft: true,
  safeMarginUnit: true,
  coverStylePrompt: true,
  coverStyleGeneratedAt: true,
  createdAt: true,
  updatedAt: true,
  references: {
    orderBy: { position: 'asc' as const },
    select: {
      id: true,
      originalName: true,
      contentType: true,
      width: true,
      height: true,
      bytes: true,
      position: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  _count: { select: { books: true } },
} as const;

function finiteNumber(value: number | string | null | undefined, fallback: number, field: string, allowZero = false) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || (allowZero ? parsed < 0 : parsed <= 0)) {
    throw new Error(`${field} must be a ${allowZero ? 'non-negative' : 'positive'} number.`);
  }
  return parsed;
}

function coverUnit(value: string | null | undefined, fallback: CoverUnit, field: string) {
  const normalized = (value || fallback).trim().toLowerCase();
  if (!(COVER_UNITS as readonly string[]).includes(normalized)) {
    throw new Error(`${field} must be one of: ${COVER_UNITS.join(', ')}.`);
  }
  return normalized as CoverUnit;
}

export function normalizeBrandInput(input: BrandInput) {
  const name = input.name.trim();
  const description = typeof input.description === 'string' ? input.description.trim() || null : input.description || null;
  const artDirectorPrompt = input.artDirectorPrompt.trim();
  if (!name) throw new Error('Brand name is required.');
  if (!artDirectorPrompt) throw new Error('Brand art direction is required.');
  return {
    name,
    ...(input.coverDefaults !== undefined ? { coverDefaults: jsonValue(coverDefaultsSchema.parse(input.coverDefaults)) } : {}),
    ...(input.coverLayout !== undefined ? { coverLayout: jsonValue(coverLayoutSchema.parse(input.coverLayout)) } : {}),
    description,
    artDirectorPrompt,
    coverWidth: finiteNumber(input.coverWidth, DEFAULT_BRAND_COVER_SPEC.coverWidth, 'Cover width'),
    coverHeight: finiteNumber(input.coverHeight, DEFAULT_BRAND_COVER_SPEC.coverHeight, 'Cover height'),
    coverUnit: coverUnit(input.coverUnit, DEFAULT_BRAND_COVER_SPEC.coverUnit, 'Cover unit'),
    safeMarginTop: finiteNumber(input.safeMarginTop, DEFAULT_BRAND_COVER_SPEC.safeMarginTop, 'Top safe margin', true),
    safeMarginRight: finiteNumber(input.safeMarginRight, DEFAULT_BRAND_COVER_SPEC.safeMarginRight, 'Right safe margin', true),
    safeMarginBottom: finiteNumber(input.safeMarginBottom, DEFAULT_BRAND_COVER_SPEC.safeMarginBottom, 'Bottom safe margin', true),
    safeMarginLeft: finiteNumber(input.safeMarginLeft, DEFAULT_BRAND_COVER_SPEC.safeMarginLeft, 'Left safe margin', true),
    safeMarginUnit: coverUnit(input.safeMarginUnit, DEFAULT_BRAND_COVER_SPEC.safeMarginUnit, 'Safe-margin unit'),
    ...(input.coverStylePrompt !== undefined ? { coverStylePrompt: typeof input.coverStylePrompt === 'string' ? input.coverStylePrompt.trim() || null : input.coverStylePrompt || null } : {}),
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

  const data = normalizeBrandInput({
    ...(input.coverDefaults !== undefined ? { coverDefaults: input.coverDefaults } : {}),
    ...(input.coverLayout !== undefined ? { coverLayout: input.coverLayout } : {}),
    name: input.name !== undefined ? input.name : current.name,
    description: input.description !== undefined ? input.description : current.description,
    artDirectorPrompt: input.artDirectorPrompt !== undefined ? input.artDirectorPrompt : current.artDirectorPrompt,
    coverWidth: input.coverWidth !== undefined ? input.coverWidth : current.coverWidth,
    coverHeight: input.coverHeight !== undefined ? input.coverHeight : current.coverHeight,
    coverUnit: input.coverUnit !== undefined ? input.coverUnit : current.coverUnit,
    safeMarginTop: input.safeMarginTop !== undefined ? input.safeMarginTop : current.safeMarginTop,
    safeMarginRight: input.safeMarginRight !== undefined ? input.safeMarginRight : current.safeMarginRight,
    safeMarginBottom: input.safeMarginBottom !== undefined ? input.safeMarginBottom : current.safeMarginBottom,
    safeMarginLeft: input.safeMarginLeft !== undefined ? input.safeMarginLeft : current.safeMarginLeft,
    safeMarginUnit: input.safeMarginUnit !== undefined ? input.safeMarginUnit : current.safeMarginUnit,
    coverStylePrompt: input.coverStylePrompt !== undefined ? input.coverStylePrompt : current.coverStylePrompt,
  });

  return prisma.kdpBrand.update({
    where: { id: brandId },
    data,
    select: brandPublicSelect,
  });
}
