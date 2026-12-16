// @vitest-environment jsdom
// The inspector, Figma-like (docs/specs/inspector-figma.md): each kind's sections in the canvas's
// order (criterion 1), the Layout section's fields typed, stepped, given back on Escape, "Mixed"
// where the bricks differ, the ratio lock by kind (criterion 2's inspector side), every choice an
// icon with its name in its tooltip (criterion 3), the colours' rows and their pickers, the
// presets behind a field's chevron, Align and Distribute first for several, Arrange last, a locked
// selection's Unlock, and Escape giving the keyboard back. All in Advanced: Simplified is
// simplified.spec.tsx's.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  BORDER_THIN,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import {
  DEFAULT_LAYOUT,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_ROW,
  packLayout,
} from '@applied/contracts/layout';
import type {
  ArrowInspectorState,
  InspectorState,
  ShownInspector,
} from '../../src/board/inspector-state.js';
import { LINE_DOTTED, LINE_SOLID } from '../../src/board/arrows.js';
import { SHAPE_FORMS } from '../../src/board/inspector-edits.js';
import { Inspector } from '../../src/ui/inspector/index.js';
import { setMode } from '../../src/ui/shell/mode.js';

beforeEach(() => {
  setMode('advanced');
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
  },
};

const ARROW: ArrowInspectorState = {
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
};

function shown(state: ShownInspector = BOX) {
  const calls = {
    onEdit: vi.fn(),
    onMoveToPage: vi.fn(),
    onDelete: vi.fn(),
    onOrder: vi.fn(),
    orderable: vi.fn(() => ({ front: true, forward: true, backward: false, back: false })),
    onLock: vi.fn(),
    onAlign: vi.fn(),
    onOriginalProportions: vi.fn(),
    onReplaceIcon: vi.fn(),
    onDone: vi.fn(),
  };
  render(<Inspector state={state} {...calls} />);
  return calls;
}

// The sections drawn, in order
const sections = (): (string | null)[] =>
  screen.getAllByRole('region').map((section) => section.getAttribute('aria-label'));

const section = (name: string): HTMLElement => screen.getByRole('region', { name });

