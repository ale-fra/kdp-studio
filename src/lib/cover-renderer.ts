import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import opentype, { type Font } from 'opentype.js';
import sharp from 'sharp';
import { coverCanvas, coverDesignSchema, type CoverDesign, type CoverGeometry } from './cover-design';

type Box = { x: number; y: number; width: number; height: number };
type TextBox = Box & { text: string; role: string };
const fonts = new Map<string, { font: Font; bytes: Buffer; hash: string }>();
function fontAsset(name: string) {
  let entry = fonts.get(name);
  if (!entry) {
    const bytes = readFileSync(path.join(process.cwd(), 'assets', 'fonts', name));
    entry = { font: opentype.parse(Uint8Array.from(bytes).buffer), bytes, hash: createHash('sha256').update(bytes).digest('hex') };
    fonts.set(name, entry);
  }
  return entry;
}
const escapeXml = (text: string) => text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));

// Remove only near-white pixels connected to an outside edge. Enclosed vanilla
// scoops, highlights and other white areas remain opaque.
export async function isolateCoverArtwork(input: Buffer) {
  const { data, info } = await sharp(input).rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const marked = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const add = (p: number) => {
    if (marked[p]) return;
    const i = p * 4;
    if (data[i + 3] > 8 && (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245)) return;
    marked[p] = 1; queue[tail++] = p;
  };
  for (let x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { add(y * width); add(y * width + width - 1); }
  while (head < tail) {
    const p = queue[head++]; data[p * 4 + 3] = 0;
    if (p % width) add(p - 1);
    if (p % width < width - 1) add(p + 1);
    if (p >= width) add(p - width);
    if (p < width * (height - 1)) add(p + width);
  }
  if (tail < width * height * 0.01) throw new Error('Series artwork needs a plain white or transparent background. Review the artwork prompt and generate a new candidate. The original artwork has been preserved.');
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 16) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (right < left || bottom < top) throw new Error('Series artwork contains no visible subject. The original artwork has been preserved.');
  return sharp(data, { raw: { width, height, channels: 4 } }).extract({ left, top, width: right - left + 1, height: bottom - top + 1 }).png().toBuffer();
}

