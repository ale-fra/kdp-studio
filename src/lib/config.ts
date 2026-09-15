import { IMAGE_MODELS, parseImageModels } from './image-models';

export const WORKER_ID = process.env.WORKER_ID || `kdp-worker-${process.pid}`;
export const WORKER_POLL_MS = positiveInteger(process.env.WORKER_POLL_MS, 1500);
export const MIN_VARIANTS = 1;
export const MAX_VARIANTS = 5;
export const DEFAULT_VARIANTS = 3;

export function defaultImageModels() {
  return parseImageModels(IMAGE_MODELS.map((model) => model.id));
}

export function resolveBookImageModels(models: readonly string[]) {
  // Books created before model selection retain the configured single-model fallback.
  return models.length ? parseImageModels(models) : parseImageModels([process.env.OPENAI_OAUTH_IMAGE_MODEL || 'gpt-image-2']);
}
export const MAX_AUTO_ATTEMPTS = 3;
export const MAX_VECTORIZATION_ATTEMPTS = positiveInteger(process.env.SVG_TRACE_MAX_ATTEMPTS, MAX_AUTO_ATTEMPTS);
export const GENERATION_CONCURRENCY = positiveInteger(
  process.env.GENERATION_CONCURRENCY || process.env.OPENAI_OAUTH_IMAGE_CONCURRENCY,
  5,
);
export const SVG_TRACE_CONCURRENCY = positiveInteger(process.env.SVG_TRACE_CONCURRENCY, 2);
export const SVG_TRACE_TIMEOUT_MS = positiveInteger(process.env.SVG_TRACE_TIMEOUT_MS, 120_000);
export const STORAGE_PREFIX = (process.env.KDP_STORAGE_PREFIX || 'kdp-image-studio').replace(/^\/+|\/+$/g, '') || 'kdp-image-studio';
export const KDP_WIDTH = 2550;
export const KDP_HEIGHT = 3300;
// Keep the temporary raster sent to the tracer bounded independently from the
// final KDP canvas. The default preserves the KDP portrait ratio at roughly
// the native 1024px generation width without upscaling the generated content.
export const SVG_TRACE_INPUT_WIDTH = positiveInteger(process.env.SVG_TRACE_INPUT_WIDTH, 1024);
export const SVG_TRACE_INPUT_HEIGHT = positiveInteger(process.env.SVG_TRACE_INPUT_HEIGHT, 1328);

export function clampVariantCount(value: unknown, fallback = DEFAULT_VARIANTS) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value || ''), 10);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(MAX_VARIANTS, Math.max(MIN_VARIANTS, parsed));
}

export function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value || '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function slugify(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'subject';
}
