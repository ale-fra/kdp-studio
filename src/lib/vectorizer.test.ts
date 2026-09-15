import assert from 'node:assert/strict';
import test from 'node:test';
import { SVG_TRACE_TIMEOUT_MS } from './config';
import { SvgTraceClient, validateVectorizerConfiguration } from './vectorizer';

const validSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="24" viewBox="0 0 12 24"><path d="M1 1h10v22H1z" fill="none" stroke="black"/></svg>';
const rasterInput = { buffer: Buffer.from('png'), contentType: 'image/png', extension: 'png', fileName: 'input.png' };

test('startup validation rejects malformed tracing configuration without making requests', (t) => {
  const originalOptions = process.env.SVG_TRACE_OPTIONS_JSON;
  const originalEndpoint = process.env.SVG_TRACE_ENDPOINT;
  t.after(() => {
    if (originalOptions === undefined) delete process.env.SVG_TRACE_OPTIONS_JSON;
    else process.env.SVG_TRACE_OPTIONS_JSON = originalOptions;
    if (originalEndpoint === undefined) delete process.env.SVG_TRACE_ENDPOINT;
    else process.env.SVG_TRACE_ENDPOINT = originalEndpoint;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected request.'); });
  for (const raw of ['{threshold:128}', 'null', '[]']) {
    process.env.SVG_TRACE_OPTIONS_JSON = raw;
    assert.throws(validateVectorizerConfiguration, /SVG_TRACE_OPTIONS_JSON/);
  }
  process.env.SVG_TRACE_OPTIONS_JSON = '{"threshold":128}';
  process.env.SVG_TRACE_ENDPOINT = 'file:///trace';
  assert.throws(validateVectorizerConfiguration, /SVG_TRACE_ENDPOINT/);
  process.env.SVG_TRACE_ENDPOINT = 'http://tracer.home/trace';
  assert.doesNotThrow(validateVectorizerConfiguration);
  assert.equal(fetch.mock.callCount(), 0);
});

test('sends the raster and tracer options as multipart form data', async () => {
  const originalFetch = globalThis.fetch;
  const originalOptions = process.env.SVG_TRACE_OPTIONS_JSON;
  const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
  process.env.SVG_TRACE_OPTIONS_JSON = JSON.stringify({ threshold: 128, turdsize: 2, alphamax: 1, opttolerance: 0.2, turnpolicy: 4, opticurve: 1 });
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    return new Response(validSvg, { status: 200, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'x-request-id': 'trace-1' } });
  };

  try {
    const result = await new SvgTraceClient().vectorize(rasterInput);
    assert.equal(result.contentType, 'image/svg+xml');
    assert.equal(result.requestId, 'trace-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.method, 'POST');
    const body = calls[0].init?.body;
    assert.ok(body instanceof FormData);
    const image = body.get('image');
    assert.ok(image instanceof Blob);
    assert.equal(image.type, 'image/png');
    assert.equal((image as File).name, 'input.png');
    assert.equal(body.get('options'), process.env.SVG_TRACE_OPTIONS_JSON);
    assert.equal(calls[0].init?.headers, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOptions === undefined) delete process.env.SVG_TRACE_OPTIONS_JSON;
    else process.env.SVG_TRACE_OPTIONS_JSON = originalOptions;
  }
});

test('passes the configured timeout to the tracer request', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  let timeoutMilliseconds = 0;
  let receivedSignal: AbortSignal | undefined;
  globalThis.AbortSignal.timeout = ((milliseconds: number) => {
    timeoutMilliseconds = milliseconds;
    return originalTimeout(1);
  }) as typeof AbortSignal.timeout;
  globalThis.fetch = async (_input, init) => {
    receivedSignal = init?.signal as AbortSignal;
    throw new Error('request aborted by test');
  };

  try {
    await assert.rejects(() => new SvgTraceClient().vectorize(rasterInput), /request aborted by test/);
    assert.equal(timeoutMilliseconds, SVG_TRACE_TIMEOUT_MS);
    assert.ok(receivedSignal);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.AbortSignal.timeout = originalTimeout;
  }
});

test('rejects non-success tracer responses', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('upstream failure', { status: 502, statusText: 'Bad Gateway' });
  try {
    await assert.rejects(() => new SvgTraceClient().vectorize(rasterInput), /SVG tracer failed \(502\): upstream failure/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects responses that are not SVG', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(validSvg, { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    await assert.rejects(() => new SvgTraceClient().vectorize(rasterInput), /unexpected content type/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects empty, malformed and unsafe SVG responses', async () => {
  const originalFetch = globalThis.fetch;
  const responses = ['', '<svg></svg>', '<svg><script>alert(1)</script></svg>'];
  for (const body of responses) {
    globalThis.fetch = async () => new Response(body, { status: 200, headers: { 'content-type': 'image/svg+xml' } });
    await assert.rejects(() => new SvgTraceClient().vectorize(rasterInput), /SVG tracer returned/);
  }
  globalThis.fetch = originalFetch;
});

test('validates an SVG returned directly by an image provider without an HTTP call', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response(validSvg, { status: 200, headers: { 'content-type': 'image/svg+xml' } });
  };
  try {
    const result = await new SvgTraceClient().vectorize({ buffer: Buffer.from(validSvg), contentType: 'image/svg+xml', extension: 'svg' });
    assert.equal(result.service, 'svg-source');
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
