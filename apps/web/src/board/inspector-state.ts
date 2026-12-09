// What the inspector shows (docs/specs/inspector.md, Key functionality 1 to 5): from the bricks
// selected, their count and name, and for each property the value they all have, or `mixed`. A
// pure function, compared by value: a move or a resize of the bricks changes nothing of it.
import { HEAD_NONE, ROUTE_CURVED, ROUTE_ELBOW } from '@applied/contracts/arrow';
import { SHAPE_FRAME, SHAPE_NOTE, SHAPE_TEXT } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from './arrows.js';

/** A property's value shared by every brick selected, or `mixed` when they differ. */
export type Common<T> = T | 'mixed';

/**
 * InspectorState
 *
 * Usage:  what the inspector card shows; undefined when nothing is selected.
 * Fields:
 *   - count:     the bricks selected
 *   - name:      the first line of the text of the one brick, "" for none; undefined for several
 *   - fill, border, dashed, textSize, align: each property's common value, or 'mixed'
 *   - color:     the colour every brick and arrow selected has, or 'mixed'
 *                (docs/specs/diamond-and-colours.md)
 *   - shape:     their common shape (SHAPE_RECTANGLE to SHAPE_DIAMOND), or 'mixed' (docs/specs/ellipse.md)
 *   - notes:     whether some brick is a note, which keeps its shape (the Shape row then hidden)
 *   - texts:     whether every brick is a free text, which has no fill, border nor shape
 *                (docs/specs/free-text.md: those sections then hidden)
 *   - frames:    whether every brick is a frame, which keeps its shape and its title on the left
 *                (docs/specs/frames.md: the Shape and Align rows then hidden)
 *   - bordered:  whether some brick has a border (the style then applies)
 */
export interface InspectorState {
  count: number;
  name: string | undefined;
  fill: Common<number>;
  color: Common<number>;
  border: Common<number>;
  dashed: Common<boolean>;
  textSize: Common<number>;
  align: Common<number>;
  shape: Common<number>;
  notes: boolean;
  texts: boolean;
  frames: boolean;
  bordered: boolean;
}

// The value every one has, or 'mixed'
function common<T>(values: readonly T[]): Common<T> {
  const [first] = values;
  return values.every((value) => value === first) ? (first as T) : 'mixed';
}

/**
 * inspectorStateOf
 *
 * Args:    bricks: the fields of the bricks selected (those the page holds); arrows: the arrows
 *          selected with them, whose colour the Colour section shows and sets too
 * Returns: what the inspector shows, undefined for none
 */
export function inspectorStateOf(
  bricks: readonly BrickFields[],
  arrows: readonly PageArrow[] = [],
): InspectorState | undefined {
  if (bricks.length === 0) {
    return undefined;
  }

  return {
    count: bricks.length,
    name: bricks.length === 1 ? (bricks[0]?.text.split('\n', 1)[0] ?? '').trim() : undefined,
    fill: common(bricks.map((brick) => brick.fill)),
    color: common([...bricks.map((brick) => brick.color), ...arrows.map((arrow) => arrow.color)]),
    border: common(bricks.map((brick) => brick.border)),
    dashed: common(bricks.map((brick) => brick.dashed)),
    textSize: common(bricks.map((brick) => brick.textSize)),
    align: common(bricks.map((brick) => brick.align)),
    shape: common(bricks.map((brick) => brick.shape)),
    notes: bricks.some((brick) => brick.shape === SHAPE_NOTE),
    texts: bricks.every((brick) => brick.shape === SHAPE_TEXT),
    frames: bricks.every((brick) => brick.shape === SHAPE_FRAME),
    bordered: bricks.some((brick) => brick.border > 0),
  };
}

