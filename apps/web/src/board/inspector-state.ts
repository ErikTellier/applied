// What the inspector shows (docs/specs/inspector.md, Key functionality 1 to 5): from the bricks
// selected, their count and name, and for each property the value they all have, or `mixed`. A
// pure function, compared by value: a move or a resize of the bricks changes nothing of it.
import type { BrickFields } from '@applied/contracts/change';

/** A property's value shared by every brick selected, or `mixed` when they differ. */
export type Common<T> = T | 'mixed';

/**
 * InspectorState
 *
 * Usage:  what the inspector card shows; undefined when nothing is selected.
 * Fields:
 *   - count:     the bricks selected
 *   - name:      the first line of the text of the one brick, "" for none; undefined for several
 *   - fill, border, dashed, textSize: each property's common value, or 'mixed'
 *   - bordered:  whether some brick has a border (the style then applies)
 */
export interface InspectorState {
  count: number;
  name: string | undefined;
  fill: Common<number>;
  border: Common<number>;
  dashed: Common<boolean>;
  textSize: Common<number>;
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
 * Args:    bricks: the fields of the bricks selected (those the page holds)
 * Returns: what the inspector shows, undefined for none
 */
export function inspectorStateOf(bricks: readonly BrickFields[]): InspectorState | undefined {
  if (bricks.length === 0) {
    return undefined;
  }

  return {
    count: bricks.length,
    name: bricks.length === 1 ? (bricks[0]?.text.split('\n', 1)[0] ?? '').trim() : undefined,
    fill: common(bricks.map((brick) => brick.fill)),
    border: common(bricks.map((brick) => brick.border)),
    dashed: common(bricks.map((brick) => brick.dashed)),
    textSize: common(bricks.map((brick) => brick.textSize)),
    bordered: bricks.some((brick) => brick.border > 0),
  };
}

/**
 * sameInspectorState
 *
 * Args:    a, b: two states
 * Returns: whether they show the same
 */
export function sameInspectorState(
  a: InspectorState | undefined,
  b: InspectorState | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }

  return (
    a.count === b.count &&
    a.name === b.name &&
    a.fill === b.fill &&
    a.border === b.border &&
    a.dashed === b.dashed &&
    a.textSize === b.textSize &&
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
  private state: InspectorState | undefined;
  private readonly listeners = new Set<() => void>();

  readonly get = (): InspectorState | undefined => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: InspectorState | undefined): void {
    if (sameInspectorState(this.state, next)) {
      return;
    }

    this.state = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
