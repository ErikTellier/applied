// The page's history (docs/specs/undo-redo.md, criteria 1 to 4): a step keeps each brick's
// state before its first change and after its last, an empty step dropped; an undo sets back
// only the fields the step changed, deletes what it created, re-creates what it deleted, skips a
// brick gone since; a redo makes the step again; the keys followed through a re-creation and a
// bake; 100 steps at most, the redo stack emptied by a new step.
import type { BrickFields } from '@applied/contracts/change';
import type { EditChange } from '../../src/board/board-editor.js';
import { HISTORY_DEPTH, History } from '../../src/board/history.js';
import type { SelectionEditor } from '../../src/board/selection.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...changes,
});

// An editor holding bricks by key; `bake(ref, id)` renames one as the bake does
class FakeEditor implements SelectionEditor {
  readonly bricks = new Map<string, BrickFields>();
  readonly names = new Map<string, string>();
  applied: EditChange[][] = [];

  apply(changes: EditChange[]): void {
    this.applied.push(changes);

    for (const change of changes) {
      if ('kind' in change) {
        continue;
      }

      if (change.op === 'create') {
        this.bricks.set(change.ref, change.brick);
        continue;
      }

      const key = typeof change.id === 'number' ? `#${String(change.id)}` : change.id;
      const now = this.bricks.get(key);

      if (!now) {
        throw new Error(`no ${key}`);
      }

      if (change.op === 'delete') {
        this.bricks.delete(key);
      } else {
        this.bricks.set(key, { ...now, ...change.fields });
      }
    }
  }

  fieldsOf(key: string): BrickFields | undefined {
    return this.bricks.get(key);
  }

  hold(): boolean {
    return true;
  }

  release(): void {
    // Nothing held
  }

  renamed(key: string): string | undefined {
    return this.names.get(key);
  }

  bake(ref: string, id: number): void {
    const fields = this.bricks.get(ref);
    this.bricks.delete(ref);

    if (fields) {
      this.bricks.set(`#${String(id)}`, fields);
    }

    this.names.set(ref, `#${String(id)}`);
  }
}

function setUp(bricks: Record<string, BrickFields>) {
  const editor = new FakeEditor();

  for (const [key, fields] of Object.entries(bricks)) {
    editor.bricks.set(key, fields);
  }

  let n = 0;
  return { editor, history: new History(editor), ref: () => `r-${String((n += 1))}` };
}

