// @vitest-environment jsdom
// The inspector in Simplified (docs/specs/layers-and-modes.md, items 1 to 7): it starts in it, the
// switch goes to Advanced and is remembered, each kind keeps the settings changed all the time, a
// colour is swatches with the page's own first, and the last line counts the advanced settings in
// use and opens Advanced.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_THIN, SHAPE_FRAME, SHAPE_RECTANGLE, SIZING_FIXED } from '@applied/contracts/brick';
import { DEFAULT_LAYOUT, LAYOUT_ROW, packLayout } from '@applied/contracts/layout';
import { LINE_SOLID } from '../../src/board/arrows.js';
import type { InspectorState, ShownInspector } from '../../src/board/inspector-state.js';
import { advancedInUse } from '../../src/ui/inspector/advanced.js';
import { Inspector } from '../../src/ui/inspector/index.js';
import { PageDesignContext } from '../../src/ui/page-design.js';
import { mode, MODE_KEY, setMode } from '../../src/ui/shell/mode.js';

beforeEach(() => {
  setMode('simplified');
});

afterEach(() => {
  cleanup();
});

const BOX: InspectorState = {
  count: 1,
  name: 'API passerelle',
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
  shape: SHAPE_RECTANGLE,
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
  lineStyles: {
    title: false,
    bold: true,
    italic: false,
    underline: false,
    strike: false,
    mono: false,
    bullet: false,
    check: false,
    number: false,
  },
};

function shown(state: ShownInspector) {
  const onEdit = vi.fn();
  render(
    <Inspector
      state={state}
      onEdit={onEdit}
      onStyle={vi.fn()}
      onMoveToPage={vi.fn()}
      onDelete={vi.fn()}
      onOrder={vi.fn()}
      orderable={() => ({ front: true, forward: true, backward: true, back: true })}
      onDone={vi.fn()}
    />,
  );
  return onEdit;
}
const sections = (): (string | null)[] =>
  screen.getAllByRole('region').map((section) => section.getAttribute('aria-label'));
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

