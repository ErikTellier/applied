// Bricks through the system clipboard (docs/specs/copy-paste.md): the bricks copied written as a
// JSON document marked as bricks in the clipboard's plain text, read back through the contracts'
// checks; the copies of a paste laid out as the originals, the centre of their bounding box at a
// point, within the board's extent; a text from elsewhere pasted as one brick holding it. Pure
// functions: the engine applies what they give. Version 2 adds the arrows copied with the bricks
// (docs/specs/arrows.md, Key functionality 9): an end on a brick copied names it by its index,
// every other end is free; a paste anchors them to the copies. Version 3 holds the arrows' bends
// (docs/specs/arrow-shaping.md) where version 2 held offsets, which are dropped. Version 4 holds
// each arrow's startHead, endHead and route (docs/specs/arrow-heads-and-curves.md) where earlier
// ones held `heads`, read as Arrow heads on an elbow. Versions 1 to 3 are still read.
import { MAX_TEXT_LENGTH, ORDER_TOP } from '@applied/contracts/brick';
import { parseArrowFields, parseFields, type BrickFields } from '@applied/contracts/change';
import { arrowCopies, copiedArrows, type CopiedArrow, type PickedArrow } from './arrow-copies.js';
import type { PageArrow } from './arrows.js';
import type { Point } from './camera.js';
import { extentAt } from './insides.js';
import type { ArrowEdit, BrickEdit } from './board-editor.js';
import { newBrick } from './creation.js';
import { drawingOrder, type Picked } from './inspector-edits.js';
import { fitBox, type Measure } from './text-layout.js';

/** The mark of a clipboard document holding bricks. */
export const CLIPBOARD_TYPE = 'applied/bricks';

/** The version of that document. */
export const CLIPBOARD_VERSION = 6;

type Created = BrickEdit & { op: 'create' };
type ArrowCreated = ArrowEdit & { op: 'create' };

/**
 * Clipped
 *
 * Usage:  what a clipboard document holds: its bricks, then its arrows (the bricks they stay
 * anchored to named by their index among `bricks`).
 */
export interface Clipped {
  bricks: BrickFields[];
  arrows: CopiedArrow[];
  /** The bricks of a prefab's original or copy, by their index among `bricks`, each with the
   * original's brick it follows (docs/specs/variables-and-prefabs.md, item 23). */
  parts?: Map<number, number>;
}

/**
 * toClipboard
 *
 * Args:    bricks: the bricks copied; arrows: the arrows with them; frameOf: the key of the frame a
 *          brick is in; partOf: the original's brick a brick of a prefab's copy follows, when
 *          pasting it gives a copy
 * Returns: the clipboard's text: their fields, in their drawing order, each naming its frame by its
 *          index when that is copied too (docs/specs/layouts-without-limits.md, item 7)
 */
export function toClipboard(
  bricks: readonly Picked[],
  arrows: readonly PickedArrow[] = [],
  frameOf: (key: string) => string | undefined = () => undefined,
  partOf: (key: string) => number | undefined = () => undefined,
): string {
  const ordered = [...bricks].sort(drawingOrder);
  const index = new Map(ordered.map(({ key }, i) => [key, i]));
  const parts = ordered.flatMap(({ key }, i) => {
    const source = partOf(key);
    return source === undefined ? [] : [[i, source]];
  });

  return JSON.stringify({
    type: CLIPBOARD_TYPE,
    version: CLIPBOARD_VERSION,
    bricks: ordered.map(({ key, fields }) => {
      const { absolute } = fields;
      const look = { ...fields };
      delete look.parent;
      delete look.absolute;
      const frame = index.get(frameOf(key) ?? '');

      // Alone, it goes in the frame it is pasted in, as any brick made there
      return frame === undefined
        ? look
        : { ...look, parent: String(frame), ...(absolute === true ? { absolute } : {}) };
    }),
    arrows: copiedArrows(arrows, index),
    ...(parts.length > 0 ? { parts } : {}),
  });
}

/**
 * fromClipboard
 *
 * Args:    text: the clipboard's plain text
 * Returns: the bricks of a document marked as bricks, of this version, each checked by
 * parseFields (one refused left out); undefined when it holds none
 */
