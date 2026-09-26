export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Mask = {
  data: Uint8Array;
  width: number;
  height: number;
};

export type MazeOptions = {
  /** Caselle lungo il lato più lungo della sagoma. */
  corridorsAcross: number;
  /** Quota della casella occupata dal muro, tra 0 e 1. */
  wallRatio: number;
  /** Spessore del contorno rispetto al passo della griglia. */
  contourRatio: number;
  /** Maximum number of internal stroke cells opened by one passage. */
  maxGap: number;
  startLabel: string;
  finishLabel: string;
  solutionColor?: string;
  startColor?: string;
  finishColor?: string;
  seed: number;
  startPosition?: { x: number; y: number };
  finishPosition?: { x: number; y: number };
};

export const DEFAULT_OPTIONS: MazeOptions = {
  corridorsAcross: 20,
  wallRatio: 0.26,
  contourRatio: 0.42,
  maxGap: 3,
  startLabel: "START",
  finishLabel: "FINISH",
  solutionColor: "#14a3d0",
  startColor: "#127758",
  finishColor: "#b65323",
  seed: 1,
};

export type Opening = {
  c: number;
  r: number;
  /** 0 est, 1 sud, 2 ovest, 3 nord. Direzione verso l'esterno. */
  dir: 0 | 1 | 2 | 3;
  exitX: number;
  exitY: number;
};

export type MazeReport = {
  ok: boolean;
  message: string;
  corridorWidth: number;
  cells: number;
  bridges: number;
  leftOut: number;
  uniquePath: boolean;
  outlineTraced: boolean;
  ignoredIslands?: number;
};

export type NativeArtwork = {
  source: string;
  resource: string;
  width: string;
  height: string;
  aspect: string;
  viewBox: string;
  mode: "interior" | "silhouette";
  exterior: Mask;
};

export type Artwork = {
  native?: NativeArtwork;
  fills: string;
  barriers: string;
  contours: string;
  /** Anelli del contorno, in coordinate del viewBox. L'ultimo punto non ripete il primo. */
  loops?: { x: number; y: number }[][];
};

export type BuildInput = {
  fill: Mask;
  stroke: Mask;
  viewBox: Box;
  options: MazeOptions;
  artwork: Artwork;
  outlineTraced: boolean;
  ignoredIslands?: number;
};
