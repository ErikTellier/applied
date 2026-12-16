// The live layer (docs/specs/live-layer.md, criterion 5): a brick changed is drawn live, at its
// new place, with its baked copy's rank, while that copy is hidden (size zero) in its chunk;
// undone, both are back as they were. A created brick ranks after every baked one.
import type { BrickFields } from '@applied/contracts/change';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { LIVE_INSTANCE_BYTES } from '../../src/board/board-bricks.js';
import { SHAPE_DIAMOND, SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { DEFAULT_LOOK, packLook } from '@applied/contracts/look';
import {
  COLOR_OFFSET,
  FILL_OFFSET,
  INSTANCE_BYTES,
  lookAt,
  shapeAt,
} from '../../src/board/gpu-layout.js';
import {
  keyOf,
  LiveLayer,
  writeLiveInstance,
  type BakedChunk,
} from '../../src/board/live-layer.js';

const LIVE = LIVE_INSTANCE_BYTES / 4;
const CHUNK = INSTANCE_BYTES / 4;

// A loaded chunk (1, 0) of three bricks, ids 4, 9 and 12, the second at (100, 200) from its
// origin, 120 × 60
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(3 * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  floats.set([10, 20, 40, 40], 0);
  floats.set([100, 200, 120, 60], CHUNK);
  floats.set([300, 400, 50, 50], 2 * CHUNK);

  const texts = { offsets: Uint32Array.of(0, 0, 2, 2), bytes: new TextEncoder().encode('ab') };

  return {
    key: '1,0',
    cx: 1,
    cy: 0,
    instances,
    ids: Uint32Array.of(4, 9, 12),
    texts,
    order: Uint32Array.from(Uint32Array.of(4, 9, 12), (_, i) => 1_000 + i),
    byId: Uint32Array.from(Uint32Array.of(4, 9, 12), (_, i) => i),
  };
}

const fields = (x: number, y: number): BrickFields => ({
  locked: false,
  image: '',
  x,
  y,
  width: 120,
  height: 60,
  fill: 2,
  border: 1,
  dashed: false,
  text: 'Déplacée',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 5_000,
  groups: [],
  angle: 0,
});

// Instance i of a buffer of floats, `size` floats each
const instance = (floats: Float32Array, i: number, size: number): number[] =>
  Array.from(floats.subarray(i * size, (i + 1) * size));

describe('LiveLayer', () => {
  it('hides a moved brick’s baked copy and draws it live at its new place, with its rank', () => {
    const baked = chunk();
    const before = instance(new Float32Array(baked.instances), 1, CHUNK);
    const layer = new LiveLayer();
    layer.addChunk(baked);

    // Moved, keeping its order (docs/specs/stacking-order.md)
    layer.put(keyOf(9), 9, { ...fields(CHUNK_SIZE + 500, 700), order: 1_001 }, 0);

    expect(instance(new Float32Array(baked.instances), 1, CHUNK)).toEqual([
      100, 200, 0, 0, 0, 0, 0, 0,
    ]);
    expect(layer.takeChangedChunks()).toEqual(['1,0']);
    expect(layer.count).toBe(1);
    const live = instance(layer.instances, 0, LIVE);
    expect(live.slice(0, 4)).toEqual([CHUNK_SIZE + 500, 700, 120, 60]);
    // Its rank: its order, its baked copy's
    expect(live[LIVE - 1]).toBe(1_001);

    // Undone: the live brick leaves, its baked copy is back
    layer.remove(keyOf(9));

    expect(layer.count).toBe(0);
    expect(instance(new Float32Array(baked.instances), 1, CHUNK)).toEqual(before);
    expect(layer.takeChangedChunks()).toEqual(['1,0']);
  });

  it('tells when every edit is sent, those after the last sending apart', () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    layer.markSent();
    expect(layer.sent).toBe(true);

    layer.put(keyOf(9), 9, fields(500, 700), 0);
    const applied = layer.edits;
    expect(layer.sent).toBe(false);

    // The frame sends it; an edit after it is not sent yet, the one before is
    layer.markSent();
    layer.put(keyOf(9), 9, fields(600, 700), 0);

    expect(layer.sent).toBe(false);
    expect(layer.sentEdits).toBeGreaterThanOrEqual(applied);
  });

  it('ranks a created brick after every baked one, and hides a deleted one without drawing it', () => {
    const baked = chunk();
    const layer = new LiveLayer();
    layer.addChunk(baked);

    layer.put('new-1', undefined, fields(0, 0), 0);
    layer.put(keyOf(12), 12, null, 3);

    expect(layer.count).toBe(1);
    expect(instance(layer.instances, 0, LIVE)[LIVE - 1]).toBe(5_000);
    expect(instance(new Float32Array(baked.instances), 2, CHUNK).slice(2, 4)).toEqual([0, 0]);
    expect(layer.get(keyOf(12))?.seq).toBe(3);
  });

  it('hides a live brick in its chunk once that chunk arrives, ranked by its order', () => {
    const layer = new LiveLayer();
    layer.put(keyOf(4), 4, fields(10, 10), 0);

    expect(instance(layer.instances, 0, LIVE)[LIVE - 1]).toBe(5_000);

    const baked = chunk();
    layer.addChunk(baked);

    // Its rank is its own order, whatever its baked copy's (docs/specs/stacking-order.md)
    expect(instance(new Float32Array(baked.instances), 0, CHUNK).slice(2, 4)).toEqual([0, 0]);
    expect(instance(layer.instances, 0, LIVE)[LIVE - 1]).toBe(5_000);
  });

  it('gives back a baked brick’s two colours, its border’s only when it has its own (docs/specs/stroke-colour.md)', () => {
    const baked = chunk();
    const bytes = new Uint8Array(baked.instances);
    [0, 1, 2].forEach((i) => {
      bytes[i * INSTANCE_BYTES + COLOR_OFFSET] = 6;
    });
    const layer = new LiveLayer();
    layer.addChunk({ ...baked, textColors: { index: Uint32Array.of(1), color: Uint8Array.of(0) } });

    expect(layer.bakedFields(9)).toMatchObject({ color: 0, strokeColor: 6 });
    expect(layer.bakedFields(4)?.color).toBe(6);
    expect(layer.bakedFields(4)).not.toHaveProperty('strokeColor');
  });

  it('names the brick whose text is edited, its texts to build again', () => {
    const layer = new LiveLayer();
    layer.textsDirty = false;

    layer.edited = keyOf(9);
    expect(layer.edited).toBe(keyOf(9));
    expect(layer.textsDirty).toBe(true);

    layer.textsDirty = false;
    layer.edited = keyOf(9);
    expect(layer.textsDirty).toBe(false);
  });

  it('writes its bricks from the chunk of the view’s centre, and moves a slot when one leaves', () => {
    const layer = new LiveLayer();
    layer.put('a', undefined, fields(CHUNK_SIZE + 10, 20), 0);
    layer.put('b', undefined, fields(CHUNK_SIZE + 30, 40), 0);

    layer.setOrigin(CHUNK_SIZE + 1, 5);

    expect(instance(layer.instances, 0, LIVE).slice(0, 2)).toEqual([10, 20]);

    layer.remove('a');

    expect(layer.count).toBe(1);
    expect(instance(layer.instances, 0, LIVE).slice(0, 2)).toEqual([30, 40]);
  });
});

