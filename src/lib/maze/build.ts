import { carveMaze } from "./carve";
import { connectRegions, EDGE, FREE, HOLE, STROKE } from "./connect";
import { countComponents, exteriorMask } from "./mask";
import { renderMaze } from "./render";
import type { BuildInput, MazeReport, Opening } from "./types";

const INK = "#172433";

export type BuildResult = {
  svg: string;
  report: MazeReport;
  openings?: { start: Opening; finish: Opening; candidates: Opening[]; pitch: number };
};

export function buildMaze(input: BuildInput): BuildResult {
  const { fill, stroke, viewBox, artwork, outlineTraced } = input;
  const options = clampOptions(input.options);
  const span = contentSpan(fill, viewBox);
  const longest = Math.max(span.width, span.height, 1);
  const pitch = longest / options.corridorsAcross;
  const wall = pitch * (0.045 + options.wallRatio * 0.22);
  const corridor = pitch - wall;
  const contour = wall * (1.7 + options.contourRatio * 2);

  const cols = Math.max(1, Math.floor(viewBox.width / pitch + 1e-6));
  const rows = Math.max(1, Math.floor(viewBox.height / pitch + 1e-6));
  if (cols * rows > 250_000) return fail('The artwork occupies too little of the SVG canvas. Crop its viewBox around the drawing before generating a maze.', { corridor, bridges: 0, leftOut: 0, outlineTraced });
  const components = countComponents(fill.data, fill.width, fill.height);
  if (components !== 1) {
    return fail(
      "Carica una sola sagoma piena e continua. Le parti separate non vengono collegate attraverso lo spazio vuoto.",
      { corridor, bridges: 0, leftOut: Math.max(0, components - 1), outlineTraced },
    );
  }

  const kind = new Uint8Array(cols * rows);
  const covered = new Uint8Array(cols * rows);
  const outside = exteriorMask(fill.data, fill.width, fill.height);
  const exterior = artwork.native?.exterior ?? { data: outside, width: fill.width, height: fill.height };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = viewBox.x + c * pitch;
      const y = viewBox.y + r * pitch;
      const i = r * cols + c;
      const cx = x + pitch / 2;
      const cy = y + pitch / 2;
      if (pointIn(fill, viewBox, cx, cy)) {
        covered[i] = 1;
        const clearance = artwork.native ? wall * 1.5 : contour * 0.55 + wall;
        const clear =
          pointIn(fill, viewBox, cx + clearance, cy) &&
          pointIn(fill, viewBox, cx - clearance, cy) &&
          pointIn(fill, viewBox, cx, cy + clearance) &&
          pointIn(fill, viewBox, cx, cy - clearance);
        if (rectHits(stroke, viewBox, x, y, pitch, pitch)) kind[i] = STROKE;
        else kind[i] = clear ? FREE : EDGE;
      } else {
        // Outside and enclosed holes are both forbidden maze cells. The
        // connector may open an internal stroke, but cannot cross empty space.
        kind[i] = HOLE;
      }
    }
  }

  const nativeGraph = artwork.native ? navigableGraph(fill, viewBox, kind, cols, rows, pitch, wall * 1.5) : undefined;
  const connected = nativeGraph ?? connectRegions(kind, cols, rows, options.maxGap);
  const cellCount = count(connected.walk);
  if (connected.leftOut > 0) {
    return fail(
      "Una linea interna divide il percorso oltre la larghezza consentita. Aumenta i varchi o semplifica la linea.",
      { corridor, bridges: connected.bridges, leftOut: connected.leftOut, outlineTraced },
    );
  }
  if (cellCount < 2) {
    return fail(
      "La sagoma è troppo stretta per questa densità. Riduci le caselle sul lato lungo, oppure lo spessore del contorno.",
      { corridor, bridges: connected.bridges, leftOut: connected.leftOut, outlineTraced },
    );
  }

  const openings = pickOpenings(
    connected.walk,
    covered,
    cols,
    rows,
    viewBox,
    fill,
    exterior,
    pitch,
    viewBox.x,
    viewBox.y,
    Boolean(artwork.native),
    options.startPosition,
    options.finishPosition,
  );
  if (!openings) {
    return fail(
      "Non trovo due punti sul bordo abbastanza lontani per l'ingresso e l'uscita. Prova con meno caselle.",
      { corridor, bridges: connected.bridges, leftOut: connected.leftOut, outlineTraced },
    );
  }

  const startIndex = openings.start.r * cols + openings.start.c;
  const finishIndex = openings.finish.r * cols + openings.finish.c;
  const carved = carveMaze(
    connected.walk,
    cols,
    rows,
    options.seed,
    startIndex,
    finishIndex,
    nativeGraph?.allowed,
  );

  const report: MazeReport = {
    ok: carved.uniquePath,
    message: "",
    corridorWidth: round(corridor),
    cells: cellCount,
    bridges: connected.bridges,
    leftOut: connected.leftOut,
    uniquePath: carved.uniquePath,
    outlineTraced,
    ignoredIslands: input.ignoredIslands ?? 0,
  };
  report.message = carved.uniquePath
    ? (artwork.native ? "Percorso generato. Artwork SVG originale conservato; dettagli interni evitati." : describe(report))
    : "Il percorso non è unico. Cambia densità e rigenera.";

  const svg = renderMaze({
    viewBox,
    pitch,
    corridor,
    wall,
    contour,
    cols,
    rows,
    originX: viewBox.x,
    originY: viewBox.y,
    walk: connected.walk,
    covered,
    kind,
    fill,
    open: carved.open,
    start: openings.start,
    finish: openings.finish,
    startLabel: options.startLabel,
    finishLabel: options.finishLabel,
    solutionColor: options.solutionColor,
    startColor: options.startColor,
    finishColor: options.finishColor,
    solution: carved.solution,
    artwork,
    ink: artwork.native?.mode === "silhouette" ? "#ffffff" : INK,
    report,
  });

  return { svg, report, openings: { ...openings, pitch } };
}

