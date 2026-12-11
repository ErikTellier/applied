// @vitest-environment jsdom
// The inspector, the ribbon's selection tab (docs/specs/inspector.md, criterion 4;
// docs/specs/notebook.md): each section a drop-down whose panel holds its controls; the head naming one brick, an
// untitled one or several; the common values pressed, none for a value the bricks differ in and
// the group saying so; each press calling back with its property and value; the controls to come
// disabled, "Coming soon", calling nothing; the actions; one Tab stop per group, the
// arrows moving within it; Escape giving the keyboard back. An icon's card: its name, "Icon", its
// colour and Replace icon… (docs/specs/icon-library.md).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_NONE, BORDER_THICK, BORDER_THIN } from '@applied/contracts/brick';
import { ARROW_THICK } from '@applied/contracts/arrow';
import type { InspectorState, ShownInspector } from '../../src/board/inspector-state.js';
import { Inspector } from '../../src/ui/inspector.js';
import { SOON } from '../../src/ui/ribbon/commands.js';

afterEach(() => {
  cleanup();
});

const ONE: InspectorState = {
  count: 1,
  name: 'API passerelle',
  fill: 2,
  border: BORDER_THIN,
  dashed: false,
  textSize: 1,
  align: 0,
  shape: 0,
  color: 0,
  notes: false,
  texts: false,
  frames: false,
  bordered: true,
  strokes: false,
  strokeWidth: 1,
  strokeKind: 0,
  angle: 0,
  images: false,
  image: undefined,
  icons: false,
  portal: 0,
  layout: 0,
  outline: 0,
  rectangles: true,
  opacity: 0,
};

function shown(state: ShownInspector = ONE) {
  const calls = {
    onEdit: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onOrder: vi.fn(),
    orderable: vi.fn(() => ({ front: true, forward: true, backward: false, back: false })),
    onDone: vi.fn(),
  };
  render(<Inspector state={state} {...calls} />);
  return calls;
}

// A section's panel, its drop-down pressed first when it is not the one open
const panel = (section: string): HTMLElement => {
  const open = screen.queryByRole('group', { name: section });

  if (open) {
    return open;
  }

  fireEvent.click(screen.getByRole('button', { name: section }));
  return screen.getByRole('group', { name: section });
};

// A group of buttons in a section's panel
const inPanel = (section: string, group: string): HTMLElement =>
  within(panel(section)).getByRole('group', { name: group });

const pressed = (group: HTMLElement): string[] =>
  within(group)
    .queryAllByRole('button', { pressed: true })
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

