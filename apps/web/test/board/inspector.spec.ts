// The inspector's state and changes (docs/specs/inspector.md, criteria 1 to 3): the count, the
// name and the common values of the bricks selected, `mixed` when they differ, the same state for
// a moved brick; one `update` per brick whose value differs; a larger text size growing the
// height, within MAX_BRICK_SIDE; duplicates offset, ordered, referenced, within the extent. The
// arrows selected alone (docs/specs/arrows.md, Key functionality 10): their common style, their
// heads and widths set, their copies on the copies of their bricks. The alignment and the free
// text (docs/specs/free-text.md): a free text's size fitting its box, its box's properties left.
import {
  fontOf,
  packShadow,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
} from '@applied/contracts/brick';
import { encodeStroke, toBase64, withLook } from '@applied/contracts/stroke';
import { formatStyle, parseStyle } from '@applied/contracts/style-more';
import {
  ARROW_THICK,
  ARROW_THIN,
  HEAD_ARROW,
  HEAD_MANY,
  HEAD_NONE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
  SIDE_E,
} from '@applied/contracts/arrow';
import {
  ALIGN_LEFT,
  ALIGN_RIGHT,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  MAX_BRICK_SIDE,
  MAX_USUAL_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { BOARD_EXTENT, type BrickFields } from '@applied/contracts/change';
import type { PageArrow } from '../../src/board/arrows.js';
import type { BrickEdit } from '../../src/board/board-editor.js';
import {
  arrowInspectorEdits,
  DUPLICATE_OFFSET,
  duplicateArrows,
  duplicates,
  DOT_FORM,
  fontEdits,
  formEdits,
  boxShifts,
  formOf,
  inspectorEdits,
  layoutBoxEdits,
  lookEdits,
  SHAPE_FORMS,
  type Picked,
} from '../../src/board/inspector-edits.js';
import {
  CORNERS_PILL,
  DEFAULT_LOOK,
  FIGURE_TRIANGLE,
  figureOf,
  packFreeLook,
  packLook,
  PILL_RADIUS,
} from '@applied/contracts/look';
import {
  arrowInspectorStateOf,
  inspectorStateOf,
  sameInspectorState,
} from '../../src/board/inspector-state.js';
import { FIT_MAX_WIDTH, fitFreeText, textHeight } from '../../src/board/text-layout.js';

// Every character half a font size wide
const measure = (text: string): number => Array.from(text).length * 0.5;

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 100,
  y: 200,
  width: 176,
  height: 72,
  fill: 2,
  border: BORDER_THIN,
  dashed: false,
  text: 'API passerelle\nen HTTPS',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...changes,
});

describe('inspectorStateOf', () => {
  it('shows nothing for no brick', () => {
    expect(inspectorStateOf([])).toBeUndefined();
  });

  it('names one brick by the first line of its text', () => {
    expect(inspectorStateOf([brick()])).toEqual({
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
      looks: expect.anything() as unknown,
      radius: 8,
      slant: 0,
      points: 0,
      rectangles: true,
      rounded: true,
      form: 0,
      boxes: true,
      opacity: 100,
      x: 100,
      y: 200,
      width: 176,
      height: 72,
      ratio: false,
      autoWidth: false,
      lineStyles: {
        title: false,
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        mono: false,
        bullet: false,
        check: false,
        number: false,
      },
      lettering: { spacing: 0, case: 'typed', vertical: 'middle', lines: 0 },
      // No shadow yet, no picture (docs/specs/shadow-and-image-fill.md)
      shadow: { none: true, x: 0, y: 0, blur: 0, color: 0 },
      effects: { list: [], kinds: ['drop', 'inner', 'layer', 'background'] },
      picture: undefined,
    });
    expect(inspectorStateOf([brick({ text: '' })])?.name).toBe('');
  });

  it('gives the common values of several, mixed where they differ', () => {
    const state = inspectorStateOf([
      brick(),
      brick({ fill: 4, border: BORDER_NONE, text: 'Autre' }),
    ]);

    expect(state).toEqual({
      count: 2,
      name: undefined,
      fill: 'mixed',
      border: 'mixed',
      borderWidth: 'mixed',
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
      looks: expect.anything() as unknown,
      radius: 8,
      slant: 0,
      points: 0,
      rectangles: true,
      rounded: true,
      form: 0,
      boxes: true,
      opacity: 100,
      x: 100,
      y: 200,
      width: 176,
      height: 72,
      ratio: false,
      autoWidth: false,
      lineStyles: {
        title: false,
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        mono: false,
        bullet: false,
        check: false,
        number: false,
      },
      lettering: { spacing: 0, case: 'typed', vertical: 'middle', lines: 0 },
      // No shadow yet, no picture (docs/specs/shadow-and-image-fill.md)
      shadow: { none: true, x: 0, y: 0, blur: 0, color: 0 },
      effects: { list: [], kinds: ['drop', 'inner', 'layer', 'background'] },
      picture: undefined,
    });
    expect(inspectorStateOf([brick({ border: BORDER_NONE })])?.bordered).toBe(false);
  });

  it('changes for a brick moved or resized in its Layout values alone (inspector-figma.md)', () => {
    const moved = inspectorStateOf([brick({ x: 500, y: -40, width: 300, height: 120 })]);

    expect(sameInspectorState(inspectorStateOf([brick()]), moved)).toBe(false);
    expect(moved).toEqual({
      ...inspectorStateOf([brick()]),
      x: 500,
      y: -40,
      width: 300,
      height: 120,
    });
    // Several: a value they share, Mixed for one they differ in; a stroke left out
    const several = inspectorStateOf([
      brick({ width: 120 }),
      brick({ x: 300, width: 120 }),
      brick({ shape: SHAPE_STROKE, x: 9, width: 9 }),
    ]);
    expect([several?.x, several?.y, several?.width]).toEqual(['mixed', 200, 120]);
    // A picture and an icon keep their ratio; a free text says whether its width is Auto
    expect(inspectorStateOf([brick({ shape: SHAPE_ICON })])?.ratio).toBe(true);
    expect(inspectorStateOf([brick({ shape: SHAPE_TEXT, handSized: false })])?.autoWidth).toBe(
      true,
    );
    expect(
      sameInspectorState(inspectorStateOf([brick()]), inspectorStateOf([brick({ fill: 3 })])),
    ).toBe(false);
    expect(sameInspectorState(undefined, inspectorStateOf([brick()]))).toBe(false);
    expect(sameInspectorState(undefined, undefined)).toBe(true);
    // The same looks read twice are the same, down to a gradient's stops: the panel is not drawn again
    const gradient = (color: number): BrickFields =>
      brick({
        shadow: packShadow({ x: 0, y: 4, blur: 12, color: 1 }),
        styleMore: formatStyle({
          fills: [
            {
              kind: 'linear',
              angle: 90,
              stops: [
                { place: 0, color, opacity: 100 },
                { place: 100, color: 3, opacity: 100 },
              ],
            },
          ],
        }),
      });
    expect(parseStyle(gradient(1).styleMore).fills).toHaveLength(1);
    expect(
      sameInspectorState(inspectorStateOf([gradient(1)]), inspectorStateOf([gradient(1)])),
    ).toBe(true);
    expect(
      sameInspectorState(inspectorStateOf([gradient(1)]), inspectorStateOf([gradient(2)])),
    ).toBe(false);
  });
});

