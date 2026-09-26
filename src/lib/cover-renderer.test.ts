import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { isolateCoverArtwork, renderSeriesCover } from './cover-renderer';
import { initialCoverDesign } from './cover-design';

const art = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="white"/><circle cx="150" cy="180" r="110" fill="white" stroke="black" stroke-width="12"/><path d="M40 250 Q150 410 260 250Z" fill="#bceaff" stroke="black" stroke-width="12"/></svg>');
const geometry = { coverWidth: 850, coverHeight: 1100, coverUnit: 'px', safeMarginTop: 30, safeMarginRight: 30, safeMarginBottom: 30, safeMarginLeft: 30, safeMarginUnit: 'px' };
const design = initialCoverDesign({ title: 'EASY SUMMER COLORING BOOK' }, { references: [{ id: 'ref' }] });
design.settings.mode = 'series';
design.content = { titleLines: ['EASY', 'SUMMER', 'COLORING BOOK'], subtitle: 'for Seniors', footer: 'LARGE PRINT', author: 'Emily Cartwright' };

test('edge-connected background removal preserves enclosed white subject areas', async () => {
  const isolated = await isolateCoverArtwork(art);
  const { data, info } = await sharp(isolated).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(data[3], 0);
  const center = (Math.floor(info.height * 0.4) * info.width + Math.floor(info.width / 2)) * 4;
  assert.equal(data[center], 255);
  assert.equal(data[center + 3], 255);
});

test('series rendering uses exact editable text, reproducible geometry and enforced safe margins', async () => {
  const first = await renderSeriesCover(art, geometry, design);
  const second = await renderSeriesCover(art, geometry, design);
  assert.deepEqual(second.metadata, first.metadata);
  assert.deepEqual(second.png, first.png);
  const info = await sharp(first.png).metadata();
  assert.equal(info.width, 850); assert.equal(info.height, 1100); assert.equal(info.density, 300);
  assert.equal(first.metadata.textBoxes.length, 6);
  for (const box of first.metadata.textBoxes) {
    assert.ok(box.x >= 30 && box.y >= 30 && box.x + box.width <= 820.1 && box.y + box.height <= 1070.1, box.role);
    assert.ok(first.svg.includes(`>${box.text}</text>`));
  }
  assert.match(first.svg, /@font-face/);
  assert.equal(first.metadata.printReady, false);
});

test('impossible typography fails clearly instead of clipping or silently changing wording', async () => {
  await assert.rejects(renderSeriesCover(art, geometry, { ...design, content: { ...design.content, author: 'An excessively long author name '.repeat(10) } }), /text is too long/);
});

test('thick letter outlines form a closed boundary around the text fill', async () => {
  const result = await renderSeriesCover(art, geometry, { ...design, content: { ...design.content, titleLines: ['S'] }, layout: { ...design.layout, titleFill: '#ff00ff' } });
  const box = result.metadata.textBoxes[0];
  const left = Math.floor(box.x) - 3, top = Math.floor(box.y) - 3;
  const { data, info } = await sharp(result.png).extract({ left, top, width: Math.ceil(box.width) + 6, height: Math.ceil(box.height) + 6 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const seen = new Uint8Array(info.width * info.height);
  const queue = [0]; seen[0] = 1;
  let leakedFill = 0;
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i], at = p * info.channels;
    if (data[at] > 200 && data[at + 1] < 80 && data[at + 2] > 200) leakedFill++;
    const adjacent = [p % info.width ? p - 1 : -1, p % info.width < info.width - 1 ? p + 1 : -1, p >= info.width ? p - info.width : -1, p + info.width < seen.length ? p + info.width : -1];
    for (const next of adjacent) {
      if (next < 0 || seen[next]) continue;
      const pixel = next * info.channels;
      if (Math.max(data[pixel], data[pixel + 1], data[pixel + 2]) < 128) continue;
      seen[next] = 1; queue.push(next);
    }
  }
  assert.equal(leakedFill, 0, 'background must not reach the letter fill through a break in the outline');
});
