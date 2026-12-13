// @vitest-environment jsdom
// The selection's bar (docs/specs/whiteboard-shell.md, Key functionality 5): where it sits (above
// the selection, under it without room, inside the board), the selection's box the engine keeps,
// the bar each kind of selection takes, and its presses sent to the engine.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectorStateOf, type InspectorState } from '../../src/board/inspector-state.js';
import { SelectionBoxStore, selectionBounds } from '../../src/board/selection-box.js';
import { BAR_GAP, BAR_MARGIN, placeBar, type BarPlace } from '../../src/ui/shell/bar-place.js';
import { barKindOf, SelectionBar } from '../../src/ui/shell/selection-bar.js';
import type { BrickFields } from '@applied/contracts/change';
import { SHAPE_NOTE, SHAPE_RECTANGLE, SHAPE_TEXT } from '@applied/contracts/brick';

const board = { boardWidth: 800, boardHeight: 600 };
const box = (x: number, y: number, width: number, height: number) => ({
  shown: true,
  x,
  y,
  width,
  height,
  ...board,
});
const out = (): BarPlace => ({ x: 0, y: 0, below: false, shown: false });

describe('placeBar', () => {
  it('centres the bar above the selection', () => {
    const at = placeBar(box(300, 200, 100, 50), 120, 38, out());

    expect(at).toEqual({ x: 290, y: 200 - BAR_GAP - 38, below: false, shown: true });
  });

  it('puts it under the selection when there is no room above', () => {
    const at = placeBar(box(300, 20, 100, 50), 120, 38, out());

    expect(at.y).toBe(70 + BAR_GAP);
    expect(at.below).toBe(true);
  });

  it('keeps it inside the board across', () => {
    expect(placeBar(box(-40, 200, 60, 50), 120, 38, out()).x).toBe(BAR_MARGIN);
    expect(placeBar(box(780, 200, 60, 50), 120, 38, out()).x).toBe(800 - BAR_MARGIN - 120);
  });

  it('pins it at the board top for a selection taller than the board', () => {
    const at = placeBar(box(100, 10, 100, 580), 120, 38, out());

    expect(at.y).toBe(BAR_MARGIN);
    expect(at.below).toBe(false);
  });

  it('hides it when the selection is off the board or not shown', () => {
    expect(placeBar(box(900, 200, 50, 50), 120, 38, out()).shown).toBe(false);
    expect(placeBar(box(100, -80, 50, 50), 120, 38, out()).shown).toBe(false);
    expect(placeBar({ ...box(100, 100, 50, 50), shown: false }, 120, 38, out()).shown).toBe(false);
  });
});

describe('SelectionBoxStore', () => {
  it('carries the board box to the screen and tells only of a change', () => {
    const store = new SelectionBoxStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const viewport = { width: 800, height: 600 };
    store.setBoard(
      { minX: 0, minY: 0, maxX: 100, maxY: 50 },
      { centerX: 0, centerY: 0, scale: 2 },
      viewport,
    );

    expect(store.get()).toMatchObject({ shown: true, x: 400, y: 300, width: 200, height: 100 });
    expect(listener).toHaveBeenCalledTimes(1);

    store.place({ centerX: 0, centerY: 0, scale: 2 }, viewport);
    expect(listener).toHaveBeenCalledTimes(1);

    store.place({ centerX: 50, centerY: 0, scale: 2 }, viewport);
    expect(store.get().x).toBe(300);
    expect(listener).toHaveBeenCalledTimes(2);

    store.setBoard(undefined, { centerX: 50, centerY: 0, scale: 2 }, viewport);
    expect(store.shown()).toBe(false);
  });

  it('holds the bricks turned and the arrows routes', () => {
    const bounds = selectionBounds(['a', '~1'], {
      brickBox: (key) => (key === 'a' ? { minX: 0, minY: 0, maxX: 10, maxY: 10 } : undefined),
      arrowRoute: (key) =>
        key === '~1' ? { route: new Float64Array([5, 5, 40, -20]), count: 2 } : undefined,
    });

    expect(bounds).toEqual({ minX: 0, minY: -20, maxX: 40, maxY: 10 });
    expect(
      selectionBounds([], { brickBox: () => undefined, arrowRoute: () => undefined }),
    ).toBeUndefined();
  });
});

