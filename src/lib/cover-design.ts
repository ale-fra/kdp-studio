// Serializable cover contracts shared by the editor and server. No provider configuration.
import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color.');
const copy = z.string().max(500);
export const coverContentSchema = z.object({
  titleLines: z.array(z.string().min(1).max(120)).min(1).max(5),
  subtitle: copy, footer: copy, author: copy,
}).strict();
export const coverDefaultsSchema = z.object({ subtitle: copy, footer: copy, author: copy }).strict();
export const coverLayoutSchema = z.object({
  font: z.enum(['lato-black', 'lato-bold']).default('lato-black'),
  titleArea: z.number().min(0.18).max(0.42).default(0.28),
  footerArea: z.number().min(0.08).max(0.2).default(0.12),
  emphasisLine: z.number().int().min(0).max(4).default(1),
  emphasisScale: z.number().min(1).max(2).default(1.5),
  titleFill: color.default('#ffffff'), emphasisFill: color.default('#fff19a'),
  ink: color.default('#111111'), background: color.default('#fff9e9'),
  washBlue: color.default('#c9edf4'), washPeach: color.default('#ffe0cf'),
  washMint: color.default('#dff2df'), outline: z.number().min(0).max(0.012).default(0.006),
}).strict();
export const DEFAULT_COVER_LAYOUT = coverLayoutSchema.parse({});
export const coverSettingsSchema = z.object({
  mode: z.enum(['full', 'series']).default('full'),
  models: z.array(z.enum(['gpt-image-2', 'gpt-image-2.5-flare'])).min(1).max(2).refine((v) => new Set(v).size === v.length, 'Choose each model once.'),
  quality: z.enum(['low', 'medium', 'high']).default('high'),
  resolution: z.enum(['standard', 'large']).default('standard'),
  variantCount: z.number().int().min(1).max(5).default(1),
}).strict();
export const coverDesignSchema = z.object({
  content: coverContentSchema,
  settings: coverSettingsSchema,
  referenceIds: z.array(z.string().min(1).max(160)).min(1).max(6).refine((v) => new Set(v).size === v.length, 'Choose each reference once.'),
  brief: z.string().max(10_000).default(''),
  layout: coverLayoutSchema,
}).strict();
export type CoverContent = z.infer<typeof coverContentSchema>;
export type CoverDesign = z.infer<typeof coverDesignSchema>;
export type CoverLayout = z.infer<typeof coverLayoutSchema>;
export type CoverGeometry = {
  coverWidth: number; coverHeight: number; coverUnit: string;
  safeMarginTop: number; safeMarginRight: number; safeMarginBottom: number; safeMarginLeft: number; safeMarginUnit: string;
};
export type CoverAsset = { id: string; label: string; path: string; sha256: string; contentType: string; role: 'reference' | 'subject' };
export type CoverSnapshot = {
  version: 1; preparationId: string; contextHash: string; brandId: string; brandName: string;
  style: string; design: CoverDesign; geometry: CoverGeometry;
  requestedSize: string; inputs: CoverAsset[]; sourceCandidateId: string; sourceSubjectName: string;
  method: 'prepared' | 'fallback' | 'manual';
};
export type PreparedCover = { sourceCandidateId: string; sourceSubjectName: string; prompt: string; method: CoverSnapshot['method']; warning?: string; snapshot: CoverSnapshot };
export type CoverPreparation = { id: string; contextHash: string; design: CoverDesign; prompts: PreparedCover[] };

export function coverGeometry(brand: CoverGeometry): CoverGeometry {
  return Object.fromEntries(['coverWidth', 'coverHeight', 'coverUnit', 'safeMarginTop', 'safeMarginRight', 'safeMarginBottom', 'safeMarginLeft', 'safeMarginUnit'].map((key) => [key, brand[key as keyof CoverGeometry]])) as CoverGeometry;
}

function inches(value: number, unit: string) {
  if (!Number.isFinite(value) || value < 0) throw new Error('Cover measurements must be non-negative numbers.');
  const factor = { in: 1, cm: 1 / 2.54, mm: 1 / 25.4, px: 1 / 300 }[unit];
  if (!factor) throw new Error('Unsupported cover unit.');
  return value * factor;
}

export function coverCanvas(geometry: CoverGeometry) {
  const width = Math.round(inches(geometry.coverWidth, geometry.coverUnit) * 300);
  const height = Math.round(inches(geometry.coverHeight, geometry.coverUnit) * 300);
  if (width < 256 || height < 256 || width > 6000 || height > 6000 || width * height > 24_000_000) throw new Error('Cover dimensions must produce a canvas between 256 and 6000 pixels per edge, at most 24 megapixels (300 DPI for physical units).');
  const margins = Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map((side) => [side.toLowerCase(), Math.ceil(inches(geometry[`safeMargin${side}` as keyof CoverGeometry] as number, geometry.safeMarginUnit) * 300)])) as Record<'top' | 'right' | 'bottom' | 'left', number>;
  if (margins.left + margins.right >= width * 0.5 || margins.top + margins.bottom >= height * 0.5) throw new Error('Cover safe margins must leave at least half the canvas available.');
  return { width, height, margins };
}

export function coverRequestSize(geometry: CoverGeometry, resolution: 'standard' | 'large') {
  const { width, height } = coverCanvas(geometry);
  const ratio = width / height;
  if (ratio < 1 / 3 || ratio > 3) throw new Error('Cover aspect ratio must be between 1:3 and 3:1.');
  const short = resolution === 'large' ? 1536 : 1024;
  const w = Math.round((ratio >= 1 ? short * ratio : short) / 16) * 16;
  const h = Math.round((ratio >= 1 ? short : short / ratio) / 16) * 16;
  if (Math.max(w, h) > 3840 || w * h > 8_294_400) throw new Error('Choose standard resolution for this cover aspect ratio.');
  return `${w}x${h}`;
}

export function initialCoverDesign(book: { title: string; imageModels?: string[] }, brand: { references: { id: string }[]; coverDefaults?: unknown; coverLayout?: unknown }): CoverDesign {
  const defaults = coverDefaultsSchema.safeParse(brand.coverDefaults);
  const layout = coverLayoutSchema.safeParse(brand.coverLayout);
  const models = book.imageModels?.filter((m): m is 'gpt-image-2' | 'gpt-image-2.5-flare' => m === 'gpt-image-2' || m === 'gpt-image-2.5-flare');
  return {
    content: { titleLines: [book.title], ...(defaults.success ? defaults.data : { subtitle: '', footer: '', author: '' }) },
    settings: { mode: 'full', models: models?.length ? models : ['gpt-image-2'], quality: 'high', resolution: 'standard', variantCount: 1 },
    referenceIds: brand.references.slice(0, 6).map((r) => r.id), brief: '', layout: layout.success ? layout.data : DEFAULT_COVER_LAYOUT,
  };
}