// The brick being dragged out with a shape's tool is drawn from one instance written so
// (board-renderer.ts): the shader must read its own shape and look, not a rectangle's
describe('writeLiveInstance', () => {
  it('writes the colour its border is drawn in (docs/specs/stroke-colour.md)', () => {
    const instances = new Float32Array(LIVE);
    const colorOf = (changes: Partial<BrickFields>): number | undefined => {
      writeLiveInstance(instances, 0, { ...fields(0, 0), ...changes }, { x: 0, y: 0 }, 0);

      return new Uint8Array(instances.buffer)[COLOR_OFFSET];
    };

    expect(colorOf({ color: 6 })).toBe(6);
    expect(colorOf({ color: 6, strokeColor: 0 })).toBe(0);
    expect(colorOf({ color: 6, strokeColor: null })).toBe(6);
  });

  it('writes a brick as the shader reads it: its place from the origin, shape, look and rank', () => {
    const instances = new Float32Array(LIVE);
    const look = packLook({ ...DEFAULT_LOOK, points: 2 });

    for (const shape of [SHAPE_ELLIPSE, SHAPE_DIAMOND]) {
      const brick = { ...fields(500, 300), width: 220, height: 160, shape, look, fill: 3 };
      writeLiveInstance(instances, 0, brick, { x: 500, y: 300 }, 77);
      const bytes = new Uint8Array(instances.buffer);

      expect([...instances.subarray(0, 4)]).toEqual([0, 0, 220, 160]);
      expect(shapeAt(bytes, 0)).toBe(shape);
      expect(lookAt(new Uint16Array(instances.buffer), 0)).toBe(look);
      expect(bytes[FILL_OFFSET]).toBe(3);
      expect(instances[CHUNK]).toBe(77);
    }
  });
});