describe('inspectorEdits', () => {
  const picked: Picked[] = [
    { key: '#4', fields: brick() },
    { key: 'n1-1', fields: brick({ fill: 5, border: BORDER_THICK }) },
  ];

  it('updates only the bricks whose value differs', () => {
    expect(inspectorEdits(picked, 'fill', 5, measure)).toEqual([
      { op: 'update', id: 4, fields: { fill: 5 } },
    ]);
    expect(inspectorEdits(picked, 'border', BORDER_NONE, measure)).toEqual([
      { op: 'update', id: 4, fields: { border: BORDER_NONE } },
      { op: 'update', id: 'n1-1', fields: { border: BORDER_NONE } },
    ]);
    expect(inspectorEdits(picked, 'dashed', true, measure)).toHaveLength(2);
  });

  it('turns a rectangle into a diamond, growing it to fit its text, never a note', () => {
    const note = { key: '#3', fields: brick({ shape: 2 }) };
    expect(inspectorEdits([note], 'shape', 3, measure)).toEqual([]);
    expect(inspectorEdits([{ key: '#4', fields: brick() }], 'shape', 2, measure)).toEqual([]);

    // A diamond's text box is half its box: the brick grows to keep its text
    const [diamond] = inspectorEdits([{ key: '#4', fields: brick() }], 'shape', 3, measure);
    expect(diamond?.op === 'update' && diamond.fields.shape).toBe(3);
    expect(diamond?.op === 'update' && (diamond.fields.height ?? 0) > 72).toBe(true);
    const byHand = { key: '#5', fields: brick({ handSized: true }) };
    expect(inspectorEdits([byHand], 'shape', 3, measure)).toEqual([
      { op: 'update', id: 5, fields: { shape: 3 } },
    ]);
  });

  it('changes nothing when every brick has the value', () => {
    expect(inspectorEdits(picked, 'textSize', 1, measure)).toEqual([]);
  });

  it('grows a brick to its text at a larger size, never shrinks it', () => {
    const lines = { key: '#7', fields: brick({ text: 'un\ndeux\ntrois', textSize: 0 }) };
    const [larger] = inspectorEdits([lines], 'textSize', 3, measure);
    const needed = textHeight('un\ndeux\ntrois', 3, 176, measure);

    expect(needed).toBeGreaterThan(72);
    expect(larger).toEqual({ op: 'update', id: 7, fields: { textSize: 3, height: needed } });

    // A line too wide at the larger size widens the brick; one sized by hand keeps its size
    const wide = { key: '#6', fields: brick({ text: 'une ligne assez longue', textSize: 0 }) };
    const [wider] = inspectorEdits([wide], 'textSize', 3, measure);
    expect(wider?.op === 'update' && wider.fields.width).toBe(Math.ceil((11 * 24 + 24) / 1 + 0.01));
    const byHand = { key: '#5', fields: brick({ ...wide.fields, handSized: true }) };
    expect(inspectorEdits([byHand], 'textSize', 3, measure)).toEqual([
      { op: 'update', id: 5, fields: { textSize: 3 } },
    ]);

    const tall = { key: '#8', fields: brick({ height: 400, textSize: 3 }) };
    expect(inspectorEdits([tall], 'textSize', 0, measure)).toEqual([
      { op: 'update', id: 8, fields: { textSize: 0 } },
    ]);
  });

  it('keeps the height within MAX_BRICK_SIDE, and leaves it without the font', () => {
    const long = {
      key: '#9',
      fields: brick({ text: 'm\n'.repeat(2400), textSize: 0, width: FIT_MAX_WIDTH }),
    };

    expect(inspectorEdits([long], 'textSize', 3, measure)).toEqual([
      { op: 'update', id: 9, fields: { textSize: 3, height: MAX_BRICK_SIDE } },
    ]);
    expect(inspectorEdits([long], 'textSize', 3, undefined)).toEqual([
      { op: 'update', id: 9, fields: { textSize: 3 } },
    ]);
  });
});

