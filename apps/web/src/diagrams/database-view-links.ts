// A Database page's views kept in step with what they read (docs/specs/database-schemas-views.md,
// items 9 and 12): each read of a view is an arrow of the role `view read` from the view to the
// table or view read, its ends on the sides that face each other at the headers' middle; a view's
// column taken from a read follows its source's type. Like the relations (database-relations.ts,
// followRelations), the editor's expand() asks this for the changes a batch calls for, added to
// the same batch so undo takes them together: a block moved, resized or redefined, a link made or
// pointed elsewhere. Pure, so it is tested without a board.
import {
  ARROW_THIN,
  ARROW_TEXT_SIZE,
  HEAD_DOT,
  HEAD_NONE,
  ROUTE_ELBOW,
  SIDE_E,
} from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from '../board/arrows.js';
import type { EditChange } from '../board/board-editor.js';
import { BLOCK_BORDER, BLOCK_HEADER } from './database-layout.js';
import { readTable, type TableDef } from './database-model.js';
import { facingSides, type PlacedEnd, type RelationWorld } from './database-relations.js';
import {
  followSources,
  readView,
  readViewLink,
  writeView,
  writeViewLink,
  type ViewDef,
} from './database-views.js';

/** The roles of a view (a brick) and of a read's link (an arrow). */
export const ROLE_VIEW = 8;
export const ROLE_VIEW_READ = 9;

/** A read link's colour: the grey of BRICK_COLORS, so it stays light beside the relations. */
export const READ_LINK_COLOR = 1;

// How many times a batch lets one view follow (a circle of views reading each other stops)
const MOST_FOLLOWS = 8;

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

// The definitions read once per text
const views = new Map<string, ViewDef | undefined>();
const tables = new Map<string, TableDef | undefined>();

/**
 * viewOfText
 *
 * Args:    text: a view brick's text
 * Returns: its definition, read once per text (a shared object: never changed)
 */
export function viewOfText(text: string): ViewDef | undefined {
  if (!views.has(text)) {
    if (views.size > 1024) {
      views.clear();
    }

    views.set(text, readView(text));
  }

  return views.get(text);
}

function tableOfText(text: string): TableDef | undefined {
  if (!tables.has(text)) {
    if (tables.size > 2048) {
      tables.clear();
    }

    tables.set(text, readTable(text));
  }

  return tables.get(text);
}

/**
 * columnsOfBrick
 *
 * Args:    fields: a table's or a view's brick
 * Returns: its columns' ids, names and types; undefined for another brick
 */
export function columnsOfBrick(
  fields: BrickFields | undefined,
): { id: number; name: string; type: string }[] | undefined {
  if (fields?.role === 1) {
    return tableOfText(fields.text)?.columns;
  }

  return fields?.role === ROLE_VIEW ? viewOfText(fields.text)?.columns : undefined;
}

/**
 * readLinkEnds
 *
 * Args:    view, read: the two bricks' boxes
 * Returns: the link's ends on the sides facing each other, at their headers' middle
 */
export function readLinkEnds(
  view: { x: number; y: number; width: number; height: number },
  read: { x: number; y: number; width: number; height: number },
): { start: PlacedEnd; end: PlacedEnd } {
  const sides = facingSides(view.x, view.width, read.x, read.width);
  const place = (box: typeof view, side: number): PlacedEnd => {
    const at = box.height > 0 ? (BLOCK_BORDER + BLOCK_HEADER / 2) / box.height : 0.5;
    return { side, at, x: side === SIDE_E ? box.x + box.width : box.x, y: box.y + at * box.height };
  };

  return { start: place(view, Math.floor(sides / 4)), end: place(read, sides % 4) };
}

/**
 * readLinkArrow
 *
 * Args:    view, read: the two bricks' keys and boxes; id: the read's id
 * Returns: a read's link: thin, dashed, grey, a dot at the object read, no label
 */
export function readLinkArrow(
  view: { key: string; x: number; y: number; width: number; height: number },
  read: { key: string; x: number; y: number; width: number; height: number },
  id: number,
): PageArrow {
  const ends = readLinkEnds(view, read);

  return {
    locked: false,
    role: ROLE_VIEW_READ,
    start: { brick: view.key, ...ends.start },
    end: { brick: read.key, ...ends.end },
    width: ARROW_THIN,
    dashed: true,
    startHead: HEAD_NONE,
    endHead: HEAD_DOT,
    route: ROUTE_ELBOW,
    bends: [],
    text: writeViewLink(id),
    textSize: ARROW_TEXT_SIZE,
    labelAt: 0.5,
    color: READ_LINK_COLOR,
    groups: [],
  };
}

/**
 * followViews
 *
 * Args:    changes: a batch of the page's changes (already expanded, the relations' too); world:
 *          the page before it; sizeOf: a view's block size
 * Returns: the changes that keep the views in step: each view reading a table or view the batch
 *          redefines takes its sources' types again (sized again; its own readers follow in turn);
 *          each read link touching a block the batch moves, sizes or makes, or that the batch makes
 *          or points, placed on its blocks again. Nothing when all is right already, so a batch
 *          expanded twice gains nothing the second time
 */
