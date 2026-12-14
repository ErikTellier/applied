// @vitest-environment jsdom
// The shell's inspector panel (docs/specs/whiteboard-shell.md, item 5): with nothing selected, the
// page's facts, its frames (a press flying to one) and the hint; with a selection, the ribbon
// tab's settings one a row, every group named as on the line and open in place (the palettes'
// "All fills" too), the long ones (the text's colour) still drop-downs, "Mixed" said where the
// bricks differ, and Arrange last.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_THIN } from '@applied/contracts/brick';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import type { InspectorState } from '../../src/board/inspector-state.js';
import { SHAPE_FORMS } from '../../src/board/inspector-edits.js';
import {
  InspectorPanel,
  selectionHead,
  type InspectorPanelProps,
} from '../../src/ui/shell/inspector-panel.js';

afterEach(() => {
  cleanup();
});

const ONE: InspectorState = {
  count: 1,
  name: 'Pay',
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

const PAGE: NotebookPage = {
  id: 1,
  section: 1,
  parent: 0,
  ord: 0,
  title: 'Checkout flow',
  created: new Date(2026, 11, 2, 9, 30).toISOString(),
  region: 0,
  view: null,
};

const NOTEBOOK: Notebook = {
  sections: [{ id: 1, name: 'Shop', colour: 0, ord: 0 }],
  pages: [PAGE, { ...PAGE, id: 2, title: 'Data model', region: 2 }],
};

function shown(props: Partial<InspectorPanelProps> = {}) {
  const calls = {
    onEdit: vi.fn(),
    onMoveToPage: vi.fn(),
    onDelete: vi.fn(),
    onOrder: vi.fn(),
    orderable: vi.fn(() => ({ front: true, forward: true, backward: false, back: false })),
    onDone: vi.fn(),
    onFrame: vi.fn(),
    onOpenPage: vi.fn(),
  };
  render(
    <InspectorPanel
      selection={null}
      page={PAGE}
      notebook={NOTEBOOK}
      now={() => new Date(2026, 11, 13, 15, 0)}
      {...calls}
      {...props}
    />,
  );
  return calls;
}

const aside = (): HTMLElement => screen.getByRole('complementary', { name: 'Inspector' });

describe('InspectorPanel, nothing selected', () => {
  it("shows the page's kind, title and facts, its frames in order, then the hint", () => {
    const calls = shown({
      facts: { objects: 48, linksTo: [2] },
      frames: [
        { key: '#7', title: 'Cart' },
        { key: '#8', title: 'Payment' },
      ],
    });

    expect(within(aside()).getByRole('heading').textContent).toBe('Checkout flow');
    expect(aside().textContent).toContain('Whiteboard');
    const facts = within(screen.getByRole('region', { name: 'Page' }));
    expect(facts.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Folder',
      'Created',
      'Objects',
      'Links to',
    ]);
    expect(facts.getAllByRole('definition').map((value) => value.textContent)).toEqual([
      'Shop',
      '2 Dec 2026',
      '48',
      'Data model',
    ]);

    fireEvent.click(facts.getByRole('button', { name: 'Data model' }));
    expect(calls.onOpenPage).toHaveBeenCalledWith(2);

    const frames = within(screen.getByRole('region', { name: 'On this page' }));
    expect(frames.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '1Cart',
      '2Payment',
    ]);
    fireEvent.click(frames.getByRole('button', { name: /Payment/ }));
    expect(calls.onFrame).toHaveBeenCalledWith({ key: '#8', title: 'Payment' });
    expect(aside().textContent).toContain('Select something to see its properties here.');
  });

  it('says an empty page has nothing yet, and leaves out what is not known', () => {
    shown({ facts: { objects: 0 } });

    expect(aside().textContent).toContain('Nothing on this page yet.');
    expect(screen.queryByRole('region', { name: 'On this page' })).toBeNull();
    expect(screen.queryByText('Edited')).toBeNull();
    expect(screen.queryByText('Links to')).toBeNull();
  });
});

describe('InspectorPanel, a selection', () => {
  it("heads with the brick's name and kind, several by their count", () => {
    expect(selectionHead(ONE)).toEqual({ name: 'Pay', kind: 'Shape' });
    expect(selectionHead({ ...ONE, count: 3 })).toEqual({ name: '3 objects', kind: 'Selection' });
    expect(selectionHead({ ...ONE, name: undefined, notes: true })).toEqual({
      name: 'Note',
      kind: 'Note',
    });
    expect(selectionHead({ kind: 'pencil', color: 0, width: 1, strokeKind: 0 })).toEqual({
      name: 'Pen',
      kind: 'Next stroke',
    });
  });

  it('shows every setting open, by the names the ribbon gives them, and calls back', () => {
    const calls = shown({ selection: ONE });
    const panel = within(aside());

    // The palette open, every colour, found under "Fill" and "All fills" both, then + for any
    // colour (docs/specs/free-values.md)
    const fill = panel.getByRole('group', { name: 'Fill' });
    expect(within(fill).getAllByRole('button')).toHaveLength(9);
    expect(within(fill).getByRole('button', { name: 'Any fill' })).toBeTruthy();
    fireEvent.click(
      within(panel.getByRole('group', { name: 'All fills' })).getByRole('button', {
        name: 'Fill purple',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('fill', 7);

    // A row's group, an extra's, and a drop-down's open in place
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Border' })).getByRole('button', { name: 'Thick' }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('borderWidth', 3);
    within(panel.getByRole('group', { name: 'Opacity' })).getByRole('button', { name: '50' });
    within(panel.getByRole('group', { name: 'Shape' })).getByRole('button', { name: 'Terminal' });
    panel.getByRole('group', { name: 'Corners' });
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Headings' })).getByRole('button', { name: 'H1' }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('textSize', 6);
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Angle' })).getByRole('button', {
        name: 'Turn 90° right',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('turnBy', 0.25);

    // The text's colour stays a drop-down
    fireEvent.click(panel.getByRole('button', { name: 'Text colour: Ink' }));
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Colours' })).getByRole('button', {
        name: 'Colour Red',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('color', 6);

    // Arrange, in the panel rather than a ribbon's slot
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Arrange' })).getByRole('button', {
        name: 'Delete (Del)',
      }),
    );
    expect(calls.onDelete).toHaveBeenCalled();
    fireEvent.click(panel.getByRole('button', { name: 'Order' }));
    expect(screen.getByRole('menu', { name: 'Order' })).toBeTruthy();
  });

  it('offers the fifteen forms, and no corners for a curved figure', () => {
    shown({ selection: { ...ONE, form: SHAPE_FORMS.findIndex((form) => form.name === 'Cloud') } });
    const panel = within(aside());

    const shape = panel.getByRole('group', { name: 'Shape' });
    expect(within(shape).getAllByRole('button')).toHaveLength(15);
    for (const name of ['Arrow', 'Callout', 'Document', 'Cylinder', 'Cloud']) {
      within(shape).getByRole('button', { name });
    }
    expect(panel.queryByRole('group', { name: 'Corners' })).toBeNull();
  });

  it('says Mixed where the bricks differ, the group named as on the line', () => {
    shown({ selection: { ...ONE, count: 2, fill: 'mixed' } });
    const fill = within(aside()).getByRole('group', { name: 'Fill (mixed)' });

    expect(fill.textContent).toContain('Mixed');
    expect(within(fill).queryAllByRole('button', { pressed: true })).toHaveLength(0);
  });

  it('gives the keyboard back on Escape', () => {
    const calls = shown({ selection: ONE });
    fireEvent.keyDown(within(aside()).getByRole('button', { name: 'Thick' }), { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalled();
  });
});
