// The picture in the inspector's Fill (docs/specs/shadow-and-image-fill.md): its fit and the colour
// given back; what the inspector shows of it and of the shadows. The edits of a shadow, one effect
// among others, are effect-edits.spec.ts's.
import {
  packShadow,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  fillPictureEdits,
  isPictureProperty,
  pictureEdits,
  pictureStateOf,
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

describe('the shadow', () => {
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
    expect(isPictureProperty('imageFit')).toBe(true);
    expect(isPictureProperty('fill')).toBe(false);
  });
});
