// A stroke's shape (docs/specs/pencil.md, Front), apart from PixiJS so it is unit tested without a
// GPU. Three parts: what the Pencil keeps of a line drawn (smoothed by Catmull-Rom, its points
// thinned by Ramer–Douglas–Peucker, its pressure worked out from the speed for a mouse, cut into
// strokes of MAX_STROKE_POINTS points and MAX_USUAL_SIDE a side at most, each normalised to its box
// on the chunks' 1/32 grid); the triangle strip the GPU draws a stroke as (two vertices a point,
// either side of the line, the strokes of a buffer stitched by repeated vertices, so a chunk's are
// one draw call); and how far a board point lies from a stroke, for the hit test. A turned stroke
// (docs/specs/rotation.md) has its points turned about its box's centre as its strip is written.
import { MIN_STROKE_SIDE, MAX_USUAL_SIDE } from '@applied/contracts/brick';
import { CHUNK_STEP } from '@applied/contracts/chunk';
import {
  decodeStroke,
  encodeStroke,
  fromBase64,
  HIGHLIGHTER_SCALE,
  MAX_STROKE_POINTS,
  STROKE_HEADER_BYTES,
  STROKE_HIGHLIGHTER,
  STROKE_POINT_BYTES,
  STROKE_STEPS,
  STROKE_WIDTHS,
} from '@applied/contracts/stroke';
import { angleAt, COLOR_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';

/** The bytes of one vertex of the strip: centre (float32 × 2), normal (snorm16 × 2), info, rank, the
 * slot of its frame. */
export const STROKE_VERTEX_BYTES = 24;

/** Where a vertex's normal, info (unorm8 × 4), rank (float32) and the slot of the frame its stroke is
 * drawn within (float32, clips.ts) lie. */
export const NORMAL_OFFSET = 8;
export const INFO_OFFSET = 12;
export const RANK_OFFSET = 16;
export const CLIP_OFFSET = 20;

/** The info's kind byte of a vertex hidden (its stroke is drawn by the live layer). */
export const KIND_HIDDEN = 255;

/** The steps a half width takes in the info's byte: 1/8 unit, up to 31.875 units. */
export const HALF_STEPS = 8;

// The normal is stored halved, so a miter up to twice its length fits snorm16's range
const NORMAL_SCALE = 0.5;

// How much a pen's line thins at no pressure, and how far its ends taper, in widths
const PRESSURE_FLOOR = 0.35;
const TAPER_WIDTHS = 2.5;
const TAPER_FLOOR = 0.2;

// The longest a miter grows at a turn, in half widths
const MAX_MITER = 2;

/**
 * RawPoint
 *
 * Usage:  a point of a line as the Pencil receives it: board units, the pen's pressure (0 to 1,
 *         undefined for a mouse) and the time, in ms.
 */
export interface RawPoint {
  x: number;
  y: number;
  pressure: number | undefined;
  time: number;
}

/**
 * KeptStroke
 *
 * Usage:  a stroke the Pencil creates: its box on the board (1/32 grid) and its points' bytes.
 */
export interface KeptStroke {
  x: number;
  y: number;
  width: number;
  height: number;
  points: Uint8Array<ArrayBuffer>;
}

/**
 * strokeHalf
 *
 * Args:    width: a width's index; kind: STROKE_PEN or STROKE_HIGHLIGHTER
 * Returns: the half width of its line at full pressure, in board units
 */
export function strokeHalf(width: number, kind: number): number {
  const full = STROKE_WIDTHS[width] ?? STROKE_WIDTHS[1];

  return (kind === STROKE_HIGHLIGHTER ? full * HIGHLIGHTER_SCALE : full) / 2;
}

/**
 * keepStroke
 *
 * Args:
 *   - raw:   the points drawn, in order, two at least for a line (one for a dot)
 *   - width: the width's index; kind: the pen or the highlighter
 *   - zoom:  screen pixels a board unit, so the line is thinned to what can be seen
 *
 * Returns: the strokes to create: one, or several in a row for a line too long, each following on
 * from the last point of the one before; none for no point
 */
export function keepStroke(
  raw: readonly RawPoint[],
  width: number,
  kind: number,
  zoom: number,
): KeptStroke[] {
  if (raw.length === 0) {
    return [];
  }

  const pressured = withPressure(raw);
  const smooth = catmullRom(pressured);
  // A quarter pixel's error at the zoom drawn at: smooth to the eye, few points
  const simple = simplify(smooth, 0.25 / zoom);
  // A pen's ends taper: a point where each taper ends keeps the rest of the line its full width
  const kept =
    kind === STROKE_HIGHLIGHTER
      ? simple
      : withTaperEnds(simple, TAPER_WIDTHS * strokeHalf(width, kind) * 2);
  const strokes: KeptStroke[] = [];
  let start = 0;

  while (start < kept.length) {
    const end = pieceEnd(kept, start);
    strokes.push(boxed(kept.slice(start, end), width, kind));

    if (end >= kept.length) {
      break;
    }

    // The next piece starts where this one ends, so the line is unbroken
    start = end - 1;
  }

  return strokes;
}

// A point of the line once smoothed: its place and pressure
interface Point {
  x: number;
  y: number;
  p: number;
}

// The pressure a point is drawn with: the pen's, or from a mouse's speed, slower is heavier
function withPressure(raw: readonly RawPoint[]): Point[] {
  return raw.map((point, i) => {
    if (point.pressure !== undefined && point.pressure > 0) {
      return { x: point.x, y: point.y, p: point.pressure };
    }

    const before = raw[Math.max(0, i - 1)] ?? point;
    const distance = Math.hypot(point.x - before.x, point.y - before.y);
    const time = Math.max(1, point.time - before.time);
    // Board units a millisecond: still is 1, a quick flick about 0.5
    const speed = distance / time;

    return { x: point.x, y: point.y, p: Math.max(0.5, 1 - speed * 0.25) };
  });
}

// The points with one added where each end's taper ends, when the segment there is longer: the
// width is set at the points alone, so a line thinned to its two ends would be thin all along
function withTaperEnds(points: Point[], taper: number): Point[] {
  const at = (a: Point, b: Point, length: number): Point => {
    const t = length / Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t };
  };
  const longer = (a: Point | undefined, b: Point | undefined): boolean =>
    a !== undefined && b !== undefined && Math.hypot(b.x - a.x, b.y - a.y) > taper * 1.5;
  const out = [...points];
  const [first, second] = out;

  if (first && second && longer(first, second)) {
    out.splice(1, 0, at(first, second, taper));
  }

  const last = out[out.length - 1];
  const before = out[out.length - 2];

  if (last && before && longer(last, before)) {
    out.splice(out.length - 1, 0, at(last, before, taper));
  }

  return out;
}