// A field typed and entered
const type = (field: HTMLElement, text: string): void => {
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

describe('Inspector, each kind its sections (criterion 1)', () => {
  it('draws a box: Shape, Layout, Fill, Stroke, Text, Arrange, under its name and kind', () => {
    shown();

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('API passerelle');
    expect(sections()).toEqual(['Shape', 'Layout', 'Fill', 'Stroke', 'Text', 'Arrange']);
  });

  it('draws a note without a shape, its colours as dots above its fill', () => {
    shown({
      ...BOX,
      shape: SHAPE_NOTE,
      notes: true,
      boxes: false,
      form: -1,
      rectangles: false,
      rounded: false,
    });

    expect(sections()).toEqual(['Layout', 'Fill', 'Stroke', 'Text', 'Arrange']);
    expect(
      within(screen.getByRole('group', { name: 'Note colours' })).getAllByRole('button'),
    ).toHaveLength(8);
  });

  it('draws a free text: its Layout, W Auto, H its lines', () => {
    const calls = shown({
      ...BOX,
      texts: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      opacity: undefined,
      autoWidth: true,
    });

    expect(sections()).toEqual(['Layout', 'Text', 'Arrange']);
    expect(screen.getByRole('textbox', { name: 'Width' })).toHaveProperty('value', 'Auto');
    expect(screen.getByRole('textbox', { name: 'Height' })).toHaveProperty('value', 'Auto');
    expect(screen.queryByRole('button', { name: 'Lock proportions' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Width presets' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Width Auto' }));
    expect(calls.onEdit).toHaveBeenCalledWith('autoWidth', true);
  });

  it('draws a frame: Auto layout, Layout without an angle, Fill, Stroke, Title', () => {
    const calls = shown({
      ...BOX,
      frames: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      layout: packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_COLUMN, gap: 2 }),
    });

    expect(sections()).toEqual(['Auto layout', 'Layout', 'Fill', 'Stroke', 'Title', 'Arrange']);
    expect(screen.queryByRole('textbox', { name: 'Angle' })).toBeNull();
    const modes = screen.getByRole('group', { name: 'Layout mode' });
    expect(within(modes).getAllByRole('button')).toHaveLength(7);
    expect(within(modes).getByRole('button', { name: 'Column' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    // The gap in units, any value typed taken as it is (docs/specs/frame-sizing.md)
    const gap = screen.getByRole('textbox', { name: 'Gap' });
    expect(gap).toHaveProperty('value', '16');
    type(gap, '23');
    expect(calls.onEdit).toHaveBeenCalledWith('layoutGap', 23);
    screen.getByRole('group', { name: 'Children' });
  });

  it('shows a layout’s further settings only where they do something', () => {
    const frame = (mode: number, layoutMore: string): InspectorState => ({
      ...BOX,
      frames: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      width: 600,
      layout: packLayout({ ...DEFAULT_LAYOUT, mode, gap: 1 }),
      layoutMore,
    });
    const field = (name: string) => screen.queryByRole('textbox', { name });
    const press = (name: string): void => {
      fireEvent.click(screen.getByRole('button', { name }));
    };
    let calls = shown(frame(LAYOUT_ROW, ''));

    // A row on one line: where its children are packed, and whether it wraps
    expect(field('Line gap')).toBeNull();
    expect(field('Padding left')).toBeNull();
    press('Space between');
    press('Wrap');
    expect(calls.onEdit.mock.calls).toEqual([
      ['layoutJustify', 3],
      ['layoutWrap', 1],
    ]);
    press('Padding by side');
    type(screen.getByRole('textbox', { name: 'Padding left' }), '48');
    expect(calls.onEdit).toHaveBeenLastCalledWith('layoutPadLeft', 48);
    cleanup();

    // One that wraps, its paddings different
    calls = shown(frame(LAYOUT_ROW, 'pad:12,24,20,24 wrap:1'));
    expect(field('Padding (mixed)')).toHaveProperty('placeholder', 'Mixed');
    expect(field('Padding bottom')).toHaveProperty('value', '20');
    type(screen.getByRole('textbox', { name: 'Line gap' }), '12');
    expect(calls.onEdit).toHaveBeenLastCalledWith('layoutLineGap', 12);
    cleanup();

    // A grid: its columns one by one behind their button
    calls = shown(frame(LAYOUT_GRID, 'tracks:240,s,h cols:13'));
    expect(screen.queryByRole('button', { name: 'Wrap' })).toBeNull();
    expect(field('Columns')).toHaveProperty('value', '13');
    press('Columns, one by one');
    expect(field('Column 1 width')).toHaveProperty('value', '240');
    expect(field('Column 2 width')).toHaveProperty('value', 'Shared');
    expect(field('Column 3 width')).toHaveProperty('value', 'Hug');
    press('Column 2 width menu');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Hug contents' }));
    expect(calls.onEdit).toHaveBeenLastCalledWith('layoutTrack1', -1);
  });

  it('asks of a child’s layout: its bounds, its cells, its own alignment', () => {
    const calls = shown({
      ...BOX,
      sizing: { width: 2, height: 0, widthOffers: 7, heightOffers: 7 },
      child: {
        minWidth: 0,
        maxWidth: 480,
        minHeight: 0,
        maxHeight: 0,
        align: 0,
        spanColumns: 2,
        spanRows: 1,
      },
    });

    expect(screen.queryByRole('textbox', { name: 'Least width' })).toBeNull();
    type(screen.getByRole('textbox', { name: 'Largest width' }), '500');
    expect(calls.onEdit).toHaveBeenLastCalledWith('maxWidth', 500);
    type(screen.getByRole('textbox', { name: 'Columns taken' }), '3');
    expect(calls.onEdit).toHaveBeenLastCalledWith('spanColumns', 3);
    const align = screen.getByRole('group', { name: 'Align in the frame' });
    fireEvent.click(within(align).getByRole('button', { name: 'End' }));
    expect(calls.onEdit).toHaveBeenLastCalledWith('alignSelf', 3);

    // The one it has at first, none again once it has one
    fireEvent.click(screen.getByRole('button', { name: 'Width sizing' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Least width/ }));
    expect(calls.onEdit).toHaveBeenLastCalledWith('minWidth', -1);
    fireEvent.click(screen.getByRole('button', { name: 'Width sizing' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Largest width/ }));
    expect(calls.onEdit).toHaveBeenLastCalledWith('maxWidth', 0);
  });

  it('draws a picture: its Layout with the lock pressed and Original, its Stroke', () => {
    const calls = shown({
      ...BOX,
      images: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      ratio: true,
      opacity: undefined,
    });

    expect(sections()).toEqual(['Layout', 'Stroke', 'Arrange']);
    expect(
      screen.getByRole('button', { name: 'Lock proportions' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Original proportions' }));
    expect(calls.onOriginalProportions).toHaveBeenCalled();

    // The lock pressed, a width keeps the ratio
    type(screen.getByRole('textbox', { name: 'Width' }), '352');
    expect(calls.onEdit).toHaveBeenCalledWith('widthRatio', 352);
  });

  it('draws an icon: Icon with Replace, Colour, Layout', () => {
    const calls = shown({
      ...BOX,
      name: 'Lambda',
      icons: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      ratio: true,
      opacity: undefined,
    });

    expect(sections()).toEqual(['Icon', 'Colour', 'Layout', 'Arrange']);
    fireEvent.click(screen.getByRole('button', { name: 'Replace icon…' }));
    expect(calls.onReplaceIcon).toHaveBeenCalled();
  });

  it('draws a stroke: Kind and Stroke; the Pencil has no Arrange', () => {
    const calls = shown({
      ...BOX,
      strokes: true,
      boxes: false,
      rectangles: false,
      rounded: false,
      strokeKind: 0,
    });

    expect(sections()).toEqual(['Kind', 'Stroke', 'Arrange']);
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Stroke kind' })).getByRole('button', {
        name: 'Highlighter',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('strokeKind', 1);
    // The widths stay three: a value typed takes the nearest
    type(screen.getByRole('textbox', { name: 'Stroke width' }), '7');
    expect(calls.onEdit).toHaveBeenCalledWith('strokeWidth', 2);

    cleanup();
    shown({ kind: 'pencil', color: 0, width: 1, strokeKind: 0 });
    expect(sections()).toEqual(['Kind', 'Stroke']);
  });

  it('draws an arrow: Path, Ends, Stroke, Label, Free end, Arrange', () => {
    const calls = shown(ARROW);

    expect(sections()).toEqual(['Path', 'Ends', 'Stroke', 'Label', 'Free end', 'Arrange']);
    // Auto route waits for a path shaped by hand
    const auto = screen.getByRole('button', { name: 'Auto route' });
    expect(auto.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(auto);
    expect(calls.onEdit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Curved' }));
    expect(calls.onEdit).toHaveBeenCalledWith('route', 2);
    // Any width and label size, no longer the nearest preset (docs/specs/arrow-free-values.md)
    type(screen.getByRole('textbox', { name: 'Stroke width' }), '2.5');
    expect(calls.onEdit).toHaveBeenCalledWith('arrowWidth', 2.5);
    fireEvent.click(screen.getByRole('button', { name: 'Dotted' }));
    expect(calls.onEdit).toHaveBeenCalledWith('arrowDashed', LINE_DOTTED);
    type(screen.getByRole('textbox', { name: 'Label size' }), '10');
    expect(calls.onEdit).toHaveBeenCalledWith('arrowTextPx', 10);
    fireEvent.click(screen.getByRole('switch', { name: 'Follows its brick' }));
    expect(calls.onEdit).toHaveBeenCalledWith('follows', false);
    fireEvent.click(screen.getByRole('button', { name: 'Swap heads' }));
    expect(calls.onEdit).toHaveBeenCalledWith('swapHeads', true);
  });

  it('draws several kinds: Align and Distribute first, the sections they share', () => {
    const calls = shown({
      ...BOX,
      count: 3,
      name: undefined,
      shape: 'mixed',
      boxes: false,
      form: 'mixed',
      width: 'mixed',
      fill: 'mixed',
    });

    expect(sections()).toEqual([
      'Align and distribute',
      'Layout',
      'Fill',
      'Stroke',
      'Text',
      'Arrange',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Align left edges' }));
    expect(calls.onAlign).toHaveBeenCalledWith('left');
    // W reads Mixed; a value typed sets them all
    const width = screen.getByRole('textbox', { name: 'Width (mixed)' });
    expect(width.getAttribute('placeholder')).toBe('Mixed');
    type(width, '120');
    expect(calls.onEdit).toHaveBeenCalledWith('width', 120);
    expect(section('Fill').textContent).toContain('Mixed');
  });

  it('shows a locked selection its Unlock and Arrange alone', () => {
    const calls = shown({ ...BOX, locked: true });

    expect(sections()).toEqual(['Locked', 'Arrange']);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(calls.onLock).toHaveBeenCalled();
  });
});

describe('Inspector, the shadow and the picture (docs/specs/shadow-and-image-fill.md)', () => {
  const none = { none: true, x: 0, y: 0, blur: 0, color: 0 };

  it('offers + alone without a shadow, which gives the Medium one', () => {
    const calls = shown({ ...BOX, shadow: none });

    expect(sections()).toContain('Shadow');
    expect(within(section('Shadow')).queryAllByRole('textbox')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Add a shadow' }));
    expect(calls.onEdit).toHaveBeenCalledWith('shadowPreset', 1);
  });

  it('draws a shadow’s colour and opacity, its offsets and its blur', () => {
    const calls = shown({ ...BOX, shadow: { none: false, x: 0, y: 4, blur: 12, color: 0 } });

    type(screen.getByRole('textbox', { name: 'Shadow blur' }), '20');
    expect(calls.onEdit).toHaveBeenCalledWith('shadowBlur', 20);
    // Held to its range
    type(screen.getByRole('textbox', { name: 'Shadow Y' }), '200');
    expect(calls.onEdit).toHaveBeenCalledWith('shadowY', 63);
    type(screen.getByRole('textbox', { name: 'Shadow colour opacity' }), '40');
    expect(calls.onEdit).toHaveBeenCalledWith('shadowOpacity', 40);
    fireEvent.click(screen.getByRole('button', { name: 'Shadow preset: Custom' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Large' }));
    expect(calls.onEdit).toHaveBeenCalledWith('shadowPreset', 2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the shadow' }));
    expect(calls.onEdit).toHaveBeenCalledWith('shadowNone', true);
  });

  it('gives the file chosen under the fill’s colours to the boxes', () => {
    const onPictureFill = vi.fn();
    render(
      <Inspector
        state={BOX}
        onEdit={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={() => ({ front: true, forward: true, backward: true, back: true })}
        onPictureFill={onPictureFill}
        onDone={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Fill picture file');
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    fireEvent.click(within(section('Fill')).getByRole('button', { name: /choose a colour/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Picture…' }));
    expect(opened).toHaveBeenCalled();

    const file = new File(['x'], 'team.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onPictureFill).toHaveBeenCalledWith(file);
  });

  it('shows the picture’s thumbnail and fit, and gives the colour back', () => {
    const calls = shown({ ...BOX, picture: { hash: 'ab'.repeat(32), fit: 0 } });

    expect(section('Fill').querySelector('img')?.getAttribute('src')).toBe(
      `/v1/images/${'ab'.repeat(32)}/0`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Picture: Cover' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Contain' }));
    expect(calls.onEdit).toHaveBeenCalledWith('imageFit', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the picture' }));
    expect(calls.onEdit).toHaveBeenCalledWith('imageNone', true);
  });
});

describe('Inspector, the Layout section (criterion 2)', () => {
  it('reads W, H, X and Y, and sets each on Enter or on leaving the field', () => {
    const calls = shown();

    expect(screen.getByRole('textbox', { name: 'Width' })).toHaveProperty('value', '176');
    expect(screen.getByRole('textbox', { name: 'X' })).toHaveProperty('value', '1 240');
    type(screen.getByRole('textbox', { name: 'Width' }), '200');
    expect(calls.onEdit).toHaveBeenCalledWith('width', 200);

    const y = screen.getByRole('textbox', { name: 'Y' });
    fireEvent.change(y, { target: { value: '1 000' } });
    fireEvent.blur(y);
    expect(calls.onEdit).toHaveBeenCalledWith('y', 1000);

    // ↑ steps by one, Shift by ten
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Height' }), {
      key: 'ArrowUp',
      shiftKey: true,
    });
    expect(calls.onEdit).toHaveBeenCalledWith('height', 82);
  });

  it('says how the sides of a layout child are sized, and chooses it in their menus', () => {
    const calls = shown({
      ...BOX,
      sizing: { width: 2, height: 0, widthOffers: 7, heightOffers: 5 },
    });

    expect(within(section('Layout')).getByText('Fill')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Width sizing' }));
    expect(
      screen
        .getByRole('menuitemradio', { name: 'Width Fill container' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Width Hug contents' }));
    expect(calls.onEdit).toHaveBeenCalledWith('sizeWidth', 1);

    // A picture's height: nothing to hug
    fireEvent.click(screen.getByRole('button', { name: 'Height sizing' }));
    expect(screen.queryByRole('menuitemradio', { name: 'Height Hug contents' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Height Fill container' }));
    expect(calls.onEdit).toHaveBeenCalledWith('sizeHeight', 2);
  });

  it('offers no sizing to a brick out of a layout', () => {
    shown();
    expect(screen.queryByRole('button', { name: 'Width sizing' })).toBeNull();
  });

  it('gives the value back on Escape, setting nothing', () => {
    const calls = shown();
    const width = screen.getByRole('textbox', { name: 'Width' });

    fireEvent.change(width, { target: { value: '999' } });
    fireEvent.keyDown(width, { key: 'Escape' });
    fireEvent.blur(width);
    expect(width).toHaveProperty('value', '176');
    expect(calls.onEdit).not.toHaveBeenCalled();
  });

  it('keeps the ratio while the lock is pressed, a box having it off', () => {
    const calls = shown();
    const lock = screen.getByRole('button', { name: 'Lock proportions' });

    expect(lock.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(lock);
    type(screen.getByRole('textbox', { name: 'Height' }), '144');
    expect(calls.onEdit).toHaveBeenCalledWith('heightRatio', 144);
  });

  it('sets the angle in degrees and turns a quarter', () => {
    const calls = shown({ ...BOX, angle: 0.25 });

    expect(screen.getByRole('textbox', { name: 'Angle' })).toHaveProperty('value', '90°');
    type(screen.getByRole('textbox', { name: 'Angle' }), '-90');
    expect(calls.onEdit).toHaveBeenCalledWith('angle', 0.75);
    fireEvent.click(screen.getByRole('button', { name: 'Turn a quarter right' }));
    expect(calls.onEdit).toHaveBeenCalledWith('turnBy', 0.25);
  });

  it("offers a rectangle's corners as four icons and a field, its slant and points as fields", () => {
    const calls = shown();
    const corners = screen.getByRole('group', { name: 'Corners' });

    expect(
      within(corners)
        .getAllByRole('button')
        .map((button) => button.title),
    ).toEqual(['Square', 'Default', 'Large', 'Pill']);
    expect(
      within(corners).getByRole('button', { name: 'Default' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(corners).getByRole('button', { name: 'Pill' }));
    expect(calls.onEdit).toHaveBeenCalledWith('lookCorners', 64);
    type(screen.getByRole('textbox', { name: 'Corners' }), '12');
    expect(calls.onEdit).toHaveBeenCalledWith('lookCorners', 12);

    // Slant's presets behind its chevron
    fireEvent.click(screen.getByRole('button', { name: 'Slant presets' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Slant 15 %' }));
    expect(calls.onEdit).toHaveBeenCalledWith('lookSlant', 15);
    screen.getByRole('textbox', { name: 'Points' });
  });

  it('offers no corners to an ellipse nor a curved figure', () => {
    shown({ ...BOX, shape: SHAPE_ELLIPSE, rectangles: false, rounded: false, form: 1 });
    expect(screen.queryByRole('group', { name: 'Corners' })).toBeNull();

    cleanup();
    shown({ ...BOX, form: SHAPE_FORMS.findIndex((form) => form.name === 'Cloud') });
    expect(screen.queryByRole('group', { name: 'Corners' })).toBeNull();
  });
});

describe('Inspector, icons for choices (criterion 3) and the other controls', () => {
  it('draws every choice as an icon, its name in its tooltip and aria-label', () => {
    shown();

    for (const group of ['Corners', 'Stroke style', 'Text alignment', 'Lines']) {
      for (const button of within(screen.getByRole('group', { name: group })).getAllByRole(
        'button',
      )) {
        expect(button.textContent === '' || button.querySelector('svg') !== null).toBe(true);
        expect(button.getAttribute('aria-label')).toBeTruthy();
        expect(button.title).toBeTruthy();
      }
    }
  });

  it('picks the shape among the fifteen in its menu', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Shape: Rectangle' }));
    const menu = screen.getByRole('menu', { name: 'Shape' });
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(15);
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Terminal' }));
    expect(calls.onEdit).toHaveBeenCalledWith('form', 3);
    expect(screen.queryByRole('menu', { name: 'Shape' })).toBeNull();
  });

  it("opens today's picker from a colour's swatch; types its opacity; − takes the fill away", () => {
    const calls = shown();
    const fill = section('Fill');

    expect(fill.textContent).toContain('DCE8FF');
    fireEvent.click(within(fill).getByRole('button', { name: /^Fill: DCE8FF/ }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Fill colors' })).getByRole('button', {
        name: 'Fill purple',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('fill', 7);
    type(within(fill).getByRole('textbox', { name: 'Fill opacity' }), '50');
    expect(calls.onEdit).toHaveBeenCalledWith('lookOpacity', 50);
    fireEvent.click(within(fill).getByRole('button', { name: 'Remove the fill' }));
    expect(calls.onEdit).toHaveBeenCalledWith('lookOpacity', 0);
  });

  it('offers + alone for a box without a stroke', () => {
    const calls = shown({ ...BOX, borderWidth: 0, bordered: false });

    expect(screen.queryByRole('textbox', { name: 'Stroke width' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add a stroke' }));
    expect(calls.onEdit).toHaveBeenCalledWith('borderWidth', 1.5);
  });

  it("sets the text's style from its menu, its size, alignment, lines and colour", () => {
    const calls = shown();
    const text = section('Text');

    fireEvent.click(within(text).getByRole('button', { name: 'Text style: Body' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Heading H1' }));
    expect(calls.onEdit).toHaveBeenCalledWith('textSize', 6);
    fireEvent.click(within(text).getByRole('button', { name: 'Text size presets' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Text size XL' }));
    expect(calls.onEdit).toHaveBeenCalledWith('textPx', 24);
    fireEvent.click(within(text).getByRole('button', { name: 'Align center' }));
    expect(calls.onEdit).toHaveBeenCalledWith('align', 0);
    const lines = within(text).getByRole('group', { name: 'Lines' });
    expect(within(lines).getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(within(lines).getByRole('button', { name: 'Italic' }));
    expect(calls.onEdit).toHaveBeenCalledWith('lineItalic', true);
    fireEvent.click(within(text).getByRole('button', { name: /^Text colour: 1D2128/ }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Colours' })).getByRole('button', {
        name: 'Colour Red',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('textColor', 6);
  });

  // docs/specs/stroke-colour.md
  it("sets the stroke's colour apart from the text's, − beside it taking the stroke away", () => {
    const calls = shown({ ...BOX, strokeColor: 1 });
    const stroke = section('Stroke');

    fireEvent.click(within(stroke).getByRole('button', { name: /^Stroke colour: (?!1D2128)/ }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Colours' })).getByRole('button', {
        name: 'Colour Red',
      }),
    );
    expect(calls.onEdit).toHaveBeenCalledWith('strokeColor', 6);
    within(section('Text')).getByRole('button', { name: /^Text colour: 1D2128/ });
    fireEvent.click(within(stroke).getByRole('button', { name: 'Remove the stroke' }));
    expect(calls.onEdit).toHaveBeenCalledWith('borderWidth', 0);
  });

  it('opens the Order menu, its entries greyed when they would change nothing', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Order' }));
    const menu = screen.getByRole('menu', { name: 'Order' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.getAttribute('aria-disabled')),
    ).toEqual([null, null, 'true', 'true']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Bring to front/ }));
    expect(calls.onOrder).toHaveBeenCalledWith('front');
  });

  it('moves among a group of icons with the arrows, one Tab stop, Escape giving it back', () => {
    const calls = shown();
    const group = within(screen.getByRole('group', { name: 'Text alignment' }));
    const align = group.getAllByRole('button');
    const centre = group.getByRole('button', { name: /^Align center/u });
    const right = group.getByRole('button', { name: /^Align right/u });

    // The pressed one (Align left) is the group's Tab stop
    expect(align.map((button) => button.tabIndex)).toEqual([-1, 0, -1]);
    centre.focus();
    fireEvent.keyDown(centre, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(right);
    fireEvent.keyDown(right, { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalled();
  });

  it('sets the family, the weight and the line height (docs/specs/typography.md)', () => {
    const calls = shown();
    const text = within(section('Text'));

    fireEvent.click(text.getByRole('button', { name: 'Font: Inter' }));
    const serif = screen.getByRole('menuitemradio', { name: 'Font Source Serif 4' });
    expect(within(serif).getByText('Source Serif 4').style.fontFamily).toContain('Source Serif 4');
    fireEvent.click(serif);
    expect(calls.onEdit).toHaveBeenCalledWith('fontFamily', 1);

    fireEvent.click(text.getByRole('button', { name: 'Weight: Regular' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Weight Semibold' }));
    expect(calls.onEdit).toHaveBeenCalledWith('fontWeight', 2);

    // Auto, then a percent typed, within 100 to 200, or stepped from today's 143
    const height = text.getByRole('textbox', { name: 'Line height' });
    expect(height).toHaveProperty('value', 'Auto');
    type(height, '120');
    expect(calls.onEdit).toHaveBeenLastCalledWith('lineHeight', 120);
    type(height, '300%');
    expect(calls.onEdit).toHaveBeenLastCalledWith('lineHeight', 200);
    fireEvent.keyDown(height, { key: 'ArrowUp' });
    expect(calls.onEdit).toHaveBeenLastCalledWith('lineHeight', 144);
  });

  it('offers a hand’s two weights alone, and Auto back from a line height', () => {
    const calls = shown({ ...BOX, fontFamily: 3, fontWeight: 1, lineHeight: 120 });
    const text = within(section('Text'));

    // Its 500 is drawn by its 400
    fireEvent.click(text.getByRole('button', { name: 'Weight: Regular' }));
    expect(
      screen.getAllByRole('menuitemradio').map((entry) => entry.getAttribute('aria-label')),
    ).toEqual(['Weight Regular', 'Weight Bold']);
    fireEvent.click(text.getByRole('button', { name: 'Weight: Regular' }));

    expect(text.getByRole('textbox', { name: 'Line height' })).toHaveProperty('value', '120 %');
    fireEvent.click(text.getByRole('button', { name: 'Line height presets' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Line height Auto' }));
    expect(calls.onEdit).toHaveBeenLastCalledWith('lineHeight', 0);
  });

  it('gives a frame’s title a font, no line height', () => {
    shown({ ...BOX, frames: true, rectangles: false, rounded: false, shape: SHAPE_FRAME });
    const title = within(section('Title'));

    expect(title.getByRole('button', { name: 'Font: Inter' })).toBeTruthy();
    expect(title.queryByRole('textbox', { name: 'Line height' })).toBeNull();
  });
});
