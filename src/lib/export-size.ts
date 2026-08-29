export const EXPORT_SIZE_UNITS = ['px', 'in', 'mm', 'cm'] as const;
export type ExportSizeUnit = (typeof EXPORT_SIZE_UNITS)[number];

export const DEFAULT_EXPORT_SIZE = {
  width: 8.625,
  height: 11.25,
  unit: 'in',
} as const satisfies { width: number; height: number; unit: ExportSizeUnit };

// The default physical size maps back to the existing 1533x2000 Canva page.
// 178 DPI is the rounded value shown by the source PNG metadata.
export const EXPORT_PAGE_DPI = 2000 / DEFAULT_EXPORT_SIZE.height;
export const DEFAULT_PAGE_WIDTH_PX = 1533;
export const DEFAULT_PAGE_HEIGHT_PX = 2000;

export type ExportSize = {
  width: number;
  height: number;
  unit: ExportSizeUnit;
};

export type ResolvedExportSize = ExportSize & {
  widthInches: number;
  heightInches: number;
  widthPx: number;
  heightPx: number;
  widthPoints: number;
  heightPoints: number;
};

function isExportSizeUnit(value: unknown): value is ExportSizeUnit {
  return typeof value === 'string' && (EXPORT_SIZE_UNITS as readonly string[]).includes(value);
}

function positiveNumber(value: unknown, name: string) {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`Export ${name} must be a positive number.`);
  return parsed;
}

export function normalizeExportSize(value: unknown): ExportSize {
  if (value === undefined || value === null) return { ...DEFAULT_EXPORT_SIZE };
  if (typeof value !== 'object') throw new Error('Export size must include width, height and units.');

  const input = value as { width?: unknown; height?: unknown; unit?: unknown };
  const unit = input.unit === undefined ? DEFAULT_EXPORT_SIZE.unit : input.unit;
  if (!isExportSizeUnit(unit)) throw new Error('Export size units must be px, in, mm or cm.');
  return {
    width: positiveNumber(input.width, 'width'),
    height: positiveNumber(input.height, 'height'),
    unit,
  };
}

function toInches(value: number, unit: ExportSizeUnit, defaultPixels: number, defaultInches: number) {
  if (unit === 'px') return value / defaultPixels * defaultInches;
  if (unit === 'mm') return value / 25.4;
  if (unit === 'cm') return value / 2.54;
  return value;
}

function fromInches(value: number, unit: ExportSizeUnit, defaultPixels: number, defaultInches: number) {
  if (unit === 'px') return value / defaultInches * defaultPixels;
  if (unit === 'mm') return value * 25.4;
  if (unit === 'cm') return value * 2.54;
  return value;
}

export function convertExportSize(value: unknown, targetUnit: ExportSizeUnit): ExportSize {
  const normalized = normalizeExportSize(value);
  if (!isExportSizeUnit(targetUnit)) throw new Error('Export size units must be px, in, mm or cm.');

  const widthInches = toInches(normalized.width, normalized.unit, DEFAULT_PAGE_WIDTH_PX, DEFAULT_EXPORT_SIZE.width);
  const heightInches = toInches(normalized.height, normalized.unit, DEFAULT_PAGE_HEIGHT_PX, DEFAULT_EXPORT_SIZE.height);
  return {
    width: fromInches(widthInches, targetUnit, DEFAULT_PAGE_WIDTH_PX, DEFAULT_EXPORT_SIZE.width),
    height: fromInches(heightInches, targetUnit, DEFAULT_PAGE_HEIGHT_PX, DEFAULT_EXPORT_SIZE.height),
    unit: targetUnit,
  };
}

export function formatExportSizeValue(value: number, unit: ExportSizeUnit) {
  const decimals = unit === 'px' ? 2 : 6;
  return Number(value.toFixed(decimals)).toString();
}

export function resolveExportSize(value: unknown = undefined): ResolvedExportSize {
  const normalized = normalizeExportSize(value);
  const widthInches = toInches(normalized.width, normalized.unit, DEFAULT_PAGE_WIDTH_PX, DEFAULT_EXPORT_SIZE.width);
  const heightInches = toInches(normalized.height, normalized.unit, DEFAULT_PAGE_HEIGHT_PX, DEFAULT_EXPORT_SIZE.height);
  const widthPx = Math.max(1, Math.round(widthInches * EXPORT_PAGE_DPI));
  const heightPx = Math.max(1, Math.round(heightInches * EXPORT_PAGE_DPI));

  return {
    ...normalized,
    widthInches,
    heightInches,
    widthPx,
    heightPx,
    widthPoints: widthInches * 72,
    heightPoints: heightInches * 72,
  };
}
