// The page's history of its own changes (docs/specs/undo-redo.md): every change the page applies
// goes through it, recorded in steps; an undo or a redo gives the changes putting a step's
// bricks back, applied straight to the editor (not recorded). A step keeps each brick's state
// before its first change and after its last; an undo sets back only the fields the step
// changed, deletes what it created and re-creates what it deleted, the bricks' keys followed
// through re-creations and bakes. What it takes away is kept as it was then, for the turn that makes
// it again. An arrow is recorded as a brick is (docs/specs/arrows.md, Key
// functionality 11), its ends' bricks followed the same way; a brick deleted and the arrows it
// freed are one step. The frame a brick is in (docs/specs/layouts-without-limits.md, step 2) is
// worked out as a step closes, from the bricks a person changed in it, and undone with it.
import type { BrickFields } from '@applied/contracts/change';
import {
  arrowKeyOf,
  arrowTarget,
  isArrowKey,
  sameArrow,
  type ArrowRoute,
  type Label,
  type PageArrow,
} from './arrows.js';
import { isArrowEdit, type ArrowEdit, type EditChange } from './board-editor.js';
import type { LayoutParent } from './layouts.js';
import { keyOf } from './live-layer.js';
import type { Rect } from './rect.js';
import type { SelectionEditor } from './selection.js';

/** The steps the history keeps. */
export const HISTORY_DEPTH = 100;

// A brick's or an arrow's state
type State = BrickFields | PageArrow;

// A brick or an arrow of a step: its key when recorded, its states before and after (null: not
// there)
interface Entry {
  key: string;
  before: State | null;
  after: State | null;
  /** The fields it changed, looked for at its first undo and kept: `changedIn`. */
  changed?: readonly (keyof BrickFields)[];
}

/**
 * Undoable
 *
 * Usage:  a step done elsewhere than on the bricks (a page renamed, a section deleted: docs/
 * specs/notebook.md): what puts it back and what does it again. It is undone and redone in its
 * turn with the bricks' steps, and gives no change to apply.
 */
export interface Undoable {
  undo: () => void;
  redo: () => void;
}

// A step: the bricks and arrows it changed, or a step done elsewhere
type Step = Entry[] & { done?: Undoable };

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
      ? isArrowEdit(change)
        ? arrowKeyOf(change.id)
        : keyOf(change.id)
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
  'align',
  'shape',
  'handSized',
  'color',
  'points',
  // The stacking order (docs/specs/stacking-order.md): undone and redone as any other field
  'order',
  // The groups (docs/specs/groups.md): Ctrl+G and Ctrl+Shift+G are undone as any other change
  'groups',
  // The angle (docs/specs/rotation.md): a turn undone as any other change
  'angle',
  // The lock (docs/specs/lock.md): a lock undone as any other change
  'locked',
  // A frame made a portal (docs/specs/portals.md): undone as any other change
  'inside',
  'insideScale',
  // A frame's layout (docs/specs/container-layout.md): undone as any other change
  'layout',
  // A brick's look (docs/specs/shape-settings.md, free-values.md), its rich flag
  // (docs/specs/rich-text.md) and its border's own width: undone as any other change
  'look',
  'rich',
  'borderWidth',
  'textPx',
  // The POCs' values (docs/specs/figma-like-pocs.md): undone as any other change; the dots after
  // the dashes, which a change giving them alone undoes
  'font',
  'lineHeight',
  'shadow',
  'sizing',
  'imageFit',
  'dotted',
  // A border's own colour (docs/specs/stroke-colour.md): undone as any other change
  'strokeColor',
  // The frame holding it (docs/specs/layouts-without-limits.md): a drop in a frame, or out of one,
  // undone as any other change
  'parent',
  'absolute',
  'clip',
  'layoutMore',
  // Hidden and named in the layers (docs/specs/layers-and-modes.md): undone as any other change
  'hidden',
  'name',
  // What its look says past its other fields (docs/specs/inspector-looks.md)
  'styleMore',
  // What a table, an enum or a group holds (docs/specs/database-diagram.md)
  'definition',
];

