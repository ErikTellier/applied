// The shadows' side apart from PixiJS (docs/specs/shadow-and-image-fill.md): a chunk's bricks with
// a shadow gathered alone, in the live bricks' layout, hidden and shown with them; which shapes
// take one; whether a live brick has one; the marks the bricks' shader reads; and the share of a
// picture a box spans, covering it or whole in it.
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
import type { ChunkExtras } from '@applied/contracts/chunk';
import { LIVE_INSTANCE_BYTES } from '../../src/board/board-bricks.js';
import {
  borderHalvesAt,
  fillFlags,
  INSTANCE_BYTES,
  lockedAt,
  OWN_SHADOW_FLAG,
  PICTURE_FLAG,
  shadowAt,
} from '../../src/board/gpu-layout.js';
import { pictureSpan } from '../../src/board/images.js';
import { writeLiveInstance } from '../../src/board/live-layer.js';
import {
  anyShadow,
  gatherShadows,
  holdsShadow,
  refreshShadows,
  SHADOW_REACH,
} from '../../src/board/shadows.js';

const LIVE = LIVE_INSTANCE_BYTES / 4;
const CHUNK = INSTANCE_BYTES / 4;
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

// A chunk of these bricks, as the loader gives it: the live bricks' writing without the ranks
function chunk(bricks: readonly Partial<BrickFields>[]): {
  instances: ArrayBuffer;
  order: Uint32Array;
  extras: ChunkExtras;
} {
  const live = new Float32Array(bricks.length * LIVE);
  const words = new Uint32Array(bricks.length * CHUNK);
  const index = bricks.flatMap((brick, i) => (brick.shadow === undefined ? [] : [i]));

  bricks.forEach((brick, i) => {
    writeLiveInstance(live, i, fields(brick), { x: 0, y: 0 }, i);
    words.set(new Uint32Array(live.buffer, i * LIVE * 4, CHUNK), i * CHUNK);
  });

  return {
    instances: words.buffer,
    order: Uint32Array.from(bricks, (_, i) => 1_000 + i),
    extras: {
      index: Uint32Array.from(index),
      font: new Uint8Array(index.length),
      lineHeight: new Uint8Array(index.length),
      sizing: new Uint8Array(index.length),
      fit: new Uint8Array(index.length),
      shadow: Uint32Array.from(index, (i) => bricks[i]?.shadow ?? 0),
    },
  };
}

describe('gatherShadows', () => {
  it('gathers the boxes with a shadow alone, each its instance then its rank', () => {
    const loaded = chunk([
      {},
      { x: 100, shadow: SHADOW },
      { shape: SHAPE_TEXT, shadow: SHADOW },
      { shape: SHAPE_STROKE, shadow: SHADOW },
      // Drawn by the icons' layer, from its silhouette
      { shape: SHAPE_ICON, shadow: SHADOW },
      { x: 400, shape: SHAPE_IMAGE, shadow: SHADOW },
    ]);
    const shadows = gatherShadows(loaded);

    expect([...(shadows?.index ?? [])]).toEqual([1, 5]);
    expect(shadows?.instances).toHaveLength(2 * LIVE);
    expect([shadows?.instances[0], shadows?.instances[LIVE]]).toEqual([100, 400]);
    expect([shadows?.instances[CHUNK], shadows?.instances[LIVE + CHUNK]]).toEqual([1_001, 1_005]);
    expect(new Uint32Array(shadows?.instances.buffer ?? new ArrayBuffer(0))[CHUNK - 1]).toBe(
      SHADOW,
    );
  });

  it('gives nothing for a chunk without shadows', () => {
    expect(gatherShadows(chunk([{}, {}]))).toBeUndefined();
    expect(gatherShadows({ ...chunk([{}]), extras: undefined })).toBeUndefined();
  });

  it('follows a brick the live layer hides, then shows', () => {
    const loaded = chunk([{ shadow: SHADOW }]);
    const shadows = gatherShadows(loaded);
    const floats = new Float32Array(loaded.instances);

    if (!shadows) {
      throw new Error('a shadow expected');
    }

    floats[2] = 0;
    refreshShadows(shadows, loaded.instances);
    expect(shadows.instances[2]).toBe(0);
    // Its rank kept
    expect(shadows.instances[CHUNK]).toBe(1_000);

    floats[2] = 120;
    refreshShadows(shadows, loaded.instances);
    expect(shadows.instances[2]).toBe(120);
  });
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
    // Its offset and its blur at their most
    expect(SHADOW_REACH).toBe(128);
  });

  it('are looked for among the live bricks drawn alone', () => {
    const live = new Float32Array(2 * LIVE);
    writeLiveInstance(live, 0, fields({}), { x: 0, y: 0 }, 0);
    writeLiveInstance(live, 1, fields({ shadow: SHADOW }), { x: 0, y: 0 }, 1);

    expect(anyShadow(live, 1)).toBe(false);
    expect(anyShadow(live, 2)).toBe(true);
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
