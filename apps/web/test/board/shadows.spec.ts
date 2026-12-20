// The shadows' side apart from PixiJS (docs/specs/shadow-and-image-fill.md): which shapes take one
// and how far it reaches; the marks the bricks' shader reads; and the share of a picture a box spans,
// covering it or whole in it. The shadows gathered to be drawn are effects.spec.ts's.
import {
  packShadow,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { LIVE_INSTANCE_BYTES } from '../../src/board/board-bricks.js';
import {
  borderHalvesAt,
  effectFlags,
  fillFlags,
  lockedAt,
  OWN_SHADOW_FLAG,
  PICTURE_FLAG,
  shadowAt,
} from '../../src/board/gpu-layout.js';
import { pictureSpan } from '../../src/board/images.js';
import { writeLiveInstance } from '../../src/board/live-layer.js';
import { holdsShadow, SHADOW_REACH } from '../../src/board/shadows.js';

const LIVE = LIVE_INSTANCE_BYTES / 4;
const SHADOW = packShadow({ x: 0, y: 4, blur: 12, color: 254 });

const fields = (over: Partial<BrickFields>): BrickFields => ({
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

describe('the bricks that take a shadow', () => {
  it('are the boxes, notes, frames, pictures and icons, not a free text nor a stroke', () => {
    const takes = [
      SHAPE_RECTANGLE,
      SHAPE_ELLIPSE,
      SHAPE_NOTE,
      SHAPE_DIAMOND,
      SHAPE_FRAME,
      SHAPE_IMAGE,
      SHAPE_ICON,
    ];
    expect(takes.every(holdsShadow)).toBe(true);
    expect([SHAPE_TEXT, SHAPE_STROKE].some(holdsShadow)).toBe(false);
    // Its offset, its blur and its spread at their most
    expect(SHADOW_REACH).toBe(192);
  });
});

describe('the marks of the border byte', () => {
  it('say a box filled with a picture and a note with its own shadow, no other brick', () => {
    expect(fillFlags(SHAPE_RECTANGLE, false, SHADOW)).toBe(0);
    expect(fillFlags(SHAPE_NOTE, false, 0)).toBe(0);
    expect(fillFlags(SHAPE_NOTE, false, SHADOW)).toBe(OWN_SHADOW_FLAG);
    expect(fillFlags(SHAPE_DIAMOND, true, 0)).toBe(PICTURE_FLAG);
    expect(fillFlags(SHAPE_IMAGE, true, 0)).toBe(0);
  });

  it('say a body softened by its look, and a note with a shadow among its effects', () => {
    expect(effectFlags(SHAPE_RECTANGLE, false, 'effects:l,8')).toBe(PICTURE_FLAG);
    expect(effectFlags(SHAPE_RECTANGLE, false, 'effects:-l,8')).toBe(0);
    expect(effectFlags(SHAPE_IMAGE, true, 'effects:l,8')).toBe(0);
    expect(effectFlags(SHAPE_NOTE, false, 'effects:d,0,4,8,0,0,40')).toBe(OWN_SHADOW_FLAG);
    expect(effectFlags(SHAPE_RECTANGLE, false, 'effects:d,0,4,8,0,0,40')).toBe(0);
    expect(effectFlags(SHAPE_NOTE, false, undefined)).toBe(0);
  });

  it('leave the border’s width and the lock as they are read', () => {
    const live = new Float32Array(LIVE);
    const note = fields({ shape: SHAPE_NOTE, borderWidth: 24, locked: true, shadow: SHADOW });
    writeLiveInstance(live, 0, note, { x: 0, y: 0 }, 0);

    expect(borderHalvesAt(new Uint8Array(live.buffer), 0)).toBe(24);
    expect(lockedAt(new Uint8Array(live.buffer), 0)).toBe(true);
    expect(shadowAt(new Uint32Array(live.buffer), 0)).toBe(SHADOW);
  });
});

describe('pictureSpan', () => {
  it('covers the box: the picture’s longer side cropped, centred', () => {
    // A picture twice as wide as high in a square: half its width shown
    expect(pictureSpan(48, 48, 2, false)).toEqual({ x: 0.5, y: 1 });
    expect(pictureSpan(100, 50, 1, false)).toEqual({ x: 1, y: 0.5 });
  });

  it('contains it whole: the box wider or higher than it', () => {
    expect(pictureSpan(48, 48, 2, true)).toEqual({ x: 1, y: 2 });
    expect(pictureSpan(100, 50, 1, true)).toEqual({ x: 2, y: 1 });
  });

  it('fills the box while its proportions are unknown, and when they are the box’s', () => {
    expect(pictureSpan(100, 50, undefined, true)).toEqual({ x: 1, y: 1 });
    expect(pictureSpan(100, 50, 2, false)).toEqual({ x: 1, y: 1 });
  });
});