describe('the looks (docs/specs/shape-settings.md, item 8)', () => {
  const half = packLook({ ...DEFAULT_LOOK, opacity: 2 });

  it('sets the corners, slant and points on a rectangle alone, the opacity on any body', () => {
    const picked: Picked[] = [
      { key: '#1', fields: brick() },
      { key: '#2', fields: brick({ shape: SHAPE_ELLIPSE }) },
      { key: '#3', fields: brick({ shape: SHAPE_TEXT }) },
    ];

    // A preset's value is packed as before; any other is a free look (docs/specs/free-values.md)
    expect(lookEdits(picked, 'lookSlant', 15)).toEqual([
      { op: 'update', id: 1, fields: { look: packLook({ ...DEFAULT_LOOK, slant: 1 }) } },
    ]);
    expect(lookEdits(picked, 'lookSlant', -12)).toEqual([
      {
        op: 'update',
        id: 1,
        fields: { look: packFreeLook({ radius: 8, slant: -12, points: 0, opacity: 100 }) },
      },
    ]);
    expect(lookEdits(picked, 'lookOpacity', 50)).toEqual([
      { op: 'update', id: 1, fields: { look: half } },
      { op: 'update', id: 2, fields: { look: half } },
    ]);
  });

  it('takes the opacity alone, the outline being a choice of Shape', () => {
    const slanted = { key: '#1', fields: brick({ look: packLook({ ...DEFAULT_LOOK, slant: 2 }) }) };

    expect(lookEdits([slanted], 'lookSlant', 30)).toEqual([]);
  });

  it('drops a rectangle’s outline when it becomes another shape, its opacity kept', () => {
    const hexagon = {
      key: '#1',
      fields: brick({ look: packLook({ ...DEFAULT_LOOK, points: 2, opacity: 2 }) }),
    };

    const [change] = inspectorEdits([hexagon], 'shape', SHAPE_ELLIPSE, measure);

    expect(change?.op === 'update' && change.fields).toMatchObject({
      shape: SHAPE_ELLIPSE,
      look: half,
    });
  });

  it('shows the rectangles’ outline and the bodies’ common opacity', () => {
    const pill = packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL });

    expect(inspectorStateOf([brick({ look: pill }), brick({ look: pill | half })])).toMatchObject({
      rectangles: true,
      rounded: true,
      radius: PILL_RADIUS,
      slant: 0,
      points: 0,
      opacity: 'mixed',
    });
    // Two pills, one faded: both Terminal in Shape (docs/specs/inspector-per-element.md, item 2)
    expect(inspectorStateOf([brick({ look: pill }), brick({ look: pill | half })])?.form).toBe(3);
    expect(inspectorStateOf([brick(), brick({ shape: SHAPE_NOTE })])).toMatchObject({
      rectangles: false,
      rounded: false,
      form: 'mixed',
      boxes: false,
      radius: 8,
      opacity: 100,
    });
    expect(inspectorStateOf([brick(), brick({ shape: SHAPE_TEXT })])?.opacity).toBeUndefined();
  });
});

