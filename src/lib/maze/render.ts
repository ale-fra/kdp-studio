import { endpointMarks } from "./endpoint-marks";
import { DIR_BIT } from "./carve";
import { cutClosedLoops } from "./contour";
import { STROKE } from "./connect";
import type { Artwork, Box, MazeReport, Mask, Opening } from "./types";

export type RenderInput = {
  viewBox: Box;
  pitch: number;
  corridor: number;
  wall: number;
  contour: number;
  cols: number;
  rows: number;
  originX: number;
  originY: number;
  walk: Uint8Array;
  covered: Uint8Array;
  kind: Uint8Array;
  fill: Mask;
  open: Uint8Array;
  start: Opening;
  finish: Opening;
  startLabel: string;
  finishLabel: string;
  solutionColor?: string;
  startColor?: string;
  finishColor?: string;
  solution: number[];
  artwork: Artwork;
  ink: string;
  report: MazeReport;
};

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const LABEL = "#14a3d0";

export function renderMaze(input: RenderInput): string {
  if (input.artwork.native) return renderNative(input);
  const walls = wallLines(input);
  const gaps = strokeGaps(input);
  const contour = contourMarkup(input);
  const startMark = mark(input, input.start, input.startLabel, input.startColor ?? "#127758");
  const finishMark = mark(input, input.finish, input.finishLabel, input.finishColor ?? "#b65323");

  let minX = input.viewBox.x;
  let minY = input.viewBox.y;
  let maxX = input.viewBox.x + input.viewBox.width;
  let maxY = input.viewBox.y + input.viewBox.height;
  for (const box of [startMark.box, finishMark.box]) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  const pad = input.pitch * 0.45;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  const points = solutionPoints(input);
  const poly = points.map((p) => `${num(p[0])},${num(p[1])}`).join(" ");
  const width = 1200;
  const height = Math.max(1, Math.round((width * (maxY - minY)) / (maxX - minX)));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${num(minX)} ${num(minY)} ${num(maxX - minX)} ${num(maxY - minY)}" width="${width}" height="${height}" data-cells="${input.report.cells}" data-bridges="${input.report.bridges}" data-unique="${input.report.uniquePath}">
  <rect class="paper" x="${num(minX)}" y="${num(minY)}" width="${num(maxX - minX)}" height="${num(maxY - minY)}" fill="#ffffff"/>
  <defs><clipPath id="shape">${input.artwork.fills}</clipPath></defs>
  <g id="barriers" clip-path="url(#shape)">${input.artwork.barriers}</g>
  <g id="gaps" fill="#ffffff" clip-path="url(#shape)">${gaps}</g>
  <g id="walls" fill="none" stroke="${input.ink}" stroke-width="${num(input.wall)}" stroke-linecap="square" clip-path="url(#shape)">${walls.inside}</g>
  <g id="necks" fill="none" stroke="${input.ink}" stroke-width="${num(input.wall)}" stroke-linecap="square">${walls.neck}</g>
  <g id="contour" fill="none" stroke="${input.ink}" stroke-width="${num(input.contour)}" stroke-linejoin="round" stroke-linecap="butt">${contour}</g>
  <g id="marks">${startMark.svg}${finishMark.svg}</g>
  <g id="solution" display="none" fill="none" stroke="${input.solutionColor ?? LABEL}" stroke-width="${num(Math.max(input.wall * 1.4, input.pitch * 0.08))}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${num(input.pitch * 0.28)} ${num(input.pitch * 0.18)}" clip-path="url(#shape)">
    <polyline points="${poly}"/>
  </g>
</svg>`;
}

function wallLines(input: RenderInput): { inside: string; neck: string } {
  const inside: string[] = [];
  const neck: string[] = [];
  const { cols, rows, originX, originY, pitch, open, walk, covered } = input;

  const insideMaze = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
    return walk[r * cols + c] === 1;
  };

  const mouths = [mouthRect(input, input.start), mouthRect(input, input.finish)];
  const draw = (x1: number, y1: number, x2: number, y2: number, onNeck: boolean) => {
    for (const [ax, ay, bx, by] of clipMouths(x1, y1, x2, y2, mouths)) {
      const line = `<line class="wall" x1="${num(ax)}" y1="${num(ay)}" x2="${num(bx)}" y2="${num(by)}"/>`;
      if (onNeck) neck.push(line);
      else inside.push(line);
    }
  };

  for (let r = 0; r < rows; r++) {
    for (let edge = 0; edge <= cols; edge++) {
      const left = insideMaze(edge - 1, r);
      const right = insideMaze(edge, r);
      if (!left && !right) continue;
      const passage = left && right && (open[r * cols + (edge - 1)] & DIR_BIT[0]) !== 0;
      if (passage) continue;
      if (left !== right) {
        const owner = left ? edge - 1 : edge;
        if (covered[r * cols + owner]) continue;
      }
      const x = originX + edge * pitch;
      let y1 = originY + r * pitch;
      let y2 = originY + (r + 1) * pitch;
      const both = left && right;
      if (both) {
        if (!insideMaze(edge - 1, r - 1) && !insideMaze(edge, r - 1)) {
          y1 = grow(input, x, y1, 0, -1).y;
        }
        if (!insideMaze(edge - 1, r + 1) && !insideMaze(edge, r + 1)) {
          y2 = grow(input, x, y2, 0, 1).y;
        }
      }
      const leftCovered = left && covered[r * cols + (edge - 1)] === 1;
      const rightCovered = right && covered[r * cols + edge] === 1;
      draw(x, y1, x, y2, !(leftCovered && rightCovered));
    }
  }

  for (let c = 0; c < cols; c++) {
    for (let edge = 0; edge <= rows; edge++) {
      const above = insideMaze(c, edge - 1);
      const below = insideMaze(c, edge);
      if (!above && !below) continue;
      const passage = above && below && (open[(edge - 1) * cols + c] & DIR_BIT[1]) !== 0;
      if (passage) continue;
      if (above !== below) {
        const owner = above ? edge - 1 : edge;
        if (covered[owner * cols + c]) continue;
      }
      const y = originY + edge * pitch;
      let x1 = originX + c * pitch;
      let x2 = originX + (c + 1) * pitch;
      const both = above && below;
      if (both) {
        if (!insideMaze(c - 1, edge - 1) && !insideMaze(c - 1, edge)) {
          x1 = grow(input, x1, y, -1, 0).x;
        }
        if (!insideMaze(c + 1, edge - 1) && !insideMaze(c + 1, edge)) {
          x2 = grow(input, x2, y, 1, 0).x;
        }
      }
      const aboveCovered = above && covered[(edge - 1) * cols + c] === 1;
      const belowCovered = below && covered[edge * cols + c] === 1;
      draw(x1, y, x2, y, !(aboveCovered && belowCovered));
    }
  }

  return { inside: inside.join(""), neck: neck.join("") };
}

/** Prolunga un muro fino al contorno, così il passaggio non gira intorno alla linea. */
function grow(
  input: RenderInput,
  x: number,
  y: number,
  dx: number,
  dy: number,
): { x: number; y: number } {
  const step = Math.min(input.viewBox.width / input.fill.width, input.viewBox.height / input.fill.height);
  const limit = input.pitch * 1.35;
  if (contains(input, x, y)) {
    let cx = x;
    let cy = y;
    let traveled = 0;
    while (traveled < limit) {
      const nx = cx + dx * step;
      const ny = cy + dy * step;
      traveled += step;
      if (!contains(input, nx, ny)) {
        const tuck = input.contour * 0.35;
        return { x: cx + dx * tuck, y: cy + dy * tuck };
      }
      cx = nx;
      cy = ny;
    }
    return { x: cx, y: cy };
  }
  let cx = x;
  let cy = y;
  let traveled = 0;
  while (traveled < limit) {
    cx += dx * step;
    cy += dy * step;
    traveled += step;
    if (contains(input, cx, cy)) {
      return { x: cx + dx * input.contour * 0.35, y: cy + dy * input.contour * 0.35 };
    }
  }
  return { x, y };
}

function contains(input: RenderInput, x: number, y: number): boolean {
  const px = ((x - input.viewBox.x) / input.viewBox.width) * input.fill.width;
  const py = ((y - input.viewBox.y) / input.viewBox.height) * input.fill.height;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  if (ix < 0 || iy < 0 || ix >= input.fill.width || iy >= input.fill.height) return false;
  return input.fill.data[iy * input.fill.width + ix] === 1;
}

type Rect = { x: number; y: number; w: number; h: number };

/** The open passage from the cell edge out through the contour gap. Walls stop before it. */
function mouthRect(input: RenderInput, opening: Opening): Rect {
  const centerX = input.originX + (opening.c + 0.5) * input.pitch;
  const centerY = input.originY + (opening.r + 0.5) * input.pitch;
  const edgeX = input.artwork.native ? centerX : input.originX + opening.c * input.pitch + (opening.dir === 0 ? input.pitch : 0);
  const edgeY = input.artwork.native ? centerY : input.originY + opening.r * input.pitch + (opening.dir === 1 ? input.pitch : 0);
  const pad = input.wall;
  const span = input.corridor + pad * 2;
  const outward = input.contour;
  if (opening.dir === 0 || opening.dir === 2) {
    const far = opening.exitX + (opening.dir === 0 ? outward : -outward);
    const x = Math.min(edgeX, far);
    return { x, y: centerY - span / 2, w: Math.abs(far - edgeX), h: span };
  }
  const far = opening.exitY + (opening.dir === 1 ? outward : -outward);
  const y = Math.min(edgeY, far);
  return { x: centerX - span / 2, y, w: span, h: Math.abs(far - edgeY) };
}

function clipMouths(x1: number, y1: number, x2: number, y2: number, mouths: Rect[]): number[][] {
  let parts = [[x1, y1, x2, y2]];
  for (const mouth of mouths) {
    const next: number[][] = [];
    for (const part of parts) next.push(...clipRect(part[0], part[1], part[2], part[3], mouth));
    parts = next;
  }
  return parts.filter((part) => Math.hypot(part[2] - part[0], part[3] - part[1]) > 0.4);
}

function clipRect(x1: number, y1: number, x2: number, y2: number, rect: Rect): number[][] {
  const horizontal = Math.abs(y1 - y2) < 1e-3;
  const vertical = Math.abs(x1 - x2) < 1e-3;
  if (!horizontal && !vertical) return [[x1, y1, x2, y2]];
  if (horizontal) {
    const y = y1;
    if (y < rect.y || y > rect.y + rect.h) return [[x1, y1, x2, y2]];
    return outside(Math.min(x1, x2), Math.max(x1, x2), rect.x, rect.x + rect.w).map(([a, b]) => [a, y, b, y]);
  }
  const x = x1;
  if (x < rect.x || x > rect.x + rect.w) return [[x1, y1, x2, y2]];
  return outside(Math.min(y1, y2), Math.max(y1, y2), rect.y, rect.y + rect.h).map(([a, b]) => [x, a, x, b]);
}

function outside(lo: number, hi: number, cut0: number, cut1: number): [number, number][] {
  const parts: [number, number][] = [];
  if (lo < cut0 - 0.2) parts.push([lo, Math.min(hi, cut0)]);
  if (hi > cut1 + 0.2) parts.push([Math.max(lo, cut1), hi]);
  return parts.filter(([a, b]) => b - a > 0.4);
}

function contourMarkup(input: RenderInput): string {
  const loops = input.artwork.loops;
  if (!loops?.length) return input.artwork.contours;
  const pieces = cutClosedLoops(
    loops,
    [
      { x: input.start.exitX, y: input.start.exitY, width: input.corridor },
      { x: input.finish.exitX, y: input.finish.exitY, width: input.corridor },
    ],
    Math.max(input.contour * 2, input.pitch * 0.75),
  );
  return pieces
    .map((piece) => {
      const points = piece.points.map((point) => `${num(point.x)},${num(point.y)}`).join(" ");
      if (piece.closed) return `<polygon points="${points}"/>`;
      return `<polyline class="contour-gap" points="${points}"/>`;
    })
    .join("");
}

function strokeGaps(input: RenderInput): string {
  const parts: string[] = [];
  for (let i = 0; i < input.walk.length; i++) {
    if (!input.walk[i] || input.kind[i] !== STROKE) continue;
    const c = i % input.cols;
    const r = (i / input.cols) | 0;
    parts.push(
      rect(
        {
          x: input.originX + c * input.pitch,
          y: input.originY + r * input.pitch,
          w: input.pitch,
          h: input.pitch,
        },
        "gap",
      ),
    );
  }
  return parts.join("");
}

function mark(
  input: RenderInput,
  opening: Opening,
  label: string,
  color: string,
): { svg: string; box: { x: number; y: number; w: number; h: number } } {
  const vx = DX[opening.dir];
  const vy = DY[opening.dir];
  const fontSize = Math.max(input.pitch * 0.72, input.viewBox.width * 0.035);
  const dist = input.contour + fontSize * 0.85;
  const x = opening.exitX + vx * dist;
  const y = opening.exitY + vy * dist;
  const anchor = opening.dir === 0 ? "start" : opening.dir === 2 ? "end" : "middle";
  const baseline = opening.dir === 1 ? "hanging" : opening.dir === 3 ? "auto" : "middle";
  const dy = opening.dir === 3 ? -fontSize * 0.2 : 0;
  const textWidth = fontSize * Math.max(label.length * 0.62, 1.2);
  const left = anchor === "end" ? x - textWidth : anchor === "start" ? x : x - textWidth / 2;
  const right = anchor === "start" ? x + textWidth : anchor === "end" ? x : x + textWidth / 2;
  const box = {
    x: left,
    y: y - fontSize,
    w: right - left,
    h: fontSize * 1.6,
  };
  const svg = `<text x="${num(x)}" y="${num(y + dy)}" fill="${color}" font-family="Shantell Sans, Trebuchet MS, sans-serif" font-size="${num(fontSize)}" font-weight="700" text-anchor="${anchor}" dominant-baseline="${baseline}">${escapeXml(label)}</text>`;
  return { svg, box };
}

function solutionPoints(input: RenderInput): number[][] {
  const centers: number[][] = [];
  for (const index of input.solution) {
    const c = index % input.cols;
    const r = (index / input.cols) | 0;
    centers.push([
      input.originX + (c + 0.5) * input.pitch,
      input.originY + (r + 0.5) * input.pitch,
    ]);
  }
  if (!centers.length) return [];
  const points: number[][] = [[input.start.exitX, input.start.exitY], centers[0]];
  for (let i = 1; i < centers.length; i++) {
    const bent = bendInside(input, centers[i - 1], centers[i]);
    points.push(...bent.slice(1));
  }
  points.push([input.finish.exitX, input.finish.exitY]);
  return points;
}

/** Se la retta tra due caselle esce dalla sagoma, la piega verso l'interno. */
function bendInside(input: RenderInput, a: number[], b: number[]): number[][] {
  if (segmentInside(input, a, b)) return [a, b];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  for (const sign of [1, -1]) {
    for (let step = 1; step <= 4; step++) {
      const dist = input.pitch * 0.22 * step;
      const mid = [(a[0] + b[0]) / 2 + px * sign * dist, (a[1] + b[1]) / 2 + py * sign * dist];
      if (segmentInside(input, a, mid) && segmentInside(input, mid, b)) return [a, mid, b];
    }
  }
  return [a, b];
}

function segmentInside(input: RenderInput, a: number[], b: number[]): boolean {
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    if (!contains(input, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
  }
  return true;
}

function rect(box: { x: number; y: number; w: number; h: number }, className: string): string {
  return `<rect class="${className}" x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}"/>`;
}

