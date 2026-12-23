// A plot3d seen from where it is turned (docs/specs/plots-and-algebra.md, item 15c, "folded paper"): where each place of its
// box falls in its block, its floor, its axes and their numbers, and how a hand turns it. In board units from the
// top-left corner of its place, apart from PixiJS, so it is unit tested without a GPU: board-surfaces.ts draws it, the
// texts' two painters its words. No perspective: two equal steps are as long wherever they are.
import { PLOT_MARK } from '@applied/contracts/rich-text';
import {
  isEntered,
  readSurface,
  SURFACE_HEAD,
  SURFACE_MARK,
  turnOf,
  type Surface,
} from '@applied/contracts/surface';
import {
  NUMBER_SIZE,
  plotAreaOf,
  shortened,
  ticksOf,
  valueWords,
  type PlotArea,
  type PlotMark,
  type PlotWords,
} from './plots.js';

/** The colours of each surface from its lowest place to its highest, red, green and blue: blue, orange, green, violet
 * (surface_paint.rs has the same). */
export const RAMPS: readonly (readonly (readonly [number, number, number])[])[] = [
  [
    [222, 233, 252],
    [143, 175, 238],
    [51, 102, 214],
    [24, 52, 130],
  ],
  [
    [253, 229, 214],
    [246, 172, 122],
    [232, 89, 12],
    [134, 46, 4],
  ],
  [
    [219, 242, 227],
    [134, 203, 161],
    [47, 158, 91],
    [20, 88, 48],
  ],
  [
    [234, 228, 253],
    [176, 154, 241],
    [112, 72, 232],
    [62, 34, 142],
  ],
];

/** The most parts between two numbers of the floor (surface_paint.rs has the same). */
const FLOOR_NUMBERS = 7;

// The least place that has numbers around its surface, in board units
const NUMBERED_WIDTH = 200;
const NUMBERED_HEIGHT = 150;
// The room left beside a surface and over it, for them or without them, and under the ring when it is entered
const BESIDE = 36;
const OVER = 27;
const OVER_ENTERED = 34;
const BARE = 4;
// How far the floor and the ring around it reach, in halves of its side
const REACH = 1.42;
const REACH_ENTERED = 1.72;
const RING = 1.66;
// The least room between the near side of the floor and the ring, for the numbers there, in board units
const RING_CLEAR = 40;
/** How far round the ring goes on each side, in radians. */
const RING_HALF = 1.05;
const RING_PARTS = 40;

// A number's mark on an axis, and the room between it and the number
const TICK = 4;
const TITLE_SIZE = 12;
// The least a number has of its axis, and between two of the upright one
const LEAST_GAP = 14;
const ROOM_UP = 16;
const MOST_UP = 5;

/** The least a surface is tilted, in radians: seen from the floor's level, it would be a line. */
export const LEAST_TILT = 0.09;
const MOST_TILT = Math.PI / 2;
// How much a pixel drawn turns and tilts it
const TURN_PX = 0.0095;
const TILT_PX = 0.008;

const INK = [0x1d, 0x21, 0x28] as const;
const FLOOR = [0xf0, 0xf2, 0xf4] as const;
const FLOOR_EDGE = [0xd5, 0xd9, 0xdf] as const;

/** A surface as a block's text holds it: what does not change with its turn, the text apart, and the turn. */
export interface SeenSurface {
  /** Its text after its turn: the same for the same surface however it is turned. */
  body: string;
  turn: number;
  tilt: number;
  entered: boolean;
  surface: Surface;
}

const SURFACES = new Map<string, Surface | undefined>();
const MOST_READ = 100;

/**
 * surfaceIn
 *
 * Args:    text: a rich brick's text
 * Returns: the plot3d it holds, its surfaces read once however it is turned; undefined for none
 */