describe('formEdits', () => {
  const rect = { key: '#1', fields: brick({ look: packLook({ ...DEFAULT_LOOK, slant: 2 }) }) };
  const dot = {
    key: '#2',
    fields: brick({
      x: 180,
      y: 228,
      width: 16,
      height: 16,
      look: packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL }),
    }),
  };

  it('names the choice a brick has, an outline of its own none, a dot the Dot', () => {
    expect(formOf(brick())).toBe(0);
    expect(formOf(brick({ shape: SHAPE_ELLIPSE }))).toBe(1);
    expect(formOf(brick({ look: packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL }) }))).toBe(3);
    expect(formOf(dot.fields)).toBe(DOT_FORM);
    expect(
      formOf(brick({ look: packFreeLook({ radius: 5, slant: 0, points: 0, opacity: 100 }) })),
    ).toBe(-1);
    expect(formOf(brick({ shape: SHAPE_NOTE }))).toBe(-1);
  });

  it('turns a box into a triangle, which stays the Triangle whatever its corners', () => {
    const at = SHAPE_FORMS.findIndex((form) => form.name === 'Triangle');
    const [edit] = formEdits([rect], at, undefined);
    const look = edit?.op === 'update' ? (edit.fields.look ?? 0) : 0;

    expect(figureOf(look)).toBe(FIGURE_TRIANGLE);
    expect(formOf(brick({ look }))).toBe(at);
    const rounder = packFreeLook({
      radius: 20,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: FIGURE_TRIANGLE,
    });
    expect(formOf(brick({ look: rounder }))).toBe(at);
    // Back to a rectangle: no figure left
    expect(formEdits([{ key: '#1', fields: brick({ look }) }], 0, undefined)).toEqual([
      { op: 'update', id: 1, fields: { look: 0 } },
    ]);
  });

  it('sets the shape and the outline in one change, the opacity kept', () => {
    const faded = {
      key: '#1',
      fields: brick({ look: packFreeLook({ radius: 8, slant: 0, points: 0, opacity: 50 }) }),
    };

    expect(formEdits([rect], 0, undefined)).toEqual([{ op: 'update', id: 1, fields: { look: 0 } }]);
    expect(formEdits([faded], 3, undefined)).toEqual([
      {
        op: 'update',
        id: 1,
        fields: { look: packFreeLook({ radius: PILL_RADIUS, slant: 0, points: 0, opacity: 50 }) },
      },
    ]);
    // An ellipse becomes a rectangle with the outline asked
    const ellipse = { key: '#3', fields: brick({ shape: SHAPE_ELLIPSE }) };
    expect(formEdits([ellipse], 4, undefined)).toEqual([
      {
        op: 'update',
        id: 3,
        fields: { shape: SHAPE_RECTANGLE, look: packLook({ ...DEFAULT_LOOK, slant: 1 }) },
      },
    ]);
    // A note keeps its shape
    expect(formEdits([{ key: '#4', fields: brick({ shape: SHAPE_NOTE }) }], 1, undefined)).toEqual(
      [],
    );
  });

  it('brings a box to a 16 × 16 dot about its centre, and back to a new box from it', () => {
    expect(formEdits([rect], DOT_FORM, undefined)).toEqual([
      {
        op: 'update',
        id: 1,
        fields: {
          look: packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL }),
          x: 100 + 88 - 8,
          y: 200 + 36 - 8,
          width: 16,
          height: 16,
        },
      },
    ]);
    // Rectangle on a dot: a click's rectangle about the same centre
    expect(formEdits([dot], 0, undefined)).toEqual([
      {
        op: 'update',
        id: 2,
        fields: { look: 0, x: 188 - 88, y: 236 - 36, width: 176, height: 72 },
      },
    ]);
    // Ellipse on a dot: a click's ellipse
    expect(formEdits([dot], 1, undefined)).toEqual([
      {
        op: 'update',
        id: 2,
        fields: {
          shape: SHAPE_ELLIPSE,
          look: 0,
          x: 188 - 80,
          y: 236 - 50,
          width: 160,
          height: 100,
        },
      },
    ]);
  });
});

describe('the strokes (docs/specs/pencil.md)', () => {
  const stroke = (width: number, kind: number): BrickFields =>
    brick({
      shape: SHAPE_STROKE,
      fill: 0,
      border: 0,
      text: '',
      textSize: 0,
      points: toBase64(
        withLook(
          encodeStroke({
            width: 1,
            kind: 0,
            x: Float32Array.of(0, 1),
            y: Float32Array.of(0, 1),
            pressure: Float32Array.of(0.5, 0.5),
          }),
          width,
          kind,
        ),
      ),
    });

  it('shows their common width and kind, and whether every brick is a stroke', () => {
    expect(inspectorStateOf([stroke(0, 0), stroke(0, 1)])).toMatchObject({
      strokes: true,
      strokeWidth: 0,
      strokeKind: 'mixed',
    });
    expect(inspectorStateOf([stroke(0, 0), brick()])?.strokes).toBe(false);
  });

  it('sets a stroke’s width in its points alone, and nothing of a stroke to another brick', () => {
    const picked: Picked[] = [
      { key: '#1', fields: stroke(1, 0) },
      { key: '#2', fields: stroke(2, 0) },
      { key: '#3', fields: brick() },
    ];
    const edits = inspectorEdits(picked, 'strokeWidth', 2, undefined);

    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ op: 'update', id: 1 });
    expect(inspectorEdits(picked, 'fill', 3, undefined)).toEqual([
      expect.objectContaining({ id: 3 }),
    ]);
    expect(inspectorEdits(picked, 'color', 3, undefined)).toHaveLength(3);
  });
});