// The value a field has when a brick's fields leave it out: a brick made before the portals has
// none, and an undo must still write it back
const ABSENT: Partial<Record<keyof BrickFields, unknown>> = {
  inside: 0,
  insideScale: 1,
  layout: 0,
  look: 0,
  rich: false,
  borderWidth: 0,
  textPx: 0,
  font: 0,
  lineHeight: 0,
  shadow: 0,
  sizing: 0,
  imageFit: 0,
  dotted: false,
  strokeColor: null,
  parent: null,
  absolute: false,
  clip: false,
  layoutMore: '',
  hidden: false,
  name: '',
  styleMore: '',
  definition: '',
};

const ARROW_FIELDS: readonly (keyof PageArrow)[] = [
  'start',
  'end',
  'width',
  'dashed',
  'startHead',
  'endHead',
  'route',
  'bends',
  'text',
  'textSize',
  'labelAt',
  'color',
  'groups',
  'locked',
  // The POCs' values (docs/specs/figma-like-pocs.md), after the dashes as for a brick
  'lineWidth',
  'textPx',
  'lineHeight',
  'dotted',
  // Its place among the bricks (docs/specs/layouts-without-limits.md, item 10)
  'order',
  // Hidden and named in the layers (docs/specs/layers-and-modes.md)
  'hidden',
  'name',
  // The columns a relation joins (docs/specs/database-diagram.md)
  'definition',
];

// The value an arrow's field has when its fields leave it out: an arrow made before the POCs has
// none, and an undo must still write it back
const ARROW_ABSENT: Partial<Record<keyof PageArrow, unknown>> = {
  lineWidth: 0,
  textPx: 0,
  lineHeight: 0,
  dotted: false,
  order: null,
  hidden: false,
  name: '',
  definition: '',
};

const isArrow = (state: State): state is PageArrow => 'start' in state;

const sameState = (a: State | null, b: State | null): boolean =>
  a === null || b === null
    ? a === b
    : isArrow(a) || isArrow(b)
      ? sameArrow(a as PageArrow, b as PageArrow)
      : FIELDS.every((field) => sameField(a[field] ?? ABSENT[field], b[field] ?? ABSENT[field]));

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// A brick's field: a value, or a list (its groups) compared by what it holds
function sameField(a: unknown, b: unknown): boolean {
  return a === b || (Array.isArray(a) && Array.isArray(b) && sameValue(a, b));
}

/**
 * History
 *
 * Usage:  given to the selection and the engine as their editor: `apply` records then applies.
 *         `begin()` and `end()` make the changes between them one step (a drag, a text);
 *         outside them, each `apply` is a step. `undo(ref)` and `redo(ref)` give what to apply.
 */
export class History implements SelectionEditor {
  private undoable: Step[] = [];
  private redoable: Step[] = [];
  // Each page's stacks (docs/specs/notebook.md: one history a page), the page shown's in use
  private readonly pages = new Map<string, { undoable: Step[]; redoable: Step[] }>();
  private page = '';
  // The step open: each brick's state before its first change in it, by key
  private open: Map<string, State | null> | undefined;
  // The bricks changed by hand in it, those a layout moved left out: their frames are worked out
  // as it closes
  private hand = new Set<string>();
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

  arrowOf(key: string): PageArrow | undefined {
    return this.editor.arrowOf?.(key);
  }

  arrowRoute(key: string): ArrowRoute | undefined {
    return this.editor.arrowRoute?.(key);
  }

  slideOn(
    host: string,
    at: number,
    dx: number,
    dy: number,
  ): { at: number; x: number; y: number } | undefined {
    return this.editor.slideOn?.(host, at, dx, dy);
  }

  arrowAt(x: number, y: number, reach: number): string | undefined {
    return this.editor.arrowAt?.(x, y, reach);
  }

  arrowsWithin(rect: Rect): string[] {
    return this.editor.arrowsWithin?.(rect) ?? [];
  }

  arrowsAnchoredTo(key: string): string[] {
    return this.editor.arrowsAnchoredTo?.(key) ?? [];
  }

