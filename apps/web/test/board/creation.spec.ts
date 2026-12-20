// A brick drawn with the Rectangle tool (docs/specs/interface-shell.md, criterion 2), the Ellipse
// tool (docs/specs/ellipse.md) or the Note tool (docs/specs/note.md): a click gives 176 × 72
// centred on the point, 160 × 100 for an ellipse, 200 × 200 for a note; a drag spans from the
// press to the pointer, in any direction, its sides from 40 to 2 047; white, thin, an empty text of
// size M, a note yellow, borderless, of size L; each follows its text. The Text tool's free text
// (docs/specs/free-text.md): its first line at the click, one line high, left-aligned.
import {
  ALIGN_LEFT,
  BORDER_NONE,
  BORDER_THIN,
  MAX_BRICK_SIDE,
  MIN_HAND_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  ORDER_TOP,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { Creation, newBrick } from '../../src/board/creation.js';
import {
  brickStyleOf,
  DEFAULT_TOOL_SETTINGS,
  SHAPE_KINDS,
  shapeToolOf,
  withSetting,
} from '../../src/board/tool-settings.js';

// The shape each Shapes tool draws (board-engine.ts)
const TOOL_SHAPE = { rectangle: SHAPE_RECTANGLE, ellipse: SHAPE_ELLIPSE, diamond: SHAPE_DIAMOND };

const STYLE = {
  fill: 0,
  border: BORDER_THIN,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  // On top: the editor gives it the board's top and a step (docs/specs/stacking-order.md)
  order: ORDER_TOP,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
};

// The pointer at a board point, the screen at the same place (zoom 100 %)
const at = (x: number, y: number) => ({
  screen: { x, y },
  board: { x, y },
  scale: 1,
  shift: false,
});

describe('newBrick', () => {
  it('centres a brick of 176 × 72 on a click', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 101, y: 51 }, false)).toEqual({
      x: 12,
      y: 14,
      width: 176,
      height: 72,
      ...STYLE,
    });
  });

  it('centres an ellipse of 160 × 100 on a click', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 101, y: 51 }, false, SHAPE_ELLIPSE)).toEqual({
      x: 20,
      y: 0,
      width: 160,
      height: 100,
      ...STYLE,
      shape: SHAPE_ELLIPSE,
    });
  });

  it('centres a diamond of 200 × 120 on a click (docs/specs/diamond-and-colours.md)', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 101, y: 51 }, false, SHAPE_DIAMOND)).toEqual({
      x: 0,
      y: -10,
      width: 200,
      height: 120,
      ...STYLE,
      shape: SHAPE_DIAMOND,
    });
  });

  it('centres a yellow, borderless note of 200 × 200 on a click, its text of size L', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 101, y: 51 }, false, SHAPE_NOTE)).toEqual({
      x: 0,
      y: -50,
      width: 200,
      height: 200,
      ...STYLE,
      fill: 4,
      border: BORDER_NONE,
      textSize: 2,
      shape: SHAPE_NOTE,
    });
  });

  it('puts a free text’s first line at a click, one line high, left-aligned (free-text.md)', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 101, y: 51 }, false, SHAPE_TEXT)).toEqual({
      x: 96,
      y: 46,
      width: 37,
      height: 28,
      ...STYLE,
      border: BORDER_NONE,
      align: ALIGN_LEFT,
      shape: SHAPE_TEXT,
    });
  });

  it('gives a free text dragged the drag’s width, sized by hand', () => {
    expect(newBrick({ x: 100, y: 50 }, { x: 400, y: 300 }, true, SHAPE_TEXT)).toMatchObject({
      x: 100,
      width: 300,
      height: 28,
      handSized: true,
    });
  });

  it('spans a drag in any direction', () => {
    expect(newBrick({ x: 100, y: 100 }, { x: 300, y: 180 }, true)).toMatchObject({
      x: 100,
      y: 100,
      width: 200,
      height: 80,
    });
    expect(newBrick({ x: 100, y: 100 }, { x: -100, y: 20 }, true)).toMatchObject({
      x: -100,
      y: 20,
      width: 200,
      height: 80,
    });
  });

  it('keeps the sides from 8 to 32 000, grown away from the press', () => {
    expect(newBrick({ x: 0, y: 0 }, { x: -6, y: 5 }, true)).toMatchObject({
      x: -MIN_HAND_SIDE,
      y: 0,
      width: MIN_HAND_SIDE,
      height: MIN_HAND_SIDE,
    });
    expect(newBrick({ x: 0, y: 0 }, { x: 40_000, y: 40_000 }, true)).toMatchObject({
      width: MAX_BRICK_SIDE,
      height: MAX_BRICK_SIDE,
    });
  });
});