function describe(report: MazeReport): string {
  const parts = [
    "Percorso unico.",
    report.bridges > 0 ? `Varchi aperti: ${report.bridges}.` : "Nessuna linea da attraversare.",
    report.leftOut > 0 ? `Parti lasciate piene: ${report.leftOut}.` : "",
    report.outlineTraced ? "Contorno ricostruito dal tratto." : "",
    report.ignoredIslands ? `Dettagli isolati esclusi: ${report.ignoredIslands}.` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

function fail(
  message: string,
  extra: { corridor: number; bridges: number; leftOut: number; outlineTraced: boolean },
): BuildResult {
  return {
    svg: "",
    report: {
      ok: false,
      message,
      corridorWidth: round(extra.corridor),
      cells: 0,
      bridges: extra.bridges,
      leftOut: extra.leftOut,
      uniquePath: false,
      outlineTraced: extra.outlineTraced,
    },
  };
}

function pickOpenings(
  walk: Uint8Array,
  covered: Uint8Array,
  cols: number,
  rows: number,
  viewBox: BuildInput["viewBox"],
  fill: BuildInput["fill"],
  exterior: BuildInput["fill"],
  pitch: number,
  originX: number,
  originY: number,
  native: boolean,
  startPosition?: { x: number; y: number },
  finishPosition?: { x: number; y: number },
): { start: Opening; finish: Opening; candidates: Opening[] } | null {
  const candidates: Opening[] = [];
  const limit = pitch * 2.5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (!walk[i] || !covered[i]) continue;
      for (let dir = 0; dir < 4; dir++) {
        const hit = rayExit(
          c,
          r,
          dir as 0 | 1 | 2 | 3,
          originX,
          originY,
          pitch,
          viewBox,
          fill,
          exterior,
          walk,
          cols,
          rows,
          limit,
          native,
        );
        if (hit) candidates.push({ c, r, dir: dir as 0 | 1 | 2 | 3, exitX: hit.x, exitY: hit.y });
      }
    }
  }
  if (candidates.length < 2) return null;

  let bestI = 0;
  let bestJ = 1;
  let bestD = -1;
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      if (!compatibleOpenings(candidates[i], candidates[j], pitch)) continue;
      const dx = candidates[i].exitX - candidates[j].exitX;
      const dy = candidates[i].exitY - candidates[j].exitY;
      const d = dx * dx + dy * dy;
      if (d > bestD) {
        bestD = d;
        bestI = i;
        bestJ = j;
      }
    }
  }
  if (bestD < 0) return null;
  let start = candidates[bestI], finish = candidates[bestJ];
  const nearest = (point: { x: number; y: number }, choices: Opening[]) => choices.reduce((best, item) =>
    Math.hypot(item.exitX - point.x, item.exitY - point.y) < Math.hypot(best.exitX - point.x, best.exitY - point.y) ? item : best);
  if (startPosition) {
    const choices = candidates.filter(a => candidates.some(b => compatibleOpenings(a, b, pitch)));
    start = nearest(startPosition, choices);
    if (!compatibleOpenings(start, finish, pitch)) finish = candidates.find(b => compatibleOpenings(start, b, pitch))!;
  }
  if (finishPosition) {
    finish = nearest(finishPosition, candidates.filter(b => compatibleOpenings(start, b, pitch)));
  }
  return { start, finish, candidates };
}

