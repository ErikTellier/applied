// A surface's triangles (docs/specs/plots-and-algebra.md, item 15c): the server's grid made finer by curves through its
// nodes, so that a round shape has no facets, and stopped at its cuts, so that a hole is left empty and a step is not
// bridged. Then the place of it under a pointer. Pure: board-surfaces.ts sends the triangles to the GPU, once for the
// same surface however it is turned.
import type { Surface, SurfacePart } from '@applied/contracts/surface';
import { placeAt, type Frame, type SeenSurface } from './surfaces.js';
import { ticksOf, valueWords, writesComma } from './plots.js';

/** How many parts each cell of the grid is made of along each letter. */
export const FINER = 3;

/** The most other surfaces one is told its height over, for the line where they meet. */
const OTHERS = 3;

/** The numbers of a corner: its place, as shares of the box; which way it faces; its shares of the grid; and how far over
 * each other surface it is. */
export const CORNER_FLOATS = 8 + OTHERS;

/** A surface's triangles: its corners, CORNER_FLOATS each, and three of them a triangle. */
export interface SurfaceMesh {
  corners: Float32Array<ArrayBuffer>;
  triangles: Uint16Array<ArrayBuffer>;
}

// The most triangles in a cell: two a part of it, or in its pieces, four with two sides each at most, one a side of the
// parts around it and one a side of each cut
const CELL_TRIANGLES = Math.max(2 * FINER * FINER, 4 * FINER + 8);

// Which edges of a grid are cut, those along the first letter row by row, then those along the second
function cutsOf({ side, cuts }: SurfacePart): Int16Array {
  const nth = new Int16Array(2 * side * (side - 1)).fill(-1);
  cuts.edges.forEach((edge, i) => {
    nth[edge] = i;
  });
  return nth;
}

// The curve through four values, between the two in the middle
function between(a: number, b: number, c: number, d: number, share: number): number {
  return (
    b + 0.5 * share * (c - a + share * (2 * a - 5 * b + 4 * c - d + share * (3 * (b - c) + d - a)))
  );
}

// One held at the end of what is told is no place of the curve
const held = (value: number): boolean => value > -0.9999 && value < 1.9999;

/** A line of numbers among others: the first one's place, and how far apart they are. */
interface Along {
  values: Float32Array;
  from: number;
  step: number;
}

// A line of nodes made finer, one letter's worth, as many nodes as `whole` holds: `whole[i]`, whether the edge after the
// node i is not cut. NaN where there is nothing between two nodes. Run some 1 500 times a surface, in the frame that shows it
// first: it calls nothing and makes nothing
function finerLine(
  { values, from, step }: Along,
  into: Along,
  joined: boolean,
  curved: boolean,
  whole: Uint8Array,
): void {
  const { values: out, step: gap } = into;
  const last = whole.length - 1;
  let at = into.from;
  let b = values[from] ?? NaN;

  for (let i = 0; i < last; i++) {
    const here = from + i * step;
    const c = values[here + step] ?? NaN;
    // A node past an end is the one the other side goes on with, for a letter that goes round
    let before = NaN;
    let after = NaN;

    if (i === 0) {
      before = joined ? (values[from + (last - 1) * step] ?? NaN) : NaN;
    } else if (whole[i - 1] === 1) {
      before = values[here - step] ?? NaN;
    }

    if (i === last - 1) {
      after = joined ? (values[from + step] ?? NaN) : NaN;
    } else if (whole[i + 1] === 1) {
      after = values[here + 2 * step] ?? NaN;
    }

    // At an end, the curve goes on as it was
    const a = held(before) ? before : held(after) ? 3 * b - 3 * c + after : 2 * b - c;
    const d = held(after) ? after : held(before) ? 3 * c - 3 * b + before : 2 * c - b;
    const round = curved && held(b) && held(c);
    out[at] = b;
    at += gap;

    for (let part = 1; part < FINER; part++) {
      const share = part / FINER;
      out[at] = round ? between(a, b, c, d, share) : b + (c - b) * share;
      at += gap;
    }

    b = c;
  }

  out[at] = b;
}

