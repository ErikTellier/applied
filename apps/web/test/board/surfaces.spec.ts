// A surface seen (src/board/surfaces.ts and surface-mesh.ts): where its places fall once it is turned, its axes and their
// words, how a hand turns it, its triangles, and the place under a pointer. Without a GPU, against places worked out here.
import {
  SURFACE_TURN,
  turnedSurface,
  type Surface,
  type SurfacePart,
} from '@applied/contracts/surface';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CORNER_FLOATS,
  FINER,
  meshesOf,
  placeUnder,
  placeWords,
} from '../../src/board/surface-mesh.js';
import {
  flatOf,
  frameOf,
  homeward,
  LEAST_TILT,
  MOST_FLAT,
  FLAT_FLOATS,
  netOf,
  placeAt,
  ringOf,
  surfaceIn,
  surfaceWords,
  turnedBy,
  wordsOf,
  type SeenSurface,
} from '../../src/board/surfaces.js';

const { text: FIXTURE } = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/surfaces.json', import.meta.url),
    'utf8',
  ),
) as { text: string };

const SIDE = 9;

// A surface z = f(x, y) of the box, heights from 0 to 1
function partOf(f: (x: number, y: number) => number, more: Partial<SurfacePart> = {}): SurfacePart {
  const spots = new Float32Array(3 * SIDE * SIDE);
  const faces = new Float32Array(3 * SIDE * SIDE);

  for (let at = 0; at < SIDE * SIDE; at++) {
    const [x, y] = [(at % SIDE) / (SIDE - 1), Math.floor(at / SIDE) / (SIDE - 1)];
    const z = f(x, y);
    spots.set(Number.isNaN(z) ? [NaN, NaN, NaN] : [x, y, z], 3 * at);
    faces.set([0, 0, 1], 3 * at);
  }

  return {
    color: 0,
    placed: false,
    joined: [false, false],
    side: SIDE,
    net: [0, 0, 0, 0],
    spots,
    faces,
    cuts: { edges: new Uint16Array(), shares: new Float32Array(), ends: new Float32Array() },
    name: 'f',
    ...more,
  };
}

function seenOf(
  parts: SurfacePart[],
  more: Partial<Surface> = {},
  turn = 0,
  tilt = 0.5,
): SeenSurface {
  const surface: Surface = {
    turn: [turn, tilt],
    entered: false,
    ends: [
      [-3, 3],
      [-3, 3],
      [-1, 1],
    ],
    equal: false,
    titles: ['x', 'y', 'z'],
    parts,
    ...more,
  };
  return { body: 'one', turn, tilt, entered: false, surface };
}

const at = (seen: SeenSurface, x: number, y: number, z: number): number[] => {
  const place = [0, 0, 0];
  placeAt(frameOf(seen, 360, 280), x, y, z, place);
  return place;
};

