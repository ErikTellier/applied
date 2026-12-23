// The surfaces of a plot3d as a rich text's line holds them (docs/specs/plots-and-algebra.md, items 15c and "Sending").
// The server samples and writes them (crates/applied-contracts/src/surface.rs, where the characters are said); the
// page reads them here and draws them, calculating nothing. The shared fixture (fixtures/surfaces.json) holds both
// sides to the same places.
//
// The first characters say how the surface is turned: the page alone rewrites them, while it is turned under a hand
// (turnedSurface), so that whatever draws the text follows. What comes after them never changes with the turn.

/**
 * SurfacePart
 *
 * Usage:  one surface: its colour's place in the plots' palette; whether it is placed by two letters, else heights over
 *         the floor; whether each letter goes round, its two sides meeting; its nodes a side; for one placed by two
 *         letters, where the first line of each letter is and how far apart they are, as shares of the grid; its
 *         nodes row by row, x, y and z as shares of the box, NaN where there is none, and which way it faces there;
 *         its cuts, where it stops or breaks between two nodes: the edge (those along the first letter, row by row,
 *         then those along the second), how far along it, and its end on each side, x, y, z twice, NaN for none;
 *         and its name.
 */
export interface SurfacePart {
  color: number;
  placed: boolean;
  joined: readonly [boolean, boolean];
  side: number;
  net: readonly [first: number, step: number, first: number, step: number];
  spots: Float32Array<ArrayBuffer>;
  faces: Float32Array<ArrayBuffer>;
  cuts: { edges: Uint16Array; shares: Float32Array; ends: Float32Array };
  name: string;
}

/**
 * Surface
 *
 * Usage:  a plot3d to draw: how it is turned and tilted, in radians; whether it is entered; its axes' ends and titles, x,
 *         y then z; whether a step is as long on each of them; and its surfaces.
 */
export interface Surface {
  turn: readonly [number, number];
  entered: boolean;
  ends: readonly [Ends, Ends, Ends];
  equal: boolean;
  titles: readonly [string, string, string];
  parts: SurfacePart[];
}

type Ends = readonly [number, number];

/** How a surface is turned and tilted as long as nobody turned it, in radians. */
export const SURFACE_TURN: readonly [number, number] = [0.52, 0.52];

/** What a surface's text starts with. */
export const SURFACE_MARK = '\u{E038}';

/** The characters of its text that say how it is turned; what follows them does not change with it. */
export const SURFACE_HEAD = 4;

const PART = '\u{E030}';
const UNIT = '\u{E032}';
const NAME = '\u{E033}';
const CUTS = '\u{E039}';
const NUMBER = 0xe100;
const NUMBERS = 4096;
// The characters of an axis's end: the bits of a number, twelve each
const DIGITS = 6;
// The numbers of the fifteenth plane, two units of a JavaScript string each; the last one says there is nothing
const FINE = 0xf0000;
const NOTHING = 65_533;
const WAYS = 255;
const PAST = 1;

const digit = (text: string, at: number): number => {
  const value = (text.charCodeAt(at) || 0) - NUMBER;
  return value >= 0 && value < NUMBERS ? value : 0;
};

const bits = new DataView(new ArrayBuffer(8));

function numberAt(text: string, from: number): number {
  // Two halves of 32 bits: no BigInt, as a page may hold a thousand of them
  let low = 0;
  let high = 0;

  for (let i = DIGITS - 1; i >= 0; i--) {
    high = ((high << 12) | (low >>> 20)) >>> 0;
    low = ((low << 12) | digit(text, from + i)) >>> 0;
  }

  bits.setUint32(0, high);
  bits.setUint32(4, low);
  return bits.getFloat64(0);
}

// A number of the fifteenth plane, NOTHING for what is none
function fineAt(text: string, nth: number): number {
  const value = (text.codePointAt(nth * 2) ?? 0) - FINE;
  return value >= 0 && value < NOTHING ? value : NOTHING;
}

const shareOf = (value: number): number =>
  value === NOTHING ? NaN : (value / (NOTHING - 1)) * (1 + 2 * PAST) - PAST;

// Which way a node faces, from the square the sphere's eight faces are laid on
function face(value: number, into: Float32Array, at: number): void {
  let x = (Math.floor(value / WAYS) / (WAYS - 1)) * 2 - 1;
  let y = ((value % WAYS) / (WAYS - 1)) * 2 - 1;
  const z = 1 - Math.abs(x) - Math.abs(y);

  if (z < 0) {
    const folded = (1 - Math.abs(y)) * (x < 0 ? -1 : 1);
    y = (1 - Math.abs(x)) * (y < 0 ? -1 : 1);
    x = folded;
  }

  const long = Math.hypot(x, y, z);
  into[at] = x / long;
  into[at + 1] = y / long;
  into[at + 2] = z / long;
}