// The three numbers of each node made finer both ways, NaN where there is nothing
function finer(part: SurfacePart, values: Float32Array, curved: boolean, cut: Int16Array) {
  const { side, joined } = part;
  const last = side - 1;
  const wide = last * FINER + 1;
  const rows = new Float32Array(3 * wide * side);
  const all = new Float32Array(3 * wide * wide);
  const whole = new Uint8Array(side);

  for (let row = 0; row < side; row++) {
    for (let i = 0; i < last; i++) {
      whole[i] = cut[row * last + i] === -1 ? 1 : 0;
    }

    for (let axis = 0; axis < 3; axis++) {
      const from = { values, from: 3 * row * side + axis, step: 3 };
      const into = { values: rows, from: 3 * row * wide + axis, step: 3 };
      finerLine(from, into, joined[0], curved, whole);
    }
  }

  for (let column = 0; column < wide; column++) {
    // Between two nodes, what is cut beside either of them
    const low = side * last + Math.floor(column / FINER);
    const high = side * last + Math.ceil(column / FINER);

    for (let i = 0; i < last; i++) {
      whole[i] = cut[i * side + low] === -1 && cut[i * side + high] === -1 ? 1 : 0;
    }

    for (let axis = 0; axis < 3; axis++) {
      const from = { values: rows, from: 3 * column + axis, step: 3 * wide };
      const into = { values: all, from: 3 * column + axis, step: 3 * wide };
      finerLine(from, into, joined[1], curved, whole);
    }
  }

  return all;
}

/**
 * meshesOf
 *
 * Args:    surface
 * Returns: the triangles of each of its surfaces
 */
export function meshesOf({ parts }: Surface): SurfaceMesh[] {
  const cuts = parts.map(cutsOf);
  const spots = parts.map((part, i) => finer(part, part.spots, true, cuts[i] ?? new Int16Array()));

  return parts.map((part, nth) => {
    const others = parts.flatMap((other, i) =>
      i !== nth && !part.placed && !other.placed && other.side === part.side
        ? [spots[i] ?? new Float32Array()]
        : [],
    );
    const cut = cuts[nth] ?? new Int16Array();
    return meshOf(part, cut, spots[nth] ?? new Float32Array(), others);
  });
}