export function fromClipboard(text: string): BrickFields[] | undefined {
  const clipped = readClipboard(text);
  return clipped && clipped.bricks.length > 0 ? clipped.bricks : undefined;
}

/**
 * readClipboard
 *
 * Args:    text: the clipboard's plain text
 * Returns: the bricks and the arrows of a document marked as bricks, of version 1 to 4, each
 * checked (one refused left out; an arrow whose brick was refused loses that end's anchor);
 * undefined when it holds neither
 */
export function readClipboard(text: string): Clipped | undefined {
  let document: unknown;

  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (
    typeof document !== 'object' ||
    document === null ||
    !('type' in document) ||
    document.type !== CLIPBOARD_TYPE ||
    !('version' in document) ||
    (document.version !== 1 &&
      document.version !== 2 &&
      document.version !== 3 &&
      document.version !== 4 &&
      document.version !== CLIPBOARD_VERSION) ||
    !('bricks' in document) ||
    !Array.isArray(document.bricks)
  ) {
    return undefined;
  }

  // Each brick kept, and its index among those kept by its index in the document
  const kept = new Map<number, number>();
  const bricks = (document.bricks as unknown[]).flatMap((brick, i) => {
    try {
      const fields = parseFields(brick, `bricks[${String(i)}]`, true);
      kept.set(i, kept.size);
      return [fields];
    } catch {
      return [];
    }
  });

  for (const brick of bricks) {
    const { parent } = brick;
    const frame = typeof parent === 'string' ? kept.get(Number(parent)) : undefined;

    // Its frame by its index among those kept; none, or one refused: in none
    if (frame !== undefined) {
      brick.parent = String(frame);
    } else {
      delete brick.parent;
      delete brick.absolute;
    }
  }

  const received: unknown[] =
    'arrows' in document && Array.isArray(document.arrows) ? document.arrows : [];
  const arrows = received.flatMap((arrow, i) => {
    const copied = parseCopiedArrow(arrow, `arrows[${String(i)}]`, kept);
    return copied ? [copied] : [];
  });

  // The prefabs' parts, by the index among those kept (pasted elsewhere, the server leaves out
  // the ones whose original it does not hold)
  const parts = new Map<number, number>();

  if ('parts' in document && Array.isArray(document.parts)) {
    for (const pair of document.parts as unknown[]) {
      if (Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number') {
        const at = kept.get(pair[0]);

        if (at !== undefined) {
          parts.set(at, pair[1]);
        }
      }
    }
  }

  return bricks.length + arrows.length > 0
    ? { bricks, arrows, ...(parts.size > 0 ? { parts } : {}) }
    : undefined;
}

// An arrow of the document, checked by the contracts' parseArrowFields, both its ends free; its
// anchors to the bricks kept; undefined when refused
function parseCopiedArrow(
  value: unknown,
  path: string,
  kept: ReadonlyMap<number, number>,
): CopiedArrow | undefined {
  if (typeof value !== 'object' || value === null || !('arrow' in value) || !('on' in value)) {
    return undefined;
  }

  try {
    // Version 2's offsets dropped: its arrows take their computed route
    const arrow: unknown =
      typeof value.arrow === 'object' && value.arrow !== null && 'offsets' in value.arrow
        ? {
            ...Object.fromEntries(Object.entries(value.arrow).filter(([k]) => k !== 'offsets')),
            bends: [],
          }
        : value.arrow;
    const fields = parseArrowFields(arrow, `${path}.arrow`, true);

    if (fields.start.brick !== null || fields.end.brick !== null) {
      return undefined;
    }

    const on = Array.isArray(value.on) ? (value.on as unknown[]) : [];
    const anchor = (i: unknown): number | null =>
      typeof i === 'number' ? (kept.get(i) ?? null) : null;

    return { arrow: fields as PageArrow, on: [anchor(on[0]), anchor(on[1])] };
  } catch {
    return undefined;
  }
}

/**
 * pasted
 *
 * Args:    bricks: the bricks of the clipboard; at: the board point under the pointer (or the
 *          view's centre); ref: gives a reference of the page
 * Returns: one create a brick, in their order, moved together so the centre of their bounding box
 * is at `at`, then shifted as little as needed for every corner to lie within the board's extent
 */