describe('a surface seen', () => {
  const flat = [partOf(() => 0.5)];

  it('from above and not turned, is a map: x to the right, y up', () => {
    const seen = seenOf(flat, {}, 0, Math.PI / 2);
    const [left = 0, down = 0] = at(seen, 0, 0, 0);
    const [right = 0, up = 0] = at(seen, 1, 1, 0);
    expect(right - left).toBeCloseTo(down - up, 6);
    expect(right).toBeGreaterThan(left);
    // Its height is not seen from there, only that it is nearer
    const [x = 0, y = 0, far = 0] = at(seen, 0, 0, 1);
    expect([x, y]).toEqual([expect.closeTo(left, 6), expect.closeTo(down, 6)]);
    expect(far).toBeLessThan(at(seen, 0, 0, 0)[2] ?? 0);
  });

  it('from the floor, shows its height alone, and what is behind is as high', () => {
    const seen = seenOf(flat, {}, 0, 0);
    expect(at(seen, 0.5, 0, 0)[1]).toBeCloseTo(at(seen, 0.5, 1, 0)[1] ?? 0, 6);
    expect((at(seen, 0.5, 0, 0)[1] ?? 0) - (at(seen, 0.5, 0, 1)[1] ?? 0)).toBeGreaterThan(50);
  });

  it('is as large however it is turned round, and stays in its place', () => {
    const scales = [0, 0.4, 1, 2.5, 4].map(
      (turn) => frameOf(seenOf(flat, {}, turn), 360, 280).scale,
    );
    expect(new Set(scales).size).toBe(1);

    for (const turn of [0, 0.7, 2, 4]) {
      for (const tilt of [LEAST_TILT, 0.52, 1.2, Math.PI / 2]) {
        for (const corner of [0, 1, 2, 3, 4, 5, 6, 7]) {
          const [x = 0, y = 0] = at(
            seenOf(flat, {}, turn, tilt),
            corner & 1,
            (corner >> 1) & 1,
            corner >> 2,
          );
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(360);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(280);
        }
      }
    }
  });

  it('has one scale on its three axes when it is placed by two letters', () => {
    const ends: Surface['ends'] = [
      [-3, 3],
      [-3, 3],
      [-1, 1],
    ];
    expect(frameOf(seenOf(flat, { equal: true, ends }), 360, 280).sides).toEqual([1, 1, 1 / 3]);
    expect(frameOf(seenOf(flat, { ends }), 360, 280).sides).toEqual([1, 1, 0.5]);
  });

  it('writes a long name whole where there is room, else cut to its block', () => {
    const name = '(2 + cos(v))·cos(u), (2 + cos(v))·sin(u), sin(v)';
    const named = (width: number, names: string[]) => {
      const seen = seenOf(names.flatMap((name) => flat.map((part) => ({ ...part, name }))));
      const words = wordsOf(seen, frameOf(seen, width, 280), false);
      return (words.at(-1)?.marks ?? []).slice(-names.length);
    };
    expect(named(500, [name])[0]?.text).toBe(name);
    const [cut] = named(300, [name]);
    expect(cut?.text).toMatch(/^\(2 \+ cos\(v\)\).*…$/u);
    expect((cut?.x ?? 0) + (cut?.text.length ?? 0) * 6.7).toBeLessThan(300);

    // Two on a line: each its half, and none over the other
    const four = named(400, [name, 'f', name, 'g']);
    expect(four.map(({ text }) => text.endsWith('…'))).toEqual([true, false, true, false]);
    expect((four[0]?.x ?? 0) + (four[0]?.text.length ?? 0) * 6.7).toBeLessThan(four[2]?.x ?? 0);
  });

  it('has its numbers and titles around it, none in a small block', () => {
    const seen = seenOf(flat, { titles: ['U (V)', 'y', 'P (W)'] }, ...SURFACE_TURN);
    const words = wordsOf(seen, frameOf(seen, 360, 280), false);
    expect(words.map(({ size, medium, italic }) => [size, medium, italic])).toEqual([
      [11, false, false],
      [12, true, true],
      [12, true, false],
    ]);
    // A letter alone is slanted; one with its unit is not, nor a name
    expect(words[1]?.marks.map(({ text }) => text)).toEqual(['y']);
    expect(words[2]?.marks.map(({ text }) => text)).toEqual(['U (V)', 'P (W)', 'f']);
    const numbers = words[0]?.marks.map(({ text }) => text) ?? [];
    expect(numbers).toEqual(expect.arrayContaining(['−3', '3', '0', '0.5', '1']));

    for (const { x, y } of words.flatMap(({ marks }) => marks)) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(360);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(280);
    }

    expect(wordsOf(seen, frameOf(seen, 150, 110))).toEqual([]);
  });

  it('keeps its numbers apart however it is turned', () => {
    for (let turn = 0; turn < 6.3; turn += 0.21) {
      for (const tilt of [LEAST_TILT, 0.52, 1, Math.PI / 2]) {
        const seen = seenOf(flat, {}, turn, tilt);
        const [numbers] = wordsOf(seen, frameOf(seen, 360, 280), false);
        const boxes = (numbers?.marks ?? []).map(({ text, x, y, anchor }) => {
          const wide = text.length * 6;
          return { left: x - anchor * wide, wide, y };
        });

        boxes.forEach((one, i) => {
          for (const other of boxes.slice(i + 1)) {
            const apart =
              Math.abs(one.y - other.y) >= 8 ||
              one.left + one.wide <= other.left + 1.5 ||
              other.left + other.wide <= one.left + 1.5;
            expect(apart, `turned ${turn.toFixed(2)}, tilted ${tilt.toFixed(2)}`).toBe(true);
          }
        });
      }
    }
  });

  it('has a floor and axes, and neither from far away', () => {
    const seen = seenOf(flat);
    const frame = frameOf(seen, 360, 280);
    const into = new Float32Array(MOST_FLAT * FLAT_FLOATS);
    const all = flatOf(seen, frame, { floor: true, axes: true, least: 1 }, into);
    expect(all).toBeLessThanOrEqual(MOST_FLAT);
    // The floor and its four sides
    expect(flatOf(seen, frame, { floor: true, axes: false, least: 1 }, into)).toBe(30);
    expect(flatOf(seen, frame, { floor: false, axes: false, least: 1 }, into)).toBe(0);
    expect(ringOf(frame).line).toMatch(/^M[\d.]+ [\d.]+L/u);
  });

  it('has its lines at the numbers of the floor', () => {
    const [first, step] = netOf(
      seenOf(flat, {
        ends: [
          [0, 12],
          [2, 10],
          [0, 80],
        ],
      }),
      0,
    );
    expect([first, step]).toEqual([expect.closeTo(0, 9), expect.closeTo(2 / 12, 9)]);
  });
});

