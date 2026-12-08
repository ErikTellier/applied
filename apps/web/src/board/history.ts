// The page's history of its own changes (docs/specs/undo-redo.md): every change the page applies
// goes through it, recorded in steps; an undo or a redo gives the changes putting a step's
// bricks back, applied straight to the editor (not recorded). A step keeps each brick's state
// before its first change and after its last; an undo sets back only the fields the step
// changed, deletes what it created and re-creates what it deleted, the bricks' keys followed
// through re-creations and bakes.
import type { BrickFields } from '@applied/contracts/change';
import type { EditChange } from './board-editor.js';
import { keyOf } from './live-layer.js';
import type { SelectionEditor } from './selection.js';

/** The steps the history keeps. */
export const HISTORY_DEPTH = 100;

// A brick of a step: its key when recorded, its states before and after (null: not there)
interface Entry {
  key: string;
  before: BrickFields | null;
  after: BrickFields | null;
}

type Step = Entry[];

/** What an undo or a redo applies, and the bricks to select after it. */
export interface Reverted {
  changes: EditChange[];
  keys: string[];
}

// A change's brick key: a reference, or the `#id` of an id
const keyOfChange = (change: EditChange): string =>
  change.op === 'create'
    ? change.ref
    : typeof change.id === 'number'
      ? keyOf(change.id)
      : change.id;

// A key as the editor takes it: an id for `#id`, the reference otherwise
const targetOf = (key: string): number | string =>
  key.startsWith('#') ? Number(key.slice(1)) : key;

const FIELDS: readonly (keyof BrickFields)[] = [
  'x',
  'y',
  'width',
  'height',
  'fill',
  'border',
  'dashed',
  'text',
  'textSize',
];

const sameState = (a: BrickFields | null, b: BrickFields | null): boolean =>
  a === null || b === null ? a === b : FIELDS.every((field) => a[field] === b[field]);

/**
 * History
 *
 * Usage:  given to the selection and the engine as their editor: `apply` records then applies.
 *         `begin()` and `end()` make the changes between them one step (a drag, a text);
 *         outside them, each `apply` is a step. `undo(ref)` and `redo(ref)` give what to apply.
 */
export class History implements SelectionEditor {
  private readonly undoable: Step[] = [];
  private readonly redoable: Step[] = [];
  // The step open: each brick's state before its first change in it, by key
  private open: Map<string, BrickFields | null> | undefined;
  // The keys of bricks re-created by an undo or a redo: the reference they have now
  private readonly aliases = new Map<string, string>();

  constructor(private readonly editor: SelectionEditor) {}

  /** The steps that can be undone. */
  get undoCount(): number {
    return this.undoable.length;
  }

  /** The steps that can be redone. */
  get redoCount(): number {
    return this.redoable.length;
  }

  /** Whether a step is open. */
  get recording(): boolean {
    return this.open !== undefined;
  }

  fieldsOf(key: string): BrickFields | undefined {
    return this.editor.fieldsOf(key);
  }

  hold(key: string): boolean {
    return this.editor.hold(key);
  }

  release(key: string): void {
    this.editor.release(key);
  }

  renamed(key: string): string | undefined {
    return this.editor.renamed?.(key);
  }

  /** Opens a step, unless one is open: the changes until `end()` make it. */
  begin(): void {
    this.open ??= new Map();
  }

  /** Closes the step open, if any: recorded unless it changed nothing. */
  end(): void {
    const open = this.open;
    this.open = undefined;

    if (!open) {
      return;
    }

    const step: Step = [];

    for (const [key, before] of open) {
      const after = this.editor.fieldsOf(this.resolve(key)) ?? null;

      if (!sameState(before, after)) {
        step.push({ key, before, after });
      }
    }

    if (step.length > 0) {
      this.undoable.push(step);
      this.redoable.length = 0;

      if (this.undoable.length > HISTORY_DEPTH) {
        this.undoable.shift();
      }
    }
  }

  /**
   * apply
   *
   * Args:    changes: the page's own
   * Purpose: each brick's state before recorded in the step open (one made for them alone when
   * none is), then the changes applied; throws as the editor does, recording nothing then
   */
  apply(changes: EditChange[]): void {
    const alone = this.open === undefined;
    this.begin();
    const open = this.open ?? new Map<string, BrickFields | null>();
    const added: string[] = [];

    for (const change of changes) {
      const key = keyOfChange(change);

      if (!open.has(key)) {
        open.set(key, change.op === 'create' ? null : (this.editor.fieldsOf(key) ?? null));
        added.push(key);
      }
    }

    try {
      this.editor.apply(changes);
    } catch (error) {
      for (const key of added) {
        open.delete(key);
      }

      if (alone) {
        this.open = undefined;
      }

      throw error;
    }

    if (alone) {
      this.end();
    }
  }

  /**
   * undo / redo
   *
   * Args:    ref: gives a reference of the page for a brick re-created
   * Returns: the changes putting the last step undone (or redone) back, and the bricks to select;
   * undefined with nothing to undo (or redo). The step moves to the other stack.
   */
  undo(ref: () => string): Reverted | undefined {
    return this.revert(this.undoable, this.redoable, 'before', ref);
  }

  redo(ref: () => string): Reverted | undefined {
    return this.revert(this.redoable, this.undoable, 'after', ref);
  }

  /**
   * A key as the brick is known now: through its re-creations and its bakes, in any order (a
   * reference baked to an id, that id deleted and re-created as a reference, baked in turn…).
   */
  resolve(key: string): string {
    let now = key;

    for (;;) {
      const next = this.aliases.get(now) ?? this.editor.renamed?.(now);

      if (next === undefined || next === now) {
        return now;
      }

      now = next;
    }
  }

  private revert(
    from: Step[],
    to: Step[],
    towards: 'before' | 'after',
    ref: () => string,
  ): Reverted | undefined {
    const step = from.pop();

    if (!step) {
      return undefined;
    }

    to.push(step);
    const changes: EditChange[] = [];
    const keys: string[] = [];

    for (const entry of step) {
      const goal = entry[towards];
      const left = towards === 'before' ? entry.after : entry.before;
      const key = this.resolve(entry.key);
      const now = this.editor.fieldsOf(key);

      if (goal === null) {
        // Made by the step: taken away
        if (now) {
          changes.push({ op: 'delete', id: targetOf(key) });
        }
      } else if (left === null) {
        // Taken away by the step: made again, under a new reference
        if (!now) {
          const made = ref();
          this.aliases.set(key, made);
          changes.push({ op: 'create', ref: made, brick: { ...goal } });
          keys.push(made);
        }
      } else if (now) {
        // Changed by the step: its fields set back, the others left
        const fields: Partial<BrickFields> = {};

        for (const field of FIELDS) {
          if (left[field] !== goal[field] && now[field] !== goal[field]) {
            Object.assign(fields, { [field]: goal[field] });
          }
        }

        if (Object.keys(fields).length > 0) {
          changes.push({ op: 'update', id: targetOf(key), fields });
        }

        keys.push(key);
      }
    }

    return { changes, keys };
  }
}