function meshOf(
  part: SurfacePart,
  cut: Int16Array,
  spots: Float32Array,
  others: readonly Float32Array[],
): SurfaceMesh {
  const { side } = part;
  const last = side - 1;
  const wide = last * FINER + 1;
  const faces = finer(part, part.faces, false, cut);
  const count = wide * wide;
  // Each cut has a corner on each of its sides, and each cell cut a middle for each of its pieces
  const most = Math.min(count + part.cuts.edges.length * 8 + 4 * FINER, 65_535);
  const corners = new Float32Array(most * CORNER_FLOATS);
  // A cell that is cut has fewer triangles than CELL_TRIANGLES in its pieces
  const triangles = new Uint16Array(last * last * CELL_TRIANGLES * 3);
  let drawn = 0;
  let made = count;

  for (let at = 0; at < count; at++) {
    const into = at * CORNER_FLOATS;

    for (let i = 0; i < 3; i++) {
      corners[into + i] = spots[3 * at + i] ?? NaN;
      corners[into + 3 + i] = faces[3 * at + i] ?? NaN;
    }

    corners[into + 6] = (at % wide) / (wide - 1);
    corners[into + 7] = Math.floor(at / wide) / (wide - 1);

    for (let i = 0; i < OTHERS; i++) {
      const over = (spots[3 * at + 2] ?? NaN) - (others[i]?.[3 * at + 2] ?? NaN);
      corners[into + 8 + i] = Number.isNaN(over) ? 1 : over;
    }
  }

  const triangle = (a: number, b: number, c: number): void => {
    triangles[drawn] = a;
    triangles[drawn + 1] = b;
    triangles[drawn + 2] = c;
    drawn += 3;
  };
  const there = (at: number): boolean => !Number.isNaN(corners[at * CORNER_FLOATS] ?? NaN);
  // The surface's end at a cut, on the side of a node of the grid
  const endAt = (nth: number, after: boolean, own: number, edge: number): number | undefined => {
    const from = 6 * nth + (after ? 3 : 0);
    const { shares, ends } = part.cuts;
    const upright = edge >= side * last;
    const [row, column] = upright
      ? [Math.floor((edge - side * last) / side), (edge - side * last) % side]
      : [Math.floor(edge / last), edge % last];
    const share = shares[nth] ?? 0;
    const u = (column + (upright ? 0 : share)) / last;
    const v = (row + (upright ? share : 0)) / last;
    const place = part.placed
      ? [ends[from] ?? NaN, ends[from + 1] ?? NaN, ends[from + 2] ?? NaN]
      : [u, v, ends[from + 2] ?? NaN];

    if (place.some((one) => Number.isNaN(one)) || made >= most) {
      return undefined;
    }

    const into = made * CORNER_FLOATS;
    corners.set(place, into);
    corners.copyWithin(into + 3, own * CORNER_FLOATS + 3, own * CORNER_FLOATS + 6);
    corners[into + 6] = u;
    corners[into + 7] = v;
    corners.fill(1, into + 8, into + CORNER_FLOATS);
    made += 1;
    return made - 1;
  };
  // A piece of a cell: its corners in turn, triangles around its middle
  const piece = (shape: readonly number[]): void => {
    if (shape.length < 3 || made >= most) {
      return;
    }

    const into = made * CORNER_FLOATS;

    for (let i = 0; i < CORNER_FLOATS; i++) {
      corners[into + i] =
        shape.reduce((sum, at) => sum + (corners[at * CORNER_FLOATS + i] ?? 0), 0) / shape.length;
    }

    shape.forEach((at, i) => {
      triangle(made, at, shape[(i + 1) % shape.length] ?? at);
    });
    made += 1;
  };

  for (let row = 0; row < last; row++) {
    for (let column = 0; column < last; column++) {
      const from = (row * wide + column) * FINER;
      const up = side * last;

      // Most cells: whole, or not there at all
      if (
        cut[row * last + column] === -1 &&
        cut[up + row * side + column + 1] === -1 &&
        cut[(row + 1) * last + column] === -1 &&
        cut[up + row * side + column] === -1
      ) {
        if (
          there(from) &&
          there(from + FINER) &&
          there(from + FINER * (wide + 1)) &&
          there(from + FINER * wide)
        ) {
          for (let y = 0; y < FINER; y++) {
            for (let x = 0; x < FINER; x++) {
              const at = from + y * wide + x;
              triangle(at, at + 1, at + wide + 1);
              triangle(at, at + wide + 1, at + wide);
            }
          }
        }

        continue;
      }

      const nodes = [from, from + FINER, from + FINER * (wide + 1), from + FINER * wide];
      // Each side of the cell in turn: its edge, whether it is gone along backwards, and the step along it
      const edges = [
        { edge: row * last + column, back: false, step: 1 },
        { edge: up + row * side + column + 1, back: false, step: wide },
        { edge: (row + 1) * last + column, back: true, step: -1 },
        { edge: up + row * side + column, back: true, step: -wide },
      ];
      const start = edges.findIndex(({ edge }) => (cut[edge] ?? -1) >= 0);

      // From one cut to the next is a piece of its own
      let shape: number[] = [];
      const pieces = [shape];

      for (let turn = 0; turn < 4; turn++) {
        const at = (start + 1 + turn) % 4;
        const { edge = 0, back = false, step = 0 } = edges[at] ?? {};
        const node = nodes[at] ?? 0;
        const next = nodes[(start + 2 + turn) % 4] ?? 0;
        const nth = cut[edge] ?? -1;

        if (there(node)) {
          shape.push(node);
        }

        if (nth < 0) {
          // As its neighbour goes along the same side
          for (let i = 1; i < FINER && there(node) && there(next); i++) {
            shape.push(node + i * step);
          }

          continue;
        }

        const near = there(node) ? endAt(nth, back, node, edge) : undefined;
        const far = there(next) ? endAt(nth, !back, next, edge) : undefined;

        if (near !== undefined) {
          shape.push(near);
        }

        shape = far === undefined ? [] : [far];
        pieces.push(shape);
      }

      // The last one goes on with the first
      const [first = [], ...rest] = pieces;
      const ending = rest.pop() ?? [];
      piece([...ending, ...first]);
      rest.forEach(piece);
    }
  }

  return {
    corners: corners.slice(0, made * CORNER_FLOATS),
    triangles: triangles.slice(0, drawn),
  };
}

