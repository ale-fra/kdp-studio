import assert from 'node:assert/strict';
import test from 'node:test';
import { rasterizeCoverSourceSvg } from './cover-generation-service';

test('rasterizes a source SVG to a bounded white-backed PNG', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="white"/><circle cx="100" cy="150" r="40" fill="black"/></svg>');
  const result = await rasterizeCoverSourceSvg(svg);
  assert.equal(result.contentType, 'image/png');
  assert.ok(result.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
});
