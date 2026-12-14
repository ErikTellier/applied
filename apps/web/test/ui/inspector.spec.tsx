// @vitest-environment jsdom
// The inspector, the ribbon's selection tab (docs/specs/inspector.md, criterion 4;
// docs/specs/selection-tab.md, revision 2): its places on the line, every setting open in them,
// the daily ones first, the rare ones after as extras; the common values pressed, none for a value the bricks differ in and the
// group saying so; each press calling back with its property and value; the controls to come
// disabled, "Coming soon", calling nothing; Arrange; one Tab stop per group, the arrows moving
// within it; Escape giving the keyboard back. An icon's: its colour and Replace icon…
// (docs/specs/icon-library.md).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_NONE, BORDER_THIN } from '@applied/contracts/brick';
import { ARROW_THICK } from '@applied/contracts/arrow';
import type { InspectorState, ShownInspector } from '../../src/board/inspector-state.js';
import { Inspector } from '../../src/ui/inspector.js';
import { SOON } from '../../src/ui/shell/commands.js';

afterEach(() => {
  cleanup();
});

const ONE: InspectorState = {
  count: 1,
  name: 'API passerelle',
  fill: 2,
  border: BORDER_THIN,
  borderWidth: 1.5,
  dashed: false,
  textSize: 1,
  textPx: 14,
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
  cards: false,
  portal: 0,
  layout: 0,
  radius: 8,
  slant: 0,
  points: 0,
  rectangles: true,
  form: 0,
  boxes: true,
  opacity: 100,
};

function shown(state: ShownInspector = ONE) {
  const calls = {
    onEdit: vi.fn(),
    onMoveToPage: vi.fn(),
    onDelete: vi.fn(),
    onOrder: vi.fn(),
    orderable: vi.fn(() => ({ front: true, forward: true, backward: false, back: false })),
    onDone: vi.fn(),
  };
  render(<Inspector state={state} {...calls} />);
  return calls;
}

// A setting's group: on the line, or in its drop-down opened first
const panel = (section: string): HTMLElement => {
  const open = screen.queryByRole('group', { name: section });

  if (open) {
    return open;
  }

  fireEvent.click(screen.getByRole('button', { name: section }));
  return screen.getByRole('group', { name: section });
};

