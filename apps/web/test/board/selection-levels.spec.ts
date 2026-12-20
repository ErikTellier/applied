// Taking things by hand (docs/specs/variables-and-prefabs.md, step 1, items 1 to 6): a click takes
// the outer object first, a double click and Enter go one level in, Shift+Enter out, Tab to the
// next at the same level; the hover outlines what a click would take; "Select layer" lists what
// lies under the pointer; Alt and a drag copies; Alt over an object shows the distances. Through a
// real editor, history and live layer, nothing sent.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { distancesBetween } from '../../src/board/measure.js';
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

// "screen" lies on the page and holds "card", which holds "title" and "button"; "loose" is on the
// page, in none
function setup() {
  const layer = new LiveLayer();
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), {
    now: () => 0,
    setTimeout: () => 0,
  });
  const history = new History(editor);
  const selection = new Selection(layer, history);
  history.apply([
    {
      op: 'create',
      ref: 'screen',
      brick: brick({ shape: SHAPE_FRAME, width: 800, height: 600, order: 100 }),
    },
    {
      op: 'create',
      ref: 'card',
      brick: brick({ shape: SHAPE_FRAME, x: 100, y: 100, width: 400, height: 300, order: 200 }),
    },
    { op: 'create', ref: 'title', brick: brick({ x: 200, y: 200, order: 300 }) },
    { op: 'create', ref: 'button', brick: brick({ x: 200, y: 300, order: 310 }) },
    { op: 'create', ref: 'loose', brick: brick({ x: 1_000, y: 200 }) },
  ]);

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

describe('a click', () => {
  it('takes the outer object first, below a frame lying on the page', () => {
    const { editor, click } = setup();
    expect(editor.frameOf('title')).toBe('card');
    expect(click(250, 225)).toEqual(['card']);
    // On the page frame's own children, as before
    expect(click(1_050, 225)).toEqual(['loose']);
  });

  it('takes the deepest at once with Ctrl', () => {
    const { click } = setup();
    expect(click(250, 225, { ctrl: true })).toEqual(['title']);
  });

  it('goes one level in by a double click, and stays there for the next clicks', () => {
    const { selection, at, click } = setup();
    click(250, 225);
    selection.doubleClick(at(250, 225));
    expect([...selection.selected]).toEqual(['title']);
    expect(selection.inside).toBe('card');

    expect(click(250, 325)).toEqual(['button']);

    // Out by a click on the empty board
    click(2_000, 2_000);
    expect(selection.inside).toBeUndefined();
    expect(click(250, 325)).toEqual(['card']);
  });

  it('reaches an object two frames deep by one double click, and drags it at once', () => {
    const { editor, history, selection, at, click } = setup();
    history.apply([
      {
        op: 'create',
        ref: 'row',
        brick: brick({ shape: SHAPE_FRAME, x: 150, y: 180, width: 300, height: 190, order: 250 }),
      },
    ]);
    expect(editor.frameOf('button')).toBe('row');
    expect(click(250, 325)).toEqual(['card']);

    selection.doubleClick(at(250, 325));
    expect([...selection.selected]).toEqual(['button']);
    expect(selection.inside).toBe('row');
    expect(selection.editing).toBeUndefined();

    selection.press(at(250, 325));
    selection.move(at(270, 325));
    selection.move(at(290, 325));
    selection.release(at(290, 325));
    expect(editor.fieldsOf('button')).toMatchObject({ x: 240, y: 300 });
    expect(editor.fieldsOf('card')).toMatchObject({ x: 100 });

    // The next one opens its text
    selection.doubleClick(at(290, 325));
    expect(selection.editing).toBe('button');
  });

  it('leaves the frame entered for a click on what it does not hold', () => {
    const { selection, at, click } = setup();
    click(250, 225);
    selection.doubleClick(at(250, 225));
    expect(click(1_050, 225)).toEqual(['loose']);
    expect(selection.inside).toBeUndefined();
  });
});

describe('the keyboard', () => {
  it('goes in by Enter, out by Shift+Enter, to the next by Tab', () => {
    const { selection } = setup();
    selection.selectOnly(['card']);

    expect(selection.key('Enter', false)).toBe(true);
    expect(new Set(selection.selected)).toEqual(new Set(['title', 'button']));

    selection.selectOnly(['title']);
    // The front first: "button" lies over "title"
    expect(selection.key('Tab', false)).toBe(true);
    expect([...selection.selected]).toEqual(['button']);
    expect(selection.key('Tab', true)).toBe(true);
    expect([...selection.selected]).toEqual(['title']);

    expect(selection.key('Enter', true)).toBe(true);
    expect([...selection.selected]).toEqual(['card']);
    expect(selection.key('Enter', true)).toBe(true);
    expect([...selection.selected]).toEqual(['screen']);
    // The page has no frame to go out to
    expect(selection.key('Enter', true)).toBe(false);
  });

  it('opens the text of an object that holds nothing, by Enter, as before', () => {
    const { selection } = setup();
    selection.selectOnly(['title']);
    expect(selection.key('Enter', false)).toBe(true);
    expect(selection.editing).toBe('title');
  });
});