export function surfaceIn(text: string): SeenSurface | undefined {
  const at = text.indexOf(PLOT_MARK + SURFACE_MARK);

  if (at < 0) {
    return undefined;
  }

  const end = text.indexOf('\n', at);
  const line = text.slice(at + 1, end < 0 ? undefined : end);
  const body = line.slice(SURFACE_HEAD);

  if (!SURFACES.has(body)) {
    if (SURFACES.size >= MOST_READ) {
      SURFACES.clear();
    }

    SURFACES.set(body, readSurface(line));
  }

  const surface = SURFACES.get(body);
  const [turn, tilt] = turnOf(line);
  return surface && { body, turn, tilt, entered: isEntered(line), surface };
}

/**
 * Frame
 *
 * Usage:  how a surface is seen in its place: the place's sides, the middle of the box in it and its scale, the box's half
 *         sides, the turn's and the tilt's sines and cosines, and whether there are numbers around it.
 */
export interface Frame {
  width: number;
  height: number;
  middleX: number;
  middleY: number;
  scale: number;
  sides: readonly [number, number, number];
  turn: readonly [sine: number, cosine: number];
  tilt: readonly [sine: number, cosine: number];
  numbered: boolean;
}

/**
 * frameOf
 *
 * Args:    seen: a surface; width, height: its place's sides
 * Returns: how it is seen there: as large as it can be however it is turned round, so that it does not breathe as it turns
 */
export function frameOf(
  { surface, turn, tilt, entered }: SeenSurface,
  width: number,
  height: number,
): Frame {
  const [x, y, z] = surface.ends.map(([from, to]) => to - from) as [number, number, number];
  const wide = Math.max(x, y);
  // The height of f(x, y) fills the block; what is placed by two letters has one scale
  const sides: [number, number, number] = surface.equal
    ? [x / wide, y / wide, z / wide]
    : [1, 1, 0.5];
  const [sine, cosine] = [Math.sin(tilt), Math.cos(tilt)];
  const numbered = width >= NUMBERED_WIDTH && height >= NUMBERED_HEIGHT;
  const beside = numbered ? BESIDE : BARE;
  const over = numbered ? (entered ? OVER_ENTERED : OVER) : BARE;
  const round = (entered ? REACH_ENTERED : REACH) * (Math.hypot(sides[0], sides[1]) / Math.SQRT2);

  return {
    width,
    height,
    middleX: width / 2,
    middleY: height / 2 + (numbered ? 3 : 0),
    scale: Math.max(
      Math.min(
        (width / 2 - beside) / round,
        (height / 2 - over) / (round * sine + sides[2] * cosine),
      ),
      0,
    ),
    sides,
    turn: [Math.sin(turn), Math.cos(turn)],
    tilt: [sine, cosine],
    numbered,
  };
}

/**
 * placeAt
 *
 * Args:    frame; x, y, z: a place as shares of the box's sides; into, at: where it is written
 * Purpose: across and down in the surface's place, then how far it is, the nearest the least
 */
export function placeAt(
  { middleX, middleY, scale, sides, turn, tilt }: Frame,
  x: number,
  y: number,
  z: number,
  into: Float32Array | number[],
  at = 0,
): void {
  const px = (x * 2 - 1) * sides[0];
  const py = (y * 2 - 1) * sides[1];
  const pz = (z * 2 - 1) * sides[2];
  const deep = px * turn[0] + py * turn[1];
  into[at] = middleX + scale * (px * turn[1] - py * turn[0]);
  into[at + 1] = middleY - scale * (pz * tilt[1] + deep * tilt[0]);
  into[at + 2] = deep * tilt[1] - pz * tilt[0];
}

type Point = readonly [x: number, y: number];

function pointOf(frame: Frame, x: number, y: number, z: number): Point {
  const place = [0, 0, 0];
  placeAt(frame, x, y, z, place);
  return [place[0] ?? 0, place[1] ?? 0];
}

// About how wide words are: the painters measure them, this only finds them room
const widthOf = (text: string, size = NUMBER_SIZE): number => text.length * size * 0.56;

// An axis: from where to where, which way is out, and its numbers, each at its share
interface Axis {
  from: Point;
  to: Point;
  out: Point;
  title: string;
  numbers: { share: number; text: string }[];
}