describe("a border's colour and its text's (docs/specs/stroke-colour.md)", () => {
  const PARTED = [SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_DIAMOND, SHAPE_NOTE, SHAPE_FRAME];
  const edit = (
    changes: Partial<BrickFields>,
    property: 'color' | 'strokeColor' | 'textColor',
    value: number,
  ): unknown => {
    const [change] = inspectorEdits(
      [{ key: '#1', fields: brick(changes) }],
      property,
      value,
      undefined,
    );

    return change && 'fields' in change ? change.fields : undefined;
  };

  it('sets each alone on every brick that has both, whether the border followed or not', () => {
    for (const shape of PARTED) {
      const follows = { shape, color: 2 };
      const own = { shape, color: 2, strokeColor: 5 };

      // The border keeps the colour it was drawn in
      expect(edit(follows, 'textColor', 6)).toEqual({ color: 6, strokeColor: 2 });
      expect(edit(own, 'textColor', 6)).toEqual({ color: 6 });
      expect(edit(follows, 'strokeColor', 0)).toEqual({ strokeColor: 0 });
      expect(edit(own, 'strokeColor', 0)).toEqual({ strokeColor: 0 });
      // The Colour commands take the brick whole, its border given back
      expect(edit(follows, 'color', 6)).toEqual({ color: 6 });
      expect(edit(own, 'color', 6)).toEqual({ color: 6, strokeColor: null });
      expect(edit(own, 'color', 2)).toEqual({ color: 2, strokeColor: null });
    }
  });

  it('changes nothing that is so already, and gives no colour to a border not drawn', () => {
    expect(edit({ color: 2 }, 'strokeColor', 2)).toBeUndefined();
    expect(edit({ color: 2, strokeColor: 5 }, 'strokeColor', 5)).toBeUndefined();
    expect(edit({ color: 2, strokeColor: 5 }, 'textColor', 2)).toBeUndefined();
    expect(edit({ color: 2 }, 'color', 2)).toBeUndefined();
    expect(edit({ color: 2, border: BORDER_NONE }, 'textColor', 6)).toEqual({ color: 6 });
  });

  it('leaves what has one colour with one: a picture its border’s, the others their text’s', () => {
    expect(edit({ shape: SHAPE_IMAGE }, 'strokeColor', 6)).toEqual({ color: 6 });
    expect(edit({ shape: SHAPE_IMAGE }, 'textColor', 6)).toBeUndefined();

    for (const shape of [SHAPE_TEXT, SHAPE_ICON, SHAPE_STROKE]) {
      expect(edit({ shape }, 'textColor', 6)).toEqual({ color: 6 });
      expect(edit({ shape }, 'strokeColor', 6)).toBeUndefined();
    }
  });

  it('shows the colour each is drawn in, and Mixed for those that differ', () => {
    expect(inspectorStateOf([brick({ color: 2 })])).toMatchObject({ strokeColor: 2, textColor: 2 });
    expect(inspectorStateOf([brick({ color: 2, strokeColor: 0 })])).toMatchObject({
      strokeColor: 0,
      textColor: 2,
    });
    expect(
      inspectorStateOf([brick({ color: 2, strokeColor: 5 }), brick({ color: 5 })]),
    ).toMatchObject({ strokeColor: 5, textColor: 'mixed' });
    // A border not drawn does not count among those that are, nor a picture among the texts
    expect(
      inspectorStateOf([
        brick({ color: 2 }),
        brick({ color: 2, strokeColor: 5, border: BORDER_NONE }),
        brick({ color: 7, border: BORDER_NONE, shape: SHAPE_IMAGE }),
      ]),
    ).toMatchObject({ strokeColor: 2, textColor: 2 });
  });
});

