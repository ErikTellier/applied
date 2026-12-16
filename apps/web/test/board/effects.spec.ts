// The effects gathered to be drawn, apart from PixiJS (docs/specs/inspector-looks.md, step 2): what a
// look asks for; a chunk's bricks with one gathered a pass at a time, one instance a shadow, in the
// live bricks' layout, hidden and shown with them; a chunk without any has no list; the boxes whose
// background is blurred, the 8 largest on the screen, from the lowest to the highest.
import {
  packShadow,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { NO_IMAGE_INDEX } from '@applied/contracts/chunk';
import { LIVE_INSTANCE_BYTES } from '../../src/board/board-bricks.js';
import { effectsOf, SPREAD_ZERO } from '../../src/board/effect-kinds.js';
import {
  EFFECT_WORDS,
  EffectList,
  type EffectsSource,
  gatherEffects,
  GlassPicker,
  MAX_GLASS,
  refreshEffects,
} from '../../src/board/effects.js';
import {
  COLOR_OFFSET,
  FILL_OFFSET,
  INSTANCE_BYTES,
  PICTURE_FLAG,
  SHADOW_OFFSET,
  TEXT_PX_OFFSET,
} from '../../src/board/gpu-layout.js';
import { writeLiveInstance } from '../../src/board/live-layer.js';

const WORDS = INSTANCE_BYTES / 4;
const LIVE_WORDS = LIVE_INSTANCE_BYTES / 4;
const SHADOW = packShadow({ x: 0, y: 4, blur: 12, color: 254 });
const IMAGE = 'ab'.repeat(32);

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
  color: 5,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...over,
});

// A chunk of these bricks, as the loader gives it: the live bricks' writing without the ranks
function chunk(bricks: readonly Partial<BrickFields>[]): EffectsSource {
  const live = new Float32Array(bricks.length * LIVE_WORDS);
  const from = new Uint32Array(live.buffer);
  const words = new Uint32Array(bricks.length * WORDS);
  const shadowed = bricks.flatMap((brick, i) => (brick.shadow === undefined ? [] : [i]));
  const styled = bricks.flatMap((brick, i) => (brick.styleMore === undefined ? [] : [i]));

  bricks.forEach((brick, i) => {
    writeLiveInstance(live, i, fields(brick), { x: 0, y: 0 }, i);
    words.set(from.subarray(i * LIVE_WORDS, i * LIVE_WORDS + WORDS), i * WORDS);
  });

  return {
    instances: words.buffer,
    order: Uint32Array.from(bricks, (_, i) => 1_000 + i),
    extras: {
      index: Uint32Array.from(shadowed),
      shadow: Uint32Array.from(shadowed, (i) => bricks[i]?.shadow ?? 0),
    },
    parents: {
      index: Uint32Array.from(styled),
      style: styled.map((i) => bricks[i]?.styleMore ?? ''),
    },
    images: { index: Uint16Array.from(bricks, (brick) => (brick.image ? 0 : NO_IMAGE_INDEX)) },
  };
}

// The byte of an instance gathered
const byteAt = (data: Float32Array<ArrayBuffer>, n: number, offset: number): number =>
  new Uint8Array(data.buffer, data.byteOffset)[n * EFFECT_WORDS * 4 + offset] ?? -1;

describe('effectsOf', () => {
  it('gives what is shown, a kind at a time, the same object for the same text', () => {
    const text = 'effects:d,1,2,3,4,5,60;i,0,0,9,-6,7,80;-l,8;b,12';
    const drawn = effectsOf(text);

    expect(drawn).toEqual({
      drops: [{ packed: packShadow({ x: 1, y: 2, blur: 3, color: 5 }), spread: 4, opacity: 60 }],
      inners: [{ packed: packShadow({ x: 0, y: 0, blur: 9, color: 7 }), spread: -6, opacity: 80 }],
      layer: 0,
      background: 12,
    });
    expect(effectsOf(text)).toBe(drawn);
    expect(effectsOf(undefined)).toBe(effectsOf('corners:1,2,3,4'));
  });
});

