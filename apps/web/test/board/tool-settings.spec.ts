// The tools' settings (docs/specs/whiteboard-shell.md, §4): the defaults draw what each tool drew
// before the tool's bar; a choice is kept in the store and taken by the next brick or arrow drawn
// with the tool (creation.ts, arrow-creation.ts), the Line with no head whatever the Arrow's.
import {
  HEAD_ARROW,
  HEAD_MANY,
  HEAD_NONE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
} from '@applied/contracts/arrow';
import {
  ALIGN_RIGHT,
  BORDER_NONE,
  BORDER_THIN,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { CORNERS_PILL, unpackLook } from '@applied/contracts/look';
import { STROKE_HIGHLIGHTER } from '@applied/contracts/stroke';
import { Creation, newBrick } from '../../src/board/creation.js';
import {
  arrowStyleOf,
  brickStyleOf,
  DEFAULT_TOOL_SETTINGS,
  settingToolOf,
  shapeToolOf,
  ToolSettingsStore,
  withSetting,
} from '../../src/board/tool-settings.js';

// The pointer at a board point, the screen at the same place (zoom 100 %)
const at = (x: number, y: number) => ({
  screen: { x, y },
  board: { x, y },
  scale: 1,
  shift: false,
});

describe('the defaults', () => {
  it('draw what each tool drew before the tool bar', () => {
    for (const tool of ['rectangle', 'ellipse', 'diamond', 'note', 'text', 'frame'] as const) {
      const shape = {
        rectangle: SHAPE_RECTANGLE,
        ellipse: 1,
        diamond: 3,
        note: SHAPE_NOTE,
        text: SHAPE_TEXT,
        frame: SHAPE_FRAME,
      }[tool];
      const style = brickStyleOf(tool, DEFAULT_TOOL_SETTINGS);

      expect(newBrick({ x: 10, y: 20 }, { x: 10, y: 20 }, false, shape, style)).toEqual(
        newBrick({ x: 10, y: 20 }, { x: 10, y: 20 }, false, shape),
      );
      expect(newBrick({ x: 10, y: 20 }, { x: 300, y: 400 }, true, shape, style)).toEqual(
        newBrick({ x: 10, y: 20 }, { x: 300, y: 400 }, true, shape),
      );
    }
  });

  it('draw an arrow with a head at its end, a line with none', () => {
    expect(arrowStyleOf('arrow', DEFAULT_TOOL_SETTINGS)).toEqual({
      startHead: HEAD_NONE,
      endHead: HEAD_ARROW,
      route: ROUTE_ELBOW,
      color: 0,
      dashed: false,
    });
    expect(arrowStyleOf('line', DEFAULT_TOOL_SETTINGS).endHead).toBe(HEAD_NONE);
  });
});

describe('ToolSettingsStore', () => {
  it('keeps a choice, tells its listeners once, and keeps the same object for none', () => {
    const store = new ToolSettingsStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.get();

    store.set('shapes', 'fill', 2);
    store.set('shapes', 'fill', 2);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get().shapes.fill).toBe(2);
    expect(store.get().arrow).toBe(before.arrow);
    expect(withSetting(store.get(), 'shapes', 'fill', 2)).toBe(store.get());
  });
});

