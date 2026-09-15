import sharp from 'sharp';
import { KDP_HEIGHT, KDP_WIDTH, SVG_TRACE_TIMEOUT_MS } from './config';

const DEFAULT_TRACE_OPTIONS = {
  threshold: 128,
  turdsize: 2,
  alphamax: 1,
  opttolerance: 0.2,
  turnpolicy: 4,
  opticurve: 1,
};

export type VectorizeInput = {
  buffer: Buffer;
  contentType: string;
  extension: string;
  fileName?: string;
};

export type VectorizedImage = {
  buffer: Buffer;
  contentType: 'image/svg+xml';
  extension: 'svg';
  width: number;
  height: number;
  bytes: number;
  service: string;
  requestId?: string;
};

export type ImageVectorizer = {
  name: string;
  vectorize(input: VectorizeInput): Promise<VectorizedImage>;
};

function traceOptions() {
  const raw = process.env.SVG_TRACE_OPTIONS_JSON?.trim();
  if (!raw) return DEFAULT_TRACE_OPTIONS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('SVG_TRACE_OPTIONS_JSON must contain valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('SVG_TRACE_OPTIONS_JSON must contain a JSON object.');
  return parsed as Record<string, unknown>;
}

function traceEndpoint() {
  return process.env.SVG_TRACE_ENDPOINT?.trim() || 'http://tracer.home/trace';
}

export function validateVectorizerConfiguration() {
  traceOptions();
  const endpoint = new URL(traceEndpoint());
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('SVG_TRACE_ENDPOINT must be an HTTP URL.');
}

function responseRequestId(response: Response) {
  return response.headers.get('x-request-id') || response.headers.get('x-trace-request-id') || response.headers.get('request-id') || undefined;
}

function rejectUnsafeSvg(svg: string) {
  const value = svg.trim().replace(/^\uFEFF/, '');
  if (!value || value.length > 25_000_000) throw new Error('SVG tracer returned an empty or oversized document.');
  if (!/^(?:<\?xml[^>]*>\s*)?<svg(?:\s|>)/i.test(value) || !/<\/svg>\s*$/i.test(value) || /<svg(?:\s[^>]*)?>\s*<\/svg>\s*$/i.test(value)) throw new Error('SVG tracer returned an invalid or empty SVG document.');
  if (/<(?:script|foreignObject|iframe|object|embed)(?:\s|>)/i.test(value)) throw new Error('SVG tracer returned an unsafe SVG document.');
  if (/<!(?:DOCTYPE|ENTITY)(?:\s|>)/i.test(value)) throw new Error('SVG tracer returned an SVG document with a forbidden declaration.');
  if (/\son[a-z]+\s*=|(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|data:|javascript:)/i.test(value)) throw new Error('SVG tracer returned an SVG document with unsafe attributes.');
  return value;
}

export async function validateSvg(buffer: Buffer): Promise<VectorizedImage> {
  const svg = rejectUnsafeSvg(buffer.toString('utf8'));
  const normalizedBuffer = Buffer.from(svg, 'utf8');
  const metadata = await sharp(normalizedBuffer).metadata();
  if (metadata.format !== 'svg') throw new Error('SVG tracer response could not be parsed as SVG.');
  return {
    buffer: normalizedBuffer,
    contentType: 'image/svg+xml',
    extension: 'svg',
    width: metadata.width || KDP_WIDTH,
    height: metadata.height || KDP_HEIGHT,
    bytes: normalizedBuffer.length,
    service: 'svg-source',
  };
}

export class SvgTraceClient implements ImageVectorizer {
  name = 'svg-tracer';

  async vectorize(input: VectorizeInput): Promise<VectorizedImage> {
    if (input.contentType === 'image/svg+xml' || input.extension === 'svg') return validateSvg(input.buffer);

    const form = new FormData();
    const fileName = input.fileName || `input.${input.extension || 'png'}`;
    form.append('image', new Blob([new Uint8Array(input.buffer)], { type: input.contentType || 'image/png' }), fileName);
    form.append('options', JSON.stringify(traceOptions()));

    const response = await fetch(traceEndpoint(), {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(SVG_TRACE_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!response.ok) {
      const errorBody = (await response.text()).slice(0, 500).trim();
      throw new Error(`SVG tracer failed (${response.status}): ${errorBody || response.statusText}`);
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/svg+xml')) throw new Error(`SVG tracer returned an unexpected content type: ${contentType || 'missing'}.`);
    const vectorized = await validateSvg(Buffer.from(await response.arrayBuffer()));
    return { ...vectorized, service: this.name, requestId: responseRequestId(response) };
  }
}

export function createImageVectorizer(): ImageVectorizer {
  return new SvgTraceClient();
}