// The text colour's panel, its "A" drop-down opened (selection-tab.md, revision 3, item 1)
const textColour = (): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { name: /^Text colour/ }));
  return screen.getByRole('group', { name: /^Text colour/ });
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

  it('draws its places, the daily ones first, then Arrange; a note without the Shape row', () => {
    const { container } = render(
      <Inspector
        state={ONE}
        onEdit={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onDone={vi.fn()}
      />,
    );
    const places = (): string[] =>
      [...container.querySelectorAll('.inspector-place')].map((place) =>
        place.className.replace('inspector-place inspector-place-', ''),
      );

    // One order for every kind (docs/specs/inspector-per-element.md, item 4): Shape, Fill and its
    // Opacity, Border and its style, Text and its colour, Lines and Headings, Angle
    expect(places()).toEqual([
      'own',
      'look',
      'extra',
      'look',
      'extra',
      'text',
      'extra',
      'extra',
      'extra',
    ]);
    // Every setting on the line: no More
    expect(screen.queryByRole('button', { name: 'More settings' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Arrange' })).toBeTruthy();
    // No name on the line: the tab and the board say it
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    cleanup();

    const note = render(
      <Inspector
        state={{ ...ONE, shape: 2, notes: true, form: -1, boxes: false }}
        onEdit={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onDone={vi.fn()}
      />,
    );
    // A note keeps its shape: no own place, the look first
    expect(note.container.querySelector('.inspector-place')?.className).toContain(
      'inspector-place-look',
    );
    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
    cleanup();

    // A frame: its title's size and colour, no lines' styles, headings nor angle
    shown({ ...ONE, shape: 5, frames: true, form: -1, boxes: false });
    expect(screen.getByRole('group', { name: 'Title' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Lines' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Headings' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Angle' })).toBeNull();
    cleanup();

    // An icon: its colour and its angle
    shown({ ...ONE, shape: 8, icons: true, form: -1, boxes: false });
    expect(screen.getByRole('group', { name: 'Colour' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Angle' })).toBeTruthy();
  });

  it('presses the common values, the daily ones open on the line', () => {
    shown();

    // On the line, without opening anything
    expect(pressed(screen.getByRole('group', { name: 'Fill' }))).toEqual(['Fill blue']);
    expect(pressed(screen.getByRole('group', { name: 'Shape' }))).toEqual(['Rectangle']);
    expect(pressed(inPanel('Border', 'Border width'))).toEqual(['Thin']);
    expect(pressed(inPanel('Text', 'Text size'))).toEqual(['M']);
    expect(pressed(inPanel('Text', 'Text alignment'))).toEqual(['Align center']);
    // The extras, on the line too
    expect(pressed(panel('Border style'))).toEqual(['Solid']);
    expect(screen.getByRole('button', { name: 'Text colour: Ink' })).toBeTruthy();
    expect(pressed(within(textColour()).getByRole('group', { name: 'Colours' }))).toEqual([
      'Colour Ink',
    ]);
    expect(pressed(panel('Opacity'))).toEqual(['100']);
  });

  it('shows a colour beyond the five on its drop-down, and all in its panel', () => {
    const calls = shown({ ...ONE, fill: 6 });
    const fill = screen.getByRole('group', { name: 'Fill' });

    expect(pressed(within(fill).getByRole('group', { name: 'Fill colors' }))).toEqual([]);
    const all = within(fill).getByRole('button', { name: 'All fills' });
    expect(all.className).toContain('inspector-drop-chosen');
    fireEvent.click(all);
    const shownAll = screen.getByRole('group', { name: 'All fills' });
    expect(within(shownAll).getAllByRole('button')).toHaveLength(8);
    expect(pressed(shownAll)).toEqual(['Fill pink']);
    fireEvent.click(within(shownAll).getByRole('button', { name: 'Fill purple' }));
    expect(calls.onEdit).toHaveBeenCalledWith('fill', 7);
  });

  it('shows a free text its colour, size and alignment, no shape, fill nor border', () => {
    const calls = shown({
      ...ONE,
      shape: 4,
      fill: 0,
      border: 0,
      align: 1,
      texts: true,
      form: -1,
      boxes: false,
    });

    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Fill' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Border' })).toBeNull();
    expect(pressed(within(panel('Colour')).getByRole('group', { name: 'Colours' }))).toEqual([
      'Colour Ink',
    ]);
    expect(pressed(inPanel('Text', 'Text alignment'))).toEqual(['Align left']);

    fireEvent.click(within(panel('Headings')).getByRole('button', { name: 'H1' }));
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
      borderWidth: 'mixed',
      textSize: 'mixed',
      textPx: 'mixed',
      color: 'mixed',
      shape: 'mixed',
      form: 'mixed',
    });

    expect(pressed(panel('Fill (mixed)'))).toEqual([]);
    // A border's width is a free number: no preset pressed, its field empty (free-values.md)
    expect(pressed(inPanel('Border', 'Border width'))).toEqual([]);
    expect(
      screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Border width, in units' }).value,
    ).toBe('');
    expect(pressed(screen.getByRole('group', { name: 'Shape (mixed)' }))).toEqual([]);
    // A text's size is a free number too: no preset pressed, its field empty
    expect(pressed(inPanel('Text', 'Text size'))).toEqual([]);
    expect(
      screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Text size, in units' }).value,
    ).toBe('');
    expect(pressed(within(textColour()).getByRole('group', { name: 'Colours' }))).toEqual([]);
    expect(screen.getAllByRole('button', { name: 'Text colour (mixed)' })).toHaveLength(1);
  });

  it('calls back each press with its property and value', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Diamond' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill green' }));
    fireEvent.click(within(panel('Border')).getByRole('button', { name: 'None' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thick' }));
    fireEvent.click(within(panel('Text')).getByRole('button', { name: 'XL' }));
    fireEvent.click(within(panel('Border style')).getByRole('button', { name: 'Dashed' }));
    fireEvent.click(within(textColour()).getByRole('button', { name: 'Colour Red' }));

    expect(calls.onEdit.mock.calls).toEqual([
      ['form', 2],
      ['fill', 3],
      ['borderWidth', 0],
      ['borderWidth', 3],
      ['textPx', 24],
      ['dashed', true],
      ['color', 6],
    ]);
  });

  it('shows the controls to come disabled, calling nothing', () => {
    const calls = shown();
    const button = within(panel('Border style')).getByRole('button', { name: 'Dotted' });

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.title).toBe(SOON);
    fireEvent.click(button);
    expect(calls.onEdit).not.toHaveBeenCalled();
  });

  it("moves to a new page and deletes from Arrange, Duplicate being the fixed bar's", () => {
    const calls = shown();
    const arrange = screen.getByRole('group', { name: 'Arrange' });

    expect(within(arrange).queryByRole('button', { name: 'Duplicate (Ctrl+D)' })).toBeNull();
    fireEvent.click(within(arrange).getByRole('button', { name: 'Move to new page (Ctrl+Alt+F)' }));
    fireEvent.click(within(arrange).getByRole('button', { name: 'Delete (Del)' }));

    expect(calls.onMoveToPage).toHaveBeenCalledOnce();
    expect(calls.onDelete).toHaveBeenCalledOnce();
  });

  it('is one Tab stop per group, the arrows moving within it, Escape giving it back', () => {
    const calls = shown();
    const fills = within(screen.getByRole('group', { name: 'Fill colors' })).getAllByRole('button');
    const fill = (i: number): HTMLElement => fills[i] ?? document.body;

    // The pressed swatch is the stop
    expect(fills.map((button) => button.tabIndex)).toEqual([-1, -1, 0, -1, -1]);

    fills[2]?.focus();
    fireEvent.keyDown(fill(2), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[3]);
    fireEvent.keyDown(fill(3), { key: 'End' });
    expect(document.activeElement).toBe(fills[4]);
    fireEvent.keyDown(fill(4), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[0]);

    // Escape on the line gives the keyboard to the board
    fireEvent.keyDown(fill(0), { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalledOnce();
  });

  it('closes a drop-down on Escape, its button taking the keyboard, before giving it back', () => {
    const calls = shown();
    const all = panel('All fills');

    fireEvent.keyDown(within(all).getAllByRole('button')[0] ?? document.body, {
      key: 'Escape',
    });
    expect(screen.queryByRole('group', { name: 'All fills' })).toBeNull();
    expect(calls.onDone).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'All fills' });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalledOnce();
  });

  it('shows an arrow selected alone: its ends and route, colour and width, label size', () => {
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

    // No route shaped by hand: nothing to give back to the router
    expect(screen.queryByRole('button', { name: 'Auto route' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Fill' })).toBeNull();
    expect(pressed(inPanel('Stroke', 'Stroke width'))).toEqual(['Thick']);
    expect(pressed(screen.getByRole('group', { name: 'Route' }))).toEqual(['Elbow']);
    expect(pressed(inPanel('Text', 'Text size'))).toEqual(['M']);
    expect(within(panel('Ends')).getByRole('button', { name: 'End head: Arrow' })).toBeTruthy();
    // Red, beyond the five: shown on the drop-down
    expect(
      within(panel('Colour')).getByRole('button', { name: 'All colours' }).className,
    ).toContain('inspector-drop-chosen');
    expect(pressed(panel('Stroke style (mixed)'))).toEqual([]);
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
    fireEvent.click(screen.getByRole('button', { name: 'Curved' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Auto route' }));
    expect(calls.onEdit).toHaveBeenCalledWith('autoRoute', true);
  });

  it('draws no Text place for a stroke, and the Pencil has no Arrange', () => {
    const { container } = render(
      <Inspector
        state={{ ...ONE, strokes: true, shape: 7 }}
        onEdit={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onDone={vi.fn()}
      />,
    );
    expect(container.querySelector('.inspector-place-text')).toBeNull();
    expect(screen.getByRole('group', { name: 'Arrange' })).toBeTruthy();
    cleanup();

    shown({ kind: 'pencil', color: 0, width: 1, strokeKind: 0 });
    expect(pressed(screen.getByRole('group', { name: 'Stroke kind' }))).toEqual(['Pen']);
    expect(screen.queryByRole('group', { name: 'Arrange' })).toBeNull();
  });
});

describe('Inspector of icons (docs/specs/icon-library.md)', () => {
  const ICON: InspectorState = {
    ...ONE,
    name: 'database',
    fill: 0,
    border: BORDER_NONE,
    borderWidth: 0,
    bordered: false,
    shape: 8,
    color: 2,
    icons: true,
    portal: 0,
    layout: 0,
    radius: 8,
    slant: 0,
    points: 0,
    rectangles: true,
    form: 0,
    boxes: true,
    opacity: 100,
  };

  it('shows its colour and Replace icon…, nothing of a box', () => {
    const onReplaceIcon = vi.fn();
    const onEdit = vi.fn();
    render(
      <Inspector
        state={ICON}
        onEdit={onEdit}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onReplaceIcon={onReplaceIcon}
        onDone={vi.fn()}
      />,
    );

    expect(pressed(panel('Colour'))).toEqual(['Colour Blue']);
    expect(screen.queryByRole('group', { name: 'Fill' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Border' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Text' })).toBeNull();

    fireEvent.click(within(panel('Colour')).getByRole('button', { name: 'Colour Green' }));
    expect(onEdit).toHaveBeenCalledWith('color', 3);
    fireEvent.click(screen.getByRole('button', { name: 'Replace icon…' }));
    expect(onReplaceIcon).toHaveBeenCalledOnce();
  });

  it('offers no Replace icon… for several', () => {
    shown({ ...ICON, count: 3, name: undefined });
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
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={vi.fn(() => ({ front: true, forward: true, backward: true, back: true }))}
        onPortal={onPortal}
        onDone={vi.fn()}
      />,
    );
    return onPortal;
  };

  it('offers Move to new page in Arrange, and no Open page, for bricks that are not a card', () => {
    withPortal(ONE);

    expect(screen.getByRole('button', { name: /Move to new page/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Open page/ })).toBeNull();
  });

  it('offers Open page for a card alone, and no Unpack', () => {
    const onPortal = withPortal({ ...ONE, shape: 5, frames: true, portal: 7 });

    expect(screen.queryByRole('button', { name: /Unpack/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Open page/ }));
    expect(onPortal.mock.calls).toEqual([['open']]);
  });
});
