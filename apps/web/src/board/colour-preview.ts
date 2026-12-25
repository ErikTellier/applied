// A colour tried on the objects selected while the pointer is over it (docs/specs/one-simple-app.md, item
// 5): the change a press would make is drawn, and taken back when the pointer leaves. Nothing is sent and
// nothing is a step of the history. What changed otherwise meanwhile, by an undo or by someone else, stays.
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from './arrows.js';
import { isArrowEdit, type EditChange } from './board-editor.js';

/** The properties whose colours are tried; `block`, a database's table or group. */
export type TriedColour = 'fill' | 'color' | 'strokeColor' | 'textColor' | 'block';

// The themes' colours, which a group's grounds have too, in the same order (database/draft.ts)
const THEME_COLORS = 8;

type Fields = Partial<Record<string, unknown>>;

/**
 * blockColourEdits
 *
 * Args:    picked: a database's objects; paint: a colour
 * Returns: what gives it to its tables' and its groups', a group's ground being of the same tint, as the page
 *          writes it (database/draft.ts)
 */
export const blockColourEdits = (
  picked: readonly { key: string; fields: BrickFields }[],
  paint: number,
): EditChange[] =>
  picked.map(({ key, fields }) => ({
    op: 'update',
    id: key,
    fields: fields.definition?.includes('"kind":"group"')
      ? { color: paint, fill: paint < THEME_COLORS ? paint : 0 }
      : { color: paint },
  }));

/** What the preview asks of the board: an object's fields now, by its key, and fields drawn otherwise. */
export interface PreviewHost {
  fieldsOf: (key: string) => BrickFields | undefined;
  arrowOf: (key: string) => PageArrow | undefined;
  show: (key: string, fields: Partial<BrickFields>) => void;
  showArrow: (key: string, fields: Partial<PageArrow>) => void;
}

// One object shown otherwise: what it had, and what it is given
interface Tried {
  key: string;
  arrow: boolean;
  was: Fields;
  given: Fields;
}

/**
 * ColourPreview
 *
 * Usage:  show() with the changes a press would make, clear() once the pointer left or before the press;
 *         `on` while something is shown otherwise.
 */
export class ColourPreview {
  private tried: Tried[] = [];

  constructor(private readonly host: PreviewHost) {}

  get on(): boolean {
    return this.tried.length > 0;
  }

  /**
   * show
   *
   * Args:    changes: what a press would change; only what is updated is shown
   * Purpose: the objects drawn with them, those shown before given back first
   */
  show(changes: readonly EditChange[]): void {
    this.clear();
    const tried: Tried[] = [];

    for (const change of changes) {
      if (change.op !== 'update') {
        continue;
      }

      const arrow = isArrowEdit(change);
      const key =
        typeof change.id === 'number' ? `${arrow ? 'a#' : '#'}${String(change.id)}` : change.id;
      const now = this.now(key, arrow);

      if (now) {
        const given = change.fields as Fields;
        const was = Object.fromEntries(Object.keys(given).map((name) => [name, now[name]]));
        tried.push({ key, arrow, was, given });
      }
    }

    // Known before anything is drawn, so that the board's own listeners see a trial, not a change
    this.tried = tried;

    for (const { key, arrow, given } of tried) {
      this.put(key, arrow, given);
    }
  }

  /**
   * clear
   *
   * Purpose: each object given back what it had, but where it was changed since
   */
  clear(): void {
    const { tried } = this;

    for (const { key, arrow, was, given } of tried) {
      const now = this.now(key, arrow);
      const back = Object.fromEntries(
        Object.entries(was).filter(([name]) => now?.[name] === given[name]),
      );

      if (Object.keys(back).length > 0) {
        this.put(key, arrow, back);
      }
    }

    this.tried = [];
  }

  private now(key: string, arrow: boolean): Fields | undefined {
    return (arrow ? this.host.arrowOf(key) : this.host.fieldsOf(key)) as Fields | undefined;
  }

  private put(key: string, arrow: boolean, fields: Fields): void {
    if (arrow) {
      this.host.showArrow(key, fields);
    } else {
      this.host.show(key, fields);
    }
  }
}
