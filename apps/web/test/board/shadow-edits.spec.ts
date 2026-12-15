// The inspector's Shadow section and the picture in its Fill (docs/specs/shadow-and-image-fill.md):
// a preset for every brick that takes a shadow, each setting alone changed, the colour's opacity
// kept or set, none any more; a box's picture, its fit and the colour given back; what the
// inspector shows of each.
import {
  NO_SHADOW,
  packShadow,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
  unpackShadow,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  FIRST_PRESET,
  fillPictureEdits,
  isPictureProperty,
  isShadowProperty,
  pictureEdits,
  pictureStateOf,
  shadowColours,
  shadowEdits,
  shadowStateOf,
} from '../../src/board/shadow-edits.js';

const HASH = 'ab'.repeat(32);
const SHADOW = packShadow({ x: 2, y: 4, blur: 12, color: 9 });

const fields = (over: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 120,
  height: 60,
  fill: 2,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: SHAPE_RECTANGLE,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...over,
});
const picked = (...bricks: Partial<BrickFields>[]) =>
  bricks.map((brick, i) => ({ key: `#${String(i + 1)}`, fields: fields(brick) }));

// Paint 9 is the ink at 15 %, 6 an opaque red, 10 a blue at 50 %
const colour = (paint: number): number =>
  ({ 9: 0x1d212626, 6: 0xc0392bff, 10: 0x3366d680 })[paint] ?? 0xff;

describe('the shadow', () => {
  it('is a preset’s for every brick that takes one, its colour to number first', () => {
    const bricks = picked({}, { shape: SHAPE_TEXT }, { shape: SHAPE_NOTE, shadow: SHADOW });
    const colours = shadowColours(bricks, 'shadowPreset', FIRST_PRESET, colour);
    expect([...colours]).toEqual([
      ['#1', 0x1d212626],
      ['#3', 0x1d212626],
    ]);

    const edits = shadowEdits(
      bricks,
      'shadowPreset',
      FIRST_PRESET,
      new Map([
        ['#1', 9],
        ['#3', 9],
      ]),
    );
    const medium = packShadow({ x: 0, y: 4, blur: 12, color: 9 });
    expect(edits).toEqual([
      { op: 'update', id: 1, fields: { shadow: medium } },
      { op: 'update', id: 3, fields: { shadow: medium } },
    ]);
  });

  it('has its offsets and its blur set one at a time, where there is one', () => {
    const bricks = picked({ shadow: SHADOW }, {});
    const after = (property: 'shadowX' | 'shadowY' | 'shadowBlur', value: number) =>
      shadowEdits(bricks, property, value).map((edit) =>
        unpackShadow(('fields' in edit ? edit.fields.shadow : undefined) ?? 0),
      );

    expect(after('shadowX', -64)).toEqual([{ x: -64, y: 4, blur: 12, color: 9 }]);
    expect(after('shadowY', 63)).toEqual([{ x: 2, y: 63, blur: 12, color: 9 }]);
    expect(after('shadowBlur', 0)).toEqual([{ x: 2, y: 4, blur: 0, color: 9 }]);
    // The value it has: nothing to do
    expect(after('shadowBlur', 12)).toEqual([]);
  });

  it('keeps its opacity under an opaque colour, takes that of one seen through', () => {
    const bricks = picked({ shadow: SHADOW });
    expect(shadowColours(bricks, 'shadowColor', 6, colour).get('#1')).toBe(0xc0392b26);
    expect(shadowColours(bricks, 'shadowColor', 10, colour).get('#1')).toBe(0x3366d680);
    expect(shadowColours(bricks, 'shadowOpacity', 50, colour).get('#1')).toBe(0x1d212680);
    expect(shadowColours(bricks, 'shadowX', 5, colour).size).toBe(0);
    expect(shadowEdits(bricks, 'shadowOpacity', 50, new Map([['#1', 11]]))).toEqual([
      {
        op: 'update',
        id: 1,
        fields: { shadow: packShadow({ x: 2, y: 4, blur: 12, color: 11 }) },
      },
    ]);
  });

  it('is taken away', () => {
    expect(shadowEdits(picked({ shadow: SHADOW }, {}), 'shadowNone', 1)).toEqual([
      { op: 'update', id: 1, fields: { shadow: NO_SHADOW } },
    ]);
  });

  it('shows what the bricks that have one share, none where none has', () => {
    expect(shadowStateOf([fields({ shape: SHAPE_TEXT })])).toBeUndefined();
    expect(shadowStateOf([fields()])?.none).toBe(true);

    const other = packShadow({ x: 2, y: 8, blur: 12, color: 9 });
    expect(
      shadowStateOf([fields({ shadow: SHADOW }), fields({ shadow: other }), fields()]),
    ).toEqual({ none: false, x: 2, y: 'mixed', blur: 12, color: 9 });
  });
});

describe('the picture of a box', () => {
  it('fills the unlocked boxes that do not have it, and no other brick', () => {
    const bricks = picked({}, { locked: true }, { image: HASH }, { shape: SHAPE_NOTE });
    expect(fillPictureEdits(bricks, HASH)).toEqual([
      { op: 'update', id: 1, fields: { image: HASH } },
    ]);
  });

  it('is fitted, and taken away with its fit', () => {
    const bricks = picked({ image: HASH }, { image: HASH, imageFit: 1 }, {});
    expect(pictureEdits(bricks, 'imageFit', 1)).toEqual([
      { op: 'update', id: 1, fields: { imageFit: 1 } },
    ]);
    expect(pictureEdits(bricks, 'imageNone', 1)).toEqual([
      { op: 'update', id: 1, fields: { image: '', imageFit: 0 } },
      { op: 'update', id: 2, fields: { image: '', imageFit: 0 } },
    ]);
  });

  it('shows for boxes alone, mixed when some have none', () => {
    const filled = fields({ image: HASH, imageFit: 1 });
    expect(pictureStateOf([fields()])).toBeUndefined();
    expect(pictureStateOf([filled, fields({ shape: SHAPE_NOTE })])).toBeUndefined();
    expect(pictureStateOf([filled])).toEqual({ hash: HASH, fit: 1 });
    expect(pictureStateOf([filled, fields({ shape: SHAPE_ELLIPSE })])).toEqual({
      hash: 'mixed',
      fit: 1,
    });
  });
});

describe('the properties', () => {
  it('are told apart from the inspector’s others', () => {
    expect(isShadowProperty('shadowBlur')).toBe(true);
    expect(isShadowProperty('imageFit')).toBe(false);
    expect(isPictureProperty('imageFit')).toBe(true);
    expect(isPictureProperty('fill')).toBe(false);
  });
});
