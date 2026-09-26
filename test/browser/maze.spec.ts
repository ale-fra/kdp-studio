import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const fixture = (name: string) => path.resolve('test/fixtures/maze', name);

async function upload(page: Page, name = 'strawberry.svg') {
  await page.goto('/maze');
  await expect(page.locator('#maze-preview > svg')).toBeVisible();
  await page.locator('#maze-file').setInputFiles(fixture(name));
  const box = name === 'strawberry.svg' ? '0 0 1024 1328' : '-10 -20 420 340';
  await expect(page.locator('#maze-preview > svg')).toHaveAttribute('data-source-viewbox', box);
  await expect(page.locator('#maze-report')).toContainText('Original artwork preserved');
}

// Render standalone SVGs, just as a downloaded worksheet is rendered. This
// compares pixels as well as DOM semantics; element counts alone missed the bug.
async function pixelAudit(page: Page, source: string) {
  return page.evaluate(async (original) => {
    const output = document.querySelector('#maze-preview > svg')!.cloneNode(true) as SVGSVGElement;
    // Compare artwork in its original coordinate frame; the worksheet now adds
    // exterior label margins without changing source geometry.
    output.setAttribute('viewBox', output.getAttribute('data-source-viewbox')!);
    const box = output.viewBox.baseVal;
    const width = Math.round(box.width), height = Math.round(box.height);
    const xml = (node: Node) => new XMLSerializer().serializeToString(node);
    const draw = async (svg: string) => {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([svg], {type:'image/svg+xml'}));
      try {
        img.src = url; await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
        ctx.drawImage(img, 0, 0, width, height);
        return ctx.getImageData(0,0,width,height).data;
      } finally { URL.revokeObjectURL(url); }
    };
    const naked = output.cloneNode(true) as SVGSVGElement;
    naked.querySelectorAll('#walls,#solution,#marks').forEach(n=>n.remove());
    naked.querySelector('#source-artwork')!.removeAttribute('mask');
    const [before, after] = await Promise.all([draw(original), draw(xml(naked))]);
    let changed = 0;
    for (let i=0;i<before.length;i++) if (before[i] !== after[i]) changed++;
    const obstacles = output.cloneNode(true) as SVGSVGElement;
    obstacles.querySelectorAll('#solution,#marks').forEach(n=>n.remove());
    const pixels = await draw(xml(obstacles));
    let seedPixelsChanged = 0;
    let coveredSeedPixels = 0;
    const maskedArtwork = naked.cloneNode(true) as SVGSVGElement;
    maskedArtwork.querySelector('#source-artwork')!.setAttribute('mask','url(#maze-apertures)');
    const maskedPixels = await draw(xml(maskedArtwork));
    const seedDoc = new DOMParser().parseFromString(original, 'image/svg+xml');
    if (seedDoc.querySelectorAll('path').length === 14) {
      seedDoc.querySelector('path')!.remove(); // only the 13 authored strawberry seeds
      const seedPixels = await draw(xml(seedDoc));
      for (let i=0;i<seedPixels.length;i+=4) {
        // Apertures must not remove ANY seed pixels, including antialiasing.
        if (seedPixels[i+3] > 0 && [0,1,2,3].some(c=>before[i+c] !== maskedPixels[i+c])) seedPixelsChanged++;
        // Opaque ink cannot be overpainted. Partly transparent edge pixels may
        // blend with an adjacent generated wall; they are not deleted geometry.
        if (seedPixels[i+3] === 255 && [0,1,2,3].some(c=>before[i+c] !== pixels[i+c])) coveredSeedPixels++;
      }
    }
    const route = output.querySelector('#solution polyline') as SVGPolylineElement;
    // Polyline geometry is measured independently of display:none and attachment
    // to the DOM (newer Chrome rejects getTotalLength on detached hidden nodes).
    const numbers = route.getAttribute('points')!.trim().split(/[\s,]+/).map(Number);
    const points = Array.from({length: numbers.length / 2}, (_, index) => ({x: numbers[index * 2], y: numbers[index * 2 + 1]}));
    const segments = points.slice(1).map((end, index) => ({start: points[index], end, length: Math.hypot(end.x - points[index].x, end.y - points[index].y)}));
    const length = segments.reduce((total, segment) => total + segment.length, 0);
    let collisions = 0;
    const hits: number[][] = [];
    for (let d=0; d <= length; d+=0.5) {
      let remaining = d;
      let segment = segments[segments.length - 1];
      for (const candidate of segments) { segment = candidate; if (remaining <= candidate.length) break; remaining -= candidate.length; }
      const fraction = segment.length ? Math.min(1, remaining / segment.length) : 0;
      const p = {x: segment.start.x + (segment.end.x - segment.start.x) * fraction, y: segment.start.y + (segment.end.y - segment.start.y) * fraction};
      const x = Math.floor((p.x-box.x)/box.width*width), y = Math.floor((p.y-box.y)/box.height*height);
      const i = (y*width+x)*4;
      if (x>=0 && y>=0 && x<width && y<height && pixels[i+3]>200 && Math.max(pixels[i],pixels[i+1],pixels[i+2])<160) {
        collisions++; if (hits.length<10) hits.push([p.x,p.y]);
      }
    }
    return { changed, seedPixelsChanged, coveredSeedPixels, collisions, hits, length };
  }, source);
}

