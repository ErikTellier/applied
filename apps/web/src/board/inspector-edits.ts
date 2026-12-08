// The changes of the inspector's presses (docs/specs/inspector.md, Key functionality 2 to 7):
// one `update` per brick selected whose value differs, none for the others; a larger text size
// growing the height its text needs; a duplicate 20 units right and down, one `create` per brick,
// in drawing order, within the board's extent. Pure functions: the engine applies what they give.
import { MAX_BRICK_SIDE } from '@applied/contracts/brick';
import { BOARD_EXTENT, type BrickFields } from '@applied/contracts/change';
import type { EditChange } from './board-editor.js';
import { target } from './selection.js';
import { textHeight, type Measure } from './text-layout.js';

/** How far a copy lies from its brick, right and down, in board units: a step of the dots. */
export const DUPLICATE_OFFSET = 20;

/** A brick selected: its key and its fields. */
export interface Picked {
  key: string;
  fields: BrickFields;
}

/** The properties the inspector sets. */
export type InspectorProperty = 'fill' | 'border' | 'dashed' | 'textSize';

/**
 * inspectorEdits
 *
 * Args:
 *   - bricks:   the bricks selected
 *   - property: what the press sets; value: to what
 *   - measure:  the font's widths, once loaded (a larger text size grows the height only then)
 *
 * Returns: the changes, [] when every brick has the value already
 */
export function inspectorEdits(
  bricks: readonly Picked[],
  property: InspectorProperty,
  value: number | boolean,
  measure: Measure | undefined,
): EditChange[] {
  const changes: EditChange[] = [];

  for (const { key, fields } of bricks) {
    if (fields[property] === value) {
      continue;
    }

    const change: Partial<BrickFields> = { [property]: value };

    if (
      property === 'textSize' &&
      typeof value === 'number' &&
      value > fields.textSize &&
      measure
    ) {
      const needed = Math.min(
        textHeight(fields.text, value, fields.width, measure),
        MAX_BRICK_SIDE,
      );

      if (needed > fields.height) {
        change.height = needed;
      }
    }

    changes.push({ op: 'update', id: target(key), fields: change });
  }

  return changes;
}

// A brick's place in the drawing order: the baked by id (their chunks' order aside), then those
// of this page, by their reference
export function drawingOrder(a: Picked, b: Picked): number {
  const [idA, idB] = [target(a.key), target(b.key)];

  if (typeof idA === 'number' && typeof idB === 'number') {
    return idA - idB;
  }

  if (typeof idA === 'number') {
    return -1;
  }

  if (typeof idB === 'number') {
    return 1;
  }

  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/**
 * duplicates
 *
 * Args:    bricks: the bricks selected; ref: gives each copy a reference of the page
 * Returns: one `create` per brick, DUPLICATE_OFFSET right and down, in drawing order; none for a
 * copy that would leave the board's extent
 */
export function duplicates(
  bricks: readonly Picked[],
  ref: () => string,
): (EditChange & { op: 'create' })[] {
  const last = BOARD_EXTENT - MAX_BRICK_SIDE;

  return [...bricks]
    .sort(drawingOrder)
    .filter(
      ({ fields }) => fields.x + DUPLICATE_OFFSET <= last && fields.y + DUPLICATE_OFFSET <= last,
    )
    .map(({ fields }) => ({
      op: 'create' as const,
      ref: ref(),
      brick: { ...fields, x: fields.x + DUPLICATE_OFFSET, y: fields.y + DUPLICATE_OFFSET },
    }));
}
