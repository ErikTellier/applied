// Property test of the page's history (docs/specs/undo-redo.md; docs/specs/faster-safer-development.md,
// item 7): any run of steps made of updates, creations and deletions, undone to the start, gives
// back the board it began with, and redone to the end, the board it ended with. A fault here
// loses a person's work without a sign. Bricks come back under new keys after a deletion is
// undone, so boards are compared by what they hold, not by key.
import type { BrickFields } from '@applied/contracts/change';
import * as fc from 'fast-check';
import type { EditChange } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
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

// An editor holding bricks by key, as the page's does for the history
class FakeEditor implements SelectionEditor {
  readonly bricks = new Map<string, BrickFields>();

  apply(changes: EditChange[]): void {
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

  // What the board holds, whatever the keys: the same bricks in the same quantity
  contents(): string[] {
    return [...this.bricks.values()].map((fields) => JSON.stringify(fields)).toSorted();
  }
}

// One operation, its target chosen by `pick` among the bricks alive when it is made
type Op =
  | { kind: 'update'; pick: number; fields: Partial<BrickFields> }
  | { kind: 'create'; fields: Partial<BrickFields> }
  | { kind: 'delete'; pick: number };

const fields = fc.record(
  {
    x: fc.integer({ min: -1000, max: 1000 }),
    fill: fc.integer({ min: 0, max: 7 }),
    text: fc.string({ maxLength: 8 }),
    locked: fc.boolean(),
    groups: fc.array(fc.integer({ min: 1, max: 9 }), { maxLength: 2 }),
  },
  { requiredKeys: [] },
);

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('update' as const), pick: fc.nat(), fields }),
  fc.record({ kind: fc.constant('create' as const), fields }),
  fc.record({ kind: fc.constant('delete' as const), pick: fc.nat() }),
);

// Steps of one to four operations each
const steps = fc.array(fc.array(op, { minLength: 1, maxLength: 4 }), {
  minLength: 1,
  maxLength: 12,
});

describe('History, over any run of steps', () => {
  it('undoes to the board it began with and redoes to the board it ended with', async () => {
    await fc.assert(
      fc.property(steps, (run) => {
        const editor = new FakeEditor();
        const alive: string[] = ['#1', '#2', '#3'];
        const targets: (number | string)[] = [1, 2, 3];
        let made = 0;
        let keys = 0;

        for (const key of alive) {
          editor.bricks.set(key, brick({ x: Number(key.slice(1)) }));
        }

        const first = editor.contents();
        const history = new History(editor);
        const ref = (): string => `r-${String((keys += 1))}`;

        for (const step of run) {
          history.begin();

          for (const operation of step) {
            if (operation.kind === 'create') {
              made += 1;
              const key = `n-${String(made)}`;
              history.apply([{ op: 'create', ref: key, brick: brick(operation.fields) }]);
              alive.push(key);
              targets.push(key);
              continue;
            }

            if (alive.length === 0) {
              continue;
            }

            const at = operation.pick % alive.length;
            const target = targets[at] ?? 0;

            if (operation.kind === 'update') {
              history.apply([{ op: 'update', id: target, fields: operation.fields }]);
              continue;
            }

            history.apply([{ op: 'delete', id: target }]);
            alive.splice(at, 1);
            targets.splice(at, 1);
          }

          history.end();
        }

        const last = editor.contents();

        while (history.undoCount > 0) {
          editor.apply(history.undo(ref)?.changes ?? []);
        }

        expect(editor.contents()).toEqual(first);

        while (history.redoCount > 0) {
          editor.apply(history.redo(ref)?.changes ?? []);
        }

        expect(editor.contents()).toEqual(last);
      }),
      { numRuns: 300 },
    );
  });
});
