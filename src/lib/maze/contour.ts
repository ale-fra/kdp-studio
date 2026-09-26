export type Point = { x: number; y: number };

export type ContourGap = {
  x: number;
  y: number;
  /** Lunghezza da togliere lungo il contorno, estremi piatti. */
  width: number;
};

export type ContourPiece = {
  points: Point[];
  closed: boolean;
};

/**
 * Toglie un tratto dal contorno, centrato sul punto del bordo più vicino al varco.
 * Il buco resta un anello chiuso se il varco non ci cade sopra.
 */
export function cutClosedLoops(loops: Point[][], gaps: ContourGap[], maxDist: number): ContourPiece[] {
  const drawn: ContourPiece[] = [];
  for (const loop of loops) {
    const ring = normalize(loop);
    if (ring.length < 3) continue;
    const lengths = segmentLengths(ring);
    const total = lengths.reduce((sum, length) => sum + length, 0);
    if (total < 1) continue;
    const cum = cumulative(lengths);
    const cuts = gaps
      .map((gap) => ({ ...nearest(ring, cum, total, gap), width: gap.width }))
      .filter((hit) => hit.dist <= maxDist && hit.width > 0);
    if (!cuts.length) {
      drawn.push({ points: ring, closed: true });
      continue;
    }
    const spans = keepSpans(total, cuts);
    let wrapped: [number, number] | null = null;
    if (spans.length >= 2 && spans[0][0] <= 1e-3 && spans[spans.length - 1][1] >= total - 1e-3) {
      const head = spans.shift()!;
      const tail = spans.pop()!;
      wrapped = [tail[0], head[1]];
    }
    for (const [start, end] of spans) {
      const piece = slice(ring, cum, total, start, end);
      if (piece.length > 1) drawn.push({ points: piece, closed: false });
    }
    if (wrapped) {
      const piece = wrapSlice(ring, cum, total, wrapped[0], wrapped[1]);
      if (piece.length > 1) drawn.push({ points: piece, closed: false });
    }
  }
  return drawn;
}

export function loopsFromPath(d: string): Point[][] {
  const loops: Point[][] = [];
  let current: Point[] = [];
  const tokens = d.match(/[MLZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let command = "";
  const read = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const token = tokens[i];
    if (/^[MLZ]$/i.test(token)) {
      command = token.toUpperCase();
      i++;
    }
    if (command === "M" || command === "L") {
      if (i + 1 >= tokens.length) break;
      const point = { x: read(), y: read() };
      if (command === "M" && current.length) {
        if (current.length > 2) loops.push(current);
        current = [point];
      } else {
        current.push(point);
      }
      if (command === "M") command = "L";
    } else if (command === "Z") {
      if (current.length > 2) loops.push(current);
      current = [];
      command = "";
    } else {
      i++;
    }
  }
  if (current.length > 2) loops.push(current);
  return loops;
}

function normalize(points: Point[]): Point[] {
  const cleaned: Point[] = [];
  for (const point of points) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || distance(prev, point) > 1e-4) cleaned.push(point);
  }
  if (cleaned.length > 2 && distance(cleaned[0], cleaned[cleaned.length - 1]) < 1e-3) cleaned.pop();
  return cleaned;
}

function segmentLengths(points: Point[]): number[] {
  return points.map((point, index) => distance(point, points[(index + 1) % points.length]));
}

function cumulative(lengths: number[]): number[] {
  const cum = [0];
  for (const length of lengths) cum.push(cum[cum.length - 1] + length);
  return cum;
}

function nearest(
  points: Point[],
  cum: number[],
  total: number,
  target: Point,
): { arc: number; dist: number } {
  let bestDist = Infinity;
  let bestArc = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const length = cum[i + 1] - cum[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const denom = dx * dx + dy * dy;
    const t = denom === 0 ? 0 : clamp(((target.x - a.x) * dx + (target.y - a.y) * dy) / denom, 0, 1);
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    const dist = Math.hypot(target.x - x, target.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      bestArc = cum[i] + length * t;
      if (bestArc >= total) bestArc = 0;
    }
  }
  return { arc: bestArc, dist: bestDist };
}

function keepSpans(total: number, cuts: { arc: number; width: number }[]): [number, number][] {
  const removed: [number, number][] = [];
  for (const cut of cuts) {
    const half = cut.width / 2;
    if (half * 2 >= total - 1e-3) return [];
    const start = mod(cut.arc - half, total);
    const end = mod(cut.arc + half, total);
    if (start <= end) removed.push([start, end]);
    else {
      removed.push([start, total]);
      removed.push([0, end]);
    }
  }
  removed.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of removed) {
    const last = merged[merged.length - 1];
    if (!last || span[0] > last[1]) merged.push([span[0], span[1]]);
    else last[1] = Math.max(last[1], span[1]);
  }
  const keep: [number, number][] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor + 1e-3) keep.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (total - cursor > 1e-3) keep.push([cursor, total]);
  return keep.filter(([start, end]) => end - start > 0.4);
}

function wrapSlice(points: Point[], cum: number[], total: number, start: number, end: number): Point[] {
  const first = slice(points, cum, total, start, total);
  const second = slice(points, cum, total, 0, end);
  if (first.length && second.length && distance(first[first.length - 1], second[0]) < 1e-2) second.shift();
  return first.concat(second);
}

function slice(points: Point[], cum: number[], total: number, start: number, end: number): Point[] {
  const piece = [pointAt(points, cum, total, start)];
  for (let i = 1; i < points.length; i++) {
    if (cum[i] > start + 1e-4 && cum[i] < end - 1e-4) piece.push(points[i]);
  }
  const stop = pointAt(points, cum, total, Math.min(end, total - 1e-6));
  if (distance(piece[piece.length - 1], stop) > 1e-3) piece.push(stop);
  return piece;
}

function pointAt(points: Point[], cum: number[], total: number, arc: number): Point {
  if (arc <= 0) return points[0];
  if (arc >= total) return points[0];
  let index = 0;
  while (index < points.length - 1 && cum[index + 1] < arc) index++;
  const span = cum[index + 1] - cum[index];
  const t = span === 0 ? 0 : (arc - cum[index]) / span;
  const a = points[index];
  const b = points[(index + 1) % points.length];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function mod(value: number, total: number): number {
  const wrapped = value % total;
  return wrapped < 0 ? wrapped + total : wrapped;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
