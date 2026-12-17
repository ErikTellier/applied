// A prefab's copies on the page (docs/specs/variables-and-prefabs.md, items 1, 3, 5 and 23): what a
// click and a hover take of a copy and of an original, on the page and inside a screen; a copy known
// as one from its creation, before the server lists it; a brick made here found by its id; a copy
// refused leaving the board as it was; each arrow's copy given with the arrow it copies. Through a
// real editor, history and live layer, the server's answers given by the test.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { arrowCopyPairs, type CopiedArrow } from '../../src/board/arrow-copies.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { copySources } from '../../src/board/prefab-parts.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 0,
  border: 0,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 300,
  groups: [],
  angle: 0,
  ...changes,
});

const frame = (changes: Partial<BrickFields>): BrickFields =>
  brick({ shape: SHAPE_FRAME, width: 300, height: 200, ...changes });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// On the page: "original" (1) holds "title" (2); "copy" (3) holds "part" (4) and "inner" (5), a plain
// frame that holds "deep" (6); "screen" (7) holds another copy, "nested" (8), that holds "own" (9).
// Saved, each under the id in brackets; `listed`, whether the server's list of the parts came since
async function setup({ listed = true } = {}) {
  const ids: Record<string, number> = {
    original: 1,
    title: 2,
    copy: 3,
    part: 4,
    inner: 5,
    deep: 6,
    screen: 7,
    nested: 8,
    own: 9,
  };
  const layer = new LiveLayer();
  const editor = new BoardEditor(
    layer,
    (changes) =>
      Promise.resolve({
        seq: 1,
        ids: Object.fromEntries(
          changes.flatMap((change) =>
            change.op === 'create' ? [[change.ref, ids[change.ref] ?? 0] as const] : [],
          ),
        ),
      }),
    { now: () => Date.now(), setTimeout: (run, ms) => setTimeout(run, ms) },
  );
  const history = new History(editor);
  const selection = new Selection(layer, history);
  const create = (ref: string, made: BrickFields) => ({ op: 'create' as const, ref, brick: made });
  // The original is a prefab's already, as the server's list says
  editor.prefabs.load({ rev: 1, parts: [], originals: [[1, 1]] });
  editor.prefabs.expect('copy', 1);
  editor.prefabs.expect('part', 2);
  editor.prefabs.expect('nested', 1);
  editor.prefabs.expect('own', 2);
  history.apply([
    create('original', frame({ x: 0, order: 100 })),
    create('title', brick({ x: 50, y: 50, order: 110 })),
    create('copy', frame({ x: 1_000, order: 200 })),
    create('part', brick({ x: 1_050, y: 20, order: 210 })),
    create('inner', frame({ x: 1_050, y: 90, width: 200, height: 100, order: 220 })),
    create('deep', brick({ x: 1_060, y: 110, order: 230 })),
    create('screen', frame({ x: 2_000, width: 800, height: 600, order: 300 })),
    create('nested', frame({ x: 2_100, y: 100, order: 310 })),
    create('own', brick({ x: 2_150, y: 150, order: 320 })),
  ]);

  if (listed) {
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    editor.prefabs.load({
      rev: 2,
      parts: [
        [3, 1, 3, 0],
        [4, 2, 3, 0],
        [8, 1, 8, 0],
        [9, 2, 8, 0],
      ],
      originals: [[1, 1]],
    });
  }

  const at = (
    x: number,
    y: number,
    keys: { ctrl?: boolean; alt?: boolean } = {},
  ): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift: false,
    ...keys,
  });
  const click = (x: number, y: number, keys: { ctrl?: boolean } = {}): string[] => {
    selection.press(at(x, y, keys));
    selection.release(at(x, y, keys));
    return [...selection.selected];
  };

  return { editor, history, selection, at, click };
}