// A brick's fields, a rectangle by default
const brick = (fields: Partial<BrickFields> = {}): BrickFields =>
  ({
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    fill: 0,
    color: 0,
    border: 1,
    dashed: false,
    textSize: 1,
    align: 1,
    shape: SHAPE_RECTANGLE,
    text: '',
    order: 0,
    angle: 0,
    locked: false,
    groups: [],
    role: 0,
    ...fields,
  }) as BrickFields;

// What the inspector shows of bricks, there being some
const stateOf = (bricks: BrickFields[]): InspectorState => {
  const state = inspectorStateOf(bricks);

  if (!state) {
    throw new Error('no state');
  }

  return state;
};

describe('barKindOf', () => {
  it('picks the bar of the selection', () => {
    expect(barKindOf(undefined, false)).toBeUndefined();
    expect(barKindOf(inspectorStateOf([brick()]), false)).toBe('shapes');
    expect(barKindOf(inspectorStateOf([brick({ shape: SHAPE_NOTE })]), false)).toBe('notes');
    expect(barKindOf(inspectorStateOf([brick({ shape: SHAPE_TEXT })]), false)).toBe('texts');
    expect(barKindOf(inspectorStateOf([brick(), brick()]), false)).toBe('several');
    expect(barKindOf(inspectorStateOf([brick()]), true)).toBe('writing');
    expect(barKindOf({ ...stateOf([brick()]), locked: true }, false)).toBe('locked');
  });
});

describe('SelectionBar', () => {
  afterEach(cleanup);

  const engineWith = () => {
    const selectionBox = new SelectionBoxStore();
    selectionBox.setBoard(
      { minX: 0, minY: 0, maxX: 100, maxY: 50 },
      { centerX: 0, centerY: 0, scale: 1 },
      { width: 800, height: 600 },
    );

    return {
      selectionBox,
      edit: vi.fn(),
      align: vi.fn(),
      distribute: vi.fn(),
      group: vi.fn(),
      ungroup: vi.fn(),
      toggleLock: vi.fn(),
      openLibrary: vi.fn(),
      openContextMenu: vi.fn(),
    };
  };

  it('aligns, distributes and groups several bricks', () => {
    const engine = engineWith();
    render(
      <SelectionBar
        engine={engine}
        state={{ ...stateOf([brick(), brick(), brick()]), grouping: 'group' }}
        textEditing={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Align left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Distribute down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Group' }));

    expect(engine.align).toHaveBeenCalledWith('left');
    expect(engine.distribute).toHaveBeenCalledWith('down');
    expect(engine.group).toHaveBeenCalled();
  });

  it("sends a shape's fill through the inspector's edit, and opens the menu from More", () => {
    const engine = engineWith();
    render(
      <SelectionBar engine={engine} state={inspectorStateOf([brick()])} textEditing={false} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill blue' }));
    expect(engine.edit).toHaveBeenCalledWith('fill', 2);

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(engine.openContextMenu).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      'selection',
    );
  });

  it("offers the text's styles while it is written, and hides with the box", () => {
    const engine = engineWith();
    render(
      <SelectionBar
        engine={engine}
        state={inspectorStateOf([brick({ shape: SHAPE_NOTE, text: 'Hello' })])}
        textEditing
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(engine.edit).toHaveBeenCalledWith('lineBold', true);
    expect(screen.getByRole('button', { name: 'Note colour' })).toBeTruthy();

    act(() => {
      engine.selectionBox.setBoard(
        undefined,
        { centerX: 0, centerY: 0, scale: 1 },
        { width: 800, height: 600 },
      );
    });
    expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull();
  });
});