// The line through the points, a Catmull-Rom spline, each segment cut in steps a few units long
function catmullRom(points: Point[]): Point[] {
  if (points.length < 3) {
    return points;
  }

  const out: Point[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)] ?? p2;

    if (!p0 || !p1 || !p2 || !p3) {
      continue;
    }

    const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4)));

    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const blend = (a: number, b: number, c: number, d: number): number =>
        0.5 *
        (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push({
        x: blend(p0.x, p1.x, p2.x, p3.x),
        y: blend(p0.y, p1.y, p2.y, p3.y),
        p: p1.p + (p2.p - p1.p) * t,
      });
    }
  }

  const last = points[points.length - 1];

  if (last) {
    out.push(last);
  }

  return out;
}

// The points kept so the line strays from the smoothed one by `tolerance` at most
// (Ramer–Douglas–Peucker), the first and the last always
function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) {
    return points;
  }

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [first, last] = stack.pop() ?? [0, 0];
    const a = points[first];
    const b = points[last];

    if (!a || !b) {
      continue;
    }

    let farthest = -1;
    let distance = tolerance;

    for (let i = first + 1; i < last; i++) {
      const point = points[i];
      const away = point ? segmentDistance(point.x, point.y, a.x, a.y, b.x, b.y) : 0;

      if (away > distance) {
        farthest = i;
        distance = away;
      }
    }

    if (farthest > 0) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }

  return points.filter((_, i) => keep[i] === 1);
}