/**
 * ArrowInspectorState
 *
 * Usage:  what the inspector card shows for arrows selected without bricks (docs/specs/arrows.md,
 * Key functionality 10).
 * Fields:
 *   - kind:   'arrows'
 *   - count:  the arrows selected
 *   - lines:  whether every one is a line (no head)
 *   - width, dashed, start, end, route: each one's common value, or 'mixed' (start, end: that
 *             end's head, HEAD_NONE to HEAD_ZERO_OR_MANY; route: ROUTE_ELBOW to ROUTE_CURVED,
 *             docs/specs/arrow-heads-and-curves.md)
 *   - shaped: whether one at least has a route shaped by hand (docs/specs/arrow-shaping.md)
 *   - textSize: their labels' common size, or 'mixed' (docs/specs/arrow-text.md)
 *   - color:  their common colour, or 'mixed' (docs/specs/diamond-and-colours.md)
 */
export interface ArrowInspectorState {
  kind: 'arrows';
  count: number;
  lines: boolean;
  width: Common<number>;
  dashed: Common<boolean>;
  start: Common<number>;
  end: Common<number>;
  route: Common<number>;
  shaped: boolean;
  textSize: Common<number>;
  color: Common<number>;
}

/** What the inspector card shows: for bricks, or for arrows alone. */
export type ShownInspector = InspectorState | ArrowInspectorState;

/**
 * arrowInspectorStateOf
 *
 * Args:    arrows: the fields of the arrows selected
 * Returns: what the inspector shows for them, undefined for none
 */
export function arrowInspectorStateOf(
  arrows: readonly PageArrow[],
): ArrowInspectorState | undefined {
  if (arrows.length === 0) {
    return undefined;
  }

  return {
    kind: 'arrows',
    count: arrows.length,
    lines: arrows.every((arrow) => arrow.startHead === HEAD_NONE && arrow.endHead === HEAD_NONE),
    width: common(arrows.map((arrow) => arrow.width)),
    dashed: common(arrows.map((arrow) => arrow.dashed)),
    start: common(arrows.map((arrow) => arrow.startHead)),
    end: common(arrows.map((arrow) => arrow.endHead)),
    route: common(arrows.map((arrow) => arrow.route)),
    // "Auto route" shows on a shaped elbow and on a curve with points; a straight arrow has none
    shaped: arrows.some(
      (arrow) =>
        arrow.bends.length > 0 && (arrow.route === ROUTE_ELBOW || arrow.route === ROUTE_CURVED),
    ),
    textSize: common(arrows.map((arrow) => arrow.textSize)),
    color: common(arrows.map((arrow) => arrow.color)),
  };
}

/**
 * sameInspectorState
 *
 * Args:    a, b: two states
 * Returns: whether they show the same
 */
export function sameInspectorState(
  a: ShownInspector | undefined,
  b: ShownInspector | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }

  if ('kind' in a || 'kind' in b) {
    return (
      'kind' in a &&
      'kind' in b &&
      a.count === b.count &&
      a.lines === b.lines &&
      a.width === b.width &&
      a.dashed === b.dashed &&
      a.start === b.start &&
      a.end === b.end &&
      a.route === b.route &&
      a.shaped === b.shaped &&
      a.textSize === b.textSize &&
      a.color === b.color
    );
  }

  return (
    a.count === b.count &&
    a.name === b.name &&
    a.fill === b.fill &&
    a.color === b.color &&
    a.shape === b.shape &&
    a.notes === b.notes &&
    a.texts === b.texts &&
    a.border === b.border &&
    a.dashed === b.dashed &&
    a.textSize === b.textSize &&
    a.align === b.align &&
    a.bordered === b.bordered
  );
}

/**
 * InspectorStore
 *
 * Usage:  what the inspector card shows, undefined while it is hidden; `get` and `subscribe`
 *         fit useSyncExternalStore; `set` notifies only when what it shows changes.
 */
export class InspectorStore {
  private state: ShownInspector | undefined;
  private readonly listeners = new Set<() => void>();

  readonly get = (): ShownInspector | undefined => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: ShownInspector | undefined): void {
    if (sameInspectorState(this.state, next)) {
      return;
    }

    this.state = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
