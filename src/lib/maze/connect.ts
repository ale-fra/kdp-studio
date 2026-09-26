/** Empty pixels connected to the SVG viewport edge. */
export const OUT = 0;
/** Cells fully inside the silhouette and clear of barriers. */
export const FREE = 1;
/** Cells crossed by a drawn internal line. */
export const STROKE = 2;
/** Empty pixels enclosed by the silhouette. */
export const HOLE = 3;
/** Cells that touch the silhouette edge and cannot hold a full corridor. */
export const MARGIN = 4;
/** Cells too close to the outline to safely draw a wall. */
export const EDGE = 5;

const DC = [1, 0, -1, 0];
const DR = [0, 1, 0, -1];

export type ConnectResult = {
  walk: Uint8Array;
  bridges: number;
  leftOut: number;
};

/**
 * Connects maze regions by opening the shortest path through internal strokes.
 * Empty space, holes, margins, and contour cells are never traversable.
 */
export function connectRegions(
  kind: Uint8Array,
  cols: number,
  rows: number,
  maxGap: number,
): ConnectResult {
  const n = cols * rows;
  const walk = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === FREE) walk[i] = 1;
  }

  let bridges = 0;
  for (let guard = 0; guard < 64; guard++) {
    const path = shortestStrokeBridge(walk, kind, cols, rows, maxGap);
    if (!path) break;
    for (const index of path) walk[index] = 1;
    bridges++;
  }

  const labels = label(walk, cols, rows);
  const counts = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (walk[i]) counts.set(labels[i], (counts.get(labels[i]) ?? 0) + 1);
  }

  let main = 0;
  let mainCount = -1;
  for (const [id, count] of counts) {
    if (count > mainCount) {
      main = id;
      mainCount = count;
    }
  }

  let leftOut = 0;
  for (const [id, count] of counts) {
    if (id !== main && count > 0) leftOut++;
  }
  if (counts.size > 0) {
    for (let i = 0; i < n; i++) {
      if (walk[i] && labels[i] !== main) walk[i] = 0;
    }
  }

  return { walk, bridges, leftOut };
}

export function label(walk: Uint8Array, cols: number, rows: number): Int32Array {
  const labels = new Int32Array(cols * rows);
  let next = 0;
  const stack: number[] = [];
  for (let start = 0; start < walk.length; start++) {
    if (!walk[start] || labels[start]) continue;
    next++;
    stack.push(start);
    labels[start] = next;
    while (stack.length) {
      const i = stack.pop()!;
      const c = i % cols;
      const r = (i / cols) | 0;
      for (let d = 0; d < 4; d++) {
        const nc = c + DC[d];
        const nr = r + DR[d];
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc;
        if (!walk[j] || labels[j]) continue;
        labels[j] = next;
        stack.push(j);
      }
    }
  }
  return labels;
}

function shortestStrokeBridge(
  walk: Uint8Array,
  kind: Uint8Array,
  cols: number,
  rows: number,
  maxGap: number,
): number[] | null {
  const labels = label(walk, cols, rows);
  let componentCount = 0;
  for (const value of labels) componentCount = Math.max(componentCount, value);
  if (componentCount < 2) return null;

  let bestPath: number[] | null = null;
  let bestCost = Infinity;
  for (let component = 1; component <= componentCount; component++) {
    const result = bridgeFrom(component, walk, kind, labels, cols, rows, maxGap);
    if (!result) continue;
    if (result.cost < bestCost) {
      bestPath = result.path;
      bestCost = result.cost;
    }
  }
  return bestPath;
}

function bridgeFrom(
  source: number,
  walk: Uint8Array,
  kind: Uint8Array,
  labels: Int32Array,
  cols: number,
  rows: number,
  maxGap: number,
): { path: number[]; cost: number } | null {
  const n = cols * rows;
  const parent = new Int32Array(n).fill(-1);
  const distance = new Int16Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < n; i++) {
    if (walk[i] && labels[i] === source) {
      distance[i] = 0;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const i = queue[head++];
    const c = i % cols;
    const r = (i / cols) | 0;
    const cost = distance[i];

    for (let d = 0; d < 4; d++) {
      const nc = c + DC[d];
      const nr = r + DR[d];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const j = nr * cols + nc;

      if (walk[j]) {
        if (cost > 0 && labels[j] !== source && labels[j] !== 0) {
          return { path: chain(parent, i, walk), cost };
        }
        continue;
      }

      if (kind[j] !== STROKE || distance[j] >= 0 || cost >= maxGap) continue;
      distance[j] = cost + 1;
      parent[j] = i;
      queue[tail++] = j;
    }
  }

  return null;
}

function chain(parent: Int32Array, index: number, walk: Uint8Array): number[] {
  const path: number[] = [];
  let current = index;
  while (current >= 0 && !walk[current]) {
    path.push(current);
    current = parent[current];
  }
  path.reverse();
  return path;
}