describe('gatherEffects', () => {
  it('has the live bricks’ layout, then the place of the style its brick is drawn with', () => {
    expect(EFFECT_WORDS).toBe(LIVE_WORDS + 1);
    const styleMore = 'corners:24,24,0,0 effects:i,0,1,0,0,1,45';
    const loaded = chunk([{ styleMore }, { shape: SHAPE_IMAGE, image: IMAGE, styleMore }, {}]);
    const places = new Map([0, 1].map((i) => [i, 7]));
    const { inner } = gatherEffects(loaded, undefined, places);
    // A picture has no corners of its own
    expect([0, 1].map((n) => inner?.instances[n * EFFECT_WORDS + LIVE_WORDS])).toEqual([7, 0]);
  });

  it('gathers one instance a shadow, the column’s first, what it says in the free bytes', () => {
    const gathered = gatherEffects(
      chunk([
        {},
        { x: 100, shadow: SHADOW, styleMore: 'effects:d,1,2,3,-4,6,50;i,0,0,9,7,6,30;l,5' },
        { shape: SHAPE_TEXT, shadow: SHADOW },
        { shape: SHAPE_STROKE, shadow: SHADOW },
        // Drawn by the icons' layer, from its silhouette
        { shape: SHAPE_ICON, shadow: SHADOW },
        { x: 400, shape: SHAPE_IMAGE, image: IMAGE, shadow: SHADOW },
      ]),
    );
    const drops = gathered.drop;

    if (!drops) {
      throw new Error('shadows expected');
    }

    expect([...drops.index]).toEqual([1, 1, 5]);
    const { instances } = drops;
    expect([0, 1, 2].map((n) => instances[n * EFFECT_WORDS])).toEqual([100, 100, 400]);
    expect([0, 1, 2].map((n) => instances[n * EFFECT_WORDS + WORDS])).toEqual([
      1_001, 1_001, 1_005,
    ]);
    const words = new Uint32Array(instances.buffer);
    expect([0, 1].map((n) => words[n * EFFECT_WORDS + SHADOW_OFFSET / 4])).toEqual([
      SHADOW,
      packShadow({ x: 1, y: 2, blur: 3, color: 6 }),
    ]);
    expect([0, 1].map((n) => byteAt(instances, n, FILL_OFFSET) - SPREAD_ZERO)).toEqual([0, -4]);
    expect([0, 1].map((n) => byteAt(instances, n, COLOR_OFFSET))).toEqual([100, 50]);
    // Their brick's edge is softened, and they with it
    expect([0, 1, 2].map((n) => byteAt(instances, n, TEXT_PX_OFFSET))).toEqual([5, 5, 0]);
    expect([...(gathered.inner?.index ?? [])]).toEqual([1]);
    expect([...(gathered.soft?.index ?? [])]).toEqual([1]);
    expect(gathered.glass).toBeUndefined();
  });

  it('gives nothing for a chunk without effects', () => {
    expect(gatherEffects(chunk([{}, { styleMore: 'lines:2' }]))).toEqual({});
    expect(gatherEffects({ ...chunk([{}]), extras: undefined, parents: undefined })).toEqual({});
  });

  it('softens no box filled with a picture', () => {
    const gathered = gatherEffects(chunk([{ image: IMAGE, styleMore: 'effects:l,8;b,4' }]));
    expect(gathered.soft).toBeUndefined();
    expect(gathered.glass?.index).toHaveLength(1);
  });

  it('marks a softened body for its chunk’s mesh to leave it out', () => {
    const { instances } = chunk([{ styleMore: 'effects:l,8' }, {}]);
    const marks = new Uint8Array(instances);
    const border = (i: number): number => marks[i * INSTANCE_BYTES + TEXT_PX_OFFSET - 1] ?? 0;
    expect(border(0) & PICTURE_FLAG).toBe(PICTURE_FLAG);
    expect(border(1) & PICTURE_FLAG).toBe(0);
  });

  it('follows a brick the live layer hides, then shows', () => {
    const loaded = chunk([{ shadow: SHADOW }]);
    const shadows = gatherEffects(loaded).drop;
    const floats = new Float32Array(loaded.instances);

    if (!shadows) {
      throw new Error('a shadow expected');
    }

    floats[2] = 0;
    refreshEffects(shadows, loaded.instances);
    expect(shadows.instances[2]).toBe(0);
    // Its rank kept
    expect(shadows.instances[WORDS]).toBe(1_000);

    floats[2] = 120;
    refreshEffects(shadows, loaded.instances);
    expect(shadows.instances[2]).toBe(120);
  });
});

