// What a page holds of a database, read whole (docs/specs/database-diagram.md): the route the database
// page's code asks when a page opens (GET /v1/pages/:id/database), the chunks the page holds being those
// in view alone, and the marks, what is surely a slip in it, that the server alone works out.
import type { Level } from '@applied/contracts/database';

/** A table, an enum, a named type or a group as the server tells it: its brick's id, its box on the board, its colour,
 * the frame it is in, whether it is locked, its definition as it is stored, and a group's name. */
export interface PageBlock {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  parent: number | null;
  locked: boolean;
  definition: string;
  name?: string;
}

/**
 * PageMark
 *
 * Usage:  a slip (item 18): its rule (`sameName`, `noKey`, `noType`, `typesDiffer`, `noPurpose`), the
 *         sentence that says it, whether it is underlined on the board or only listed, and the brick
 *         (with the column's number) or the arrow it is on.
 */
export interface PageMark {
  rule: string;
  text: string;
  underlined: boolean;
  brick?: number;
  column?: number;
  arrow?: number;
}

/** A page's database: `seq`, the last change it was read after. */
export interface PageDatabase {
  seq: number;
  level: Level;
  tables: PageBlock[];
  types: PageBlock[];
  groups: PageBlock[];
  relations: { id: number; from: number; to: number; definition: string }[];
  marks: PageMark[];
}

/**
 * readPageDatabase
 *
 * Args:    page: a page's id; signal: to give up
 * Returns: what it holds of a database, its lists empty for a page without tables; rejects when the
 *          server does not answer it
 */
export async function readPageDatabase(page: number, signal?: AbortSignal): Promise<PageDatabase> {
  const answer = await fetch(`/v1/pages/${String(page)}/database`, signal ? { signal } : {});

  if (!answer.ok) {
    throw new Error(`GET /v1/pages/:id/database answered ${String(answer.status)}.`);
  }

  return (await answer.json()) as PageDatabase;
}

/** Where Arrange puts a page's blocks (item 15): the corner of each that moves, with its size and where it was
 * for one that is no block of the database; each group's frame. */
export interface PageArrangement {
  blocks: { id: number; x: number; y: number; from?: [number, number, number, number] }[];
  groups: { id: number; x: number; y: number; width: number; height: number }[];
}

/**
 * readArrangement
 *
 * Args:    page: a database page's id
 * Returns: its blocks arranged by their relations, as it is saved; nothing is changed by asking
 */
export async function readArrangement(page: number): Promise<PageArrangement> {
  const answer = await fetch(`/v1/pages/${String(page)}/arrangement`);

  if (!answer.ok) {
    throw new Error(`GET /v1/pages/:id/arrangement answered ${String(answer.status)}.`);
  }

  return (await answer.json()) as PageArrangement;
}