// Where the piece starting at `start` ends (exclusive): MAX_STROKE_POINTS points at most, its box
// within MAX_USUAL_SIDE a side (its points, normalised to its box, would lose their place in a
// larger one)
function pieceEnd(points: Point[], start: number): number {
  const first = points[start];
  let [minX, maxX, minY, maxY] = [first?.x ?? 0, first?.x ?? 0, first?.y ?? 0, first?.y ?? 0];
  // A unit spare for the box's rounding onto the grid
  const reach = MAX_USUAL_SIDE - 1;

  for (let i = start + 1; i < points.length; i++) {
    const point = points[i];

    if (!point || i - start >= MAX_STROKE_POINTS) {
      return i;
    }

    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);

    if (maxX - minX > reach || maxY - minY > reach) {
      return Math.max(i, start + 2);
    }
  }

  return points.length;
}

// A piece's box on the chunks' grid, MIN_STROKE_SIDE a side at least, centred on its points along
// a side that thin, and its points normalised to it
function boxed(points: Point[], width: number, kind: number): KeptStroke {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const side = (values: number[]): { at: number; size: number } => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const size = Math.max(MIN_STROKE_SIDE, Math.ceil((high - low) / CHUNK_STEP) * CHUNK_STEP);
    const at = Math.floor(((low + high) / 2 - size / 2) / CHUNK_STEP) * CHUNK_STEP;

    return { at, size: Math.min(MAX_USUAL_SIDE, size + CHUNK_STEP) };
  };
  const across = side(xs);
  const down = side(ys);
  const stroke = encodeStroke({
    width,
    kind,
    x: Float32Array.from(xs, (x) => (x - across.at) / across.size),
    y: Float32Array.from(ys, (y) => (y - down.at) / down.size),
    pressure: Float32Array.from(points, (point) => point.p),
  });

  return { x: across.at, y: down.at, width: across.size, height: down.size, points: stroke };
}

/**
 * StrokeBox
 *
 * Usage:  where a stroke is drawn: its box, from the buffer's origin, in board units.
 */
export interface StrokeBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /** How far the stroke is turned about its box's centre, in turns; none for 0. */
  angle?: number;
}

/**
 * strokeVertexCount
 *
 * Args:    bytes: a stroke's points
 * Returns: the vertices its strip takes in a buffer: two a point (two points for a dot), and the
 *          two repeated that stitch it to its neighbours
 */
export function strokeVertexCount(bytes: Uint8Array): number {
  const points = Math.max(2, Math.floor((bytes.length - STROKE_HEADER_BYTES) / STROKE_POINT_BYTES));

  return points * 2 + 2;
}

/**
 * writeStroke
 *
 * Args:
 *   - view:   the buffer's bytes, with room for strokeVertexCount(bytes) vertices from `first`
 *   - first:  the vertex to write from
 *   - box:    the stroke's box from the buffer's origin
 *   - bytes:  its points
 *   - color:  its colour's index; rank: its rank (in its chunk, or the board's for a live one)
 *   - clip:   the slot of the frame it is drawn within (clips.ts), 0 for none
 *
 * Returns: the vertex after the last written
 * Purpose: the stroke's strip, its width along it from its pressure and, for a pen, tapered at its
 * ends; its first and last vertices repeated, so the triangles joining it to its neighbours in the
 * buffer have no area
 */
