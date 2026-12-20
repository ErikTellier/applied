// The layers' routes (docs/specs/layers-and-modes.md, step 2): a page's objects as the tree lists
// them, read a block at a time, where one is listed, and what is hidden. A route that cannot answer
// gives nothing: the list keeps what it shows and asks again at the board's next change.

/**
 * BrickRow, GroupRow, ArrowRow
 *
 * Usage:  the rows of a list: a brick, a group (its frontmost member the `lead`), an arrow. `box` is
 *         `[x, y, width, height]`, where the object is; a flag left out is false.
 */
export interface BrickRow {
  id: number;
  shape: number;
  order: number;
  box: [number, number, number, number];
  look?: number;
  layout?: number;
  holds?: number;
  name?: string;
  text?: string;
  hidden?: boolean;
  locked?: boolean;
  absolute?: boolean;
}

export interface GroupRow {
  group: number;
  lead: number;
  holds: number;
  order: number;
  box: [number, number, number, number];
  hidden?: boolean;
  locked?: boolean;
}

export interface ArrowRow {
  arrow: number;
  name?: string;
  text?: string;
  hidden?: boolean;
  locked?: boolean;
}

export type LayerRow = BrickRow | GroupRow | ArrowRow;

/** A block of a list: how many rows the list has, where the block starts, its rows. */
export interface LayerBlock {
  total: number;
  from: number;
  rows: LayerRow[];
}

/** A step down to a row: the list, the row's place in it, whether the list is of arrows. */
export interface LayerStep {
  in: string;
  index: number;
  arrows?: boolean;
}

/** What is hidden on a page: the ids hidden on their own, and the arrows hidden by an end. */
export interface HiddenIds {
  bricks: number[];
  arrows: number[];
  ends: number[];
}

async function ask<T>(page: number, rest: string): Promise<T | undefined> {
  try {
    const response = await fetch(`/v1/pages/${String(page)}/layers${rest}`);
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * fetchLayers
 *
 * Args:    page: the page's id; list: "" for its own, "12" for the frame 12's, "g5.7" for the group
 *          7's within the group 5, "12g5" for a group's in a frame; arrows: its arrows rather than
 *          its bricks; from: the rows before the block
 * Returns: the block, undefined when it cannot be read
 */
export const fetchLayers = (
  page: number,
  list: string,
  arrows: boolean,
  from: number,
): Promise<LayerBlock | undefined> =>
  ask(page, `?in=${list}&from=${String(from)}${arrows ? '&list=arrows' : ''}`);

/**
 * fetchArrowCounts
 *
 * Args:    page: the page's id
 * Returns: how many arrows each frame lists, by its id, the page's own under "0"
 */
export const fetchArrowCounts = (page: number): Promise<Record<string, number> | undefined> =>
  ask(page, '/arrows');

/**
 * fetchLayerPath
 *
 * Args:    page: the page's id; kind, id: an object's
 * Returns: the steps down to its row, from the page's own list; none when the page has it not
 */
export const fetchLayerPath = (
  page: number,
  kind: 'brick' | 'arrow',
  id: number,
): Promise<LayerStep[] | undefined> => ask(page, `/path?${kind}=${String(id)}`);

/**
 * fetchHidden
 *
 * Args:    page: the page's id
 * Returns: what is hidden on it, undefined when it cannot be read
 */
export const fetchHidden = (page: number): Promise<HiddenIds | undefined> => ask(page, '/hidden');