  groupsOf(key: string): readonly number[] {
    return this.editor.groupsOf?.(key) ?? [];
  }

  inGroup(group: number): string[] {
    return this.editor.inGroup?.(group) ?? [];
  }

  labelOf(key: string): Label | undefined {
    return this.editor.labelOf?.(key);
  }

  labelPlace(key: string, x: number, y: number): number | undefined {
    return this.editor.labelPlace?.(key, x, y);
  }

  expand(changes: EditChange[]): EditChange[] {
    return this.editor.expand?.(changes) ?? changes;
  }

  renamed(key: string): string | undefined {
    return this.editor.renamed?.(key);
  }

  keyNow(key: string): string {
    return this.editor.keyNow?.(key) ?? key;
  }

  isPrefab(key: string): boolean {
    return this.editor.isPrefab?.(key) ?? false;
  }

  isTableGroup(key: string): boolean {
    return this.editor.isTableGroup?.(key) ?? false;
  }

  float(keys: ReadonlySet<string>, x: number, y: number): void {
    this.editor.float?.(keys, x, y);
  }

  land(): EditChange[] {
    return this.editor.land?.() ?? [];
  }

  layoutParentOf(key: string): LayoutParent | undefined {
    return this.editor.layoutParentOf?.(key);
  }

  frameOf(key: string): string | undefined {
    return this.editor.frameOf?.(key);
  }

  hides(key: string): boolean {
    return this.editor.hides?.(key) ?? false;
  }

  locks(key: string): boolean | undefined {
    return this.editor.locks?.(key);
  }

  lockHolders(key: string): string[] | undefined {
    return this.editor.lockHolders?.(key);
  }

  childrenOf(frame: string): string[] {
    return this.editor.childrenOf?.(frame) ?? [];
  }

  /** Opens a step, unless one is open: the changes until `end()` make it. */
  begin(): void {
    this.open ??= new Map();
    this.editor.begin?.();
  }

  /** Closes the step open, if any: recorded unless it changed nothing. */
  end(): void {
    const open = this.open;

    if (!open) {
      return;
    }

    this.join(open);
    this.open = undefined;
    this.editor.end?.();

    const step: Step = [];

    for (const [key, before] of open) {
      const after = this.stateOf(this.resolve(key)) ?? null;

      if (!sameState(before, after)) {
        step.push({ key, before, after });
      }
    }

    if (step.length > 0) {
      this.push(step);
    }
  }

  // The bricks changed by hand in a step put in the frames they now lie in, in that step
  // (docs/specs/layouts-without-limits.md, item 7)
  private join(open: ReadonlyMap<string, State | null>): void {
    const entries = [...this.hand].map((key) => ({
      key: this.resolve(key),
      before: (open.get(key) ?? null) as BrickFields | null,
    }));
    this.hand = new Set();
    const joins = entries.length > 0 ? (this.editor.joins?.(entries) ?? []) : [];

    if (joins.length > 0) {
      try {
        this.apply(joins);
      } catch {
        // Out of the board's extent once laid out: the bricks stay where they were put, in the
        // frames they were in
      }

      this.hand = new Set();
    }
  }

  /**
   * record
   *
   * Args:    done: a step done elsewhere than on the bricks, and how to undo and redo it
   * Purpose: kept as one step of the page shown, after any step open
   */
  record(done: Undoable): void {
    this.push(Object.assign([] as Entry[], { done }));
  }

  /**
   * recordOn
   *
   * Args:    page: a page's key, as usePage takes it; done: a step done elsewhere on that page
   * Purpose: undone from that page's own history, once it is shown
   */
  recordOn(page: string, done: Undoable): void {
    if (page === this.page) {
      this.record(done);
      return;
    }

    const kept = this.pages.get(page) ?? { undoable: [], redoable: [] };
    const step: Step = Object.assign([] as Entry[], { done });
    this.pages.set(page, {
      undoable: [...kept.undoable, step].slice(-HISTORY_DEPTH),
      redoable: [],
    });
  }