describe('duplicates', () => {
  it('copies each brick right and down, in drawing order, with references of the page', () => {
    let n = 0;
    const ref = () => `c-${String((n += 1))}`;
    const made = duplicates(
      [
        { key: 'n1-2', fields: brick({ x: 0 }) },
        { key: '#30', fields: brick({ x: 30 }) },
        { key: '#4', fields: brick({ x: 4 }) },
      ],
      ref,
    );

    expect(made.map((change) => [change.ref, change.brick.x, change.brick.y])).toEqual([
      ['c-1', 4 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
      ['c-2', 30 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
      ['c-3', 0 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
    ]);
    expect(made[0]?.brick).toMatchObject({ fill: 2, text: 'API passerelle\nen HTTPS' });
  });

  it('makes no copy out of the board extent', () => {
    const edge = BOARD_EXTENT - MAX_USUAL_SIDE;

    expect(duplicates([{ key: '#1', fields: brick({ x: edge - 10 }) }], () => 'c')).toEqual([]);
    expect(duplicates([{ key: '#1', fields: brick({ x: edge - 20 }) }], () => 'c')).toHaveLength(1);
  });
});

describe('the arrows selected', () => {
  const arrow = (fields: Partial<PageArrow> = {}): PageArrow => ({
    locked: false,
    start: { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
    end: { brick: null, side: 0, at: 0.5, x: 300, y: 100 },
    width: ARROW_THIN,
    dashed: false,
    startHead: 0,
    endHead: HEAD_ARROW,
    route: 0,
    bends: [150, 0, 150, 100],
    text: '',
    textSize: 1,
    labelAt: 0.5,
    color: 0,
    groups: [],
    ...fields,
  });

  it('shows their common style, mixed where they differ', () => {
    expect(arrowInspectorStateOf([])).toBeUndefined();
    expect(
      arrowInspectorStateOf([arrow(), arrow({ width: ARROW_THICK, endHead: HEAD_NONE })]),
    ).toEqual({
      kind: 'arrows',
      count: 2,
      lines: false,
      width: 'mixed',
      dashed: 0,
      start: HEAD_NONE,
      end: 'mixed',
      route: ROUTE_ELBOW,
      shaped: true,
      textPx: 14,
      color: 0,
      // One end on a brick, the other free: whether it follows (docs/specs/free-anchors.md)
      follows: false,
    });
  });

  it('shows and sets the colour of the bricks and arrows selected together', () => {
    expect(inspectorStateOf([brick({ color: 6 })], [arrow({ color: 6 })])?.color).toBe(6);
    expect(inspectorStateOf([brick({ color: 6 })], [arrow()])?.color).toBe('mixed');
    expect(
      arrowInspectorEdits(
        [
          { key: 'a#1', fields: arrow() },
          { key: 'a#2', fields: arrow({ color: 2 }) },
        ],
        'color',
        2,
      ),
    ).toEqual([{ op: 'update', kind: 'arrow', id: 1, fields: { color: 2 } }]);
  });

  it('sets a head or the width only where it differs', () => {
    const picked = [
      { key: 'a#1', fields: arrow() },
      { key: 'a:p2', fields: arrow({ startHead: HEAD_ARROW }) },
    ];

    expect(arrowInspectorEdits(picked, 'startHead', HEAD_ARROW)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { startHead: HEAD_ARROW } },
    ]);
    expect(arrowInspectorEdits(picked, 'endHead', HEAD_MANY)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { endHead: HEAD_MANY } },
      { op: 'update', kind: 'arrow', id: 'a:p2', fields: { endHead: HEAD_MANY } },
    ]);
    // Swapped only where the ends differ
    expect(arrowInspectorEdits(picked, 'swapHeads', true)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { startHead: HEAD_ARROW, endHead: HEAD_NONE } },
    ]);
    expect(arrowInspectorEdits(picked, 'arrowWidth', 1.5)).toEqual([]);
  });

  it('turns arrows Elbow, Straight or Curved, forgetting their bends', () => {
    const picked = [
      { key: 'a#1', fields: arrow() },
      { key: 'a#2', fields: arrow({ route: ROUTE_CURVED, bends: [] }) },
    ];

    expect(arrowInspectorEdits(picked, 'route', ROUTE_CURVED)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { route: ROUTE_CURVED, bends: [] } },
    ]);
    // "Auto route" for a shaped elbow or a curve with points, never a straight arrow
    expect(arrowInspectorStateOf([arrow({ route: ROUTE_STRAIGHT })])?.shaped).toBe(false);
    expect(arrowInspectorStateOf([arrow({ route: ROUTE_CURVED })])?.shaped).toBe(true);
    expect(arrowInspectorStateOf(picked.map((p) => p.fields))?.route).toBe('mixed');
  });

  it('gives a route shaped by hand back to the router, only where it has bends', () => {
    const picked = [
      { key: 'a#1', fields: arrow() },
      { key: 'a#2', fields: arrow({ bends: [] }) },
    ];

    expect(arrowInspectorEdits(picked, 'autoRoute', true)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { bends: [] } },
    ]);
    expect(arrowInspectorStateOf([arrow({ bends: [] })])?.shaped).toBe(false);
  });

  it('copies an arrow onto the copies of its bricks, its free ends and bends moved', () => {
    let n = 0;
    const [copy] = duplicateArrows(
      [{ key: 'a#1', fields: arrow() }],
      new Map([['#1', 'p9']]),
      () => `p${String((n += 1))}`,
    );

    expect(copy?.ref).toBe('a:p1');
    expect(copy?.arrow.start.brick).toBe('p9');
    expect(copy?.arrow.end).toMatchObject({ brick: null, x: 320, y: 120 });
    expect(copy?.arrow.bends).toEqual([170, 20, 170, 120]);
  });

  it('frees an end on a brick not copied where it was, moved with the copy', () => {
    const [copy] = duplicateArrows(
      [{ key: 'a#1', fields: arrow(), ends: [160, 40, 300, 100] }],
      new Map(),
      () => 'p1',
    );

    expect(copy?.arrow.start).toMatchObject({ brick: null, side: SIDE_E, x: 180, y: 60 });
    expect(copy?.arrow.bends).toEqual([170, 20, 170, 120]);
  });
});

describe('the alignment and the free text (docs/specs/free-text.md)', () => {
  const free = (changes: Partial<BrickFields> = {}): BrickFields =>
    brick({
      text: 'Titre',
      fill: 0,
      border: BORDER_NONE,
      align: ALIGN_LEFT,
      shape: SHAPE_TEXT,
      width: 43,
      height: 28,
      ...changes,
    });

  it('shows the common alignment, and whether every brick is a free text', () => {
    expect(inspectorStateOf([free()])).toMatchObject({ align: ALIGN_LEFT, texts: true });
    expect(inspectorStateOf([free(), brick()])).toMatchObject({ align: 'mixed', texts: false });
  });

  it('aligns every brick, and leaves a free text\u2019s fill, border and shape', () => {
    const picked = [
      { key: '#1', fields: free() },
      { key: '#2', fields: brick() },
    ];

    expect(inspectorEdits(picked, 'align', ALIGN_RIGHT, measure)).toEqual([
      { op: 'update', id: 1, fields: { align: ALIGN_RIGHT } },
      { op: 'update', id: 2, fields: { align: ALIGN_RIGHT } },
    ]);
    expect(inspectorEdits(picked, 'fill', 4, measure)).toEqual([
      { op: 'update', id: 2, fields: { fill: 4 } },
    ]);
    expect(inspectorEdits(picked, 'border', BORDER_THICK, measure)).toHaveLength(1);
    expect(inspectorEdits(picked, 'shape', SHAPE_DIAMOND, measure)).toHaveLength(1);
    expect(inspectorEdits(picked, 'shape', SHAPE_TEXT, measure)).toEqual([]);
  });

  it('fits a free text to its text at its new size, smaller as well as larger', () => {
    const title = { key: '#3', fields: free() };

    expect(inspectorEdits([title], 'textSize', 6, measure)).toEqual([
      {
        op: 'update',
        id: 3,
        fields: { textSize: 6, ...fitFreeText('Titre', 6, 43, false, measure) },
      },
    ]);
    const large = { key: '#3', fields: free({ textSize: 6, width: 400, height: 200 }) };
    const [smaller] = inspectorEdits([large], 'textSize', 0, measure);
    expect(smaller?.op === 'update' && smaller.fields.width).toBeLessThan(400);
  });
});

