/** Pixels of empty space reachable from the border. A hole is empty and not in this mask. */
export function exteriorMask(fill: Uint8Array, width: number, height: number): Uint8Array {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const push = (index: number) => {
    if (index < 0 || index >= seen.length || seen[index] || fill[index]) return;
    seen[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    if (x > 0) push(index - 1);
    if (x + 1 < width) push(index + 1);
    if (index >= width) push(index - width);
    if (index + width < seen.length) push(index + width);
  }
  return seen;
}

/** Number of four-connected filled regions in a binary mask. */
export function countComponents(mask: Uint8Array, width: number, height: number): number {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let components = 0;

  for (let start = 0; start < seen.length; start++) {
    if (!mask[start] || seen[start]) continue;
    components++;
    let head = 0;
    let tail = 0;
    const push = (index: number) => {
      if (mask[index] && !seen[index]) {
        seen[index] = 1;
        queue[tail++] = index;
      }
    };
    seen[start] = 1;
    queue[tail++] = start;

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      if (x > 0) push(index - 1);
      if (x + 1 < width) push(index + 1);
      if (index >= width) push(index - width);
      if (index + width < seen.length) push(index + width);
    }
  }

  return components;
}

export type ComponentInfo = {
  size: number;
  centerX: number;
  centerY: number;
};

/** Return the largest 4-connected component and basic stats for every island. */
export function largestComponent(
  mask: Uint8Array,
  width: number,
  height: number,
): { data: Uint8Array; components: ComponentInfo[] } {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const components: ComponentInfo[] = [];
  let largestPixels = new Int32Array(0);

  for (let start = 0; start < seen.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let head = 0;
    let tail = 0;
    let sumX = 0;
    let sumY = 0;
    const push = (index: number) => {
      if (mask[index] && !seen[index]) {
        seen[index] = 1;
        queue[tail++] = index;
      }
    };
    seen[start] = 1;
    queue[tail++] = start;

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = (index / width) | 0;
      sumX += x;
      sumY += y;
      if (x > 0) push(index - 1);
      if (x + 1 < width) push(index + 1);
      if (index >= width) push(index - width);
      if (index + width < seen.length) push(index + width);
    }

    components.push({ size: tail, centerX: sumX / tail, centerY: sumY / tail });
    if (tail > largestPixels.length) largestPixels = queue.slice(0, tail);
  }

  const data = new Uint8Array(width * height);
  for (const index of largestPixels) data[index] = 1;
  components.sort((a, b) => b.size - a.size);
  return { data, components };
}