  /**
   * forget
   *
   * Args:    done: a step recorded before its answer, which was refused
   * Purpose: nothing was done: no step of the history does nothing
   */
  forget(done: Undoable): void {
    const kept = (step: Step): boolean => step.done !== done;
    this.undoable = this.undoable.filter(kept);
    this.redoable = this.redoable.filter(kept);

    for (const page of this.pages.values()) {
      page.undoable = page.undoable.filter(kept);
      page.redoable = page.redoable.filter(kept);
    }
  }

  /**
   * renew
   *
   * Args:    key: a brick's, gone; now: the one made again in its place, elsewhere than here
   * Purpose: the steps that were done on it are undone and redone on that one
   */
  renew(key: string, now: string): void {
    const last = this.resolve(key);

    if (last !== now) {
      this.aliases.set(last, now);
    }
  }

  /**
   * written
   *
   * Args:    key: a brick's the page has no more; fields: what the server wrote in it, told since
   * Returns: the brick made again in its place, if it is; undefined else
   * Purpose: made again by an undo or a redo, it is as the server wrote it, not as the page last had it
   */
  written(key: string, fields: Partial<BrickFields>): string | undefined {
    const now = this.resolve(key);

    for (const step of [...this.undoable, ...this.redoable]) {
      for (const entry of step) {
        const side = entry.before === null ? 'after' : entry.after === null ? 'before' : undefined;
        const state = side && entry[side];

        if (side && state && this.resolve(entry.key) === now) {
          entry[side] = { ...state, ...fields };
        }
      }
    }

    return this.editor.fieldsOf(now) ? now : undefined;
  }

  /** The last step kept, to know whether another was since. */
  get last(): unknown {
    return this.undoable.at(-1);
  }

  /**
   * madeLast
   *
   * Args:    key: a brick's
   * Returns: whether the last step drew it: what is done to it at once is undone with it
   */
  madeLast(key: string): boolean {
    const step = this.undoable.at(-1);
    const now = this.resolve(key);

    return step?.some((entry) => entry.before === null && this.resolve(entry.key) === now) ?? false;
  }

  /**
   * usePage
   *
   * Args:    page: the page shown now, a key of its own
   * Purpose: the history becomes that page's: its steps undone and redone from now on, the page
   *          left keeping its own for when it is shown again. A step open is closed first
   */
  usePage(page: string): void {
    if (page === this.page) {
      return;
    }

    this.end();
    this.pages.set(this.page, { undoable: this.undoable, redoable: this.redoable });
    const kept = this.pages.get(page);
    this.undoable = kept?.undoable ?? [];
    this.redoable = kept?.redoable ?? [];
    this.page = page;
  }

  /**
   * attach
   *
   * Args:    done: a step done elsewhere that goes with the last step on the bricks
   * Purpose: one step of both (a page made and the bricks moved to it: docs/specs/notebook.md,
   *          item 6): undone after its bricks are put back, redone before they are moved again
   */
  attach(done: Undoable): void {
    const last = this.undoable.at(-1);

    if (last) {
      last.done = done;
    } else {
      this.record(done);
    }
  }

