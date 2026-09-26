import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildMaze } from "./maze/build";
import { fillFraction, floodInterior } from "./maze/raster";
import { cutClosedLoops } from "./maze/contour";
import { carveMaze } from "./maze/carve";
import { connectRegions, FREE, HOLE, MARGIN, OUT, STROKE } from "./maze/connect";
import { traceMask } from "./maze/trace";
import { DEFAULT_OPTIONS, type Mask } from "./maze/types";

const emptyArt = { fills: "", barriers: "", contours: "" };

function mask(width: number, height: number, paint: (x: number, y: number) => boolean): Mask {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (paint(x, y)) data[y * width + x] = 1;
    }
  }
  return { data, width, height };
}

describe("connectRegions", () => {
  it("opens one corridor through a blocking line", () => {
    const cols = 7;
    const rows = 3;
    const kind = new Uint8Array(cols * rows).fill(FREE);
    for (let r = 0; r < rows; r++) kind[r * cols + 3] = STROKE;
    const result = connectRegions(kind, cols, rows, 3);
    const walked = [...result.walk].filter(Boolean).length;
    assert.equal(result.bridges, 1);
    assert.equal(walked, cols * rows - rows + 1);
    assert.equal(result.leftOut, 0);
  });

  it("does not connect regions through outside space or enter a hole", () => {
    const cols = 9;
    const rows = 1;
    const kind = new Uint8Array(cols).fill(OUT);
    kind[0] = FREE;
    kind[1] = FREE;
    kind[2] = MARGIN;
    kind[3] = OUT;
    kind[4] = MARGIN;
    kind[5] = FREE;
    kind[6] = FREE;
    kind[7] = HOLE;
    kind[8] = FREE;
    const result = connectRegions(kind, cols, rows, 2);
    assert.equal(result.bridges, 0);
    assert.equal(result.walk[3], 0);
    assert.equal(result.walk[7], 0);
    assert.equal(result.walk[8], 0);
    assert.equal(result.leftOut, 2);
  });

  it("leaves distant regions unjoined", () => {
    const cols = 10;
    const rows = 2;
    const kind = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      kind[r * cols + 0] = FREE;
      kind[r * cols + 1] = FREE;
      kind[r * cols + 8] = FREE;
      kind[r * cols + 9] = FREE;
    }
    const result = connectRegions(kind, cols, rows, 2);
    assert.equal(result.bridges, 0);
    assert.equal(result.leftOut, 1);
    assert.equal([...result.walk].filter(Boolean).length, 4);
  });
});

describe("carveMaze", () => {
  it("builds a tree with a single path between two cells", () => {
    const cols = 5;
    const rows = 4;
    const walk = new Uint8Array(cols * rows).fill(1);
    const carved = carveMaze(walk, cols, rows, 3, 0, cols * rows - 1);
    assert.equal(carved.uniquePath, true);
    assert.equal(carved.solution[0], 0);
    assert.equal(carved.solution[carved.solution.length - 1], cols * rows - 1);
    let links = 0;
    for (const value of carved.open) {
      links += [1, 2, 4, 8].reduce((sum, bit) => sum + ((value & bit) === bit ? 1 : 0), 0);
    }
    assert.equal(links / 2, cols * rows - 1);
  });
});

