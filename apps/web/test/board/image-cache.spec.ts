// The pictures' textures (docs/specs/images.md, Tests: "the texture cache's budget and order, the
// level for a zoom"): the level a size on screen needs, the downloads nearest the view's centre
// first and six at once, the nearest level loaded drawn meanwhile, and the textures least recently
// seen dropped past the budget, never one seen on the frame.
import { describe, expect, it } from 'vitest';
import {
  ImageCache,
  imageUrl,
  levelFor,
  MAX_DOWNLOADS,
  type Loaded,
} from '../../src/board/image-cache.js';

// A cache whose downloads wait until the test lets them end
function cacheOf(budget = 1000) {
  const started: { hash: string; level: number; done: (bytes: number) => void }[] = [];
  const freed: string[] = [];
  let arrived = 0;
  const cache = new ImageCache<string>(
    (hash, level) =>
      new Promise<Loaded<string>>((resolve) => {
        started.push({
          hash,
          level,
          done: (bytes) => {
            resolve({ texture: `${hash}/${String(level)}`, bytes });
          },
        });
      }),
    (texture) => {
      freed.push(texture);
    },
    () => {
      arrived += 1;
    },
    budget,
  );

  return { cache, started, freed, arrived: () => arrived };
}

// One frame wanting these pictures, at these levels and distances
function frame(
  cache: ImageCache<string>,
  wants: [string, number, number][],
): (string | undefined)[] {
  cache.begin();
  const textures = wants.map(([hash, level, priority]) => cache.want(hash, level, priority));
  cache.end();
  return textures;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('levelFor', () => {
  it('takes the smallest level at least as large as the picture on the screen', () => {
    expect(levelFor(10)).toBe(0);
    expect(levelFor(64)).toBe(0);
    expect(levelFor(65)).toBe(1);
    expect(levelFor(900)).toBe(2);
    expect(levelFor(1500)).toBe(3);
  });

  it('keeps the largest past them', () => {
    expect(levelFor(9000)).toBe(3);
  });

  it('names a level and the original', () => {
    expect(imageUrl('ab', 2)).toBe('/v1/images/ab/2');
    expect(imageUrl('ab', 'original')).toBe('/v1/images/ab/original');
  });
});

describe('ImageCache', () => {
  it('downloads the nearest pictures first, MAX_DOWNLOADS at once', () => {
    const { cache, started } = cacheOf();
    const wants: [string, number, number][] = Array.from({ length: 10 }, (_, i) => [
      `p${String(i)}`,
      1,
      10 - i,
    ]);

    expect(frame(cache, wants).every((texture) => texture === undefined)).toBe(true);
    expect(started.map((one) => one.hash)).toEqual(['p9', 'p8', 'p7', 'p6', 'p5', 'p4']);
    expect(started).toHaveLength(MAX_DOWNLOADS);
  });

  it('draws a level once loaded, and a near level meanwhile', async () => {
    const { cache, started, arrived } = cacheOf();
    frame(cache, [['a', 1, 0]]);
    started[0]?.done(10);
    await settle();

    expect(arrived()).toBe(1);
    expect(frame(cache, [['a', 1, 0]])).toEqual(['a/1']);
    // Zoomed in: level 2 is asked for, level 1 drawn until it comes
    expect(frame(cache, [['a', 2, 0]])).toEqual(['a/1']);
    expect(started.map((one) => one.level)).toEqual([1, 2]);
  });

  it('forgets a picture wanted once and no longer, before its download starts', async () => {
    const { cache, started } = cacheOf();
    const many: [string, number, number][] = Array.from({ length: 8 }, (_, i) => [
      `p${String(i)}`,
      0,
      i,
    ]);
    frame(cache, many);
    // The view moved: p6 and p7 are no longer wanted; once a download ends, q starts in its place
    frame(cache, [['q', 0, 0]]);
    started[0]?.done(10);
    await settle();
    frame(cache, [['q', 0, 0]]);

    expect(started.map((one) => one.hash)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'q']);
    // p0 loaded, p1 to p5 and q loading; p6 and p7 forgotten
    expect(cache.size).toBe(MAX_DOWNLOADS + 1);
  });

  it('drops the textures least recently seen past the budget, never one seen on the frame', async () => {
    const { cache, started, freed } = cacheOf(250);

    for (const hash of ['a', 'b', 'c']) {
      frame(cache, [[hash, 0, 0]]);
      started.at(-1)?.done(100);
      await settle();
    }

    // 300 bytes held over a budget of 250: a, seen least recently, goes; c, seen now, stays
    frame(cache, [['c', 0, 0]]);

    expect(freed).toEqual(['a/0']);
    expect(cache.bytes).toBe(200);
  });
});