function partOf(text: string): SurfacePart | undefined {
  const [drawn = '', name = ''] = text.split(NAME);
  const [head = '', cut = ''] = drawn.split(CUTS);
  const placed = digit(head, 1) === 1;
  const joined = digit(head, 2);
  const side = digit(head, 3);
  const from = placed ? 4 + 4 * DIGITS : 4;
  const nodes = head.slice(from);
  // The numbers of a place, then the one of its face
  const places = placed ? 3 : 1;
  const each = places + 1;
  const count = side * side;

  if (side < 2 || nodes.length !== 2 * each * count) {
    return undefined;
  }

  const spots = new Float32Array(3 * count);
  const faces = new Float32Array(3 * count);

  for (let node = 0; node < count; node++) {
    if (placed) {
      for (let axis = 0; axis < 3; axis++) {
        spots[3 * node + axis] = shareOf(fineAt(nodes, each * node + axis));
      }
    } else {
      const height = shareOf(fineAt(nodes, each * node));
      spots[3 * node] = Number.isNaN(height) ? NaN : (node % side) / (side - 1);
      spots[3 * node + 1] = Math.floor(node / side) / (side - 1);
      spots[3 * node + 2] = height;
    }

    if (!Number.isNaN(spots[3 * node])) {
      face(fineAt(nodes, each * node + places), faces, 3 * node);
    }
  }

  const width = 2 + 2 * places;
  const cuts = Math.floor(cut.length / 2 / width);
  const edges = new Uint16Array(cuts);
  const shares = new Float32Array(cuts);
  const ends = new Float32Array(6 * cuts).fill(NaN);

  for (let nth = 0; nth < cuts; nth++) {
    edges[nth] = fineAt(cut, width * nth);
    shares[nth] = shareOf(fineAt(cut, width * nth + 1));

    for (let end = 0; end < 2; end++) {
      for (let place = 0; place < places; place++) {
        // A height alone is the third of the three
        ends[6 * nth + 3 * end + (placed ? place : 2)] = shareOf(
          fineAt(cut, width * nth + 2 + end * places + place),
        );
      }
    }
  }

  return {
    color: digit(head, 0),
    placed,
    joined: [(joined & 1) === 1, (joined & 2) === 2],
    side,
    net: placed
      ? [
          numberAt(head, 4),
          numberAt(head, 4 + DIGITS),
          numberAt(head, 4 + 2 * DIGITS),
          numberAt(head, 4 + 3 * DIGITS),
        ]
      : [0, 0, 0, 0],
    spots,
    faces,
    cuts: { edges, shares, ends },
    name,
  };
}

/**
 * turnOf
 *
 * Args:    text: a surface's
 * Returns: how it is turned and tilted, in radians
 */
export function turnOf(text: string): [number, number] {
  return [
    (digit(text, 1) / NUMBERS) * 2 * Math.PI,
    (digit(text, 2) / (NUMBERS - 1)) * (Math.PI / 2),
  ];
}

/** Whether a surface's text says it is entered. */
export const isEntered = (text: string): boolean => digit(text, 3) === 1;

/**
 * turnedSurface
 *
 * Args:    text: a surface's; turn, tilt: in radians; entered: whether it is drawn as entered, as the page alone says
 * Returns: the same surface turned so
 */
export function turnedSurface(text: string, turn: number, tilt: number, entered: boolean): string {
  const round = turn / (2 * Math.PI);
  const share = Math.min(Math.max(tilt / (Math.PI / 2), 0), 1);
  return (
    SURFACE_MARK +
    String.fromCharCode(
      NUMBER + (Math.round((round - Math.floor(round)) * NUMBERS) % NUMBERS),
      NUMBER + Math.round(share * (NUMBERS - 1)),
      NUMBER + (entered ? 1 : 0),
    ) +
    text.slice(SURFACE_HEAD)
  );
}

/**
 * readSurface
 *
 * Args:    text: what the server wrote of a plot3d
 * Returns: its surfaces; undefined for what is none, or cannot be read
 */
export function readSurface(text: string): Surface | undefined {
  if (!text.startsWith(SURFACE_MARK)) {
    return undefined;
  }

  const [head = '', ...drawn] = text.split(PART);
  const ends = [0, 1, 2].map((axis): Ends => {
    const from = SURFACE_HEAD + 2 * DIGITS * axis;
    return [numberAt(head, from), numberAt(head, from + DIGITS)];
  });
  const [x, y, z] = ends;
  const after = SURFACE_HEAD + 6 * DIGITS;
  const [xTitle = '', yTitle = '', zTitle = ''] = head.slice(after + 1).split(UNIT);
  const parts = drawn.map(partOf);

  if (
    !x ||
    !y ||
    !z ||
    ends.some(([from, to]) => !(from < to && Number.isFinite(to - from))) ||
    !parts.every((part) => part !== undefined)
  ) {
    return undefined;
  }

  return {
    turn: turnOf(text),
    entered: isEntered(text),
    ends: [x, y, z],
    equal: digit(head, after) === 1,
    titles: [xTitle, yTitle, zTitle],
    parts,
  };
}