describe('inspectorEdits of icons (docs/specs/icon-library.md)', () => {
  const icon: Picked[] = [
    {
      key: '#7',
      fields: brick({
        shape: SHAPE_ICON,
        text: 'database',
        fill: 0,
        border: BORDER_NONE,
        width: 64,
        height: 64,
      }),
    },
  ];

  it('gives an icon its colour alone', () => {
    expect(inspectorEdits(icon, 'color', 2, measure)).toEqual([
      { op: 'update', id: 7, fields: { color: 2 } },
    ]);

    for (const [property, value] of [
      ['fill', 3],
      ['border', 1],
      ['textSize', 2],
      ['shape', 0],
    ] as const) {
      expect(inspectorEdits(icon, property, value, measure), property).toEqual([]);
    }
  });

  it('makes no other shape an icon', () => {
    expect(inspectorEdits([{ key: '#4', fields: brick() }], 'shape', SHAPE_ICON, measure)).toEqual(
      [],
    );
  });

  it('says every brick is an icon, its name the head', () => {
    const state = inspectorStateOf([icon[0]?.fields ?? brick()]);
    expect(state?.icons).toBe(true);
    expect(state?.name).toBe('database');
    expect(inspectorStateOf([brick()])?.icons).toBe(false);
  });
});

// The fields of the first update of some changes
const fieldsOf = (changes: readonly BrickEdit[]): Partial<BrickFields> | undefined => {
  const [first] = changes;
  return first?.op === 'update' ? first.fields : undefined;
};

describe('the font (docs/specs/typography.md)', () => {
  // JetBrains Mono's characters wider
  const faced = (text: string, face = 0): number =>
    Array.from(text).length * ((face & 3) === 2 ? 0.6 : 0.5);
  const picked = (changes: Partial<BrickFields>) => [{ key: '#1', fields: brick(changes) }];

  it('shows each common value, the defaults 0', () => {
    expect(inspectorStateOf([brick({ font: fontOf(3, 2), lineHeight: 120 })])).toMatchObject({
      fontFamily: 3,
      fontWeight: 2,
      lineHeight: 120,
    });
    expect(inspectorStateOf([brick(), brick({ font: fontOf(0, 2) })])).toMatchObject({
      fontFamily: 0,
      fontWeight: 'mixed',
      lineHeight: 0,
    });
  });

  it('sets the family and the weight apart, none where they are so already', () => {
    const bricks = picked({ font: fontOf(1, 2), handSized: true });

    expect(fontEdits(bricks, 'fontFamily', 3, faced)).toEqual([
      { op: 'update', id: 1, fields: { font: fontOf(3, 2) } },
    ]);
    expect(fontEdits(bricks, 'fontWeight', 0, faced)).toEqual([
      { op: 'update', id: 1, fields: { font: fontOf(1, 0) } },
    ]);
    expect(fontEdits(bricks, 'fontWeight', 2, faced)).toEqual([]);
    expect(fontEdits(bricks, 'lineHeight', 99, faced)).toEqual([]);
    expect(fontEdits(picked({ shape: SHAPE_IMAGE }), 'fontWeight', 3, faced)).toEqual([]);
  });

  it('grows and shrinks a box that follows its text with its line height', () => {
    const text = 'a\nb\nc\nd\ne';
    const at = (line: number): number => textHeight(text, 1, 176, faced, 0, false, 0, 0, line);
    const box = { text, height: at(0) };

    expect(fontEdits(picked(box), 'lineHeight', 200, faced)).toEqual([
      { op: 'update', id: 1, fields: { lineHeight: 200, height: at(200) } },
    ]);
    expect(fontEdits(picked(box), 'lineHeight', 100, faced)).toEqual([
      { op: 'update', id: 1, fields: { lineHeight: 100, height: at(100) } },
    ]);
    // Taller than its text needs, or sized by hand: not shrunk
    expect(fontEdits(picked({ ...box, height: 300 }), 'lineHeight', 100, faced)).toEqual([
      { op: 'update', id: 1, fields: { lineHeight: 100 } },
    ]);
    expect(fontEdits(picked({ ...box, handSized: true }), 'lineHeight', 200, faced)).toEqual([
      { op: 'update', id: 1, fields: { lineHeight: 200 } },
    ]);
    // Not below a new box's height
    expect(fontEdits(picked({ text: 'a\nb\nc', height: 84 }), 'lineHeight', 100, faced)).toEqual([
      { op: 'update', id: 1, fields: { lineHeight: 100, height: 72 } },
    ]);
  });

  it('fits a free text to its font again, and leaves a frame’s line height alone', () => {
    const free = picked({ shape: SHAPE_TEXT, text: 'Titre', width: 43, height: 28 });

    expect(fontEdits(free, 'fontFamily', 2, faced)).toEqual([
      {
        op: 'update',
        id: 1,
        fields: {
          font: fontOf(2, 0),
          ...fitFreeText('Titre', 1, 43, false, faced, false, fontOf(2, 0)),
        },
      },
    ]);
    const frame = picked({ shape: SHAPE_FRAME });
    expect(fontEdits(frame, 'lineHeight', 120, faced)).toEqual([]);
    expect(fontEdits(frame, 'fontWeight', 2, faced)).toEqual([
      { op: 'update', id: 1, fields: { font: fontOf(0, 2) } },
    ]);
  });
});