export function compatibleOpenings(a: Opening, b: Opening, pitch: number): boolean {
  return (a.c !== b.c || a.r !== b.r) && Math.hypot(a.exitX - b.exitX, a.exitY - b.exitY) > pitch * 1.6;
}

function rayExit(
  c: number,
  r: number,
  dir: 0 | 1 | 2 | 3,
  originX: number,
  originY: number,
  pitch: number,
  viewBox: BuildInput["viewBox"],
  fill: BuildInput["fill"],
  exterior: BuildInput["fill"],
  walk: Uint8Array,
  cols: number,
  rows: number,
  limit: number,
  native: boolean,
): { x: number; y: number } | null {
  const vx = dir === 0 ? 1 : dir === 2 ? -1 : 0;
  const vy = dir === 1 ? 1 : dir === 3 ? -1 : 0;
  const nc = c + vx;
  const nr = r + vy;
  if (nc >= 0 && nr >= 0 && nc < cols && nr < rows && walk[nr * cols + nc]) return null;
  const x0 = originX + (c + 0.5) * pitch;
  const y0 = originY + (r + 0.5) * pitch;
  const step = Math.min(viewBox.width / fill.width, viewBox.height / fill.height);
  let leftRegion = false;
  let firstExit = 0;
  for (let d = 0; d <= limit; d += step) {
    const x = x0 + vx * d;
    const y = y0 + vy * d;
    if (!pointIn(fill, viewBox, x, y)) {
      if (!leftRegion) firstExit = d;
      leftRegion = true;
      const insideViewBox =
        x >= viewBox.x &&
        y >= viewBox.y &&
        x < viewBox.x + viewBox.width &&
        y < viewBox.y + viewBox.height;
      if (!insideViewBox || pointIn(exterior, viewBox, x, y)) {
        if (native) {
          // A full-width mouth must approach the same border, not slice a
          // neighbouring leaf/seed that happens to sit beside its centerline.
          // The outward channel and label must not re-enter other artwork.
          for (let along = pitch * 0.25; along < pitch * 2; along += step) {
            for (const offset of [-pitch * 0.5, 0, pitch * 0.5]) {
              const ax = x + vx * along + vy * offset;
              const ay = y + vy * along + vx * offset;
              const inBox = ax >= viewBox.x && ay >= viewBox.y && ax < viewBox.x + viewBox.width && ay < viewBox.y + viewBox.height;
              if (inBox && !pointIn(exterior, viewBox, ax, ay)) return null;
            }
          }
          for (let along = 0; along < firstExit - pitch * 0.2; along += step) {
            for (const offset of [-pitch * 0.48, pitch * 0.48]) {
              if (!pointIn(fill, viewBox, x0 + vx * along + vy * offset, y0 + vy * along + vx * offset)) return null;
            }
          }
        }
        return { x, y };
      }
    } else if (leftRegion) {
      // Never tunnel through a seed or another enclosed region.
      return null;
    }
  }
  return null;
}

function contentSpan(mask: BuildInput["fill"], viewBox: BuildInput["viewBox"]): { width: number; height: number } {
  let minX = mask.width;
  let minY = mask.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return { width: viewBox.width, height: viewBox.height };
  return {
    width: ((maxX - minX + 1) / mask.width) * viewBox.width,
    height: ((maxY - minY + 1) / mask.height) * viewBox.height,
  };
}

function pointIn(
  mask: BuildInput["fill"],
  viewBox: BuildInput["viewBox"],
  x: number,
  y: number,
): boolean {
  const px = ((x - viewBox.x) / viewBox.width) * mask.width;
  const py = ((y - viewBox.y) / viewBox.height) * mask.height;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  if (ix < 0 || iy < 0 || ix >= mask.width || iy >= mask.height) return false;
  return mask.data[iy * mask.width + ix] === 1;
}