export function pasted(bricks: readonly BrickFields[], at: Point, ref: () => string): Created[] {
  return pastedWith({ bricks: [...bricks], arrows: [] }, at, ref).bricks;
}

/**
 * pastedWith
 *
 * Args:    clipped: the bricks and arrows of the clipboard; at, ref: as pasted()
 * Returns: the bricks' creates, as pasted() makes them (the free ends of the arrows counted in
 * the group's box), then the arrows': anchored to the copies, their free ends moved with them
 */
export function pastedWith(
  clipped: Clipped,
  at: Point,
  ref: () => string,
): { bricks: Created[]; arrows: ArrowCreated[] } {
  const { bricks, arrows } = clipped;
  // The free ends, as points of the group
  const points = arrows.flatMap(({ arrow, on }) => [
    ...(on[0] === null ? [arrow.start] : []),
    ...(on[1] === null ? [arrow.end] : []),
  ]);

  if (bricks.length + points.length === 0) {
    return { bricks: [], arrows: [] };
  }

  const minX = Math.min(...bricks.map((brick) => brick.x), ...points.map((p) => p.x));
  const minY = Math.min(...bricks.map((brick) => brick.y), ...points.map((p) => p.y));
  const maxX = Math.max(...bricks.map((brick) => brick.x + brick.width), ...points.map((p) => p.x));
  const maxY = Math.max(
    ...bricks.map((brick) => brick.y + brick.height),
    ...points.map((p) => p.y),
  );
  const lastX = Math.max(...bricks.map((brick) => brick.x), ...points.map((p) => p.x));
  const lastY = Math.max(...bricks.map((brick) => brick.y), ...points.map((p) => p.y));
  // Pasted in the level the place is in: the board, or an inside (docs/specs/insides.md)
  const extent = extentAt(at.x, at.y);
  const within = (shift: number, low: number, high: number, least: number, most: number): number =>
    Math.min(Math.max(shift, least - low), most - high);
  const dx = within(at.x - (minX + maxX) / 2, minX, lastX, extent.minX, extent.maxX);
  const dy = within(at.y - (minY + maxY) / 2, minY, lastY, extent.minY, extent.maxY);

  const made = bricks.map((brick) => ({
    op: 'create' as const,
    ref: ref(),
    // On top, in the order they were copied in, which the editor keeps (docs/specs/stacking-order.md)
    brick: { ...brick, x: brick.x + dx, y: brick.y + dy, order: ORDER_TOP },
  }));

  // Each in the copy of its frame
  for (const { brick } of made) {
    const frame = typeof brick.parent === 'string' ? made[Number(brick.parent)] : undefined;

    if (frame) {
      brick.parent = frame.ref;
    }
  }

  return {
    bricks: made,
    arrows: arrowCopies(
      arrows,
      made.map((copy) => copy.ref),
      dx,
      dy,
      ref,
    ),
  };
}

/**
 * pastedText
 *
 * Args:    text: a text from elsewhere; at: the board point under the pointer; ref: gives a
 *          reference of the page; measure: the font's widths, once loaded
 * Returns: the create of a brick as a click with Rectangle draws it, centred at `at`, holding the
 * text cut at MAX_TEXT_LENGTH code points, its box grown to fit it (docs/specs/note.md); undefined
 * for a text of spaces alone
 */
export function pastedText(
  text: string,
  at: Point,
  ref: () => string,
  measure: Measure | undefined,
): Created | undefined {
  if (text.trim() === '') {
    return undefined;
  }

  const kept = Array.from(text.replace(/\r\n?/gu, '\n')).slice(0, MAX_TEXT_LENGTH).join('');
  const brick = newBrick(at, at, false);
  const { width, height } = measure
    ? fitBox(kept, brick.textSize, brick.width, brick.height, measure, brick.shape)
    : brick;

  return {
    op: 'create',
    ref: ref(),
    brick: { ...brick, text: kept, width, height, x: at.x - width / 2, y: at.y - height / 2 },
  };
}