/** A place of a surface: which one, its place in the box and its shares of the grid. */
export interface SurfacePlace {
  part: number;
  spot: readonly [number, number, number];
  shares: readonly [number, number];
}

// Where the corners of the surfaces last pointed at are, worked out once for each way it is turned
let shown: { meshes: readonly SurfaceMesh[]; frame: string; places: Float32Array[] } | undefined;

/**
 * placeUnder
 *
 * Args:    meshes: a surface's; frame: how it is seen; x, y: a point of its place
 * Returns: the nearest place of it there; undefined beside it
 */
export function placeUnder(
  meshes: readonly SurfaceMesh[],
  frame: Frame,
  x: number,
  y: number,
): SurfacePlace | undefined {
  const { middleX, middleY, scale, turn, tilt } = frame;
  const said = [middleX, middleY, scale, ...turn, ...tilt].join();

  if (shown?.meshes !== meshes || shown.frame !== said) {
    shown = {
      meshes,
      frame: said,
      places: meshes.map(({ corners }) => {
        const places = new Float32Array((corners.length / CORNER_FLOATS) * 3);

        for (let at = 0, from = 0; at < places.length; at += 3, from += CORNER_FLOATS) {
          placeAt(
            frame,
            corners[from] ?? 0,
            corners[from + 1] ?? 0,
            corners[from + 2] ?? 0,
            places,
            at,
          );
        }

        return places;
      }),
    };
  }

  let nearest = Infinity;
  let best: SurfacePlace | undefined;

  for (const [part, { corners, triangles }] of meshes.entries()) {
    const places = shown.places[part] ?? new Float32Array();

    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i] ?? 0, triangles[i + 1] ?? 0, triangles[i + 2] ?? 0];
      const [ax, ay] = [places[3 * a] ?? 0, places[3 * a + 1] ?? 0];
      const [ux, uy] = [(places[3 * b] ?? 0) - ax, (places[3 * b + 1] ?? 0) - ay];
      const [vx, vy] = [(places[3 * c] ?? 0) - ax, (places[3 * c + 1] ?? 0) - ay];
      const size = ux * vy - uy * vx;

      if (size === 0) {
        continue;
      }

      const s = ((x - ax) * vy - (y - ay) * vx) / size;
      const t = (ux * (y - ay) - uy * (x - ax)) / size;

      if (s < 0 || t < 0 || s + t > 1) {
        continue;
      }

      const mix = (from: Float32Array, step: number, nth: number): number =>
        (from[step * a + nth] ?? 0) * (1 - s - t) +
        (from[step * b + nth] ?? 0) * s +
        (from[step * c + nth] ?? 0) * t;
      const far = mix(places, 3, 2);
      const spot = [0, 1, 2].map((nth) => mix(corners, CORNER_FLOATS, nth)) as [
        number,
        number,
        number,
      ];

      // What is past the box is not drawn
      if (far < nearest && spot.every((one) => one >= -1e-4 && one <= 1.0001)) {
        nearest = far;
        best = {
          part,
          spot,
          shares: [mix(corners, CORNER_FLOATS, 6), mix(corners, CORNER_FLOATS, 7)],
        };
      }
    }
  }

  return best;
}

/**
 * placeWords
 *
 * Args:    seen: a surface; place: one of its places; comma: whether its numbers have one, this PC's way when left out
 * Returns: the place in the units of its axes: "x = 1.9, y = −0.45, z = 0.85"
 */
export function placeWords(
  { surface }: SeenSurface,
  { spot }: SurfacePlace,
  comma = writesComma(),
): string {
  return surface.ends
    .map(([from, to], axis) => {
      // A hundredth of the power of ten nearest to the step of its numbers
      const step = 10 ** Math.round(Math.log10(ticksOf(from, to, 6).step));
      const value = valueWords(from + (to - from) * (spot[axis] ?? 0), step, comma);
      // "U (V)": its name, then its unit after the number
      const [, name = '', unit] = /^(.*?)(?: \((.*)\))?$/u.exec(surface.titles[axis] ?? '') ?? [];
      return `${name} = ${value}${unit === undefined ? '' : ` ${unit}`}`;
    })
    .join(comma ? ' ; ' : ', ');
}