describe('GlassPicker', () => {
  const pick = (
    bricks: readonly Partial<BrickFields>[],
    { scale = 1, alpha = 0, fade = 1 }: { scale?: number; alpha?: number; fade?: number } = {},
  ): GlassPicker => {
    const picker = new GlassPicker();
    const glass = gatherEffects(chunk(bricks)).glass;
    picker.begin(0, 0, scale, 1_000, 800);

    if (glass) {
      picker.offer(
        glass.instances,
        glass.index.length,
        0,
        0,
        () => alpha,
        () => fade,
      );
    }

    picker.end();
    return picker;
  };
  const ranks = (picker: GlassPicker): number[] =>
    picker.picked.slice(0, picker.count).map(({ rank }) => rank);
  const blurred = (over: Partial<BrickFields>): Partial<BrickFields> => ({
    styleMore: 'effects:b,10',
    ...over,
  });

  it('keeps the 8 largest, in their order', () => {
    const bricks = Array.from({ length: MAX_GLASS + 2 }, (_, i) =>
      blurred({ width: 30 + ((i * 7) % 10) * 10, height: 40 }),
    );
    // The two narrowest, 30 and 40, are the first and the fourth
    expect(ranks(pick(bricks))).toEqual([1_001, 1_002, 1_004, 1_005, 1_006, 1_007, 1_008, 1_009]);
  });

  it('leaves out a box too small, off the screen, or under an opaque fill', () => {
    expect(pick([blurred({ height: 60 })], { scale: 0.39 }).count).toBe(0);
    expect(pick([blurred({ height: 60 })], { scale: 0.41 }).count).toBe(1);
    expect(pick([blurred({ x: 600 })]).count).toBe(0);
    expect(pick([blurred({})], { alpha: 255 }).count).toBe(0);
    // Its edge softened, or itself faded: seen through whatever its fill
    expect(pick([blurred({ styleMore: 'effects:l,4;b,10' })], { alpha: 255 }).count).toBe(1);
    expect(pick([blurred({})], { alpha: 255, fade: 0.4 }).count).toBe(1);
  });

  it('says where each is on the screen, held to it, and its blur there', () => {
    const picker = pick([blurred({ x: -20, y: 100 })], { scale: 2 });
    expect(picker.picked[0]).toMatchObject({
      left: 460,
      right: 700,
      top: 600,
      bottom: 720,
      blur: 20,
    });
    expect(pick([blurred({ x: 470 })]).picked[0]).toMatchObject({ left: 970, right: 1_000 });
  });
});

describe('EffectList', () => {
  it('grows, then keeps its room from one frame to the next', () => {
    const list = new EffectList(1);
    const from = new Uint32Array(WORDS);
    const add = (): void => {
      list.gather('drop', from, 0, 7, 0, SHAPE_RECTANGLE, false, SHADOW, undefined);
    };
    add();
    add();
    add();
    const { data } = list;
    expect(list.count).toBe(3);
    list.reset();
    add();
    expect(list.count).toBe(1);
    expect(list.data).toBe(data);
  });
});
