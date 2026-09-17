/** Client-safe error decoding, including transitional responses. */
export function apiErrorMessage(payload: unknown, fallback = 'The request failed.') {
  if (!payload || typeof payload !== 'object' || !('error' in payload)) return fallback;
  const error = payload.error;
  return typeof error === 'string' ? error : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : fallback;
}

const pendingKeys = new Map<string, string>();
/** Keep a key after a lost response so a deliberate retry cannot duplicate work. */
export async function mutationFetch(url: string, method: string, body?: unknown) {
  const serialized = body === undefined ? '{}' : JSON.stringify(body);
  const identity = `${method}:${url}:${serialized}`;
  const key = pendingKeys.get(identity) || crypto.randomUUID();
  pendingKeys.set(identity, key);
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: serialized });
  if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 429)) pendingKeys.delete(identity);
  return response;
}
