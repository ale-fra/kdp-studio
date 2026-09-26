import { z } from 'zod';
import { DEFAULT_OPTIONS } from './types';

export const MAZE_ENGINE_VERSION = 'native-svg-1';
export const MAX_MAZE_SOURCE_BYTES = 8 * 1024 * 1024;
const point = z.object({ x: z.number().finite(), y: z.number().finite() }).strict();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const mazeSettingsSchema = z.object({
  corridorsAcross: z.number().int().min(8).max(32),
  wallRatio: z.number().min(0.12).max(0.42),
  contourRatio: z.number().min(0.2).max(0.7),
  maxGap: z.number().int().min(0).max(8),
  startLabel: z.string().max(24),
  finishLabel: z.string().max(24),
  solutionColor: color,
  startColor: color,
  finishColor: color,
  seed: z.number().int().min(0).max(4294967295),
  startPosition: point.optional(),
  finishPosition: point.optional(),
  regionMode: z.enum(['auto', 'interior', 'silhouette']),
  showSolution: z.boolean(),
}).strict();
export type MazeSettings = z.infer<typeof mazeSettingsSchema>;
export const INITIAL_MAZE_SETTINGS: MazeSettings = {
  ...DEFAULT_OPTIONS, solutionColor: '#14a3d0', startColor: '#127758', finishColor: '#b65323',
  regionMode: 'auto', showSolution: false,
};
export const mazeReportSchema = z.object({
  ok: z.literal(true), uniquePath: z.literal(true),
  message: z.string().max(2000), corridorWidth: z.number().positive(),
  cells: z.number().int().positive(), bridges: z.number().int().nonnegative(),
  leftOut: z.number().int().nonnegative(), outlineTraced: z.boolean(),
  ignoredIslands: z.number().int().nonnegative().optional(),
}).strict();
export const saveMazeSchema = z.object({
  bookId: z.string().uuid(), mazeId: z.string().uuid().optional(),
  expectedVersion: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(180),
  sourceName: z.string().trim().min(1).max(255),
  sourceCandidateId: z.string().uuid().nullable().optional(),
  settings: mazeSettingsSchema, report: mazeReportSchema,
  sourceSvg: z.string().min(1).max(MAX_MAZE_SOURCE_BYTES),
  svg: z.string().min(1).max(48 * 1024 * 1024),
}).strict().refine(input => !input.mazeId || input.expectedVersion, { message: 'An existing maze requires its latest version.' });
export type SaveMazeInput = z.infer<typeof saveMazeSchema>;
export const suggestMazeNameSchema = z.object({
  sourceSvg: z.string().min(1).max(MAX_MAZE_SOURCE_BYTES),
  sourceName: z.string().trim().min(1).max(255),
}).strict();

export function mazeObjectName(title: string) {
  const name = title.trim().replace(/\s+maze$/i, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'object';
}

export function mazeZipName(title: string) {
  return `${mazeObjectName(title)}-maze.zip`;
}

/** Operate on the generated string, never preview DOM containing editing dots. */
export function mazeSvgWithSolution(svg: string, visible: boolean): string {
  return svg.replace(/id="solution" display="(?:none|inline)"/, `id="solution" display="${visible ? 'inline' : 'none'}"`);
}

export function mazeErrorMessage(message: string): string {
  if (message.startsWith('Carica una sola')) return 'Use one connected shape. Separate regions cannot be joined across blank space.';
  if (message.startsWith('Una linea interna')) return 'An internal line divides the playable area. Adjust the openings or simplify the source.';
  if (message.startsWith('La sagoma')) return 'This shape is too narrow at this density. Adjust the density or opening spacing.';
  if (message.startsWith('Non trovo due')) return 'Two suitable border openings could not be found. Try a lower density.';
  if (message.startsWith('Il percorso non')) return 'The path is not unique. Change the density and try again.';
  if (message.startsWith('Questo file')) return 'This file is not a readable SVG.';
  if (message.startsWith('Non trovo una')) return 'No closed playable region was found. Try Interior or Filled silhouette.';
  if (message.startsWith('L’SVG')) return 'The SVG needs a viewBox or explicit dimensions.';
  if (message.startsWith('Impossibile')) return 'This SVG could not be rendered. Use a self-contained SVG file.';
  return message;
}
