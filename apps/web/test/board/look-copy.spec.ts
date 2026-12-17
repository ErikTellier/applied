// Copy and paste a look (docs/specs/variables-and-prefabs.md, item 7): a look copied from one brick
// and put on others, each taking what it can hold, its place, size, text and lock kept.
import {
  BORDER_NONE,
  BORDER_THICK,
  SHAPE_ELLIPSE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { freeLookOf, NO_LOOK, packFreeLook } from '@applied/contracts/look';
import { copyLook, lookChanges, pasteLookEdits } from '../../src/board/look-copy.js';

const BRICK: BrickFields = {
  locked: false,
  image: '',
  x: 10,
  y: 20,
  width: 120,
  height: 60,
  fill: 1,
  border: 1,
  dashed: false,
  text: 'ab',
  textSize: 1,
  align: 0,
  shape: SHAPE_RECTANGLE,
  handSized: true,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
};

const brick = (fields: Partial<BrickFields>): BrickFields => ({ ...BRICK, ...fields });

// A source with a look in every part
const SOURCE = brick({
  fill: 3,
  color: 5,
  border: BORDER_THICK,
  dashed: true,
  borderWidth: 5,
  shadow: 77,
  font: 6,
  textPx: 32,
  lineHeight: 140,
  look: packFreeLook({ ...freeLookOf(NO_LOOK), radius: 20, opacity: 60 }),
  styleMore: 'opacity:80 spacing:4 case:upper',
  x: 900,
  text: 'source',
});

describe('copyLook and lookChanges', () => {
  it('puts every part of the look on a brick of the same kind, its place and text kept', () => {
    const changed = lookChanges(brick({}), copyLook(SOURCE));

    expect(changed).toMatchObject({
      fill: 3,
      color: 5,
      border: BORDER_THICK,
      dashed: true,
      borderWidth: 5,
      shadow: 77,
      font: 6,
      textPx: 32,
      lineHeight: 140,
      styleMore: 'opacity:80 spacing:4 case:upper',
    });
    expect(freeLookOf(changed.look ?? NO_LOOK)).toMatchObject({ radius: 20, opacity: 60 });
    expect(changed).not.toHaveProperty('x');
    expect(changed).not.toHaveProperty('text');
    expect(changed).not.toHaveProperty('shape');
  });

  it('puts on each brick what it can hold alone', () => {
    // A free text: no fill, no border; its colour and lettering
    const text = lookChanges(
      brick({ shape: SHAPE_TEXT, fill: 0, border: BORDER_NONE }),
      copyLook(SOURCE),
    );
    expect(text).toMatchObject({ color: 5, font: 6, textPx: 32 });
    expect(text).not.toHaveProperty('fill');
    expect(text).not.toHaveProperty('border');

    // A stroke: its colour, nothing of a text
    const stroke = lookChanges(
      brick({ shape: SHAPE_STROKE, fill: 0, border: BORDER_NONE, text: '', points: 'AAAA' }),
      copyLook(SOURCE),
    );
    expect(stroke).toMatchObject({ color: 5 });
    expect(stroke).not.toHaveProperty('font');

    // An ellipse: no corners, but its fill's opacity
    const ellipse = lookChanges(brick({ shape: SHAPE_ELLIPSE }), copyLook(SOURCE));
    expect(freeLookOf(ellipse.look ?? NO_LOOK).opacity).toBe(60);
    expect(freeLookOf(ellipse.look ?? NO_LOOK).radius).not.toBe(20);
  });

  it('takes away what the target had and the source has not', () => {
    const plain = copyLook(brick({}));
    const changed = lookChanges(SOURCE, plain);

    expect(changed).toMatchObject({ fill: 1, color: 0, border: 1, dashed: false, styleMore: '' });
  });
});

describe('pasteLookEdits', () => {
  it('changes every brick selected but a locked one and one that has the look already', () => {
    const look = copyLook(SOURCE);
    const edits = pasteLookEdits(
      [
        { key: '#1', fields: brick({}) },
        { key: '#2', fields: brick({ locked: true }) },
        { key: '#3', fields: SOURCE },
      ],
      look,
    );

    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ op: 'update', id: 1, fields: { fill: 3, color: 5 } });
  });
});
