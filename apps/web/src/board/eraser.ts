// The Eraser (docs/specs/one-simple-app.md, item 32): pressed, it rubs out the pencil strokes the pointer
// goes over, each whole, and nothing else on the board. One press is one step of the history. A long line,
// drawn in several pieces, goes as the one line it is. Loaded when the tool is first taken.
import { SHAPE_STROKE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { STROKE_HEADER_BYTES, STROKE_POINT_BYTES, STROKE_STEPS } from '@applied/contracts/stroke';
import type { Point } from './camera.js';
import { bricksMeeting, type HitSource } from './hit-test.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import { unturned } from './rotation.js';
import { pointsOf, strokeDistance } from './stroke-shape.js';

/** How near a stroke the pointer rubs it out, in screen pixels. */
export const ERASER_REACH_PX = 6;

// Two pieces of one line end and start at the same place, but for the rounding of their points
const JOINED = 1;

/**
 * EraserHost
 *
 * Usage:  what the eraser reads of the board and does to it.
 *   - source: the bricks drawn; fieldsOf, groupsOf, inGroup: the editor's
 *   - kept: whether an object is left where it is (locked, or not drawn)
 *   - begin, end: a step of the history opened and closed; remove: strokes deleted
 */
export interface EraserHost {
  source: HitSource;
  fieldsOf: (key: string) => BrickFields | undefined;
  groupsOf: (key: string) => readonly number[];
  inGroup: (group: number) => string[];
  kept: (key: string) => boolean;
  begin: () => void;
  end: () => void;
  remove: (keys: string[]) => void;
}

/** What the eraser does with the pointer, its places on the board. */
export interface Eraser {
  press: (at: Point, scale: number) => void;
  move: (at: Point, scale: number) => void;
  release: () => void;
}

/**
 * eraserOf
 *
 * Args:    host: the board
 * Returns: the eraser: from a press to its release, every stroke on the pointer's way is deleted
 */
export function eraserOf(host: EraserHost): Eraser {
  let last: Point | undefined;

  // The strokes between two places, looked for at each reach along the way so a quick move misses none
  const rub = (from: Point, to: Point, scale: number): void => {
    // Further out the strokes are drawn as squares: nothing one can aim at
    if (scale < SQUARES_MIN_SCALE) {
      return;
    }

    const reach = ERASER_REACH_PX / scale;
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / reach));
    const near = bricksMeeting(host.source, {
      minX: Math.min(from.x, to.x) - reach,
      minY: Math.min(from.y, to.y) - reach,
      maxX: Math.max(from.x, to.x) + reach,
      maxY: Math.max(from.y, to.y) + reach,
    }).filter(({ shape }) => shape === SHAPE_STROKE);
    const met = new Set<string>();

    for (const { key } of near) {
      const fields = host.fieldsOf(key);

      if (!fields || met.has(key)) {
        continue;
      }

      const points = pointsOf(fields.points);

      for (let i = 0; i <= steps; i += 1) {
        const x = from.x + ((to.x - from.x) * i) / steps;
        const y = from.y + ((to.y - from.y) * i) / steps;
        const own = unturned(x, y, fields);

        if (strokeDistance(own.x, own.y, fields, points) <= reach) {
          lineOf(host, key).forEach((piece) => met.add(piece));
          break;
        }
      }
    }

    const gone = [...met].filter((key) => !host.kept(key));

    if (gone.length > 0) {
      host.remove(gone);
    }
  };

  return {
    press: (at, scale) => {
      host.begin();
      last = at;
      rub(at, at, scale);
    },
    move: (at, scale) => {
      if (last) {
        rub(last, at, scale);
        last = at;
      }
    },
    release: () => {
      if (last) {
        last = undefined;
        host.end();
      }
    },
  };
}

// The pieces of the line a stroke is part of: those of its group it is joined to, end to start. Other
// strokes one has grouped with it stay
function lineOf(host: EraserHost, key: string): string[] {
  const group = host.groupsOf(key).at(-1);

  if (group === undefined) {
    return [key];
  }

  const others = new Map(
    host.inGroup(group).flatMap((other) => {
      const fields = host.fieldsOf(other);
      return fields?.shape === SHAPE_STROKE ? [[other, endsOf(fields)] as const] : [];
    }),
  );
  const line = [key];

  // Grows as it is read: each piece found brings those joined to it
  for (const piece of line) {
    const ends = others.get(piece);
    others.delete(piece);

    for (const [other, theirs] of others) {
      if (ends && (near(ends.last, theirs.first) || near(ends.first, theirs.last))) {
        line.push(other);
      }
    }
  }

  return [...new Set(line)];
}

const near = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= JOINED;

// Where a stroke starts and ends on the board, not turned
function endsOf(fields: BrickFields): { first: Point; last: Point } {
  const bytes = pointsOf(fields.points);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = Math.floor((bytes.length - STROKE_HEADER_BYTES) / STROKE_POINT_BYTES);
  const at = (i: number): Point => {
    const from = STROKE_HEADER_BYTES + i * STROKE_POINT_BYTES;
    return {
      x: fields.x + (view.getUint16(from, true) / STROKE_STEPS) * fields.width,
      y: fields.y + (view.getUint16(from + 2, true) / STROKE_STEPS) * fields.height,
    };
  };

  return count > 0
    ? { first: at(0), last: at(count - 1) }
    : { first: { x: fields.x, y: fields.y }, last: { x: fields.x, y: fields.y } };
}
