import type { Box } from "./types";

/**
 * Contorno di una maschera, un punto per pixel.
 * I buchi restano anelli separati; il riempimento è even-odd.
 */
export function traceMask(mask: Uint8Array, width: number, height: number, viewBox: Box): string {
  const from = new Map<string, string[]>();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const a = `${x1},${y1}`;
    const b = `${x2},${y2}`;
    const list = from.get(a);
    if (list) list.push(b);
    else from.set(a, [b]);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      const left = x === 0 || !mask[y * width + x - 1];
      const right = x === width - 1 || !mask[y * width + x + 1];
      const up = y === 0 || !mask[(y - 1) * width + x];
      const down = y === height - 1 || !mask[(y + 1) * width + x];
      if (up) add(x, y, x + 1, y);
      if (right) add(x + 1, y, x + 1, y + 1);
      if (down) add(x + 1, y + 1, x, y + 1);
      if (left) add(x, y + 1, x, y);
    }
  }

  const used = new Set<string>();
  const loops: string[][] = [];
  for (const [start, ends] of from) {
    for (const end of ends) {
      if (used.has(`${start}->${end}`)) continue;
      const loop = [start];
      let cur = start;
      let next = end;
      let guard = 0;
      const limit = width * height * 4 + 8;
      while (guard++ < limit) {
        used.add(`${cur}->${next}`);
        loop.push(next);
        if (next === start) break;
        const options = from.get(next);
        if (!options) break;
        const nxt = options.find((candidate) => !used.has(`${next}->${candidate}`));
        if (!nxt) break;
        cur = next;
        next = nxt;
      }
      if (loop.length > 3 && loop[loop.length - 1] === start) loops.push(loop);
    }
  }

  if (!loops.length) return "";

  const sx = viewBox.width / width;
  const sy = viewBox.height / height;
  const parts: string[] = [];
  for (const loop of loops) {
    const cmds: string[] = [];
    loop.forEach((point, index) => {
      const [x, y] = point.split(",").map(Number);
      const px = viewBox.x + x * sx;
      const py = viewBox.y + y * sy;
      cmds.push(`${index === 0 ? "M" : "L"}${round(px)} ${round(py)}`);
    });
    cmds.push("Z");
    parts.push(cmds.join(" "));
  }
  return parts.join(" ");
}

function round(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}