describe('a hand on a surface', () => {
  it('turns it all around, and never sees it from below', () => {
    expect(turnedBy(0.5, 0.5, 100, 0)).toEqual([expect.closeTo(1.45, 9), 0.5]);
    expect(turnedBy(0.5, 0.5, 0, -1000)[1]).toBe(LEAST_TILT);
    expect(turnedBy(0.5, 0.5, 0, 1000)[1]).toBe(Math.PI / 2);
  });

  it('turns it back the shorter way', () => {
    const from = [2 * Math.PI - 0.1, 1] as const;
    expect(homeward(from, [0.1, 0.5], 1)).toEqual([
      expect.closeTo(2 * Math.PI + 0.1, 9),
      expect.closeTo(0.5, 9),
    ]);
    expect(homeward(from, [0.1, 0.5], 0)).toEqual([from[0], from[1]]);
  });
});

describe('its text', () => {
  const text = `${PLOT_MARK}${FIXTURE}`;

  it('is read once however it is turned', () => {
    const seen = surfaceIn(text);
    const turned = surfaceIn(`${PLOT_MARK}${turnedSurface(FIXTURE, 1.5, 1, true)}`);
    expect(seen).toBeDefined();
    expect(turned?.surface).toBe(seen?.surface);
    expect(turned?.body).toBe(seen?.body);
    expect(turned?.turn).toBeCloseTo(1.5, 2);
    expect(turned?.entered).toBe(true);
    expect(surfaceIn('A note')).toBeUndefined();
  });

  it('gives the painters its words under its title', () => {
    const all = { across: 1, down: 1, lower: 0 };
    const laid = surfaceWords(text, 360, 280, 16, all, 0);
    expect(laid?.area).toEqual({ x: 0, y: 0, width: 360, height: 280 });
    expect(laid?.words.length).toBeGreaterThan(0);
    expect(surfaceWords('A note', 360, 280, 16, all, 0)).toBeUndefined();
  });
});

