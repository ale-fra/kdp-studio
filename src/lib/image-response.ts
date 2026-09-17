import { createHash } from 'node:crypto';
import { ApiError } from './api';
import { readStorageObject } from './storage';

export async function imageResponse(request: Request, input: { objectKey: string; version: string; contentType: string; permanent: boolean }) {
  const version = new URL(request.url).searchParams.get('v');
  // Never serve the current bytes under a stale version (e.g. PNG -> SVG).
  if (version && version !== input.version) throw new ApiError(404, 'IMAGE_VERSION_NOT_FOUND', 'This image version is no longer available. Refresh the image.');
  const etag = '"' + createHash('sha256').update(input.objectKey + ':' + input.version).digest('hex') + '"';
  const headers = { 'Cache-Control': input.permanent && version ? 'private, max-age=31536000, immutable' : 'private, no-cache', ETag: etag };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const object = await readStorageObject(input.objectKey);
  return new Response(new Uint8Array(object.buffer), { headers: { ...headers, 'Content-Type': input.contentType, 'Content-Length': String(object.buffer.byteLength) } });
}
