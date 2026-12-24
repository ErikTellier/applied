// What a page holds of a database, read whole (docs/specs/database-diagram.md): the route the database
// page's code asks when a page opens (GET /v1/pages/:id/database), the chunks the page holds being those
// in view alone, and the marks, what is surely a slip in it, that the server alone works out.
import type { Level } from '@applied/contracts/database';
import { NotebookRefused, updatePage } from './notebook.js';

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
 * Usage:  a slip (item 18): its rule (`sameName`, `noKey`, `noType`, `typesDiffer`, `noPurpose`, and those of docs/specs/
 *         database-behaviour.md: `notThere`, `filterOff`, `noRule`, `notFiltered`), the
 *         sentence that says it, whether it is underlined on the board or only listed, and the brick
 *         (with the column's number) or the arrow it is on. `name` is what it is about when that has no
 *         place of its own on the board: a trigger, a rule, a role, a function.
 */
export interface PageMark {
  rule: string;
  text: string;
  underlined: boolean;
  brick?: number;
  column?: number;
  arrow?: number;
  name?: string;
}

/** A page's database: `seq`, the last change it was read after; `page`, what it holds that is no block, as it is
 * stored, and `pageRev`, how many times that was written. */
export interface PageDatabase {
  seq: number;
  level: Level;
  tables: PageBlock[];
  types: PageBlock[];
  views: PageBlock[];
  groups: PageBlock[];
  relations: { id: number; from: number; to: number; definition: string }[];
  marks: PageMark[];
  page: string;
  pageRev: number;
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

/**
 * writePageDefinition
 *
 * Args:    page: a database page's id; text: what it holds that is no block; rev: the revision it was changed from
 * Returns: the revision it has now; 'changed' when it was written since by another, 'refused' for a text the
 *          server never takes, 'gone' without the page; rejects when the server does not answer
 */
export async function writePageDefinition(
  page: number,
  text: string,
  rev: number,
): Promise<number | 'changed' | 'refused' | 'gone'> {
  try {
    return (await updatePage(page, { database: text, databaseRev: rev })).databaseRev ?? 0;
  } catch (error) {
    if (error instanceof NotebookRefused) {
      return error.status === 409 ? 'changed' : error.status === 404 ? 'gone' : 'refused';
    }

    throw error;
  }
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