describe('its triangles', () => {
  const WIDE = (SIDE - 1) * FINER + 1;

  it('go through the nodes, and round between them', () => {
    const wave = (x: number, y: number): number => 0.5 + 0.4 * Math.sin(3 * x) * Math.cos(2 * y);
    const [mesh] = meshesOf(seenOf([partOf(wave)]).surface);
    expect(mesh?.corners.length).toBe(WIDE * WIDE * CORNER_FLOATS);
    expect(mesh?.triangles.length).toBe((WIDE - 1) ** 2 * 6);
    let most = 0;

    for (let i = 0; i < WIDE * WIDE; i++) {
      const [x = 0, y = 0, z = 0] = mesh?.corners.subarray(i * CORNER_FLOATS) ?? [];
      most = Math.max(most, Math.abs(z - wave(x, y)));
    }

    // Straight between its nodes it would be 0.007 off
    expect(most).toBeLessThan(0.0015);
  });

  it('leave a hole empty, the cells around it stopped at their cuts', () => {
    // Nothing past x = 0.7: between the nodes at 0.625 and 0.75, six tenths of the way
    const edges = Uint16Array.from({ length: SIDE }, (_, row) => row * (SIDE - 1) + 5);
    const ends = new Float32Array(6 * SIDE).fill(NaN);
    edges.forEach((_, i) => {
      ends[6 * i + 2] = 0.5;
    });
    const holed = partOf((x) => (x > 0.7 ? NaN : 0.5), {
      cuts: { edges, shares: new Float32Array(SIDE).fill(0.6), ends },
    });
    const [mesh] = meshesOf(seenOf([holed]).surface);
    const across = [...(mesh?.triangles ?? [])].map(
      (corner) => mesh?.corners[corner * CORNER_FLOATS] ?? NaN,
    );
    expect(Math.max(...across)).toBeCloseTo(0.7, 5);
    expect(across.some(Number.isNaN)).toBe(false);
  });

  it('do not bridge a step', () => {
    const edges = Uint16Array.from({ length: SIDE }, (_, row) => row * (SIDE - 1) + 3);
    const ends = new Float32Array(6 * SIDE);
    edges.forEach((_, i) => {
      ends.set([NaN, NaN, 0, NaN, NaN, 1], 6 * i);
    });
    const step = partOf((x) => (x < 0.45 ? 0 : 1), {
      cuts: { edges, shares: new Float32Array(SIDE).fill(0.5), ends },
    });
    const [mesh] = meshesOf(seenOf([step]).surface);
    const { corners, triangles } = mesh ?? { corners: new Float32Array(), triangles: [] };

    for (let i = 0; i < triangles.length; i += 3) {
      const heights = [0, 1, 2].map((j) => corners[(triangles[i + j] ?? 0) * CORNER_FLOATS + 2]);
      expect(new Set(heights).size).toBe(1);
    }

    expect(new Set([...triangles].map((corner) => corners[corner * CORNER_FLOATS + 2]))).toEqual(
      new Set([0, 1]),
    );
  });

  it('know how far they are over another surface', () => {
    const [mesh] = meshesOf(seenOf([partOf((x) => x), partOf(() => 0.5)]).surface);
    const over = (corner: number): number => mesh?.corners[corner * CORNER_FLOATS + 8] ?? NaN;
    expect(over(0)).toBeCloseTo(-0.5, 6);
    expect(over((WIDE - 1) / 2)).toBeCloseTo(0, 6);
    expect(over(WIDE - 1)).toBeCloseTo(0.5, 6);
  });
});

describe('the place under a pointer', () => {
  const hill = partOf((x, y) => Math.max(0, 1 - 4 * ((x - 0.5) ** 2 + (y - 0.5) ** 2)));

  it('is the one drawn there, the nearest', () => {
    const seen = seenOf([hill], {}, 0.4, 0.5);
    const meshes = meshesOf(seen.surface);
    const frame = frameOf(seen, 360, 280);
    const [x = 0, y = 0] = at(seen, 0.5, 0.5, 1);
    const top = placeUnder(meshes, frame, x, y + 0.5);
    expect(top?.spot[0]).toBeCloseTo(0.5, 1);
    expect(top?.spot[2]).toBeGreaterThan(0.95);
    expect(top?.shares[0]).toBeCloseTo(top?.spot[0] ?? 0, 6);
    expect(placeUnder(meshes, frame, 2, 2)).toBeUndefined();
    // What it says of itself falls where the pointer is
    const [backX = 0, backY = 0] = at(seen, ...(top?.spot ?? ([0, 0, 0] as const)));
    expect(Math.hypot(backX - x, backY - y - 0.5)).toBeLessThan(0.01);
  });

  it('is said in the units of the axes', () => {
    const seen = seenOf([hill], {
      ends: [
        [0, 12],
        [2, 10],
        [0, 80],
      ],
      titles: ['U (V)', 'R (Ω)', 'P (W)'],
    });
    const place = { part: 0, spot: [2 / 3, 0.25, 0.2], shares: [2 / 3, 0.25] } as const;
    expect(placeWords(seen, place, false)).toBe('U = 8 V, R = 4 Ω, P = 16 W');
    expect(placeWords(seenOf([hill]), { ...place, spot: [0.525, 0.5, 0.75] }, true)).toBe(
      'x = 0,15 ; y = 0 ; z = 0,5',
    );
  });
});