function numbersOf(
  [from, to]: readonly [number, number],
  most: number,
  comma: boolean | undefined,
): Axis['numbers'] {
  const { first, step, count } = ticksOf(from, to, most);
  return Array.from({ length: Math.max(count, 0) }, (_, i) => {
    const value = first + i * step;
    return { share: (value - from) / (to - from), text: valueWords(value, step, comma) };
  });
}

// The two axes of the floor stand on its two near sides, the upright one at its corner the furthest to the left
function axesOf(seen: SeenSurface, frame: Frame, comma?: boolean): [Axis, Axis, Axis] {
  const { ends, titles } = seen.surface;
  const [sine, cosine] = frame.turn;
  const nearY = cosine > 0 ? 0 : 1;
  const nearX = sine > 0 ? 0 : 1;
  const middle = pointOf(frame, 0.5, 0.5, 0);
  const out = (x: number, y: number): Point => {
    const [px, py] = pointOf(frame, x, y, 0);
    const [dx, dy] = [px - middle[0], py - middle[1]];
    const long = Math.hypot(dx, dy) || 1;
    return [dx / long, dy / long];
  };
  const up = 2 * frame.sides[2] * frame.scale * frame.tilt[1];
  const cornerX = cosine > 0 ? 0 : 1;
  const cornerY = sine > 0 ? 1 : 0;

  return [
    {
      from: pointOf(frame, 0, nearY, 0),
      to: pointOf(frame, 1, nearY, 0),
      out: out(0.5, nearY),
      title: titles[0],
      numbers: numbersOf(ends[0], FLOOR_NUMBERS, comma),
    },
    {
      from: pointOf(frame, nearX, 0, 0),
      to: pointOf(frame, nearX, 1, 0),
      out: out(nearX, 0.5),
      title: titles[1],
      numbers: numbersOf(ends[1], FLOOR_NUMBERS, comma),
    },
    {
      from: pointOf(frame, cornerX, cornerY, 0),
      to: pointOf(frame, cornerX, cornerY, 1),
      out: [-1, 0],
      title: titles[2],
      numbers:
        up < ROOM_UP ? [] : numbersOf(ends[2], Math.min(Math.floor(up / ROOM_UP), MOST_UP), comma),
    },
  ];
}

const along = ({ from, to }: Axis, share: number): Point => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
];

/**
 * wordsOf
 *
 * Args:    seen: a surface; frame: how it is seen; comma: whether its numbers have one, this PC's way when left out
 * Returns: its words, each where it stands; none for a small one
 */