  private push(step: Step): void {
    this.undoable.push(step);
    this.redoable.length = 0;

    if (this.undoable.length > HISTORY_DEPTH) {
      this.undoable.shift();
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
    // With the arrows a brick deleted frees and the moves of the layouts, recorded in the same
    // step; read before the step opens, as it throws for a layout grown past its bound
    const all = this.editor.expand?.(changes) ?? changes;
    const alone = this.open === undefined;
    this.begin();
    const open = this.open ?? new Map<string, State | null>();
    const added: string[] = [];

    for (const change of all) {
      const key = keyOfChange(change);

      if (!open.has(key)) {
        open.set(key, change.op === 'create' ? null : (this.stateOf(key) ?? null));
        added.push(key);
      }
    }

    try {
      this.editor.apply(all, true);

      for (const change of changes) {
        if (!isArrowEdit(change) && change.op !== 'delete') {
          this.hand.add(keyOfChange(change));
        }
      }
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
    return this.revert('before', ref);
  }

  redo(ref: () => string): Reverted | undefined {
    return this.revert('after', ref);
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

  private revert(towards: 'before' | 'after', ref: () => string): Reverted | undefined {
    const step = (towards === 'before' ? this.undoable : this.redoable).pop();

    if (!step) {
      return undefined;
    }

    // A step done elsewhere: put back (or done again) by its own means, with its bricks' if it
    // has some
    if (step.done) {
      (towards === 'before' ? step.done.undo : step.done.redo)();
    }

    // Kept by the page shown now: a page made, undone, shows the page it was made from, where
    // Ctrl+Y must find it; a page deleted, undone, shows that page again
    (towards === 'before' ? this.redoable : this.undoable).push(step);

    if (step.done && step.length === 0) {
      return { changes: [], keys: [] };
    }

    const changes: EditChange[] = [];
    // The arrows' after the bricks': an arrow's end may name a brick made again here
    const arrows: ArrowEdit[] = [];
    const keys: string[] = [];
    // The bricks made again, under new references, known first: a brick's frame may be one of them
    const remade = new Map<Entry, string>();

    for (const entry of step) {
      if (entry[towards] !== null && !isArrowKey(entry.key)) {
        const left = towards === 'before' ? entry.after : entry.before;
        const key = this.resolve(entry.key);

        if (left === null && !this.editor.fieldsOf(key)) {
          const made = ref();
          this.aliases.set(key, made);
          remade.set(entry, made);
          // A brick of a prefab's copy made again is a brick of that copy again
          // (docs/specs/variables-and-prefabs.md, step 3)
          this.editor.carryPart?.(key, made);
        }
      }
    }

    for (const entry of step) {
      if (isArrowKey(entry.key)) {
        continue;
      }

      const goal = entry[towards] as BrickFields | null;
      const left = (towards === 'before' ? entry.after : entry.before) as BrickFields | null;
      const key = this.resolve(entry.key);
      const now = this.editor.fieldsOf(key);

      if (goal === null) {
        // Made by the step: taken away
        if (now) {
          keepLast(entry, towards, now);
          changes.push({ op: 'delete', id: targetOf(key) });
        }
      } else if (left === null) {
        // Taken away by the step: made again, under a new reference
        const made = remade.get(entry);

        if (made !== undefined) {
          const parent = this.parentNow(goal.parent);
          changes.push({
            op: 'create',
            ref: made,
            brick: { ...goal, ...(parent === null ? {} : { parent }) },
          });
          keys.push(made);
        }
      } else if (now) {
        // Changed by the step: its fields set back, the others left
        const fields: Partial<BrickFields> = {};

        for (const field of changedIn(entry, goal, left)) {
          const known = (state: BrickFields): unknown =>
            (field === 'parent' ? this.parentNow(state.parent) : state[field]) ?? ABSENT[field];
          const wanted = known(goal);
          const was = known(left);
          const is = known(now);

          if (!sameField(was, wanted) && !sameField(is, wanted)) {
            Object.assign(fields, { [field]: wanted });
          }
        }

        if (Object.keys(fields).length > 0) {
          changes.push({ op: 'update', id: targetOf(key), fields });
        }

        keys.push(key);
      }
    }

    // After the bricks, whose aliases they read
    for (const entry of arrowOrder(step, towards)) {
      this.revertArrow(entry, towards, ref, arrows, keys);
    }

    return { changes: [...changes, ...arrows], keys };
  }

  // A brick's parent as its frame is known now
  private parentNow(parent: BrickFields['parent']): number | string | null {
    return parent === undefined || parent === null
      ? null
      : targetOf(this.resolve(typeof parent === 'number' ? keyOf(parent) : parent));
  }

  // An arrow of a step put back: deleted, made again or its fields set back, its ends naming
  // their bricks as they are known now
  private revertArrow(
    entry: Entry,
    towards: 'before' | 'after',
    ref: () => string,
    changes: ArrowEdit[],
    keys: string[],
  ): void {
    const goal = entry[towards] as PageArrow | null;
    const left = (towards === 'before' ? entry.after : entry.before) as PageArrow | null;
    const key = this.resolve(entry.key);
    const now = this.editor.arrowOf?.(key);

    if (goal === null) {
      if (now) {
        keepLast(entry, towards, now);
        changes.push({ op: 'delete', kind: 'arrow', id: arrowTarget(key) });
      }

      return;
    }

    // Its bricks and the arrows its ends sit on (docs/specs/free-anchors.md) as known now
    const end = (value: PageArrow['start']): PageArrow['start'] => ({
      ...value,
      brick: value.brick === null ? null : this.resolve(value.brick),
      ...(value.arrow === undefined || value.arrow === null
        ? {}
        : { arrow: this.resolve(value.arrow) }),
    });
    const wanted: PageArrow = { ...goal, start: end(goal.start), end: end(goal.end) };

    if (left === null) {
      if (!now) {
        const made = `a:${ref()}`;
        this.aliases.set(key, made);
        // What it carried of its own is its again (docs/specs/formulas.md, step 4)
        this.editor.carryPart?.(key, made);
        changes.push({ op: 'create', kind: 'arrow', ref: made, arrow: wanted });
        keys.push(made);
      }

      return;
    }

    if (!now) {
      return;
    }

    const fields: Partial<PageArrow> = {};

    for (const field of ARROW_FIELDS) {
      const absent = ARROW_ABSENT[field];
      const target = wanted[field] ?? absent;

      if (
        !sameValue(left[field] ?? absent, goal[field] ?? absent) &&
        !sameValue(now[field] ?? absent, target)
      ) {
        Object.assign(fields, { [field]: target });
      }
    }

    if (Object.keys(fields).length > 0) {
      changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields });
    }

    keys.push(key);
  }

  // A brick's or an arrow's state now
  private stateOf(key: string): State | undefined {
    return isArrowKey(key) ? this.editor.arrowOf?.(key) : this.editor.fieldsOf(key);
  }
}

// A brick or an arrow an undo or a redo takes away, kept as it is then: made again, it is as it was when it went. Its
// steps do not say all that was done to it: the size and the text the server gives a formula, another page's changes
function keepLast(entry: Entry, towards: 'before' | 'after', now: State): void {
  entry[towards === 'before' ? 'after' : 'before'] = now;
}

// The fields a step changed on a brick there before and after it. Its two states are never replaced then (keepLast
// replaces one that is null), so they are compared once, not at every undo: 45 fields of 1 000 bricks took a
// millisecond of each frame while Ctrl+Z was held
function changedIn(
  entry: Entry,
  goal: BrickFields,
  left: BrickFields,
): readonly (keyof BrickFields)[] {
  entry.changed ??= FIELDS.filter(
    (field) => !sameField(goal[field] ?? ABSENT[field], left[field] ?? ABSENT[field]),
  );

  return entry.changed;
}

// A step's arrows in the order they are put back: those made again first, each after the arrows
// its ends sit on made again with it (a change names only an arrow made earlier in its batch,
// docs/specs/free-anchors.md), then the others
function arrowOrder(step: readonly Entry[], towards: 'before' | 'after'): Entry[] {
  const arrows = step.filter((entry) => isArrowKey(entry.key));
  const made = (entry: Entry): boolean =>
    entry[towards] !== null && (towards === 'before' ? entry.after : entry.before) === null;
  const remade = new Map(arrows.filter(made).map((entry) => [entry.key, entry]));
  const depth = (entry: Entry, seen: number): number => {
    const goal = entry[towards] as PageArrow | null;

    if (!goal || seen > remade.size) {
      return 0;
    }

    let deepest = 0;

    for (const host of [goal.start.arrow, goal.end.arrow]) {
      const under = host === undefined || host === null ? undefined : remade.get(host);

      if (under && under !== entry) {
        deepest = Math.max(deepest, depth(under, seen + 1) + 1);
      }
    }

    return deepest;
  };

  return [
    ...[...remade.values()]
      .map((entry) => ({ entry, depth: depth(entry, 0) }))
      .sort((a, b) => a.depth - b.depth)
      .map(({ entry }) => entry),
    ...arrows.filter((entry) => !remade.has(entry.key)),
  ];
}