describe('Simplified', () => {
  it('keeps a shape to its form, its colours, its text and Arrange, without a number but the size', () => {
    shown(BOX);

    expect(sections()).toEqual(['Shape', 'Fill', 'Stroke', 'Text', 'Arrange']);
    expect(screen.getByRole('group', { name: 'Corners' })).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'Stroke width' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Line height' })).toBeNull();
  });

  it('goes to Advanced and back by its switch, remembered', () => {
    shown(BOX);

    press('Advanced mode (Ctrl+Shift+A)');
    expect(sections()).toContain('Layout');
    expect(window.localStorage.getItem(MODE_KEY)).toBe('advanced');
    press('Advanced mode (Ctrl+Shift+A)');
    expect(sections()).not.toContain('Layout');
    expect(mode()).toBe('simplified');
  });

  it('sets a colour in one press, takes the fill and the stroke away from their titles', () => {
    const edit = shown(BOX);
    const fill = within(screen.getByRole('region', { name: 'Fill' }));

    expect(fill.getAllByRole('button', { name: /^Fill / })).toHaveLength(6);
    fireEvent.click(fill.getByRole('button', { name: 'Fill yellow' }));
    expect(edit).toHaveBeenLastCalledWith('fill', 4);
    press('Remove the fill');
    expect(edit).toHaveBeenLastCalledWith('lookOpacity', 0);
    press('Remove the stroke');
    expect(edit).toHaveBeenLastCalledWith('borderWidth', 0);
  });

  it("puts the page's colours first, six in all, and opens the picker from +", () => {
    render(
      <PageDesignContext
        value={{
          title: 'Shop',
          colours: [{ name: 'Brand', rgba: 0x2563ebff }],
          textStyles: [],
          applyTextStyle: vi.fn(),
        }}
      >
        <Inspector
          state={BOX}
          onEdit={vi.fn()}
          onMoveToPage={vi.fn()}
          onDelete={vi.fn()}
          onOrder={vi.fn()}
          orderable={() => ({ front: true, forward: true, backward: true, back: true })}
          onDone={vi.fn()}
        />
      </PageDesignContext>,
    );
    const fill = within(screen.getByRole('region', { name: 'Fill' }));
    const names = fill.getAllByRole('button', { name: /^Fill / });

    expect(names[0]?.getAttribute('aria-label')).toBe('Fill Brand');
    expect(names).toHaveLength(6);
    fireEvent.click(fill.getByRole('button', { name: 'Fill: more colours' }));
    expect(screen.getByRole('group', { name: 'Fill colors' })).toBeDefined();
  });

  it("keeps a frame's layout modes, its gap and its padding", () => {
    shown({
      ...BOX,
      shape: SHAPE_FRAME,
      frames: true,
      rectangles: false,
      layout: packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_ROW }),
    });

    expect(sections()).not.toContain('Layout');
    expect(sections()).not.toContain('Title');
    expect(screen.queryByRole('button', { name: 'Padding by side' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Corners' })).toBeDefined();
  });

  it("keeps an arrow's path, its ends, its colour and thin or thick", () => {
    const edit = shown({
      kind: 'arrows',
      count: 1,
      lines: false,
      width: 1.5,
      dashed: LINE_SOLID,
      start: 0,
      end: 1,
      route: 0,
      shaped: false,
      textPx: 14,
      color: 0,
      follows: true,
    });

    expect(sections()).toEqual(['Path', 'Ends', 'Stroke', 'Arrange']);
    press('Thick');
    expect(edit).toHaveBeenLastCalledWith('arrowWidth', expect.any(Number));
  });

  it('counts the advanced settings in use, and opens Advanced from its line', () => {
    expect(advancedInUse(BOX)).toBe(0);
    // Two fills of a size count for one setting, as a font and its weight do
    const sizing = { width: SIZING_FIXED + 1, height: SIZING_FIXED + 1 };
    const set: InspectorState = { ...BOX, angle: 15, opacity: 50, fontFamily: 1, fontWeight: 1 };
    expect(advancedInUse(set)).toBe(3);
    expect(advancedInUse({ ...BOX, angle: 'mixed' })).toBe(1);
    expect(advancedInUse({ ...BOX, opacity: 0 })).toBe(0);
    expect(advancedInUse({ ...BOX, styleMore: 'sides:b opacity:40' })).toBe(2);
    expect(advancedInUse({ ...BOX, styleMore: 'mixed' })).toBe(1);
    expect(advancedInUse({ ...BOX, sizing } as InspectorState)).toBe(1);

    shown(set);
    press(/^3 advanced settings in use/);
    expect(mode()).toBe('advanced');
    expect(sections()).toContain('Layout');
    expect(screen.queryByText(/advanced settings/i)).toBeNull();
  });

  it('counts the pins for one and each look of a text, and shows neither (inspector-looks.md)', () => {
    const looked = {
      ...BOX,
      pinAcross: 'end',
      pinDown: 'both',
      styleMore: 'spacing:6 case:upper lines:2',
      lettering: { spacing: 6, case: 'upper', vertical: 'middle', lines: 2 },
    } as const;

    expect(advancedInUse({ ...BOX, pinAcross: 'start', pinDown: 'start' })).toBe(0);
    expect(advancedInUse(looked)).toBe(4);
    shown(looked);
    expect(screen.queryByRole('textbox', { name: 'Letter spacing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Underline' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Pins' })).toBeNull();

    cleanup();
    setMode('advanced');
    shown(looked);
    expect(screen.getByRole('textbox', { name: 'Letter spacing' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Underline' })).toBeDefined();
    expect(screen.getByRole('group', { name: 'Pins' })).toBeDefined();
  });

  it('shows a locked selection without the line', () => {
    shown({ ...BOX, locked: true });
    expect(screen.queryByText('Advanced settings')).toBeNull();
  });
});