describe('History', () => {
  // docs/specs/stroke-colour.md
  it('gives both colours back in one undo, a border that followed following again', () => {
    const { editor, history, ref } = setUp({
      '#1': brick({ color: 2 }),
      '#2': brick({ color: 2, strokeColor: 0 }),
    });

    history.apply([
      { op: 'update', id: 1, fields: { color: 6, strokeColor: 2 } },
      { op: 'update', id: 2, fields: { color: 6, strokeColor: null } },
    ]);
    editor.apply(history.undo(ref)?.changes ?? []);
    expect(editor.bricks.get('#1')).toMatchObject({ color: 2, strokeColor: null });
    expect(editor.bricks.get('#2')).toMatchObject({ color: 2, strokeColor: 0 });
    editor.apply(history.redo(ref)?.changes ?? []);
    expect(editor.bricks.get('#1')).toMatchObject({ color: 6, strokeColor: 2 });
    expect(editor.bricks.get('#2')).toMatchObject({ color: 6, strokeColor: null });
  });

  it('keeps a step from its first change to its last, and drops one that changed nothing', () => {
    const { editor, history, ref } = setUp({ '#1': brick(), '#2': brick({ x: 200 }) });

    history.begin();
    for (let frame = 1; frame <= 30; frame += 1) {
      history.apply([
        { op: 'update', id: 1, fields: { x: frame } },
        { op: 'update', id: 2, fields: { x: 200 + frame } },
      ]);
    }
    history.end();

    // A click: begun and ended without a change
    history.begin();
    history.end();
    // A change put back within its step
    history.begin();
    history.apply([{ op: 'update', id: 1, fields: { fill: 3 } }]);
    history.apply([{ op: 'update', id: 1, fields: { fill: 0 } }]);
    history.end();

    expect(history.undoCount).toBe(1);
    editor.applied = [];
    expect(history.undo(ref)).toEqual({
      changes: [
        { op: 'update', id: 1, fields: { x: 0 } },
        { op: 'update', id: 2, fields: { x: 200 } },
      ],
      keys: ['#1', '#2'],
    });
  });

  it('undoes and redoes an update, a creation and a deletion', () => {
    const { editor, history, ref } = setUp({ '#1': brick(), '#2': brick({ text: 'B' }) });

    history.begin();
    history.apply([{ op: 'update', id: 1, fields: { fill: 4, text: 'A' } }]);
    history.apply([{ op: 'create', ref: 'n-1', brick: brick({ y: 300 }) }]);
    history.apply([{ op: 'delete', id: 2 }]);
    history.end();

    const undone = history.undo(ref);
    expect(undone).toEqual({
      changes: [
        { op: 'update', id: 1, fields: { fill: 0, text: '' } },
        { op: 'delete', id: 'n-1' },
        { op: 'create', ref: 'r-1', brick: brick({ text: 'B' }) },
      ],
      keys: ['#1', 'r-1'],
    });
    editor.apply(undone?.changes ?? []);
    expect(history.redoCount).toBe(1);

    const redone = history.redo(ref);
    expect(redone).toEqual({
      changes: [
        { op: 'update', id: 1, fields: { fill: 4, text: 'A' } },
        { op: 'create', ref: 'r-2', brick: brick({ y: 300 }) },
        { op: 'delete', id: 'r-1' },
      ],
      keys: ['#1', 'r-2'],
    });
  });

  // What the server wrote in it since (a formula's size), or another page: none of it is a step of this one
  it('makes a brick again as it was when it went, whichever of undo and redo took it away', () => {
    const { editor, history, ref } = setUp({});
    const drawn = brick({ width: 80, height: 50 });
    const written = (now: Partial<BrickFields>): void => {
      const [key, fields] = [...editor.bricks][0] ?? ['', drawn];
      editor.bricks.set(key, { ...fields, ...now });
    };
    const turn = (way: 'undo' | 'redo'): void => {
      editor.apply(history[way](ref)?.changes ?? []);
    };
    const only = (): BrickFields[] => [...editor.bricks.values()];

    history.apply([{ op: 'create', ref: 'n-1', brick: drawn }]);
    written({ width: 320, height: 220 });
    turn('undo');
    expect(only()).toEqual([]);
    turn('redo');
    expect(only()).toEqual([{ ...drawn, width: 320, height: 220 }]);

    // Moved, then deleted: undone and redone back and forth, written again between
    const [made] = [...editor.bricks.keys()];
    history.apply([{ op: 'update', id: made ?? '', fields: { x: 40 } }]);
    history.apply([{ op: 'delete', id: made ?? '' }]);
    turn('undo');
    written({ width: 400 });
    turn('redo');
    turn('undo');
    expect(only()).toEqual([{ ...drawn, x: 40, width: 400, height: 220 }]);
    turn('undo');
    turn('undo');
    expect(only()).toEqual([]);
    turn('redo');
    turn('redo');
    expect(only()).toEqual([{ ...drawn, x: 40, width: 400, height: 220 }]);
  });

  it('takes what the server wrote in a brick once it was gone, made again with it', () => {
    const { editor, history, ref } = setUp({ '#1': brick() });
    const turn = (way: 'undo' | 'redo'): void => {
      editor.apply(history[way](ref)?.changes ?? []);
    };
    // Drawn, and undone before the server's answer
    history.apply([{ op: 'create', ref: 'n-1', brick: brick({ width: 80 }) }]);
    editor.bake('n-1', 2);
    turn('undo');
    expect(history.written('#2', { width: 320, text: '4' })).toBeUndefined();
    turn('redo');
    expect(editor.bricks.get('r-1')).toEqual(brick({ width: 320, text: '4' }));
    // Made again already as the answer comes: the brick it is now
    expect(history.written('#2', { width: 330 })).toBe('r-1');
    // Deleted before it
    history.apply([{ op: 'delete', id: 1 }]);
    history.written('#1', { width: 340 });
    turn('undo');
    expect(editor.bricks.get('r-2')).toEqual(brick({ width: 340 }));
  });

  it('undoes a frame made a portal, though its fields had no inside (docs/specs/portals.md)', () => {
    const { history, ref } = setUp({ '#1': brick({ shape: 5 }) });

    history.apply([{ op: 'update', id: 1, fields: { inside: 7, insideScale: 1 } }]);

    expect(history.undo(ref)).toEqual({
      changes: [{ op: 'update', id: 1, fields: { inside: 0 } }],
      keys: ['#1'],
    });
  });

  it('sets back only the fields the step changed, and skips a brick gone since', () => {
    const { editor, history, ref } = setUp({ '#1': brick(), '#2': brick() });

    history.apply([
      { op: 'update', id: 1, fields: { fill: 2 } },
      { op: 'update', id: 2, fields: { fill: 2 } },
    ]);
    // Another page moves #1 and deletes #2
    editor.bricks.set('#1', { ...brick({ fill: 2 }), x: 500 });
    editor.bricks.delete('#2');

    expect(history.undo(ref)).toEqual({
      changes: [{ op: 'update', id: 1, fields: { fill: 0 } }],
      keys: ['#1'],
    });
  });

  it('follows a brick re-created then baked to its new id', () => {
    const { editor, history, ref } = setUp({ '#1': brick() });

    history.apply([{ op: 'update', id: 1, fields: { x: 40 } }]);
    history.apply([{ op: 'delete', id: 1 }]);

    // The deletion undone: #1 made again as r-1, then baked as #9
    editor.apply(history.undo(ref)?.changes ?? []);
    editor.bake('r-1', 9);

    // The move before it now applies to #9
    expect(history.undo(ref)).toEqual({
      changes: [{ op: 'update', id: 9, fields: { x: 0 } }],
      keys: ['#9'],
    });
  });

  it('follows a brick made here, baked, deleted, re-created and baked again', () => {
    const { editor, history, ref } = setUp({});

    // Drawn as n-1, written, baked as #1, then deleted
    history.apply([{ op: 'create', ref: 'n-1', brick: brick() }]);
    history.apply([{ op: 'update', id: 'n-1', fields: { text: 'A' } }]);
    editor.bake('n-1', 1);
    history.apply([{ op: 'delete', id: 1 }]);

    // The deletion undone: r-1, baked as #9; the text undone reaches #9
    editor.apply(history.undo(ref)?.changes ?? []);
    editor.bake('r-1', 9);
    expect(history.undo(ref)).toEqual({
      changes: [{ op: 'update', id: 9, fields: { text: '' } }],
      keys: ['#9'],
    });
  });

  it('keeps 100 steps, and a new step empties the redo stack', () => {
    const { history, ref } = setUp({ '#1': brick() });

    for (let i = 1; i <= HISTORY_DEPTH + 1; i += 1) {
      history.apply([{ op: 'update', id: 1, fields: { x: i } }]);
    }

    expect(history.undoCount).toBe(HISTORY_DEPTH);
    history.undo(ref);
    expect(history.redoCount).toBe(1);
    history.apply([{ op: 'update', id: 1, fields: { y: 5 } }]);
    expect(history.redoCount).toBe(0);
    expect(history.redo(ref)).toBeUndefined();
  });

  it('records nothing for changes the editor refuses', () => {
    const { history } = setUp({});

    expect(() => {
      history.apply([{ op: 'update', id: 7, fields: { x: 1 } }]);
    }).toThrow();
    expect(history.undoCount).toBe(0);
    expect(history.recording).toBe(false);
  });
});