export function wordsOf(seen: SeenSurface, frame: Frame, comma?: boolean): PlotWords[] {
  if (!frame.numbered) {
    return [];
  }

  const numbers: PlotMark[] = [];
  const letters: PlotMark[] = [];
  const titles: PlotMark[] = [];
  const axes = axesOf(seen, frame, comma);
  const upright = axes[2];
  const titled = (title: string): PlotMark[] => (title.includes('(') ? titles : letters);

  for (const axis of axes.slice(0, 2)) {
    const { out, title } = axis;
    const first = along(axis, 0);
    const last = along(axis, 1);
    const step = (axis.numbers[1]?.share ?? 1) - (axis.numbers[0]?.share ?? 0);
    const gap = Math.hypot(last[0] - first[0], last[1] - first[1]) * step;
    const widest = Math.max(...axis.numbers.map(({ text }) => widthOf(text)), 0);
    // As many left out as it takes for each to have its room, along the axis's own slope
    const flat =
      Math.abs(last[0] - first[0]) / (Math.hypot(last[0] - first[0], last[1] - first[1]) || 1);
    const wanted = Math.max(LEAST_GAP, flat * (widest + 5));
    const skip = [1, 2, 5, 10].find((one) => gap * one >= wanted) ?? Infinity;
    // A word's middle stands far enough for the word not to touch what is behind it
    const away = (wide: number): number =>
      TICK + 3 + (Math.abs(out[0]) * wide) / 2 + (Math.abs(out[1]) * NUMBER_SIZE) / 2;

    axis.numbers.forEach(({ share, text }, i) => {
      const [x, y] = along(axis, share);
      const far = away(widthOf(text));
      const [atX, atY] = [x + out[0] * far, y + out[1] * far];
      // Not on the upright axis's own numbers, at its foot
      const besideX = atX - upright.from[0];
      const meets = besideX > -26 && besideX < 6 && Math.abs(atY - upright.from[1] + 2) < 13;

      if (i % skip === 0 && !meets) {
        numbers.push({ text, x: atX, y: atY, anchor: 0.5 });
      }
    });

    const middle = along(axis, 0.5);
    const wide = widthOf(title, TITLE_SIZE);
    const far = away(widest) + 2 + (Math.abs(out[0]) * (widest + wide)) / 2 + Math.abs(out[1]) * 13;
    titled(title).push({
      text: title,
      x: middle[0] + out[0] * far,
      y: middle[1] + out[1] * far,
      anchor: 0.5,
    });
  }

  upright.numbers.forEach(({ share, text }, i) => {
    const [x, y] = along(upright, share);

    // Seen from low, its foot is among the numbers of the floor
    if (i > 0 || frame.tilt[0] > 0.295) {
      numbers.push({ text, x: x - TICK - 3, y: y - (i > 0 ? 0 : 2), anchor: 1 });
    }
  });

  const top = upright.to;
  const wide = widthOf(upright.title, TITLE_SIZE);
  titled(upright.title).push({
    text: upright.title,
    x: Math.max(top[0] + (upright.title.includes('(') ? 6 : 0), wide / 2 + 4),
    y: top[1] - 13,
    anchor: 0.5,
  });
  const names = seen.surface.parts.map(({ name }, i): PlotMark => {
    const [x, y] = nameAt(seen, frame, i);
    return {
      text: shortened(name, nameRoom(seen, frame), TITLE_SIZE),
      x: x + SWATCH.width + 6,
      y,
      anchor: 0,
    };
  });

  return [
    { size: NUMBER_SIZE, medium: false, italic: false, marks: numbers },
    { size: TITLE_SIZE, medium: true, italic: true, marks: letters },
    { size: TITLE_SIZE, medium: true, italic: false, marks: [...titles, ...names] },
  ].filter(({ marks }) => marks.length > 0);
}

/**
 * surfaceWords
 *
 * Args:    text, place: as plotAreaOf's
 * Returns: the surface's place in its block and its words, for the texts' painters; undefined for a text that holds none
 */
export function surfaceWords(
  text: string,
  ...place: Parameters<typeof plotAreaOf> extends [string, ...infer Rest] ? Rest : never
): { area: PlotArea; words: PlotWords[] } | undefined {
  const seen = surfaceIn(text);

  if (!seen) {
    return undefined;
  }

  const area = plotAreaOf(text, ...place);
  return { area, words: wordsOf(seen, frameOf(seen, area.width, area.height)) };
}

// The colours before a surface's name
const SWATCH = { x: 12, width: 22, height: 5 } as const;

// How wide a surface's name may be: all there is beside its colour, or half of it with two of them on a line, unless
// they all go in
function nameRoom({ surface }: SeenSurface, { width }: Frame): number {
  const lead = SWATCH.x + SWATCH.width + 6;
  const wide = (nths: number[]): number =>
    Math.max(...nths.map((nth) => widthOf(surface.parts[nth]?.name ?? '', TITLE_SIZE)), 0);

  if (surface.parts.length < 3) {
    return width - lead - 6;
  }

  const [ones, others] = [wide([0, 1]), wide([2, 3])];
  return Math.max(width / 2, lead + Math.max(ones, others) + 18) + lead + others + 6 <= width
    ? // A hair more, so that rounding cuts nothing
      Math.max(ones, others) + 1
    : width / 2 - lead - 6;
}

