// @vitest-environment jsdom
// The bar beside what is chosen (docs/specs/one-simple-app.md, item 5): five settings at most whatever the kind,
// a colour tried while the pointer is over it, and its place, whole in the board and clear of the dock.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InspectorActions } from '../../src/ui/inspector/sections.js';
import { TryColourContext } from '../../src/ui/inspector/try-colour.js';
import { Bar } from '../../src/ui/object-bar/bar.js';
import { itemsOf } from '../../src/ui/object-bar/object-bar.js';
import {
  apartFrom,
  besidePins,
  boxAround,
  clearOf,
  placeBar,
} from '../../src/ui/object-bar/place.js';
import { ARROW, BOX, STATES } from './inspector-states.js';

const actions = (): InspectorActions =>
  ({
    onEdit: vi.fn(),
    onLock: vi.fn(),
    onStyle: vi.fn(),
    onReplaceIcon: vi.fn(),
  }) as unknown as InspectorActions;
const KINDS = [['arrow', ARROW] as const, ...Object.entries(STATES)];

afterEach(cleanup);

describe('the bar of what is chosen', () => {
  it.each(KINDS)('has one to five settings, each opening or doing something: %s', (_, state) => {
    const items = itemsOf(state, actions());
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(5);

    for (const { card, press } of items) {
      expect(card ?? press).toBeDefined();
    }
  });

  it('gives a locked object back, and nothing else', () => {
    const on = actions();
    render(<Bar items={itemsOf({ ...BOX, locked: true }, on)} onSettings={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock (Ctrl+Shift+L)' }));
    expect(on.onLock).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Fill' })).toBeNull();
  });

  it('tries a colour while the pointer is over it, sets it when pressed', () => {
    const on = actions();
    const tried = vi.fn();
    render(
      <TryColourContext value={tried}>
        <Bar items={itemsOf(BOX, on)} onSettings={vi.fn()} />
      </TryColourContext>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    const green = screen.getByRole('button', { name: 'Fill green' });

    fireEvent.pointerEnter(green);
    expect(tried).toHaveBeenLastCalledWith('fill', expect.any(Number));
    fireEvent.pointerLeave(green);
    expect(tried).toHaveBeenLastCalledWith('fill');
    expect(on.onEdit).not.toHaveBeenCalled();

    fireEvent.click(green);
    expect(on.onEdit).toHaveBeenCalledOnce();
  });

  it('opens the panel by its last button', () => {
    const open = vi.fn();
    render(<Bar items={[]} onSettings={open} />);
    fireEvent.click(screen.getByRole('button', { name: 'All its settings (Ctrl+I)' }));
    expect(open).toHaveBeenCalledOnce();
  });
});

describe('placeBar', () => {
  const view = { centerX: 0, centerY: 0, scale: 1 };
  const viewport = { width: 1000, height: 800 };
  const size = { width: 200, height: 42 };
  const at = (y: number, over = false, height = 80): number | undefined =>
    placeBar({ x: -100, y, width: 200, height }, view, viewport, size, over)?.top;

  it('goes under the object, over it when the dock is there, over a table first', () => {
    expect(at(0)).toBe(400 + 80 + 44);
    expect(at(200)).toBe(600 - 44 - 42);
    expect(at(0, true)).toBe(400 - 12 - 42);
    expect(at(-395, true)).toBe(5 + 80 + 44);
  });

  it('stays whole in the board by an object larger than it, and goes with one out of sight', () => {
    expect(at(-600, false, 1200)).toBe(800 - 78 - 42);
    expect(at(500)).toBeUndefined();
  });

  it('goes under the screens’ bars it would cover', () => {
    const bars = [
      { x: 90, y: 130, width: 300, height: 32 },
      { x: 0, y: 160, width: 120, height: 32 },
      { x: 400, y: 110, width: 100, height: 32 },
    ];
    expect(clearOf({ left: 100, top: 110 }, size, bars)).toBe(160 + 32 + 4);
    expect(clearOf({ left: 100, top: 300 }, size, bars)).toBe(300);
  });

  it('leaves the cells chosen and their grips seen: at the top of the board, or nowhere', () => {
    const ring = { x: 100, y: 300, width: 140, height: 35 };
    const grip = { x: 94, y: 305, width: 12, height: 24 };
    expect(apartFrom({ left: 90, top: 400 }, size, [ring, grip])).toBe(400);
    expect(apartFrom({ left: 90, top: 310 }, size, [ring, grip])).toBe(8);
    expect(apartFrom({ left: 90, top: 310 }, size, [ring, { ...grip, y: 10 }])).toBeUndefined();
  });

  it('goes beside the pins of the remarks, at their left when there is room', () => {
    const pin = (x: number, y = 120): Parameters<typeof besidePins>[2][number] => ({
      x,
      y,
      width: 28,
      height: 28,
    });
    const from = (left: number, pins: Parameters<typeof besidePins>[2]): number =>
      besidePins({ left, top: 110 }, size, pins, 1000);
    expect(from(300, [pin(450)])).toBe(450 - 4 - 200);
    expect(from(300, [pin(450), pin(240)])).toBe(240 - 4 - 200);
    expect(from(20, [pin(100)])).toBe(100 + 28 + 4);
    expect(from(300, [pin(450, 300)])).toBe(300);
  });

  it('takes the box round a turned object', () => {
    const box = boxAround([{ x: 0, y: 0, width: 100, height: 20, angle: 0.25 }]);
    expect(box?.width).toBeCloseTo(20);
    expect(box?.height).toBeCloseTo(100);
    expect(boxAround([])).toBeUndefined();
  });
});