describe('the hover', () => {
  it('outlines what a click would take', () => {
    const { selection, at } = setup();
    selection.move(at(250, 225));
    expect(selection.hovered).toBe('card');
    selection.move(at(250, 225, { ctrl: true }));
    expect(selection.hovered).toBe('title');
  });
});

describe('Select layer', () => {
  it('lists what lies under the pointer, the front first, and selects one', () => {
    const { selection, at } = setup();
    expect(selection.layersAt(at(250, 225))).toEqual(['title', 'card', 'screen']);
    expect(selection.layerOf('card')).toEqual({ kind: SHAPE_FRAME, label: '' });

    selection.selectLayer('title');
    expect([...selection.selected]).toEqual(['title']);
    expect(selection.inside).toBe('card');
  });
});

describe('Alt and a drag', () => {
  it('copies what it moves, the original left where it was, in one step', () => {
    const { editor, history, selection, at } = setup();
    let made = 0;
    selection.copier = (keys) => {
      const refs = keys.map(() => `copy${String((made += 1))}`);
      history.apply(
        keys.map((key, i) => ({
          op: 'create' as const,
          ref: refs[i] ?? '',
          brick: { ...(editor.fieldsOf(key) ?? brick()), order: 900 },
        })),
      );
      return refs;
    };

    selection.selectOnly(['loose']);
    selection.press(at(1_050, 225, { alt: true }));
    selection.move(at(1_100, 225, { alt: true }));
    selection.move(at(1_150, 225, { alt: true }));
    selection.release(at(1_150, 225, { alt: true }));

    expect(editor.fieldsOf('loose')).toMatchObject({ x: 1_000, y: 200 });
    expect(editor.fieldsOf('copy1')).toMatchObject({ x: 1_100, y: 200 });
    expect([...selection.selected]).toEqual(['copy1']);

    // One step: the copy and its move undone together
    editor.apply(history.undo(() => 'u')?.changes ?? []);
    expect(editor.fieldsOf('copy1')).toBeUndefined();
    expect(editor.fieldsOf('loose')).toMatchObject({ x: 1_000 });
  });

  it('only moves without Alt', () => {
    const { editor, selection, at } = setup();
    selection.copier = () => {
      throw new Error('no copy without Alt');
    };
    selection.selectOnly(['loose']);
    selection.press(at(1_050, 225));
    selection.move(at(1_150, 225));
    selection.release(at(1_150, 225));
    expect(editor.fieldsOf('loose')).toMatchObject({ x: 1_100 });
  });
});

describe('the distances Alt shows', () => {
  it('measures from the selection to the object under the pointer', () => {
    const { selection, at } = setup();
    selection.selectOnly(['loose']);
    selection.move(at(250, 225, { alt: true }));
    // To "card" (100..500), on the left of "loose" (1 000..1 100)
    expect(selection.distances).toEqual([{ axis: 'x', at: 225, from: 500, to: 1_000 }]);
    selection.move(at(250, 225));
    expect(selection.distances).toEqual([]);
  });

  it('gives the gaps on the sides that do not overlap', () => {
    const a = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    // They overlap from 50 to 100 down: a gap across alone, in the middle of that overlap
    expect(distancesBetween(a, { minX: 150, minY: 50, maxX: 200, maxY: 300 })).toEqual([
      { axis: 'x', at: 75, from: 100, to: 150 },
    ]);
    expect(distancesBetween(a, { minX: 150, minY: 150, maxX: 200, maxY: 200 })).toEqual([
      { axis: 'x', at: 50, from: 100, to: 150 },
      { axis: 'y', at: 50, from: 100, to: 150 },
    ]);
  });

  it('gives the four insets when one holds the other', () => {
    const inner = { minX: 10, minY: 20, maxX: 60, maxY: 70 };
    const outer = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(distancesBetween(inner, outer)).toEqual([
      { axis: 'x', at: 45, from: 0, to: 10 },
      { axis: 'x', at: 45, from: 60, to: 100 },
      { axis: 'y', at: 35, from: 0, to: 20 },
      { axis: 'y', at: 35, from: 70, to: 100 },
    ]);
  });
});