test.beforeEach(async ({page}) => { await page.route('**/api/books', route => route.fulfill({json: []})); });

test('endpoints, colors, solution downloads and local draft survive editing and reload', async ({ page }) => {
  await upload(page);
  await page.locator('#maze-start-label').fill('GO');
  await page.locator('#maze-finish-label').fill('HOME');
  await page.locator('#maze-solutionColor').fill('#c02080');
  await expect(page.locator('#maze-preview #solution')).toHaveAttribute('stroke', '#c02080');
  await page.getByRole('button', { name: 'Move START', exact: true }).first().click();
  const dots = page.locator('#maze-preview [data-opening-index]');
  await expect(dots.first()).toBeFocused();
  const finishBefore = await page.locator('#maze-preview [data-endpoint="finish"] .direction-arrow path').getAttribute('d');
  await dots.first().press('ArrowRight');
  await expect(dots.nth(1)).toBeFocused();
  await dots.nth(1).press('Enter');
  await expect(dots).toHaveCount(0);
  await expect(page.locator('#maze-move-start')).toBeFocused();
  await expect(page.locator('#maze-report')).toContainText('Original artwork preserved');
  expect(await page.locator('#maze-preview [data-endpoint="finish"] .direction-arrow path').getAttribute('d')).toBe(finishBefore);
  const startMark = await page.locator('#maze-preview [data-endpoint="start"] .direction-arrow path').getAttribute('d');
  const previousPath = await page.locator('#maze-preview #solution polyline').getAttribute('points');
  await page.getByRole('button', {name: '↻ New path', exact: true}).click();
  await expect(page.locator('#maze-preview #solution polyline')).not.toHaveAttribute('points', previousPath!);
  await expect(page.locator('#maze-preview [data-endpoint="start"] .direction-arrow path')).toHaveAttribute('d', startMark!);
  await expect(page.locator('#maze-preview [data-endpoint="finish"] .direction-arrow path')).toHaveAttribute('d', finishBefore!);
  await page.locator('#maze-solution').check();
  await expect(page.locator('#maze-preview #solution')).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '↓ Download SVG', exact: true }).click();
  const downloaded = await pending;
  const file = await downloaded.path();
  const svg = await readFile(file!, 'utf8');
  expect(svg).toContain('display="inline"');
  expect(svg).toContain('stroke="#c02080"');
  expect(svg).not.toContain('opening-choices');
  await page.getByRole('button', { name: 'Move FINISH', exact: true }).first().click();
  await expect(dots.first()).toBeFocused();
  await dots.first().press('Escape');
  await expect(dots).toHaveCount(0);
  await page.waitForTimeout(400); // IndexedDB draft debounce
  await page.reload();
  await expect(page.locator('#maze-start-label')).toHaveValue('GO');
  await expect(page.locator('#maze-finish-label')).toHaveValue('HOME');
  await expect(page.locator('#maze-solution')).toBeChecked();
  await expect(page.locator('#maze-preview > svg')).toHaveAttribute('data-unique', 'true');
});