function rectHits(
  mask: BuildInput["fill"],
  viewBox: BuildInput["viewBox"],
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const bounds = pixelBounds(mask, viewBox, x, y, w, h);
  if (!bounds) return false;
  for (let py = bounds.y0; py < bounds.y1; py++) {
    for (let px = bounds.x0; px < bounds.x1; px++) {
      if (mask.data[py * mask.width + px]) return true;
    }
  }
  return false;
}

function pixelBounds(
  mask: BuildInput["fill"],
  viewBox: BuildInput["viewBox"],
  x: number,
  y: number,
  w: number,
  h: number,
): { x0: number; y0: number; x1: number; y1: number } | null {
  const x0 = Math.floor(((x - viewBox.x) / viewBox.width) * mask.width);
  const y0 = Math.floor(((y - viewBox.y) / viewBox.height) * mask.height);
  const x1 = Math.ceil(((x + w - viewBox.x) / viewBox.width) * mask.width);
  const y1 = Math.ceil(((y + h - viewBox.y) / viewBox.height) * mask.height);
  if (x0 < 0 || y0 < 0 || x1 > mask.width || y1 > mask.height) return null;
  if (x0 >= x1 || y0 >= y1) return null;
  return { x0, y0, x1, y1 };
}

function clampOptions(options: BuildInput["options"]): BuildInput["options"] {
  const color = (value: string | undefined, fallback: string) => /^#[0-9a-f]{6}$/i.test(value ?? "") ? value!.toLowerCase() : fallback;
  const label = (value: string, fallback: string) => {
    const clean = value.replace(/\s+/g, " ").trim().slice(0, 24);
    return clean || fallback;
  };
  return {
    ...options,
    corridorsAcross: clamp(Math.round(options.corridorsAcross), 6, 36),
    wallRatio: clamp(options.wallRatio, 0.1, 0.46),
    contourRatio: clamp(options.contourRatio, 0.16, 0.9),
    maxGap: clamp(Math.round(options.maxGap), 1, 8),
    startLabel: label(options.startLabel, "START"),
    finishLabel: label(options.finishLabel, "FINISH"),
    solutionColor: color(options.solutionColor, "#14a3d0"),
    startColor: color(options.startColor, "#127758"),
    finishColor: color(options.finishColor, "#b65323"),
    seed: options.seed >>> 0,
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function count(values: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < values.length; i++) if (values[i]) n++;
  return n;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Restrict graph edges to continuous clear strips; a seed between cell centers
 * must block adjacency even when neither center lands on it. */
function navigableGraph(fill: BuildInput["fill"], box: BuildInput["viewBox"], kind: Uint8Array, cols: number, rows: number, pitch: number, clearance: number) {
  const allowed = new Uint8Array(kind.length);
  const pixel = Math.min(box.width / fill.width, box.height / fill.height);
  const steps = Math.ceil(pitch / pixel);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (kind[i] !== FREE) continue;
    for (const [dc, dr, bit, opposite] of [[1, 0, 1, 4], [0, 1, 2, 8]]) {
      const nc = c + dc, nr = r + dr, j = nr * cols + nc;
      if (nc >= cols || nr >= rows || kind[j] !== FREE) continue;
      let clear = true;
      for (let k = 0; k <= steps && clear; k++) for (const offset of [-clearance, 0, clearance]) {
        const x = box.x + (c + 0.5 + dc * k / steps) * pitch + dr * offset;
        const y = box.y + (r + 0.5 + dr * k / steps) * pitch + dc * offset;
        if (!pointIn(fill, box, x, y)) { clear = false; break; }
      }
      if (clear) { allowed[i] |= bit; allowed[j] |= opposite; }
    }
  }
  const seen = new Uint8Array(kind.length);
  let largest: number[] = [];
  for (let i = 0; i < kind.length; i++) {
    if (seen[i] || kind[i] !== FREE) continue;
    const queue = [i]; seen[i] = 1;
    for (let head = 0; head < queue.length; head++) {
      const index = queue[head];
      for (const [bit, offset] of [[1, 1], [2, cols], [4, -1], [8, -cols]]) {
        const next = index + offset;
        if ((allowed[index] & bit) && !seen[next]) { seen[next] = 1; queue.push(next); }
      }
    }
    if (queue.length > largest.length) largest = queue;
  }
  const walk = new Uint8Array(kind.length);
  for (const i of largest) walk[i] = 1;
  return { walk, allowed, bridges: 0, leftOut: 0 };
}