export function writeStroke(
  view: DataView,
  first: number,
  box: StrokeBox,
  bytes: Uint8Array,
  color: number,
  rank: number,
  clip = 0,
): number {
  const { kind, x, y, pressure } = decodeStroke(bytes);
  const highlighter = kind === STROKE_HIGHLIGHTER;
  const half = strokeHalf(bytes[1] ?? 1, kind);
  const count = Math.max(2, x.length);
  const px = (i: number): number => box.x + (x[Math.min(i, x.length - 1)] ?? 0) * box.width;
  const py = (i: number): number => box.y + (y[Math.min(i, y.length - 1)] ?? 0) * box.height;
  // A dot is a segment as long as its width, across
  const dot = x.length < 2;
  // Turned about the box's centre, clockwise on the screen (docs/specs/rotation.md)
  const turn = (box.angle ?? 0) * 2 * Math.PI;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const centreX = box.x + box.width / 2;
  const centreY = box.y + box.height / 2;
  const at = (i: number): [number, number] => {
    const ux = dot ? px(0) + (i - 0.5) * half : px(i);
    const uy = dot ? py(0) : py(i);

    if (turn === 0) {
      return [ux, uy];
    }

    const dx = ux - centreX;
    const dy = uy - centreY;

    return [centreX + dx * cos - dy * sin, centreY + dx * sin + dy * cos];
  };
  // The length along the line to each point, for the taper
  const along = new Float32Array(count);

  for (let i = 1; i < count; i++) {
    const [ax, ay] = at(i - 1);
    const [bx, by] = at(i);
    along[i] = (along[i - 1] ?? 0) + Math.hypot(bx - ax, by - ay);
  }

  const total = along[count - 1] ?? 0;
  let vertex = first;

  for (let i = 0; i < count; i++) {
    const [cx, cy] = at(i);
    const [ax, ay] = at(Math.max(0, i - 1));
    const [bx, by] = at(Math.min(count - 1, i + 1));
    const [nx, ny, miter] = normalAt(cx, cy, ax, ay, bx, by, i === 0, i === count - 1);
    const taper =
      highlighter || dot
        ? 1
        : Math.max(
            TAPER_FLOOR,
            Math.min(
              1,
              (along[i] ?? 0) / (TAPER_WIDTHS * half * 2),
              (total - (along[i] ?? 0)) / (TAPER_WIDTHS * half * 2),
            ),
          );
    const weight = highlighter
      ? 1
      : PRESSURE_FLOOR + (1 - PRESSURE_FLOOR) * (pressure[i] ?? pressure[0] ?? 1);
    const width = Math.min(255, Math.round(half * weight * taper * HALF_STEPS));

    for (const side of [0, 1]) {
      // The strip's first vertex repeated before it, its last after it
      const copies = (i === 0 && side === 0) || (i === count - 1 && side === 1) ? 2 : 1;

      for (let copy = 0; copy < copies; copy++) {
        putVertex(view, vertex, cx, cy, nx * miter, ny * miter, color, kind, width, side, rank);
        view.setFloat32(vertex * STROKE_VERTEX_BYTES + CLIP_OFFSET, clip, true);
        vertex += 1;
      }
    }
  }

  return vertex;
}

/**
 * strokeOutline
 *
 * Args:    box: where the stroke is drawn, in CSS pixels; bytes: its points
 * Returns: the SVG path of its outline, filled: the same line as writeStroke's strip (its width
 *          from the pressure, a pen's ends tapered, the turns mitered), a dot a disc
 * Purpose: a note's ink, drawn over its text without the board's GPU (docs/specs/ribbon-unified.md,
 *          item 14)
 */