test('Studio navigation and light/dark layouts fit desktop and mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/maze');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Maze' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#maze-preview > svg')).toBeVisible();
  await mkdir('test-results/maze-artifacts', { recursive: true });
  await page.screenshot({ path: 'test-results/maze-artifacts/studio-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: 'test-results/maze-artifacts/studio-dark.png', fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator('#maze-preview > svg')).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/maze-artifacts/studio-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('save, reopen, append and revisit a version through the Studio UI', async ({ page }) => {
  const bookId = '6c6209a3-deb9-4a45-8da3-552c2992ff44';
  const mazeId = '030b83ac-093c-400d-8e06-4678a7aa524a';
  type Snapshot = { version: number; title: string; sourceName: string; sourceCandidateId: null; settings: Record<string, unknown>; sourceSvg: string; svg: string; engineVersion: string };
  const snapshots: Snapshot[] = [];
  await page.route('**/api/books', route => route.fulfill({ json: [{ id: bookId, title: 'Maze browser fixture' }] }));
  await page.route(/\/api\/mazes(?:[/?].*)?$/, async route => {
    const request = route.request(); const url = new URL(request.url());
    if (request.method() === 'POST') {
      expect(request.headers()['idempotency-key']).toBeTruthy();
      const input = request.postDataJSON();
      expect(input.bookId).toBe(bookId);
      expect(input.svg).not.toContain('opening-choices');
      expect(input.report.uniquePath).toBe(true);
      if (snapshots.length) expect(input.expectedVersion).toBe(snapshots.length);
      const saved = { ...input, version: snapshots.length + 1, engineVersion: 'native-svg-1' } as Snapshot;
      snapshots.push(saved);
      return route.fulfill({ status: 201, json: { id: mazeId, latestVersion: snapshots.length, saved } });
    }
    if (url.pathname.endsWith('/asset')) {
      const version = Number(url.pathname.split('/').at(-2));
      return route.fulfill({ contentType: 'image/svg+xml', body: snapshots[version - 1].svg });
    }
    if (url.pathname === `/api/mazes/${mazeId}`) {
      const saved = snapshots[Number(url.searchParams.get('version') || snapshots.length) - 1];
      return route.fulfill({ json: { id: mazeId, bookId, latestVersion: snapshots.length, sourceSvg: saved.sourceSvg, saved } });
    }
    const saved = snapshots.at(-1)!;
    return route.fulfill({ json: { items: saved ? [{ id: mazeId, bookId, title: saved.title, book: { title: 'Maze browser fixture' }, imageUrl: `/api/mazes/${mazeId}/versions/${saved.version}/asset?kind=puzzle`, versions: [{ ...saved, createdAt: '2026-09-26T12:00:00Z' }] }] : [], nextCursor: null } });
  });
  await upload(page);
  await page.locator('#maze-book').selectOption(bookId);
  await page.locator('#maze-title').fill('Strawberry activity');
  await page.getByRole('button', { name: 'Save to book', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Version 1 saved' })).toBeVisible();
  expect(snapshots).toHaveLength(1);
  await page.locator('#maze-start-label').fill('BEGIN');
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('#maze-start-label')).toHaveValue('BEGIN');
  await expect(page.locator('#maze-report')).toContainText('Original artwork preserved');
  await page.getByRole('button', { name: 'Save new version', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Version 2 saved' })).toBeVisible();
  expect(snapshots).toHaveLength(2);
  expect(snapshots[0].settings.startLabel).toBe('START');
  expect(snapshots[1].settings.startLabel).toBe('BEGIN');
  await page.getByRole('tab', { name: 'Saved mazes' }).click();
  await page.getByRole('button', { name: 'Open maze', exact: true }).click();
  await expect(page.locator('#maze-start-label')).toHaveValue('BEGIN');
  await page.locator('#maze-version').selectOption('1');
  await expect(page.locator('#maze-start-label')).toHaveValue('START');
  await expect(page.getByRole('link', { name: 'Saved SVG', exact: true })).toHaveAttribute('href', /versions\/1\/asset/);
  expect(snapshots).toHaveLength(2);
});

test('book image picker loads a ready candidate as a maze source', async ({ page }) => {
  const bookId = '6c6209a3-deb9-4a45-8da3-552c2992ff44';
  const candidateId = '9f945c88-bc04-40d5-8e3a-7156962a981f';
  const source = await readFile(fixture('strawberry.svg'), 'utf8');
  await page.route('**/api/books', route => route.fulfill({ json: [{ id: bookId, title: 'Source book fixture' }] }));
  await page.route('**/api/mazes/sources?*', route => route.fulfill({ json: { items: [{ id: candidateId, name: 'Strawberry', model: 'gpt-image-2', variantNumber: 1, final: true, imageUrl: `/api/candidates/${candidateId}/image` }], nextCursor: null } }));
  await page.route(`**/api/mazes/sources/${candidateId}`, route => route.fulfill({ json: { id: candidateId, name: 'Strawberry', source, bookId } }));
  await page.route(`**/api/candidates/${candidateId}/image`, route => route.fulfill({ contentType: 'image/svg+xml', body: source }));
  await page.goto('/maze');
  await expect(page.locator('#maze-preview > svg')).toBeVisible();
  await page.getByRole('button', { name: 'Choose a book image', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('.maze-source-card').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#maze-title')).toHaveValue('Strawberry maze');
  await expect(page.locator('#maze-book')).toHaveValue(bookId);
  await expect(page.locator('#maze-preview > svg')).toHaveAttribute('data-source-viewbox', '0 0 1024 1328');
  await expect(page.locator('#maze-report')).toContainText('Original artwork preserved');
});

test('strawberry: exact original vectors and pixels, all seeds, playable solution and export', async ({page}) => {
  await upload(page);
  const previewBounds = await page.locator('#maze-preview').boundingBox();
  const scrollBounds = await page.locator('.maze-paper-scroll').boundingBox();
  expect(previewBounds!.height).toBeLessThanOrEqual(scrollBounds!.height);
  const source = await readFile(fixture('strawberry.svg'), 'utf8');
  const preserved = await page.evaluate(original => {
    const parse = (s:string) => new DOMParser().parseFromString(s, 'image/svg+xml');
    const before = parse(original);
    const href = document.querySelector('#source-artwork')!.getAttribute('href')!;
    const after = parse(decodeURIComponent(href.slice(href.indexOf(',')+1)));
    const attrs = (doc: Document) => [...doc.querySelectorAll('path,g')].map(e=>[e.tagName,...[...e.attributes].map(a=>`${a.name}=${a.value}`).sort()]);
    return {before:attrs(before),after:attrs(after),paths:after.querySelectorAll('path').length};
  }, source);
  expect(preserved.after).toEqual(preserved.before);
  expect(preserved.paths).toBe(14); // one compound outline, thirteen seeds
  await expect(page.locator('#maze-preview #contour')).toHaveCount(0);
  expect(await page.locator('#walls line').count()).toBeGreaterThan(100);
  const audit = await pixelAudit(page, source);
  expect(audit.changed, 'artwork-only render must match every channel of every pixel').toBe(0);
  expect(audit.seedPixelsChanged).toBe(0);
  expect(audit.coveredSeedPixels).toBe(0);
  expect(audit.collisions, JSON.stringify(audit.hits)).toBe(0);
  expect(audit.length).toBeGreaterThan(1000);
  await page.locator('input#maze-solution').check();
  await expect(page.locator('#maze-preview #solution')).toBeVisible();
  await mkdir('test-results/maze-artifacts', {recursive:true});
  await page.locator('#maze-preview').screenshot({path:'test-results/maze-artifacts/strawberry-fixed.png'});
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name:'↓ Download SVG',exact:true}).click();
  const download = await downloadPromise;
  await download.saveAs('test-results/maze-artifacts/strawberry-fixed.svg');
  const exported = await readFile('test-results/maze-artifacts/strawberry-fixed.svg', 'utf8');
  expect(exported).toContain('id="solution" display="inline"');
  expect(exported).toContain('data-source-viewbox="0 0 1024 1328"');
  expect(exported).toContain('data:image/svg+xml;');
  await writeFile('test-results/maze-artifacts/strawberry-audit.json', JSON.stringify({paths:preserved.paths,...audit},null,2));
});

test('CSS, fills, stroke semantics, transforms, definitions, tiny details and detached elements survive', async ({page}) => {
  await upload(page,'styled-line-art.svg');
  const original = await readFile(fixture('styled-line-art.svg'),'utf8');
  const exact = await page.evaluate(source => {
    const parse=(s:string)=>new DOMParser().parseFromString(s,'image/svg+xml').documentElement;
    const before=parse(source);
    const href=document.querySelector('#source-artwork')!.getAttribute('href')!;
    const after=parse(decodeURIComponent(href.slice(href.indexOf(',')+1)));
    return before.innerHTML === after.innerHTML;
  },original);
  expect(exact).toBe(true);
  await expect(page.locator('#maze-preview > svg')).toHaveAttribute('preserveAspectRatio','xMinYMid meet');
  await expect(page.locator('#maze-preview > svg')).toHaveAttribute('width','840');
  const audit=await pixelAudit(page,original);
  expect(audit.changed).toBe(0);
  expect(audit.seedPixelsChanged).toBe(0);
  expect(audit.coveredSeedPixels).toBe(0);
  expect(audit.collisions,JSON.stringify(audit.hits)).toBe(0);
  await page.locator('input#maze-solution').check();
  await page.locator('#maze-preview').screenshot({path:'test-results/maze-artifacts/styled-line-art-fixed.png'});
});

for (const density of [12,28,32]) {
  test(`strawberry at density ${density}: solution avoids authored ink and generated walls`, async ({page}) => {
    await upload(page);
    const previous = await page.locator('#maze-preview > svg').getAttribute('data-cells');
    await page.locator('#maze-density').fill(String(density));
    await page.locator('#maze-density').dispatchEvent('input');
    await expect(page.locator('#maze-preview > svg')).not.toHaveAttribute('data-cells',previous!);
    const audit=await pixelAudit(page,await readFile(fixture('strawberry.svg'),'utf8'));
    expect(audit.changed).toBe(0);
    expect(audit.seedPixelsChanged).toBe(0);
    expect(audit.coveredSeedPixels).toBe(0);
    expect(audit.collisions,JSON.stringify(audit.hits)).toBe(0);
  });
}

for (const sample of ['pesce','ciambella','tagliato','stella']) {
  test(`built-in ${sample} still generates visible contrasting walls and a solution`,async ({page})=>{
    await page.goto('/maze');
    await expect(page.locator('#maze-preview > svg')).toBeVisible();
    await page.locator(`[data-sample="${sample}"]`).click();
    await expect(page.locator('#maze-report')).toContainText('Original artwork preserved');
    // Wait for the scheduled regeneration even when the report text stays the same.
    await page.waitForTimeout(250);
    await expect(page.locator('#maze-preview > svg')).toHaveAttribute('data-unique','true');
    expect(await page.locator('#walls line').count()).toBeGreaterThan(5);
    await expect(page.locator('#walls')).toHaveAttribute('stroke','#ffffff');
    await page.locator('input#maze-solution').check();
    await expect(page.locator('#maze-preview #solution')).toBeVisible();
  });
}
