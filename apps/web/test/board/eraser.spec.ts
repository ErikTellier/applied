// The Eraser (docs/specs/one-simple-app.md, item 32): the strokes under the pointer while it is pressed, each
// whole, a long line's pieces together, in one step; no other object, and never a locked one.
import type { BrickFields } from '@applied/contracts/change';
import { SHAPE_RECTANGLE, SHAPE_STROKE } from '@applied/contracts/brick';
import { STROKE_MEDIUM, STROKE_PEN, toBase64 } from '@applied/contracts/stroke';
import { describe, expect, it } from 'vitest';
import { eraserOf } from '../../src/board/eraser.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { keepStroke } from '../../src/board/stroke-shape.js';

const plain: BrickFields = {
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 0,
  border: 1,
  color: 0,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: SHAPE_RECTANGLE,
  handSized: false,
  points: '',
  order: 1,
  groups: [],
  angle: 0,
};

// A straight line through these points, as the Pencil keeps it
const line = (points: [number, number][], groups: number[] = []): BrickFields => {
  const [kept] = keepStroke(
    points.map(([x, y], i) => ({ x, y, pressure: undefined, time: i * 10 })),
    STROKE_MEDIUM,
    STROKE_PEN,
    1,
  );

  if (!kept) {
    throw new Error('no stroke');
  }

  const { x, y, width, height } = kept;
  return {
    ...plain,
    x,
    y,
    width,
    height,
    shape: SHAPE_STROKE,
    points: toBase64(kept.points),
    groups,
  };
};

// A board of these objects, and what its eraser did
function board(objects: Record<string, BrickFields>, kept: string[] = []) {
  const log: string[] = [];
  const live = new LiveLayer();

  for (const [key, fields] of Object.entries(objects)) {
    live.put(key, undefined, fields, 0);
  }

  const eraser = eraserOf({
    source: live,
    fieldsOf: (key) => live.get(key)?.fields ?? undefined,
    groupsOf: (key) => live.get(key)?.fields?.groups ?? [],
    inGroup: (group) => Object.keys(objects).filter((key) => objects[key]?.groups.includes(group)),
    kept: (key) => kept.includes(key),
    begin: () => log.push('begin'),
    end: () => log.push('end'),
    remove: (keys) => {
      log.push(...keys);
      keys.forEach((key) => {
        live.put(key, undefined, null, 0);
      });
    },
  });
  return { eraser, log };
}

describe('the eraser', () => {
  it('rubs out the strokes on its way, in one step, and no other object', () => {
    const { eraser, log } = board({
      box: { ...plain, x: 0, y: 0, width: 400, height: 200 },
      one: line([
        [100, 0],
        [100, 100],
      ]),
      two: line([
        [200, 0],
        [200, 100],
      ]),
      aside: line([
        [300, 0],
        [300, 40],
      ]),
    });
    eraser.press({ x: 50, y: 60 }, 1);
    // One quick move over both, and past the third beside its line
    eraser.move({ x: 250, y: 60 }, 1);
    eraser.move({ x: 350, y: 60 }, 1);
    eraser.release();
    expect(log[0]).toBe('begin');
    expect(log.slice(1, -1).toSorted()).toEqual(['one', 'two']);
    expect(log.at(-1)).toBe('end');
  });

  it('does nothing before a press, nor to a locked stroke', () => {
    const stroke = line([
      [100, 0],
      [100, 100],
    ]);
    const { eraser, log } = board({ stroke }, ['stroke']);
    eraser.move({ x: 100, y: 50 }, 1);
    eraser.release();
    expect(log).toEqual([]);
    eraser.press({ x: 100, y: 50 }, 1);
    eraser.release();
    expect(log).toEqual(['begin', 'end']);
  });

  it('takes the pieces of one long line together, not the strokes grouped with it', () => {
    const { eraser, log } = board({
      first: line(
        [
          [0, 0],
          [500, 0],
        ],
        [7],
      ),
      then: line(
        [
          [500, 0],
          [900, 300],
        ],
        [7],
      ),
      other: line(
        [
          [0, 200],
          [90, 200],
        ],
        [7],
      ),
    });
    eraser.press({ x: 100, y: 0 }, 1);
    eraser.release();
    expect(log).toEqual(['begin', 'first', 'then', 'end']);
  });
});