describe('a choice kept for the next brick', () => {
  it('gives the Shapes fill, dashed line and outline to the next rectangle drawn', () => {
    const store = new ToolSettingsStore();
    store.set('shapes', 'fill', 3);
    store.set('shapes', 'line', 'dashed');
    store.set('shapes', 'shape', 'rounded');
    const creation = new Creation();

    creation.press(at(0, 0), SHAPE_RECTANGLE, brickStyleOf('rectangle', store.get()));
    const brick = creation.release(at(0, 0));

    expect(brick).toMatchObject({ fill: 3, border: BORDER_THIN, dashed: true });
    expect(unpackLook(brick?.look ?? 0).corners).toBe(CORNERS_PILL);
  });

  it('gives no line, and no outline to an ellipse', () => {
    const settings = withSetting(
      withSetting(DEFAULT_TOOL_SETTINGS, 'shapes', 'line', 'none'),
      'shapes',
      'shape',
      'slanted',
    );

    expect(brickStyleOf('ellipse', settings)).toEqual({
      fill: 0,
      border: BORDER_NONE,
      dashed: false,
    });
  });

  it('gives the Text size, alignment and colour to the next free text', () => {
    let settings = withSetting(DEFAULT_TOOL_SETTINGS, 'text', 'size', 3);
    settings = withSetting(settings, 'text', 'align', ALIGN_RIGHT);
    settings = withSetting(settings, 'text', 'color', 2);

    const brick = newBrick(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      false,
      SHAPE_TEXT,
      brickStyleOf('text', settings),
    );

    expect(brick).toMatchObject({ textSize: 3, align: ALIGN_RIGHT, color: 2 });
    // One line of the larger size high
    expect(brick.height).toBeGreaterThan(
      newBrick({ x: 0, y: 0 }, { x: 0, y: 0 }, false, SHAPE_TEXT).height,
    );
  });

  it('gives the Note colour and size to the next note clicked', () => {
    const settings = withSetting(
      withSetting(DEFAULT_TOOL_SETTINGS, 'note', 'color', 6),
      'note',
      'size',
      2,
    );

    expect(
      newBrick({ x: 0, y: 0 }, { x: 0, y: 0 }, false, SHAPE_NOTE, brickStyleOf('note', settings)),
    ).toMatchObject({
      fill: 6,
      width: 280,
      height: 280,
    });
  });

  it("gives the Frame format's size to a click and its aspect to a drag", () => {
    const settings = withSetting(DEFAULT_TOOL_SETTINGS, 'frame', 'preset', 'slide');
    const style = brickStyleOf('frame', settings);

    expect(newBrick({ x: 5, y: 5 }, { x: 5, y: 5 }, false, SHAPE_FRAME, style)).toMatchObject({
      x: 5,
      y: 5,
      width: 1280,
      height: 720,
    });
    expect(newBrick({ x: 0, y: 0 }, { x: 160, y: 20 }, true, SHAPE_FRAME, style)).toMatchObject({
      width: 160,
      height: 90,
    });
    // Dragged up, it grows up
    expect(newBrick({ x: 0, y: 0 }, { x: 160, y: -20 }, true, SHAPE_FRAME, style)).toMatchObject({
      y: -90,
      height: 90,
    });
  });

  it('gives the Arrow heads, route, colour and dash to the next arrow', () => {
    let settings = withSetting(DEFAULT_TOOL_SETTINGS, 'arrow', 'heads', 'both');
    settings = withSetting(settings, 'arrow', 'route', ROUTE_CURVED);
    settings = withSetting(settings, 'arrow', 'color', 6);
    settings = withSetting(settings, 'arrow', 'dashed', true);

    expect(arrowStyleOf('arrow', settings)).toEqual({
      startHead: HEAD_ARROW,
      endHead: HEAD_ARROW,
      route: ROUTE_CURVED,
      color: 6,
      dashed: true,
    });
    expect(arrowStyleOf('arrow', withSetting(settings, 'arrow', 'heads', 'crow'))).toMatchObject({
      startHead: HEAD_NONE,
      endHead: HEAD_MANY,
    });
    // L draws the same arrow with no head
    expect(arrowStyleOf('line', settings)).toMatchObject({
      startHead: HEAD_NONE,
      endHead: HEAD_NONE,
    });
  });

  it('keeps the Draw pen for the Pencil', () => {
    const store = new ToolSettingsStore();
    store.set('draw', 'kind', STROKE_HIGHLIGHTER);

    expect(store.get().draw.kind).toBe(STROKE_HIGHLIGHTER);
  });
});

describe('the tools and their settings', () => {
  it('names the settings each tool draws with', () => {
    expect(settingToolOf('diamond')).toBe('shapes');
    expect(settingToolOf('line')).toBe('arrow');
    expect(settingToolOf('pencil')).toBe('draw');
    expect(settingToolOf('select')).toBeUndefined();
    expect(settingToolOf('table')).toBeUndefined();
  });

  it("draws an outline with the Rectangle's tool", () => {
    expect(shapeToolOf('pointed')).toBe('rectangle');
    expect(shapeToolOf('ellipse')).toBe('ellipse');
  });
});