describe('the Layout section (docs/specs/inspector-figma.md, item 2)', () => {
  it('sizes each brick exactly, by hand from then on, its top-left corner kept', () => {
    const picked = [
      { key: '#1', fields: brick() },
      { key: '#2', fields: brick({ width: 200 }) },
    ];

    expect(layoutBoxEdits(picked, 'width', 120, measure)).toEqual([
      { op: 'update', id: 1, fields: { width: 120, height: 72, handSized: true } },
      { op: 'update', id: 2, fields: { width: 120, height: 72, handSized: true } },
    ]);
    expect(layoutBoxEdits(picked, 'height', 72, measure)).toEqual([]);
    expect(layoutBoxEdits(picked, 'x', 1240.4, measure)).toEqual([
      { op: 'update', id: 1, fields: { x: 1240 } },
      { op: 'update', id: 2, fields: { x: 1240 } },
    ]);
  });

  it("raises a value under the brick's least side to it, and holds it to MAX_BRICK_SIDE", () => {
    const box = [{ key: '#1', fields: brick() }];

    expect(fieldsOf(layoutBoxEdits(box, 'width', 0.2, measure))).toMatchObject({ width: 1 });
    expect(
      fieldsOf(
        layoutBoxEdits(
          [{ key: '#1', fields: brick({ shape: SHAPE_DIAMOND }) }],
          'height',
          2,
          measure,
        ),
      ),
    ).toMatchObject({ height: 2 });
    expect(fieldsOf(layoutBoxEdits(box, 'height', 99_999, measure))).toMatchObject({
      height: MAX_BRICK_SIDE,
    });
  });

  it('keeps the ratio when asked, and always for an icon', () => {
    const box = [{ key: '#1', fields: brick({ width: 200, height: 100 }) }];

    expect(fieldsOf(layoutBoxEdits(box, 'widthRatio', 300, measure))).toEqual({
      width: 300,
      height: 150,
      handSized: true,
    });
    expect(fieldsOf(layoutBoxEdits(box, 'heightRatio', 50, measure))).toMatchObject({
      width: 100,
      height: 50,
    });
    const icon = [{ key: '#2', fields: brick({ shape: SHAPE_ICON, width: 48, height: 48 }) }];
    expect(fieldsOf(layoutBoxEdits(icon, 'width', 64, measure))).toMatchObject({
      width: 64,
      height: 64,
    });
  });

  it("gives a free text the width alone, its height its lines', and Auto back", () => {
    const text = brick({ shape: SHAPE_TEXT, text: 'un deux trois', handSized: false });
    const wide = fieldsOf(layoutBoxEdits([{ key: '#1', fields: text }], 'width', 300, measure));

    expect(wide).toEqual({
      width: 300,
      height: textHeight('un deux trois', 1, 300, measure, SHAPE_TEXT, false),
      handSized: true,
    });
    expect(layoutBoxEdits([{ key: '#1', fields: text }], 'height', 300, measure)).toEqual([]);
    const byHand = { ...text, handSized: true, width: 300 };
    const fitted = fitFreeText('un deux trois', 1, 300, false, measure, false);
    expect(layoutBoxEdits([{ key: '#1', fields: byHand }], 'autoWidth', 1, measure)).toEqual([
      { op: 'update', id: 1, fields: { ...fitted, handSized: false } },
    ]);
  });

  it('leaves a stroke and a locked brick, and moves each brick to the place typed', () => {
    const picked = [
      { key: '#1', fields: brick() },
      { key: '#2', fields: brick({ x: 400 }) },
      { key: '#3', fields: brick({ shape: SHAPE_STROKE }) },
      { key: '#4', fields: brick({ locked: true }) },
    ];

    expect(
      layoutBoxEdits(picked, 'width', 300, measure).map((change) =>
        change.op === 'update' ? change.id : undefined,
      ),
    ).toEqual([1, 2]);
    expect(boxShifts(picked, 'x', 400)).toEqual([{ keys: ['#1'], dx: 300, dy: 0 }]);
    expect(boxShifts(picked, 'y', 0)).toEqual([
      { keys: ['#1'], dx: 0, dy: -200 },
      { keys: ['#2'], dx: 0, dy: -200 },
    ]);
  });
});