export function strokeOutline(box: StrokeBox, bytes: Uint8Array): string {
  const { kind, x, y, pressure } = decodeStroke(bytes);
  const half = strokeHalf(bytes[1] ?? 1, kind);
  const count = x.length;
  const round = (value: number): string => String(Math.round(value * 100) / 100);
  const px = (i: number): number => box.x + (x[i] ?? 0) * box.width;
  const py = (i: number): number => box.y + (y[i] ?? 0) * box.height;

  if (count === 0) {
    return '';
  }

  if (count < 2) {
    const r = half;
    return `M${round(px(0) - r)} ${round(py(0))}a${round(r)} ${round(r)} 0 1 0 ${round(2 * r)} 0a${round(r)} ${round(r)} 0 1 0 ${round(-2 * r)} 0Z`;
  }

  const along = new Float32Array(count);

  for (let i = 1; i < count; i++) {
    along[i] = (along[i - 1] ?? 0) + Math.hypot(px(i) - px(i - 1), py(i) - py(i - 1));
  }

  const total = along[count - 1] ?? 0;
  const left: string[] = [];
  const right: string[] = [];

  for (let i = 0; i < count; i++) {
    const [nx, ny, miter] = normalAt(
      px(i),
      py(i),
      px(Math.max(0, i - 1)),
      py(Math.max(0, i - 1)),
      px(Math.min(count - 1, i + 1)),
      py(Math.min(count - 1, i + 1)),
      i === 0,
      i === count - 1,
    );
    const offset =
      halfAt(kind, half, pressure[i] ?? pressure[0] ?? 1, along[i] ?? 0, total) * miter;
    left.push(`${round(px(i) + nx * offset)} ${round(py(i) + ny * offset)}`);
    right.push(`${round(px(i) - nx * offset)} ${round(py(i) - ny * offset)}`);
  }

  return `M${left.join('L')}L${right.reverse().join('L')}Z`;
}

// A line's half width at a point, as writeStroke draws it: a highlighter's even, a pen's from the
// pressure and thinned toward its ends
function halfAt(
  kind: number,
  half: number,
  pressure: number,
  along: number,
  total: number,
): number {
  if (kind === STROKE_HIGHLIGHTER) {
    return half;
  }

  const taper = Math.max(
    TAPER_FLOOR,
    Math.min(1, along / (TAPER_WIDTHS * half * 2), (total - along) / (TAPER_WIDTHS * half * 2)),
  );

  return half * (PRESSURE_FLOOR + (1 - PRESSURE_FLOOR) * pressure) * taper;
}

// The unit normal at a point of the line, and how much longer the offset is there so the width
// holds through the turn (the miter, MAX_MITER at most)
function normalAt(
  cx: number,
  cy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  start: boolean,
  end: boolean,
): [number, number, number] {
  const unit = (dx: number, dy: number): [number, number] => {
    const length = Math.hypot(dx, dy);
    return length > 0 ? [dx / length, dy / length] : [1, 0];
  };
  const [inX, inY] = start ? unit(bx - cx, by - cy) : unit(cx - ax, cy - ay);
  const [outX, outY] = end ? [inX, inY] : unit(bx - cx, by - cy);
  const [tx, ty] = unit(inX + outX, inY + outY);
  const dot = tx * inX + ty * inY;

  return [-ty, tx, Math.min(MAX_MITER, 1 / Math.max(dot, 1 / MAX_MITER))];
}

function putVertex(
  view: DataView,
  vertex: number,
  x: number,
  y: number,
  nx: number,
  ny: number,
  color: number,
  kind: number,
  half: number,
  side: number,
  rank: number,
): void {
  const at = vertex * STROKE_VERTEX_BYTES;
  view.setFloat32(at, x, true);
  view.setFloat32(at + 4, y, true);
  view.setInt16(at + NORMAL_OFFSET, Math.round(nx * NORMAL_SCALE * 32_767), true);
  view.setInt16(at + NORMAL_OFFSET + 2, Math.round(ny * NORMAL_SCALE * 32_767), true);
  view.setUint8(at + INFO_OFFSET, color);
  view.setUint8(at + INFO_OFFSET + 1, kind);
  view.setUint8(at + INFO_OFFSET + 2, half);
  view.setUint8(at + INFO_OFFSET + 3, side * 255);
  view.setFloat32(at + RANK_OFFSET, rank, true);
}

/**
 * setStrokeKind
 *
 * Args:    bytes: a buffer's; from, to: a stroke's vertices; kind: KIND_HIDDEN to hide it, its own
 *          kind to show it again
 */
export function setStrokeKind(bytes: Uint8Array, from: number, to: number, kind: number): void {
  for (let vertex = from; vertex < to; vertex++) {
    bytes[vertex * STROKE_VERTEX_BYTES + INFO_OFFSET + 1] = kind;
  }
}