export function followViews(
  changes: readonly EditChange[],
  world: RelationWorld,
  sizeOf: (view: ViewDef) => { width: number; height: number },
): EditChange[] {
  const bricks = new Map<string, BrickFields | null>();
  const arrows = new Map<string, PageArrow | null>();
  const brickNow = (key: string): BrickFields | undefined => {
    for (const one of world.keysOf(key)) {
      const staged = bricks.get(one);

      if (staged !== undefined) {
        return staged ?? undefined;
      }
    }

    if (bricks.has(key)) {
      return bricks.get(key) ?? undefined;
    }

    // A brick made in this session is held by its live key, not by its saved id's
    for (const one of world.keysOf(key)) {
      const fields = world.fieldsOf(one);

      if (fields) {
        return fields;
      }
    }

    return undefined;
  };
  const arrowNow = (key: string): PageArrow | undefined =>
    arrows.has(key) ? (arrows.get(key) ?? undefined) : world.arrowOf(key);
  // Whether an arrow's end is on a brick, by any of its keys (a live one, or its saved id's)
  const isOn = (end: string | null, brick: string): boolean =>
    end !== null && (end === brick || world.keysOf(brick).includes(end));
  // The arrows on a brick, the batch's own included
  const linksOn = (brick: string): string[] => {
    const keys = new Set<string>();

    for (const one of world.keysOf(brick)) {
      for (const arrow of world.arrowsOf(one)) {
        keys.add(arrow);
      }
    }

    for (const [key, arrow] of arrows) {
      if (arrow && (isOn(arrow.start.brick, brick) || isOn(arrow.end.brick, brick))) {
        keys.add(key);
      }
    }

    return [...keys].filter((key) => arrowNow(key)?.role === ROLE_VIEW_READ);
  };
  const touched = new Set<string>();
  const redefined = new Set<string>();
  const links = new Set<string>();

  for (const change of changes) {
    if ('kind' in change) {
      const key = change.op === 'create' ? change.ref : world.arrowKey(change.id);

      if (change.op === 'create') {
        arrows.set(key, change.arrow);
      } else if (change.op === 'delete') {
        arrows.set(key, null);
      } else {
        const before = arrowNow(key);

        if (before) {
          arrows.set(key, { ...before, ...change.fields });
        }
      }

      if (arrowNow(key)?.role === ROLE_VIEW_READ) {
        links.add(key);
      }

      continue;
    }

    const key = change.op === 'create' ? change.ref : world.brickKey(change.id);

    if (change.op === 'delete') {
      bricks.set(key, null);
      continue;
    }

    const base = change.op === 'create' ? undefined : brickNow(key);
    const fields = change.op === 'create' ? change.brick : base && { ...base, ...change.fields };

    if (fields && (fields.role === 1 || fields.role === ROLE_VIEW)) {
      bricks.set(key, fields);
      touched.add(key);

      if (change.op === 'create' || ('fields' in change && change.fields.text !== undefined)) {
        redefined.add(key);
      }
    } else if (fields) {
      bricks.set(key, fields);
    }
  }

  const follow: EditChange[] = [];
  // The views to take their sources again: those reading a block redefined, and those whose
  // links the batch makes or points
  const queue: string[] = [];
  const follows = new Map<string, number>();

  for (const key of redefined) {
    for (const link of linksOn(key)) {
      const arrow = arrowNow(link);

      if (arrow && isOn(arrow.end.brick, key) && arrow.start.brick !== null) {
        queue.push(arrow.start.brick);
      }
    }
  }

  for (const link of links) {
    const start = arrowNow(link)?.start.brick;

    if (start !== null && start !== undefined) {
      queue.push(start);
    }
  }

  while (queue.length > 0) {
    const key = queue.shift() ?? '';
    const count = follows.get(key) ?? 0;
    const fields = brickNow(key);
    const view = fields?.role === ROLE_VIEW ? viewOfText(fields.text) : undefined;

    if (!fields || !view || count >= MOST_FOLLOWS) {
      continue;
    }

    follows.set(key, count + 1);
    // Each read's object, by the read's id, from the view's own links
    const objects = new Map<number, string>();

    for (const link of linksOn(key)) {
      const arrow = arrowNow(link);

      if (arrow && isOn(arrow.start.brick, key) && arrow.end.brick !== null) {
        objects.set(readViewLink(arrow.text), arrow.end.brick);
      }
    }

    const next = followSources(view, (read, column) => {
      const object = objects.get(read);
      const columns = object === undefined ? undefined : columnsOfBrick(brickNow(object));
      return columns?.find((item) => item.id === column)?.type;
    });

    if (next === view) {
      continue;
    }

    const text = writeView(next);
    const size = sizeOf(next);
    const now = { ...fields, text, ...size };
    bricks.set(key, now);
    touched.add(key);
    follow.push({ op: 'update', id: key, fields: { text, ...size } });

    // Its own readers follow in turn
    for (const link of linksOn(key)) {
      const arrow = arrowNow(link);

      if (arrow && isOn(arrow.end.brick, key) && arrow.start.brick !== null) {
        queue.push(arrow.start.brick);
      }
    }
  }

  // The links to place again: on the blocks touched, and those the batch makes or changes
  for (const key of touched) {
    for (const link of linksOn(key)) {
      links.add(link);
    }
  }

  for (const key of links) {
    const arrow = arrowNow(key);

    if (arrow?.role !== ROLE_VIEW_READ || arrow.locked) {
      continue;
    }

    const start = arrow.start.brick === null ? undefined : brickNow(arrow.start.brick);
    const end = arrow.end.brick === null ? undefined : brickNow(arrow.end.brick);

    if (!start || !end) {
      continue;
    }

    const ends = readLinkEnds(start, end);
    const same = (placed: PlacedEnd, was: PageArrow['start']): boolean =>
      placed.side === was.side &&
      near(placed.at, was.at) &&
      near(placed.x, was.x) &&
      near(placed.y, was.y);

    if (same(ends.start, arrow.start) && same(ends.end, arrow.end)) {
      continue;
    }

    follow.push({
      op: 'update',
      kind: 'arrow',
      id: key,
      fields: { start: { ...arrow.start, ...ends.start }, end: { ...arrow.end, ...ends.end } },
    });
  }

  return follow;
}