// Where a surface's colours start: two lines of them, over the upright axis, then a second column
function nameAt(seen: SeenSurface, frame: Frame, nth: number): Point {
  const { surface } = seen;
  const { width } = frame;
  const names = Math.max(...surface.parts.map(({ name }) => widthOf(name, TITLE_SIZE)));
  const widest = Math.min(names, nameRoom(seen, frame));
  const beside = Math.max(width / 2, SWATCH.x + SWATCH.width + widest + 24);
  return [SWATCH.x + (nth > 1 ? beside - SWATCH.x : 0), 14 + (nth % 2) * 17];
}

/** The numbers of a corner of the flat shapes: across, down, how far (0 the nearest), then red, green and blue. */
export const FLAT_FLOATS = 6;

/** The most corners the flat shapes take: the floor, its sides, the axes, their marks, and the names' colours. */
export const MOST_FLAT = 6 * 64;

/**
 * flatOf
 *
 * Args:    seen: a surface; frame: how it is seen; floor, axes: whether they are drawn, a surface seen from far having
 *          none; least: the thinnest line, in board units; into: MOST_FLAT corners at least
 * Returns: how many corners were written, three a triangle: all that is drawn around the surface but its words
 */
export function flatOf(
  seen: SeenSurface,
  frame: Frame,
  { floor, axes, least }: { floor: boolean; axes: boolean; least: number },
  into: Float32Array,
): number {
  let at = 0;
  const corner = ([x, y]: Point, far: number, color: readonly number[]): void => {
    if (at + FLAT_FLOATS <= into.length) {
      into[at] = x;
      into[at + 1] = y;
      into[at + 2] = far;
      into[at + 3] = (color[0] ?? 0) / 255;
      into[at + 4] = (color[1] ?? 0) / 255;
      into[at + 5] = (color[2] ?? 0) / 255;
      at += FLAT_FLOATS;
    }
  };
  const four = (
    [a, b, c, d]: readonly [Point, Point, Point, Point],
    far: number,
    from: readonly number[],
    to = from,
  ): void => {
    corner(a, far, from);
    corner(b, far, to);
    corner(c, far, to);
    corner(a, far, from);
    corner(c, far, to);
    corner(d, far, from);
  };
  // A line, half its width longer at each end, so that two of them meet
  const line = (a: Point, b: Point, wide: number, far: number, color: readonly number[]): void => {
    const width = Math.max(wide, least);
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [x, y] = [((b[0] - a[0]) / long) * (width / 2), ((b[1] - a[1]) / long) * (width / 2)];
    four(
      [
        [a[0] - x - y, a[1] - y + x],
        [b[0] + x - y, b[1] + y + x],
        [b[0] + x + y, b[1] + y - x],
        [a[0] - x + y, a[1] - y - x],
      ],
      far,
      color,
    );
  };

  if (floor) {
    const sides = [
      pointOf(frame, 0, 0, 0),
      pointOf(frame, 1, 0, 0),
      pointOf(frame, 1, 1, 0),
      pointOf(frame, 0, 1, 0),
    ] as const;
    four(sides, 1, FLOOR);
    sides.forEach((from, i) => {
      line(from, sides[(i + 1) % 4] ?? from, 1, 0.99, FLOOR_EDGE);
    });
  }

  if (axes) {
    for (const axis of axesOf(seen, frame)) {
      line(axis.from, axis.to, 1.5, 0.98, INK);

      for (const { share } of axis.numbers) {
        const [x, y] = along(axis, share);
        line([x, y], [x + axis.out[0] * TICK, y + axis.out[1] * TICK], 1, 0.98, INK);
      }
    }

    seen.surface.parts.forEach(({ color }, nth) => {
      const ramp = RAMPS[color % RAMPS.length] ?? [];
      const [start, middle] = nameAt(seen, frame, nth);
      const [top, bottom] = [middle - SWATCH.height / 2, middle + SWATCH.height / 2];

      for (let i = 0; i < 3; i++) {
        const [left, right] = [i, i + 1].map((one) => start + (one * SWATCH.width) / 3) as [
          number,
          number,
        ];
        four(
          [
            [left, top],
            [right, top],
            [right, bottom],
            [left, bottom],
          ],
          0,
          ramp[i] ?? INK,
          ramp[i + 1] ?? INK,
        );
      }
    });
  }

  return at / FLAT_FLOATS;
}