// The notebook's history (docs/specs/notebook.md): one history a page, and steps done elsewhere
// than on the bricks undone and redone in their turn
describe('History, per page', () => {
  it('keeps each page its own steps, the page left keeping them for its return', () => {
    const { editor, history, ref } = setUp({ '#1': brick() });
    history.usePage('1');
    history.begin();
    history.apply([{ op: 'update', id: 1, fields: { x: 10 } }]);
    history.end();
    expect(history.undoCount).toBe(1);

    history.usePage('2');
    expect(history.undoCount).toBe(0);
    expect(history.undo(ref)).toBeUndefined();

    history.usePage('1');
    expect(history.undoCount).toBe(1);
    editor.apply(history.undo(ref)?.changes ?? []);
    expect(editor.bricks.get('#1')?.x).toBe(0);
  });

  it('looks for the fields a step changed once, however often it is undone and redone', () => {
    // Held down, Ctrl+Z reads its step at every frame: comparing every field of 1 000 bricks took a millisecond
    let reads = 0;
    const before = Object.defineProperty(brick({ fill: 1 }), 'dashed', {
      enumerable: true,
      get: () => {
        reads += 1;
        return false;
      },
    });
    const { editor, history, ref } = setUp({ '#1': before });
    history.apply([{ op: 'update', id: 1, fields: { fill: 2 } }]);
    editor.apply(history.undo(ref)?.changes ?? []);
    const once = reads;

    for (let turn = 0; turn < 3; turn++) {
      expect(history.redo(ref)?.changes).toEqual([{ op: 'update', id: 1, fields: { fill: 2 } }]);
      editor.bricks.set('#1', brick({ fill: 2, x: turn }));
      // A field of another page's, moved meanwhile, is left as it is
      expect(history.undo(ref)?.changes).toEqual([{ op: 'update', id: 1, fields: { fill: 1 } }]);
      editor.bricks.set('#1', brick({ fill: 1, x: turn }));
    }

    expect(reads).toBe(once);
  });

  it('undoes and redoes a step done elsewhere by its own means, with no change to apply', () => {
    const { history, ref } = setUp({});
    const done: string[] = [];
    history.record({
      undo: () => done.push('undo'),
      redo: () => done.push('redo'),
    });

    expect(history.undo(ref)).toEqual({ changes: [], keys: [] });
    expect(history.redoCount).toBe(1);
    expect(history.redo(ref)).toEqual({ changes: [], keys: [] });
    expect(done).toEqual(['undo', 'redo']);
    expect(history.undoCount).toBe(1);
  });

  it('keeps a step that leaves the page in the history of the page it shows', () => {
    // A page made from page 1 is undone on it: its undo shows page 1 again, where Ctrl+Y must find
    // the step; redone, it shows the page made again, where Ctrl+Z undoes it once more
    const { history, ref } = setUp({});
    history.usePage('1');
    history.usePage('2');
    history.record({
      undo: () => {
        history.usePage('1');
      },
      redo: () => {
        history.usePage('2');
      },
    });

    history.undo(ref);
    expect(history.redoCount).toBe(1);
    expect(history.undoCount).toBe(0);
    history.redo(ref);
    expect(history.undoCount).toBe(1);
    expect(history.redoCount).toBe(0);

    // Page 1 keeps nothing of it once redone
    history.usePage('1');
    expect(history.redoCount).toBe(0);
    expect(history.undoCount).toBe(0);
  });
});
