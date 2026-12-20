// @vitest-environment jsdom
// The shell's inspector panel (docs/specs/whiteboard-shell.md, item 5): with nothing selected, the
// page's facts, its frames (a press flying to one), the page settings' slot and the hint; with a
// selection, its head and the inspector of its kind (docs/specs/inspector-figma.md; its panels
// are tested in inspector.spec.tsx).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_THIN } from '@applied/contracts/brick';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import type { InspectorState } from '../../src/board/inspector-state.js';
import {
  InspectorPanel,
  selectionHead,
  type InspectorPanelProps,
} from '../../src/ui/shell/inspector-panel.js';
import { setMode } from '../../src/ui/shell/mode.js';

beforeEach(() => {
  setMode('advanced');
});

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
  fontFamily: 0,
  fontWeight: 0,
  lineHeight: 0,
  align: 0,
  shape: 0,
  color: 0,
  strokeColor: 0,
  textColor: 0,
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
  layoutMore: '',
  styleMore: '',
  radius: 8,
  slant: 0,
  points: 0,
  rectangles: true,
  rounded: true,
  form: 0,
  boxes: true,
  opacity: 100,
  x: 1240,
  y: 380,
  width: 176,
  height: 72,
  ratio: false,
  autoWidth: false,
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

  it("draws the page settings' sections after its facts", () => {
    shown({ pageSettings: <section aria-label="Background" /> });

    expect(
      within(aside())
        .getAllByRole('region')
        .map((section) => section.getAttribute('aria-label')),
    ).toEqual(['Page', 'Background']);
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
    expect(selectionHead(ONE)).toEqual({ name: 'Pay', kind: 'Rectangle' });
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

  it('says how many objects are hidden, in both modes, and shows them all', () => {
    for (const mode of ['advanced', 'simplified'] as const) {
      setMode(mode);
      const onShowHidden = vi.fn();
      shown({ hiddenCount: 3, onShowHidden });
      expect(within(aside()).getByText('3 hidden objects')).toBeTruthy();
      fireEvent.click(within(aside()).getByRole('button', { name: 'Show all' }));
      expect(onShowHidden).toHaveBeenCalledTimes(1);
      cleanup();
    }

    shown({});
    expect(within(aside()).queryByText(/hidden object/u)).toBeNull();
  });

  it('draws the inspector of the kind under its head, Arrange last, and calls back', () => {
    const calls = shown({ selection: ONE });
    const panel = within(aside());

    expect(panel.getByRole('heading', { level: 2 }).textContent).toBe('Pay');
    expect(
      panel.getAllByRole('region').map((section) => section.getAttribute('aria-label')),
    ).toEqual(['Shape', 'Layout', 'Fill', 'Stroke', 'Text', 'Arrange']);
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Arrange' })).getByRole('button', {
        name: 'Delete (Del)',
      }),
    );
    expect(calls.onDelete).toHaveBeenCalled();
  });

  it('gives the keyboard back on Escape', () => {
    const calls = shown({ selection: ONE });
    fireEvent.keyDown(within(aside()).getByRole('button', { name: 'Order' }), { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalled();
  });
});