describe('a click on a prefab', () => {
  it('takes a copy whole, whatever it lands on in it', async () => {
    const { editor, click } = await setup();
    expect(editor.frameOf('deep')).toBe('inner');
    expect(click(1_070, 40)).toEqual(['copy']);
    expect(click(1_080, 120)).toEqual(['copy']);
    // Its empty inside, and that of a plain frame it holds
    expect(click(1_020, 190)).toEqual(['copy']);
    expect(click(1_200, 170)).toEqual(['copy']);
  });

  it('takes an original whole too', async () => {
    const { click } = await setup();
    expect(click(70, 70)).toEqual(['original']);
  });

  it('takes a copy inside a screen, and leaves the screen as it was', async () => {
    const { click } = await setup();
    expect(click(2_170, 170)).toEqual(['nested']);
    expect(click(2_120, 280)).toEqual(['nested']);
    // The screen's own empty inside takes nothing
    expect(click(2_700, 500)).toEqual([]);
  });

  it('goes in by a double click and by Enter, and at once with Ctrl', async () => {
    const { selection, at, click } = await setup();
    expect(click(1_070, 40, { ctrl: true })).toEqual(['part']);

    click(1_070, 40);
    click(3_500, 2_000);
    click(1_070, 40);
    selection.doubleClick(at(1_070, 40));
    expect([...selection.selected]).toEqual(['part']);
    // At that level since: the plain frame, not what it holds
    expect(click(1_080, 120)).toEqual(['inner']);
    // The empty inside of the copy entered is the empty board's: back out
    expect(click(1_020, 190)).toEqual([]);
    expect(click(1_080, 120)).toEqual(['copy']);

    expect(selection.key('Enter', false)).toBe(true);
    expect(new Set(selection.selected)).toEqual(new Set(['part', 'inner']));
    expect(selection.key('Enter', true)).toBe(true);
    expect([...selection.selected]).toEqual(['copy']);
  });

  it('is shown by the hover', async () => {
    const { selection, at } = await setup();
    selection.move(at(1_070, 40));
    expect(selection.hovered).toBe('copy');
    selection.move(at(1_020, 190));
    expect(selection.hovered).toBe('copy');
    selection.move(at(1_070, 40, { ctrl: true }));
    expect(selection.hovered).toBe('part');
    selection.move(at(2_700, 500));
    expect(selection.hovered).toBeUndefined();
  });

  it('drags the copy with all it holds', async () => {
    const { editor, selection, at, click } = await setup();
    click(1_070, 40);
    selection.press(at(1_070, 40));
    selection.move(at(1_070, 540));
    selection.release(at(1_070, 540));
    expect(editor.fieldsOf('copy')).toMatchObject({ x: 1_000, y: 500 });
    expect(editor.fieldsOf('part')).toMatchObject({ x: 1_050, y: 520 });
    expect(editor.fieldsOf('deep')).toMatchObject({ x: 1_060, y: 610 });
  });

  it('takes a copy whole from its creation, saved or not, before the server lists it', async () => {
    const { editor, click } = await setup({ listed: false });
    expect(click(1_070, 40)).toEqual(['copy']);
    expect(editor.isPrefab('part')).toBe(false);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(editor.idOf('copy')).toBe(3);
    expect(click(1_070, 40)).toEqual(['copy']);
    expect(editor.isPrefab('part')).toBe(false);
  });
});

describe('a copy of a copy just made', () => {
  it('follows the same original, saved or not', async () => {
    const { editor } = await setup({ listed: false });
    const sources = (): [string, number][] => [
      ...copySources(
        ['copy', 'part'],
        (key) => editor.idOf(key),
        (key) => editor.frameOf(key),
        editor.prefabs,
      ),
    ];
    const wanted = [
      ['copy', 1],
      ['part', 2],
    ];
    expect(sources()).toEqual(wanted);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(sources()).toEqual(wanted);
  });
});

describe('a brick made on the page', () => {
  it('is read and selected by its id, under the key a press gives it', async () => {
    const { editor, selection } = await setup();
    expect(editor.fieldsOf('#3')).toMatchObject({ x: 1_000 });
    selection.selectOnly(['#3']);
    expect([...selection.selected]).toEqual(['copy']);
  });

  it('is held by its id without a second one drawn', async () => {
    const { editor } = await setup();
    const live = editor.live;
    expect(editor.hold('#4')).toBe(true);
    editor.release('#4');
    expect(editor.live).toBe(live);
  });

  it('follows its original at once when it is a copy’s', async () => {
    const { editor } = await setup();
    const live = editor.live;
    editor.apply([{ op: 'update', id: 2, fields: { fill: 5 } }]);
    expect(editor.fieldsOf('part')?.fill).toBe(5);
    expect(editor.live).toBe(live);
  });
});

describe('Alt and a drag refused', () => {
  it('moves nothing, and leaves no step', async () => {
    const { editor, history, selection, at } = await setup();
    const before = history.undoCount;
    selection.copier = () => 'refused';
    selection.selectOnly(['part']);
    selection.press(at(1_070, 40, { ctrl: true }));
    selection.move(at(1_070, 400, { alt: true }));
    selection.move(at(1_070, 500, { alt: true }));
    selection.release(at(1_070, 500, { alt: true }));
    expect(editor.fieldsOf('part')).toMatchObject({ x: 1_050, y: 20 });
    expect(history.undoCount).toBe(before);
  });
});

describe('arrowCopyPairs', () => {
  it('names the arrow each copy copies, though a host is made before its guest', () => {
    const end = { brick: null, side: 0, at: 0, x: 0, y: 0 };
    const arrow = { start: end, end, bends: [] } as unknown as CopiedArrow['arrow'];
    let made = 0;
    const pairs = arrowCopyPairs(
      [
        // The first hangs on the second
        { arrow, on: [null, null], hosts: [1, null] },
        { arrow, on: [null, null], hosts: [null, null] },
      ],
      [],
      0,
      0,
      () => String((made += 1)),
    );
    expect(pairs.map(({ of, copy }) => [of, copy.ref])).toEqual([
      [1, 'a:2'],
      [0, 'a:1'],
    ]);
  });
});