describe("buildMaze", () => {
  it("fills a rectangle with one path and two openings", () => {
    const fill = mask(100, 60, () => true);
    const stroke = mask(100, 60, () => false);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 100, height: 60 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 10, seed: 2 },
      artwork: {
        fills: `<rect x="0" y="0" width="100" height="60" fill="#172433"/>`,
        barriers: "",
        contours: `<rect x="0" y="0" width="100" height="60"/>`,
        loops: [
          [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 60 },
            { x: 0, y: 60 },
          ],
        ],
      },
      outlineTraced: false,
    });
    assert.equal(result.report.ok, true);
    assert.equal(result.report.uniquePath, true);
    assert.equal(result.report.bridges, 0);
    assert.ok((result.report.cells) > (8));
    assert.ok((result.svg).includes("data-unique=\"true\""));
    assert.ok(!(result.svg).includes('class="opening"'));
    assert.equal(result.svg.match(/class="contour-gap"/g)?.length, 2);
    assert.ok((result.svg).includes(">START<"));
    assert.ok((result.svg).includes(">FINISH<"));
    assert.ok((result.svg).includes('class="wall"'));
    assert.ok((result.svg).includes('id="solution" display="none"'));
  });

  it("crosses a line that splits the shape", () => {
    const fill = mask(80, 40, () => true);
    const stroke = mask(80, 40, (x) => x >= 38 && x <= 42);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 80, height: 40 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 8, maxGap: 3, seed: 1 },
      artwork: emptyArt,
      outlineTraced: false,
    });
    assert.equal(result.report.ok, true);
    assert.ok((result.report.bridges) >= (1));
    assert.equal(result.report.uniquePath, true);
  });

  it("rejects two shapes separated by an empty band", () => {
    const fill = mask(100, 40, (x) => x < 40 || x >= 52);
    const stroke = mask(100, 40, () => false);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 100, height: 40 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 10, maxGap: 3, seed: 1 },
      artwork: emptyArt,
      outlineTraced: false,
    });
    assert.equal(result.report.ok, false);
    assert.equal(result.report.bridges, 0);
    assert.equal(result.report.leftOut, 1);
    assert.ok((result.report.message).includes("non vengono collegate attraverso lo spazio vuoto"));
  });

  it("does not tunnel across a wide gap", () => {
    const fill = mask(100, 40, (x) => x < 28 || x >= 72);
    const stroke = mask(100, 40, () => false);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 100, height: 40 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 10, maxGap: 1, seed: 1 },
      artwork: emptyArt,
      outlineTraced: false,
    });
    assert.equal(result.report.ok, false);
    assert.equal(result.report.bridges, 0);
    assert.equal(result.report.leftOut, 1);
  });

  it("keeps a wide hole empty", () => {
    const fill = mask(90, 90, (x, y) => x < 28 || x >= 62 || y < 28 || y >= 62);
    const stroke = mask(90, 90, () => false);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 90, height: 90 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 9, maxGap: 2, seed: 4 },
      artwork: emptyArt,
      outlineTraced: false,
    });
    assert.equal(result.report.ok, true);
    assert.equal(result.report.bridges, 0);
    assert.equal(result.report.uniquePath, true);
  });

  it("refuses a shape thinner than one corridor", () => {
    const fill = mask(100, 20, (x, y) => y >= 9 && y <= 10 && x > 10 && x < 90);
    const stroke = mask(100, 20, () => false);
    const result = buildMaze({
      fill,
      stroke,
      viewBox: { x: 0, y: 0, width: 100, height: 20 },
      options: { ...DEFAULT_OPTIONS, corridorsAcross: 8, seed: 1 },
      artwork: emptyArt,
      outlineTraced: false,
    });
    assert.equal(result.report.ok, false);
    assert.equal(result.svg, "");
  });
});

describe("line art", () => {
  it("treats a thick outline as lines, not as a solid shape", () => {
    const width = 40;
    const height = 30;
    const data = new Uint8Array(width * height);
    for (let y = 2; y < 28; y++) {
      for (let x = 2; x < 38; x++) {
        const edge = x < 5 || y < 5 || x > 34 || y > 24;
        if (edge) data[y * width + x] = 1;
      }
    }
    assert.ok((fillFraction({ data, width, height })) < (0.5));
    const solid = new Uint8Array(width * height).fill(1);
    assert.equal(fillFraction({ data: solid, width, height }), 1);
    const interior = floodInterior(data, width, height);
    let inside = 0;
    for (const value of interior) if (value) inside++;
    assert.ok((inside) > (100));
  });
});

describe("cutClosedLoops", () => {
  it("opens one corridor-wide gap on the nearest edge and leaves the other ring closed", () => {
    const outer = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 20 },
      { x: 0, y: 20 },
    ];
    const hole = [
      { x: 15, y: 8 },
      { x: 25, y: 8 },
      { x: 25, y: 12 },
      { x: 15, y: 12 },
    ];
    const pieces = cutClosedLoops([outer, hole], [{ x: 40, y: 10, width: 4 }], 1);
    const open = pieces.filter((piece) => !piece.closed);
    const closed = pieces.filter((piece) => piece.closed);
    assert.equal((open).length, 1);
    assert.equal((closed).length, 1);
    const ends = [open[0].points[0], open[0].points[open[0].points.length - 1]];
    const ys = ends.map((point) => point.y).sort((a, b) => a - b);
    assert.ok(Math.abs((ys[0]) - (8)) < 0.005);
    assert.ok(Math.abs((ys[1]) - (12)) < 0.005);
    assert.equal(ends.every((point) => point.x === 40), true);
  });
});

describe("traceMask", () => {
  it("closes a loop around a solid block", () => {
    const data = new Uint8Array(16);
    for (let i = 0; i < 16; i++) data[i] = 1;
    const d = traceMask(data, 4, 4, { x: 0, y: 0, width: 40, height: 40 });
    assert.equal(d.startsWith("M"), true);
    assert.equal(d.endsWith("Z"), true);
  });
});