describe('Creation', () => {
  it('gives a click’s brick for a release within 3 px, shown nothing meanwhile', () => {
    const creation = new Creation();

    creation.press(at(100, 100));
    creation.move(at(102, 101));

    expect(creation.drawing).toBeUndefined();
    expect(creation.release(at(102, 101))).toMatchObject({ x: 12, y: 64, width: 176 });
    expect(creation.busy).toBe(false);
  });

  it('shows the brick dragged, then gives it at the release', () => {
    const creation = new Creation();
    const onChange = vi.fn();
    creation.onChange = onChange;

    creation.press(at(0, 0));
    creation.move(at(150, 90));

    expect(creation.drawing).toMatchObject({ x: 0, y: 0, width: 150, height: 90 });
    expect(creation.release(at(200, 100))).toMatchObject({ width: 200, height: 100 });
    expect(creation.drawing).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('draws the shape of the tool pressed with', () => {
    const creation = new Creation();

    creation.press(at(0, 0), SHAPE_ELLIPSE);
    creation.move(at(150, 90));

    expect(creation.drawing).toMatchObject({ width: 150, height: 90, shape: SHAPE_ELLIPSE });
    expect(creation.release(at(200, 100))).toMatchObject({ shape: SHAPE_ELLIPSE });
  });

  it('gives nothing without a press, and drops a drag cancelled', () => {
    const creation = new Creation();

    expect(creation.release(at(0, 0))).toBeUndefined();
    creation.press(at(0, 0));
    creation.move(at(80, 80));
    creation.cancel();

    expect(creation.drawing).toBeUndefined();
    expect(creation.release(at(90, 90))).toBeUndefined();
  });
});

// The bug where a shape dragged out showed a rectangle until the release: the brick shown during
// the drag is the one the release creates, for every kind the Shapes bar offers, its fill and line
describe('the brick shown while dragging', () => {
  for (const kind of SHAPE_KINDS) {
    for (const shift of [false, true]) {
      it(`is the ${kind} the release creates${shift ? ', Shift held' : ''}`, () => {
        const tool = shapeToolOf(kind);
        let settings = withSetting(DEFAULT_TOOL_SETTINGS, 'shapes', 'shape', kind);
        settings = withSetting(settings, 'shapes', 'fill', 3);
        settings = withSetting(settings, 'shapes', 'line', 'dashed');
        const creation = new Creation();
        const to = { ...at(320, 210), shift };

        creation.press({ ...at(100, 50), shift }, TOOL_SHAPE[tool], brickStyleOf(tool, settings));
        creation.move({ ...at(200, 120), shift });
        creation.move(to);
        const shown = creation.drawing;

        expect(shown).toMatchObject({
          shape: TOOL_SHAPE[tool],
          fill: 3,
          border: BORDER_THIN,
          dashed: true,
          x: 100,
          y: 50,
          width: 220,
          height: 160,
        });
        expect(shown?.look).toBe(brickStyleOf(tool, settings).look);
        expect(creation.release(to)).toEqual(shown);
      });
    }
  }

  it('is an ellipse with the Ellipse tool, a diamond with the Diamond tool', () => {
    const creation = new Creation();

    creation.press(at(0, 0), SHAPE_ELLIPSE);
    creation.move(at(200, 100));
    expect(creation.drawing?.shape).toBe(SHAPE_ELLIPSE);
    creation.cancel();

    creation.press(at(0, 0), SHAPE_DIAMOND);
    creation.move(at(200, 100));
    expect(creation.drawing?.shape).toBe(SHAPE_DIAMOND);
  });
});

describe('a page that snaps to its grid (docs/specs/page-settings.md)', () => {
  const onGrid = (): Creation => {
    const creation = new Creation();
    creation.grid = { step: 16, x: 0, y: 0 };
    return creation;
  };

  it('draws from and to its lines, its sides whole steps that are large enough', () => {
    const creation = onGrid();
    creation.press(at(101, 99));
    creation.move(at(205, 110));
    expect(creation.drawing).toMatchObject({ x: 96, y: 96, width: 112, height: 16 });
    expect(creation.release(at(3, 20))).toMatchObject({ x: 0, y: 16, width: 96, height: 80 });
  });

  it('puts a clicked brick’s corner on it', () => {
    const creation = onGrid();
    creation.press(at(101, 99));
    expect(creation.release(at(101, 99))).toMatchObject({ x: 16, y: 64, width: 176, height: 72 });
  });

  it('is freed by Ctrl, while dragging and at the release (docs/specs/variables-and-prefabs.md, item 5)', () => {
    const creation = onGrid();
    const alt = { ctrl: true };
    creation.press(at(101, 99));
    creation.move({ ...at(205, 199), ...alt });
    expect(creation.drawing).toMatchObject({ x: 101, y: 99, width: 104, height: 100 });
    expect(creation.release({ ...at(205, 199), ...alt })).toMatchObject({ x: 101, width: 104 });
  });
});
