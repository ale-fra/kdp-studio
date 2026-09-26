import { mulberry32 } from "./random";

const DC = [1, 0, -1, 0];
const DR = [0, 1, 0, -1];
/** Est, sud, ovest, nord. */
export const DIR_BIT = [1, 2, 4, 8];
const OPPOSITE = [4, 8, 1, 2];

export type CarveResult = {
  open: Uint8Array;
  uniquePath: boolean;
  solution: number[];
};

/**
 * Labirinto perfetto: un albero sulle caselle percorribili.
 * Tra due caselle esiste un solo percorso.
 */
export function carveMaze(
  walk: Uint8Array,
  cols: number,
  rows: number,
  seed: number,
  startIndex: number,
  finishIndex: number,
  allowed?: Uint8Array,
): CarveResult {
  const n = cols * rows;
  const open = new Uint8Array(n);
  const rng = mulberry32(seed);
  const visited = new Uint8Array(n);
  const stack: number[] = [];

  let start = startIndex;
  if (!walk[start]) {
    start = walk.indexOf(1);
  }
  if (start < 0) {
    return { open, uniquePath: false, solution: [] };
  }

  stack.push(start);
  visited[start] = 1;

  while (stack.length) {
    const i = stack[stack.length - 1];
    const c = i % cols;
    const r = (i / cols) | 0;
    const options: number[] = [];
    for (let d = 0; d < 4; d++) {
      if (allowed && !(allowed[i] & DIR_BIT[d])) continue;
      const nc = c + DC[d];
      const nr = r + DR[d];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const j = nr * cols + nc;
      if (walk[j] && !visited[j]) options.push(d);
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const d = options[(rng() * options.length) | 0];
    const j = (r + DR[d]) * cols + (c + DC[d]);
    open[i] |= DIR_BIT[d];
    open[j] |= OPPOSITE[d];
    visited[j] = 1;
    stack.push(j);
  }

  let cells = 0;
  let links = 0;
  let seenVisit = 0;
  for (let i = 0; i < n; i++) {
    if (!walk[i]) continue;
    cells++;
    if (visited[i]) seenVisit++;
    links += bitCount(open[i]);
  }
  links /= 2;
  const tree = cells === 0 || (links === cells - 1 && seenVisit === cells);
  const solution = tree ? pathBetween(open, walk, cols, rows, startIndex, finishIndex) : [];
  const uniquePath = tree && solution.length > 0;
  return { open, uniquePath, solution };
}

function bitCount(v: number): number {
  let n = 0;
  while (v) {
    n += v & 1;
    v >>= 1;
  }
  return n;
}

function pathBetween(
  open: Uint8Array,
  walk: Uint8Array,
  cols: number,
  rows: number,
  start: number,
  finish: number,
): number[] {
  if (!walk[start] || !walk[finish]) return [];
  const parent = new Int32Array(cols * rows).fill(-1);
  const q: number[] = [start];
  parent[start] = start;
  let qh = 0;
  while (qh < q.length) {
    const i = q[qh++];
    if (i === finish) break;
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let d = 0; d < 4; d++) {
      if ((open[i] & DIR_BIT[d]) === 0) continue;
      const nc = c + DC[d];
      const nr = r + DR[d];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const j = nr * cols + nc;
      if (parent[j] !== -1) continue;
      parent[j] = i;
      q.push(j);
    }
  }
  if (parent[finish] === -1) return [];
  const path: number[] = [];
  let i = finish;
  while (i !== start) {
    path.push(i);
    i = parent[i];
  }
  path.push(start);
  path.reverse();
  return path;
}