/**
 * strokeDistance
 *
 * Args:    x, y: a board point; box: the stroke's box on the board; bytes: its points
 * Returns: how far the point lies outside the line, in board units (0 or less on it), its width
 *          at full pressure counted
 */
export function strokeDistance(x: number, y: number, box: StrokeBox, bytes: Uint8Array): number {
  const count = Math.floor((bytes.length - STROKE_HEADER_BYTES) / STROKE_POINT_BYTES);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pointAt = (i: number): [number, number] => {
    const at = STROKE_HEADER_BYTES + i * STROKE_POINT_BYTES;
    return [
      box.x + (view.getUint16(at, true) / STROKE_STEPS) * box.width,
      box.y + (view.getUint16(at + 2, true) / STROKE_STEPS) * box.height,
    ];
  };
  let nearest = Infinity;
  let [ax, ay] = count > 0 ? pointAt(0) : [box.x, box.y];

  for (let i = 0; i < Math.max(1, count); i++) {
    const [bx, by] = count > 0 ? pointAt(i) : [ax, ay];
    nearest = Math.min(nearest, segmentDistance(x, y, ax, ay, bx, by));
    [ax, ay] = [bx, by];
  }

  return nearest - strokeHalf(bytes[1] ?? 1, bytes[2] ?? 0);
}

// The distance from (x, y) to the segment from a to b
function segmentDistance(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;

  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

// The points of the live strokes, decoded once: a page holds few
const decoded = new Map<string, Uint8Array<ArrayBuffer>>();
const DECODED_KEPT = 512;

/**
 * pointsOf
 *
 * Args:    points: a stroke's points as a change carries them (base64)
 * Returns: their bytes, empty for none or for a text that is not base64; the last DECODED_KEPT
 *          kept, so a live stroke is decoded once
 */
export function pointsOf(points: string): Uint8Array<ArrayBuffer> {
  const known = decoded.get(points);

  if (known) {
    return known;
  }

  const bytes = fromBase64(points) ?? new Uint8Array(0);

  if (decoded.size >= DECODED_KEPT) {
    decoded.clear();
  }

  decoded.set(points, bytes);

  return bytes;
}

/**
 * ChunkStrokes
 *
 * Usage:  a chunk's strokes ready to draw: the pens' strip and the highlighters' (separate, as the
 *         highlighters blend and write no depth), and for each brick of the chunk the vertices
 *         its strip takes in its kind's buffer (`ranges[2i]` to `ranges[2i + 1]`, empty for a
 *         brick that is not a stroke).
 */
export interface ChunkStrokes {
  pen: ArrayBuffer;
  highlighter: ArrayBuffer;
  ranges: Uint32Array<ArrayBuffer>;
}

/**
 * chunkStrokes
 *
 * Args:    instances: the chunk's, in the GPU layout (gpu-layout.ts), places from its origin;
 *          offsets, bytes: its points, as the chunk holds them; order: its bricks' orders
 *
 * Returns: its strokes' strips, ranked by their orders; undefined when it holds none
 * Purpose: built in the chunk's worker, so the main thread only copies bytes to the GPU
 */
export function chunkStrokes(
  instances: ArrayBuffer,
  offsets: Uint32Array,
  bytes: Uint8Array,
  order: Uint32Array,
): ChunkStrokes | undefined {
  const floats = new Float32Array(instances);
  const shorts = new Uint16Array(instances);
  const colors = new Uint8Array(instances);
  const count = offsets.length - 1;
  let pens = 0;
  let highlighters = 0;

  for (let i = 0; i < count; i++) {
    const points = bytes.subarray(offsets[i], offsets[i + 1]);

    if (points.length > 0) {
      const vertices = strokeVertexCount(points);

      if (points[2] === STROKE_HIGHLIGHTER) {
        highlighters += vertices;
      } else {
        pens += vertices;
      }
    }
  }

  if (pens + highlighters === 0) {
    return undefined;
  }

  const pen = new ArrayBuffer(pens * STROKE_VERTEX_BYTES);
  const highlighter = new ArrayBuffer(highlighters * STROKE_VERTEX_BYTES);
  const views = [new DataView(pen), new DataView(highlighter)];
  const next = [0, 0];
  const ranges = new Uint32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const points = bytes.subarray(offsets[i], offsets[i + 1]);

    if (points.length === 0) {
      continue;
    }

    const kind = points[2] === STROKE_HIGHLIGHTER ? 1 : 0;
    const at = (i * INSTANCE_BYTES) / 4;
    const box = {
      x: floats[at] ?? 0,
      y: floats[at + 1] ?? 0,
      width: floats[at + 2] ?? 0,
      height: floats[at + 3] ?? 0,
      angle: angleAt(shorts, at / (INSTANCE_BYTES / 4)),
    };
    const first = next[kind] ?? 0;
    const view = views[kind];

    if (view) {
      next[kind] = writeStroke(
        view,
        first,
        box,
        points,
        colors[i * INSTANCE_BYTES + COLOR_OFFSET] ?? 0,
        order[i] ?? 0,
      );
    }

    ranges[i * 2] = first;
    ranges[i * 2 + 1] = next[kind] ?? first;
  }

  return { pen, highlighter, ranges };
}