describe('Inspector', () => {
  it('opens the Order menu, its entries greyed when they would change nothing (stacking-order.md)', () => {
    const calls = shown();
    fireEvent.click(screen.getByRole('button', { name: 'Order' }));
    const menu = screen.getByRole('menu', { name: 'Order' });

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => [item.textContent, item.getAttribute('aria-disabled')]),
    ).toEqual([
      ['Bring to frontCtrl+Shift+]', null],
      ['Bring forwardCtrl+]', null],
      ['Send backwardCtrl+[', 'true'],
      ['Send to backCtrl+Shift+[', 'true'],
    ]);

    // A greyed entry does nothing; another chosen closes the menu
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Send to back/u }));
    expect(calls.onOrder).not.toHaveBeenCalled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Bring forward/u }));
    expect(calls.onOrder).toHaveBeenCalledWith('forward');
    expect(screen.queryByRole('menu', { name: 'Order' })).toBeNull();
  });

  it('names one brick, an untitled one, or several', () => {
    shown();
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('API passerelle');
    expect(screen.getByText('Rectangle')).toBeTruthy();
    cleanup();

    shown({ ...ONE, name: '' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('No text');
    cleanup();

    shown({ ...ONE, count: 3, name: undefined });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('3 bricks');
  });

  it('names the shape: Ellipse, Diamond, or Shapes for a mix (docs/specs/ellipse.md)', () => {
    shown({ ...ONE, shape: 1 });
    expect(screen.getByRole('heading', { level: 2 }).nextElementSibling?.textContent).toBe(
      'Ellipse',
    );
    cleanup();

    shown({ ...ONE, shape: 3 });
    expect(screen.getByRole('heading', { level: 2 }).nextElementSibling?.textContent).toBe(
      'Diamond',
    );
    cleanup();

    shown({ ...ONE, count: 2, name: undefined, shape: 'mixed' });
    expect(screen.getByText('Shapes')).toBeTruthy();
  });

  it('presses the common values', () => {
    shown();

    expect(pressed(panel('Fill'))).toEqual(['Fill blue']);
    expect(pressed(screen.getByRole('group', { name: 'Shape' }))).toEqual(['Rectangle']);
    expect(pressed(panel('Colour'))).toEqual(['Colour Ink']);
    expect(pressed(inPanel('Border', 'Border width'))).toEqual(['Thin']);
    expect(pressed(inPanel('Border', 'Border style'))).toEqual(['Solid']);
    expect(pressed(inPanel('Text', 'Text size'))).toEqual(['M']);
    expect(pressed(inPanel('Text', 'Text alignment'))).toEqual(['Align center']);
  });

  it('hides the Shape row when a note is selected, which keeps its shape', () => {
    shown({ ...ONE, shape: 2, notes: true });

    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
    expect(panel('Colour')).toBeTruthy();
  });

  it('shows a free text alone its size, alignment and colour, no shape, fill nor border', () => {
    const calls = shown({ ...ONE, shape: 4, fill: 0, border: 0, align: 1, texts: true });

    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fill' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Border' })).toBeNull();
    expect(panel('Colour')).toBeTruthy();
    expect(pressed(inPanel('Text', 'Text alignment'))).toEqual(['Align left']);

    fireEvent.click(screen.getByRole('button', { name: 'H1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Align right' }));

    expect(calls.onEdit.mock.calls).toEqual([
      ['textSize', 6],
      ['align', 2],
    ]);
  });

  it('presses none where the bricks differ, the group saying so', () => {
    shown({
      ...ONE,
      count: 2,
      name: undefined,
      fill: 'mixed',
      border: 'mixed',
      textSize: 'mixed',
      color: 'mixed',
      shape: 'mixed',
    });

    expect(pressed(panel('Fill (mixed)'))).toEqual([]);
    expect(pressed(inPanel('Border', 'Border width (mixed)'))).toEqual([]);
    expect(pressed(panel('Colour (mixed)'))).toEqual([]);
    expect(pressed(screen.getByRole('group', { name: 'Shape (mixed)' }))).toEqual([]);
    expect(pressed(inPanel('Text', 'Text size (mixed)'))).toEqual([]);
  });

  it('calls back each press with its property and value', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Diamond' }));
    fireEvent.click(within(panel('Colour')).getByRole('button', { name: 'Colour Red' }));
    fireEvent.click(within(panel('Fill')).getByRole('button', { name: 'Fill purple' }));
    fireEvent.click(within(panel('Border')).getByRole('button', { name: 'None' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thick' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dashed' }));
    fireEvent.click(within(panel('Text')).getByRole('button', { name: 'XL' }));

    expect(calls.onEdit.mock.calls).toEqual([
      ['shape', 3],
      ['color', 6],
      ['fill', 7],
      ['border', BORDER_NONE],
      ['border', BORDER_THICK],
      ['dashed', true],
      ['textSize', 3],
    ]);
  });

  it('shows the controls to come disabled, calling nothing', () => {
    const calls = shown();
    const soon = ['Medium', 'Dotted'];

    for (const name of soon) {
      const button = within(panel('Border')).getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.title).toBe(SOON);
      fireEvent.click(button);
    }

    expect(calls.onEdit).not.toHaveBeenCalled();
  });

  it('duplicates and deletes', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate (Ctrl+D)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete (Del)' }));

    expect(calls.onDuplicate).toHaveBeenCalledOnce();
    expect(calls.onDelete).toHaveBeenCalledOnce();
  });

  it('is one Tab stop per group, the arrows moving within it, Escape closing then giving it back', () => {
    const calls = shown();
    const fills = within(panel('Fill')).getAllByRole('button');

    const fill = (i: number): HTMLElement => fills[i] ?? document.body;

    // The pressed swatch is the stop
    expect(fills.map((button) => button.tabIndex)).toEqual([-1, -1, 0, -1, -1, -1, -1, -1]);

    fills[2]?.focus();
    fireEvent.keyDown(fill(2), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[3]);
    fireEvent.keyDown(fill(3), { key: 'End' });
    expect(document.activeElement).toBe(fills[7]);
    fireEvent.keyDown(fill(7), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[0]);

    // Escape closes the panel, its button taking the keyboard; again, the board takes it
    fireEvent.keyDown(fill(0), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Fill' })).toBeNull();
    expect(calls.onDone).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Fill' });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalledOnce();
  });

  it('shows an arrow selected alone: its stroke and its ends, each press calling back', () => {
    const calls = shown({
      kind: 'arrows',
      count: 1,
      lines: false,
      width: ARROW_THICK,
      dashed: 'mixed',
      start: 0,
      end: 1,
      route: 0,
      shaped: false,
      textSize: 1,
      color: 6,
    });

    expect(screen.getByRole('heading', { name: 'Arrow' })).toBeTruthy();
    // No route shaped by hand: nothing to give back to the router
    expect(screen.queryByRole('button', { name: 'Auto route' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fill' })).toBeNull();
    expect(pressed(inPanel('Stroke', 'Stroke width'))).toEqual(['Thick']);
    expect(pressed(inPanel('Stroke', 'Stroke style (mixed)'))).toEqual([]);
    expect(screen.getByText('Elbow arrow')).toBeTruthy();
    expect(pressed(inPanel('Stroke', 'Route'))).toEqual(['Elbow']);
    expect(within(panel('Ends')).getByRole('button', { name: 'End head: Arrow' })).toBeTruthy();
    expect(pressed(panel('Colour'))).toEqual(['Colour Red']);
    // An arrow has no shape to change
    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();

    // The start's picker opened, a crow's foot chosen; the heads swapped; the route set
    fireEvent.click(within(panel('Ends')).getByRole('button', { name: 'Start head: None' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Start heads' })).getByRole('button', {
        name: 'Zero or many',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('startHead', 13);
    expect(screen.queryByRole('group', { name: 'Start heads' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Swap heads' }));
    expect(calls.onEdit).toHaveBeenCalledWith('swapHeads', true);
    fireEvent.click(within(panel('Stroke')).getByRole('button', { name: 'Curved' }));
    expect(calls.onEdit).toHaveBeenCalledWith('route', 2);
    fireEvent.click(screen.getByRole('button', { name: 'Delete (Del)' }));
    expect(calls.onDelete).toHaveBeenCalled();
  });

  it('offers the router route back for an arrow shaped by hand', () => {
    const calls = shown({
      kind: 'arrows',
      count: 1,
      lines: false,
      width: ARROW_THICK,
      dashed: false,
      start: 0,
      end: 1,
      route: 0,
      shaped: true,
      textSize: 1,
      color: 0,
    });

    fireEvent.click(within(panel('Ends')).getByRole('button', { name: 'Auto route' }));
    expect(calls.onEdit).toHaveBeenCalledWith('autoRoute', true);
  });
});

describe('Inspector of icons (docs/specs/icon-library.md)', () => {
  const ICON: InspectorState = {
    ...ONE,
    name: 'database',
    fill: 0,
    border: BORDER_NONE,
    bordered: false,
    shape: 8,
    color: 2,
    icons: true,
    portal: 0,
    layout: 0,
    outline: 0,
    rectangles: true,
    opacity: 0,
  };

  it('shows its name, "Icon", its colour and Replace icon…, nothing of a box', () => {
    const onReplaceIcon = vi.fn();
    const onEdit = vi.fn();
    render(
      <Inspector
        state={ICON}
        onEdit={onEdit}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onReplaceIcon={onReplaceIcon}
        onDone={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('database');
    expect(screen.getByText('Icon')).toBeTruthy();
    expect(pressed(panel('Colour'))).toEqual(['Colour Blue']);
    expect(screen.queryByRole('button', { name: 'Fill' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Border' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Text' })).toBeNull();

    fireEvent.click(within(panel('Colour')).getByRole('button', { name: 'Colour Red' }));
    expect(onEdit).toHaveBeenCalledWith('color', 6);
    fireEvent.click(screen.getByRole('button', { name: 'Replace icon…' }));
    expect(onReplaceIcon).toHaveBeenCalledOnce();
  });

  it('names several by their count, without Replace icon…', () => {
    shown({ ...ICON, count: 3, name: undefined });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('3 icons');
    expect(screen.queryByRole('button', { name: 'Replace icon…' })).toBeNull();
  });
});

describe('Inspector of diagrams (docs/specs/portal-zoom.md, items 7 to 9)', () => {
  const withPortal = (state: InspectorState) => {
    const onPortal = vi.fn();
    render(
      <Inspector
        state={state}
        onEdit={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onPortal={onPortal}
        onDone={vi.fn()}
      />,
    );
    return onPortal;
  };

  it('offers Make diagram for bricks that are not a portal', () => {
    const onPortal = withPortal(ONE);

    fireEvent.click(screen.getByRole('button', { name: /Make diagram/ }));
    expect(onPortal).toHaveBeenCalledWith('make');
    expect(screen.queryByRole('button', { name: /Unpack/ })).toBeNull();
  });

  it('offers Open and Unpack for a portal alone, Unpack disabled with its reason', () => {
    const onPortal = withPortal({ ...ONE, shape: 5, frames: true, portal: 7 });

    expect(screen.queryByRole('button', { name: /Make diagram/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Open/ }));
    fireEvent.click(screen.getByRole('button', { name: /Unpack/ }));
    expect(onPortal.mock.calls).toEqual([['open'], ['unpack']]);
    cleanup();

    withPortal({ ...ONE, shape: 5, frames: true, portal: 7, unpackRefused: 'Too large' });
    const unpack = screen.getByRole('button', { name: /Unpack/ });
    expect(unpack).toHaveProperty('disabled', true);
    expect(unpack.getAttribute('title')).toBe('Too large');
  });
});