export async function renderSeriesCover(artwork: Buffer, geometry: CoverGeometry, input: CoverDesign) {
  const design = coverDesignSchema.parse(input);
  const { width, height, margins } = coverCanvas(geometry);
  const layout = design.layout;
  const titleFont = fontAsset(layout.font === 'lato-bold' ? 'Lato-Bold.ttf' : 'Lato-Black.ttf');
  const regularFont = fontAsset('Lato-Regular.ttf');
  const safe: Box = { x: margins.left, y: margins.top, width: width - margins.left - margins.right, height: height - margins.top - margins.bottom };
  const inset = width * 0.018, gap = height * 0.012;
  const usable = { x: safe.x + inset, width: safe.width - inset * 2 };
  const textBoxes: TextBox[] = [];
  const paths: string[] = [], texts: string[] = [];
  const text = (value: string, box: Box, role: string, fill: string, outline = 0, regular = false) => {
    if (!value) return;
    const { font } = regular ? regularFont : titleFont;
    if ([...value].some((char) => char.trim() && !font.charToGlyphIndex(char))) throw new Error(`The bundled font cannot render a character in ${role}. Choose supported wording before exporting.`);
    const unit = font.getPath(value, 0, 0, 100).getBoundingBox();
    const size = Math.min((box.width - outline * 2) / (unit.x2 - unit.x1), (box.height - outline * 2) / (unit.y2 - unit.y1)) * 100;
    if (!Number.isFinite(size) || size < width * 0.013) throw new Error(`The ${role} text is too long for this layout. Shorten it or adjust the title/footer area.`);
    const bounds = font.getPath(value, 0, 0, size).getBoundingBox();
    const x = box.x + (box.width - (bounds.x2 - bounds.x1)) / 2 - bounds.x1;
    const y = box.y + (box.height - (bounds.y2 - bounds.y1)) / 2 - bounds.y1;
    const measured = { x: x + bounds.x1 - outline, y: y + bounds.y1 - outline, width: bounds.x2 - bounds.x1 + outline * 2, height: bounds.y2 - bounds.y1 + outline * 2 };
    if (measured.x < safe.x - 0.1 || measured.y < safe.y - 0.1 || measured.x + measured.width > safe.x + safe.width + 0.1 || measured.y + measured.height > safe.y + safe.height + 0.1) throw new Error(`The ${role} text crosses a safe margin.`);
    textBoxes.push({ ...measured, text: value, role });
    const attributes = `fill="${fill}" stroke="${outline ? layout.ink : 'none'}" stroke-width="${outline * 2}" stroke-linejoin="round" paint-order="stroke fill"`;
    const glyphPath = font.getPath(value, x, y, size);
    // Filled font paths can omit Z. Explicitly close each contour before adding
    // a stroke, otherwise butt caps leave visible seams at the contour boundary.
    const closed: typeof glyphPath.commands = [];
    for (const command of glyphPath.commands) {
      if (command.type === 'M' && closed.length && closed.at(-1)?.type !== 'Z') closed.push({ type: 'Z' });
      closed.push(command);
    }
    if (closed.length && closed.at(-1)?.type !== 'Z') closed.push({ type: 'Z' });
    glyphPath.commands = closed;
    paths.push(`<path d="${glyphPath.toPathData(3)}" ${attributes}/>`);
    texts.push(`<text data-role="${role}" x="${x}" y="${y}" font-family="${regular ? 'CoverBody' : 'CoverTitle'}" font-size="${size}" ${attributes}>${escapeXml(value)}</text>`);
  };
  const titleHeight = safe.height * layout.titleArea;
  const weights = design.content.titleLines.map((_, i) => i === layout.emphasisLine ? layout.emphasisScale : 1);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let y = safe.y + gap;
  design.content.titleLines.forEach((line, i) => {
    const rowHeight = (titleHeight - gap * (weights.length - 1)) * weights[i] / totalWeight;
    text(line, { ...usable, y, height: rowHeight }, `title-${i + 1}`, i === layout.emphasisLine ? layout.emphasisFill : layout.titleFill, width * layout.outline);
    y += rowHeight + gap;
  });
  const subtitleHeight = design.content.subtitle ? safe.height * 0.05 : 0;
  text(design.content.subtitle, { ...usable, y, height: subtitleHeight }, 'subtitle', layout.ink);
  y += subtitleHeight + gap;
  const footerHeight = safe.height * layout.footerArea;
  const footerTop = safe.y + safe.height - footerHeight - gap;
  const artBox = { ...usable, y, height: footerTop - gap - y };
  if (artBox.height < safe.height * 0.2) throw new Error('This layout leaves too little space for the illustration. Reduce the title or footer area.');
  const isolated = await isolateCoverArtwork(artwork);
  const illustration = `<image x="${artBox.x}" y="${artBox.y}" width="${artBox.width}" height="${artBox.height}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${isolated.toString('base64')}"/>`;
  const authorHeight = design.content.author ? footerHeight * 0.25 : 0;
  text(design.content.footer, { ...usable, y: footerTop, height: footerHeight - authorHeight - gap }, 'footer', layout.ink);
  text(design.content.author, { ...usable, y: footerTop + footerHeight - authorHeight, height: authorHeight }, 'author', layout.ink, 0, true);
  const background = `<defs>
    <radialGradient id="peach" cx="0" cy="0.25" r="1"><stop stop-color="${layout.washPeach}"/><stop offset="1" stop-color="${layout.washPeach}" stop-opacity="0"/></radialGradient>
    <radialGradient id="blue" cx="1" cy="0.2" r="0.85"><stop stop-color="${layout.washBlue}"/><stop offset="1" stop-color="${layout.washBlue}" stop-opacity="0"/></radialGradient>
    <radialGradient id="mint" cx="0.6" cy="1" r="0.7"><stop stop-color="${layout.washMint}"/><stop offset="1" stop-color="${layout.washMint}" stop-opacity="0"/></radialGradient>
    <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency="0.1" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/></filter>
  </defs><rect width="100%" height="100%" fill="${layout.background}"/><rect width="100%" height="100%" fill="url(#peach)"/><rect width="100%" height="100%" fill="url(#blue)"/><rect width="100%" height="100%" fill="url(#mint)"/><rect width="100%" height="100%" filter="url(#paper)" opacity="0.035"/>`;
  const wrap = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${inside}</svg>`;
  const svg = wrap(`<style>@font-face{font-family:CoverTitle;src:url(data:font/ttf;base64,${titleFont.bytes.toString('base64')})}@font-face{font-family:CoverBody;src:url(data:font/ttf;base64,${regularFont.bytes.toString('base64')})}</style>${background}${illustration}${texts.join('')}`);
  // Rasterize measured glyph paths, avoiding OS-dependent font substitution.
  const png = await sharp(Buffer.from(wrap(`${background}${illustration}${paths.join('')}`))).withMetadata({ density: 300 }).png().toBuffer();
  return { png, svg, metadata: { rendererVersion: 2, fontHashes: [titleFont.hash, regularFont.hash], width, height, artworkBox: artBox, textBoxes, safeMargins: margins, safeArea: 'Text and artwork bounds verified', printReady: false } };
}
