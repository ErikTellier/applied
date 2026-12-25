// @vitest-environment jsdom
// The inspector as it opens (docs/specs/one-simple-app.md, item 6): each kind keeps the settings everyone
// uses, a colour is swatches with the page's own first, and a setting past its default is shown without
// being asked for; the rest is found by "Add a setting" (settings.spec.tsx).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_THIN, SHAPE_FRAME, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { DEFAULT_LAYOUT, LAYOUT_ROW, packLayout } from '@applied/contracts/layout';
import { LINE_SOLID } from '../../src/board/arrows.js';
import type { InspectorState, ShownInspector } from '../../src/board/inspector-state.js';
import { Inspector } from '../../src/ui/inspector/index.js';
import { PageDesignContext } from '../../src/ui/page-design.js';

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

describe('the inspector as it opens', () => {
  it('keeps a shape to its form, its colours, its text and Arrange, without a number but the size', () => {
    shown(BOX);

    expect(sections()).toEqual(['Shape', 'Layout', 'Fill', 'Stroke', 'Text', 'Arrange']);
    expect(screen.getByRole('group', { name: 'Corners' })).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'Stroke width' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Line height' })).toBeNull();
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

    expect(screen.queryByRole('textbox', { name: 'X' })).toBeNull();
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
      follows: undefined,
    });

    expect(sections()).toEqual(['Path', 'Ends', 'Stroke', 'Arrange']);
    press('Thick');
    expect(edit).toHaveBeenLastCalledWith('arrowWidth', expect.any(Number));
  });

  it('shows what is past its default, and nothing else more', () => {
    const looked = {
      ...BOX,
      angle: 15,
      opacity: 50,
      pinAcross: 'end',
      pinDown: 'both',
      styleMore: 'spacing:6 case:upper lines:2',
      lettering: { spacing: 6, case: 'upper', vertical: 'middle', lines: 2 },
    } as const;

    shown(looked);
    expect(screen.getByRole('textbox', { name: 'Angle' })).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Fill opacity' })).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Letter spacing' })).toBeDefined();
    expect(screen.getByRole('group', { name: 'Pins' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Underline' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'X' })).toBeNull();
  });

  it('shows a locked selection without the field', () => {
    shown({ ...BOX, locked: true });
    expect(screen.queryByRole('combobox', { name: 'Add a setting' })).toBeNull();
  });
});