function num(value: number): string {
  return (Math.round(value * 100) / 100).toString();
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&apos;";
  });
}

/** The native document remains a vector SVG resource, with its own CSS/ID scope.
 * Only two reversible masks cut entrance/exit apertures. Analysis contours are
 * used exclusively to clip GENERATED content, never to repaint the illustration. */
function renderNative(input: RenderInput): string {
  const art = input.artwork.native!;
  const box = input.viewBox;
  const walls = wallLines(input);
  const mouths = [mouthRect(input, input.start), mouthRect(input, input.finish)];
  const marks = endpointMarks(box, art.exterior, input.pitch, input.start, input.finish, input.startLabel, input.finishLabel, input.startColor, input.finishColor);
  const sourceUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(art.resource)}`;
  const poly = solutionPoints(input).map(p => `${num(p[0])},${num(p[1])}`).join(" ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${marks.viewBox}" data-source-viewbox="${escapeXml(art.viewBox)}" width="${escapeXml(art.width)}" height="${escapeXml(art.height)}" preserveAspectRatio="${escapeXml(art.aspect)}" data-cells="${input.report.cells}" data-unique="${input.report.uniquePath}" data-artwork="native-svg">
  <defs>
    <clipPath id="maze-region">${input.artwork.fills}</clipPath>
    <filter id="maze-paper-only" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
      <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/>
      <feComponentTransfer>
        <feFuncR type="discrete" tableValues="${Array(31).fill(0).join(" ")} 1"/>
        <feFuncG type="discrete" tableValues="${Array(31).fill(0).join(" ")} 1"/>
        <feFuncB type="discrete" tableValues="${Array(31).fill(0).join(" ")} 1"/>
      </feComponentTransfer>
    </filter>
    <mask id="maze-preserve-ink" maskUnits="userSpaceOnUse" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" style="mask-type:luminance">
      <rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="white"/>
      <use href="#source-artwork" filter="url(#maze-paper-only)"/>
    </mask>
    <mask id="maze-apertures" maskUnits="userSpaceOnUse" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" style="mask-type:luminance">
      <rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="white"/>
      <g fill="black">${mouths.map(m => rect(m, "aperture")).join("")}</g>
    </mask>
  </defs>
  <image id="source-artwork" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="none" href="${escapeXml(sourceUrl)}" mask="url(#maze-apertures)"/>
  <g ${art.mode === "interior" ? 'mask="url(#maze-preserve-ink)"' : ""}>
  <g id="walls" fill="none" stroke="${input.ink}" stroke-width="${num(input.wall)}" stroke-linecap="square" clip-path="url(#maze-region)">${walls.inside}${walls.neck}</g>
  <g id="solution" display="none" fill="none" stroke="${input.solutionColor ?? LABEL}" stroke-width="${num(Math.max(input.wall * 1.4, input.pitch * 0.08))}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${num(input.pitch * 0.28)} ${num(input.pitch * 0.18)}">
    <polyline points="${poly}"/>
  </g>
  </g>
  <g id="marks">${marks.markup}</g>
</svg>`;
}