/**
 * holdStrokes
 *
 * Args:    strokes: a chunk's strips, as its worker built them; points: its points, as the chunk
 *          holds them; frames: the slots of its bricks' frames (ClipTable.chunkSlots)
 * Purpose: each stroke's vertices given the frame it is drawn within, which only the page knows
 */
export function holdStrokes(
  strokes: ChunkStrokes,
  points: { readonly offsets: Uint32Array; readonly bytes: Uint8Array },
  frames: Float32Array,
): void {
  const pen = new DataView(strokes.pen);
  const highlighter = new DataView(strokes.highlighter);

  frames.forEach((slot, i) => {
    const to = strokes.ranges[i * 2 + 1] ?? 0;
    const view =
      points.bytes[(points.offsets[i] ?? 0) + 2] === STROKE_HIGHLIGHTER ? highlighter : pen;

    for (let v = strokes.ranges[i * 2] ?? 0; v < to; v++) {
      view.setFloat32(v * STROKE_VERTEX_BYTES + CLIP_OFFSET, slot, true);
    }
  });
}

/**
 * StrokeStrip
 *
 * Usage:  a strip written again whole when its strokes change (the live layer's, the line under
 *         way): reset(), add() each stroke, then vertices() for the GPU. Its buffer grows and is
 *         kept, so writing it again allocates nothing but the view handed out.
 */
export class StrokeStrip {
  private buffer = new ArrayBuffer(256 * STROKE_VERTEX_BYTES);
  private view = new DataView(this.buffer);
  private used = 0;

  /** No stroke. */
  reset(): void {
    this.used = 0;
  }

  /**
   * add
   *
   * Args:    box: the stroke's box from the strip's origin; points: its points; color: its
   *          colour's index; rank: its rank in the board's drawing order; clip: the slot of the
   *          frame it is drawn within (clips.ts), 0 for none
   */
  add(box: StrokeBox, points: Uint8Array, color: number, rank: number, clip = 0): void {
    const needed = (this.used + strokeVertexCount(points)) * STROKE_VERTEX_BYTES;

    if (needed > this.buffer.byteLength) {
      const grown = new ArrayBuffer(Math.max(needed, this.buffer.byteLength * 2));
      new Uint8Array(grown).set(new Uint8Array(this.buffer, 0, this.used * STROKE_VERTEX_BYTES));
      this.buffer = grown;
      this.view = new DataView(grown);
    }

    this.used = writeStroke(this.view, this.used, box, points, color, rank, clip);
  }

  /** The vertices written, as the GPU reads them. */
  vertices(): Float32Array<ArrayBuffer> {
    return new Float32Array(this.buffer, 0, (this.used * STROKE_VERTEX_BYTES) / 4);
  }
}