/**
 * netOf
 *
 * Args:    seen: a surface; nth: which of them
 * Returns: where its lines are along each letter, the first and the step, as shares of its grid: at the numbers of the
 *          floor for heights
 */
export function netOf(
  { surface }: SeenSurface,
  nth: number,
): readonly [number, number, number, number] {
  const part = surface.parts[nth];

  if (part?.placed) {
    return part.net;
  }

  const [x, y] = [surface.ends[0], surface.ends[1]].map(([from, to]) => {
    const { first, step } = ticksOf(from, to, FLOOR_NUMBERS);
    return [(first - from) / (to - from), step / (to - from)] as const;
  });
  return [x?.[0] ?? 0, x?.[1] ?? 1, y?.[0] ?? 0, y?.[1] ?? 1];
}

/**
 * ringOf
 *
 * Args:    frame: how a surface entered is seen
 * Returns: the ring around its floor that says it turns, as an SVG's paths: its line, then its two heads
 */
export function ringOf(frame: Frame): { line: string; heads: string } {
  const { middleX, middleY, scale, sides, tilt } = frame;
  const round = (RING * Math.hypot(sides[0], sides[1])) / Math.SQRT2;
  // Seen from near the floor's level the ring comes over the numbers of the near side: lowered to pass under them
  const low = Math.max(RING_CLEAR - (round - 1) * scale * tilt[0], 0);
  const at = (angle: number): Point => [
    middleX + scale * round * Math.sin(angle),
    middleY + scale * (sides[2] * tilt[1] + round * Math.cos(angle) * tilt[0]) + low,
  ];
  const said = ([x, y]: Point): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const line = Array.from({ length: RING_PARTS + 1 }, (_, i) =>
    said(at(-RING_HALF + (i * 2 * RING_HALF) / RING_PARTS)),
  ).join('L');
  const heads = [-1, 1].map((side) => {
    const [x, y] = at(side * RING_HALF);
    const [px, py] = at(side * (RING_HALF - 0.07));
    const way = Math.atan2(y - py, x - px);
    return [0, 2.2, -2.2]
      .map((by) => {
        const long = by === 0 ? 8 : 6;
        return said([x + Math.cos(way + by) * long, y + Math.sin(way + by) * long]);
      })
      .join('L');
  });

  return { line: `M${line}`, heads: `M${heads.join('ZM')}Z` };
}

/**
 * turnedBy
 *
 * Args:    turn, tilt: how a surface is turned, in radians; across, down: how far a hand drew it, in CSS pixels
 * Returns: how it is turned then: all around, and tilted from the floor's level to the view from above, never below
 */
export const turnedBy = (
  turn: number,
  tilt: number,
  across: number,
  down: number,
): [number, number] => [turn + across * TURN_PX, tiltHeld(tilt + down * TILT_PX)];

/** A tilt held between the floor's level and the view from above. */
export const tiltHeld = (tilt: number): number => Math.min(Math.max(tilt, LEAST_TILT), MOST_TILT);

/**
 * homeward
 *
 * Args:    from, to: how a surface is turned and tilted, and how it is to be, in radians; share: how much of the time went
 * Returns: how it is then, the shorter way round, slower and slower
 */
export function homeward(
  from: readonly [number, number],
  to: readonly [number, number],
  share: number,
): [number, number] {
  const eased = 1 - (1 - Math.min(Math.max(share, 0), 1)) ** 3;
  const way = Math.atan2(Math.sin(to[0] - from[0]), Math.cos(to[0] - from[0]));
  return [from[0] + way * eased, from[1] + (to[1] - from[1]) * eased];
}
