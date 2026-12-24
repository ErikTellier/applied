// The lanes of a database page's relations (docs/specs/database-diagram.md, item 15): two of them whose
// routes would run down the same channel, or along the same gap between two rows of tables, are moved
// apart, LANE_GAP between them, rather than drawn on top of each other, where neither could be followed.
// The arrows' store has a relation's route placed here each time it routes it (board/arrows.ts), and
// taken out when it is no longer one; a lane once taken is kept until its relation is routed again, so that
// a table dragged moves its own lines alone. After the class of the same name of the version 1.0
// (24c1ddd3~1, board/arrow-lanes.ts), which knew the vertical lines of a same channel only.
//
// Nothing is allocated while a route is placed: the segments are kept in columns, by slot.

/** The space between two lanes, in board units. */
export const LANE_GAP = 10;

// What is left at the ends of a line for the marks of "one" and "many"
const ENDS = 16;

// How many lanes are looked at on each side of where the route wants to be
const REACH = 7;

// How far into the clearance of a table a lane may go: the boxes given are grown by it (arrow-obstacles.ts)
const INTO = 9;

// The segments kept for a route: an elbow has one or three, a few more when it goes around tables
const SEGMENTS = 9;

/**
 * Lanes
 *
 * Usage:  place() a relation's route as it is routed, remove() it once it is none.
 */
export class Lanes {
  // By slot, SEGMENTS each: a segment's place across (its x when it is vertical), its two ends along, and
  // whether it is vertical
  private across = new Float64Array(SEGMENTS * 16);
  private from = new Float64Array(SEGMENTS * 16);
  private to = new Float64Array(SEGMENTS * 16);
  private upright = new Uint8Array(SEGMENTS * 16);
  private counts = new Uint8Array(16);
  // The slots with segments, densely, and where each is in that list (-1 for none)
  private listed = new Int32Array(16);
  private listedCount = 0;
  private where = new Int32Array(16).fill(-1);
  // How many other lines are in each lane looked at, for the segment being placed
  private readonly taken = new Uint16Array(REACH * 2 + 1);

  /**
   * place
   *
   * Args:
   *   - slot:   the relation's slot in the arrows' store
   *   - route:  its route's points, x then y, from its start, moved in place to their lanes
   *   - count:  its number of points
   *   - boxes:  the bricks it goes around, minX, minY, maxX, maxY each, grown by their clearance
   *   - boxCount: how many there are
   *
   * Purpose: each segment between the first and the last moved across to the nearest lane no other
   *          relation's segment takes over the same length, and that no brick is in; to the least taken when
   *          all are
   */
  place(
    slot: number,
    route: Float64Array,
    count: number,
    boxes: Float64Array | undefined,
    boxCount: number,
  ): void {
    this.remove(slot);
    this.grow(slot);

    for (let i = 1; i + 2 < count; i += 1) {
      this.move(route, i, boxes, boxCount);
    }

    const kept = Math.min(count - 1, SEGMENTS);

    for (let i = 0; i < kept; i += 1) {
      const at = slot * SEGMENTS + i;
      const x = route[i * 2] ?? 0;
      const y = route[i * 2 + 1] ?? 0;
      const nextX = route[i * 2 + 2] ?? 0;
      const nextY = route[i * 2 + 3] ?? 0;
      const upright = x === nextX;
      this.upright[at] = upright ? 1 : 0;
      this.across[at] = upright ? x : y;
      this.from[at] = upright ? Math.min(y, nextY) : Math.min(x, nextX);
      this.to[at] = upright ? Math.max(y, nextY) : Math.max(x, nextX);
    }

    if (kept > 0) {
      this.counts[slot] = kept;
      this.where[slot] = this.listedCount;
      this.listed[this.listedCount] = slot;
      this.listedCount += 1;
    }
  }

  /**
   * remove
   *
   * Args:    slot: a relation's slot
   * Purpose: its segments forgotten: they take no lane from the others any more
   */
  remove(slot: number): void {
    const at = slot < this.where.length ? (this.where[slot] ?? -1) : -1;

    if (at < 0) {
      return;
    }

    // The last listed takes its place
    const last = this.listed[this.listedCount - 1] ?? 0;
    this.listed[at] = last;
    this.where[last] = at;
    this.listedCount -= 1;
    this.where[slot] = -1;
    this.counts[slot] = 0;
  }

  // The segment from a route's point `i` to the next moved to its lane
  private move(
    route: Float64Array,
    i: number,
    boxes: Float64Array | undefined,
    boxCount: number,
  ): void {
    const upright = route[i * 2] === route[i * 2 + 2];
    // The coordinate across the segment, and along it
    const a = upright ? 0 : 1;
    const b = 1 - a;
    const now = route[i * 2 + a] ?? 0;
    const start = route[i * 2 + b] ?? 0;
    const end = route[i * 2 + 2 + b] ?? 0;
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    const before = route[i * 2 - 2 + a] ?? 0;
    const after = route[i * 2 + 4 + a] ?? 0;

    // Not an elbow's segment, or one of no length
    if (now !== route[i * 2 + 2 + a] || to - from < 1) {
      return;
    }

    // It stays on the side it is of what comes before and after it, with the room their marks take
    const least = Math.max(
      before < now ? before + ENDS : -Infinity,
      after < now ? after + ENDS : -Infinity,
    );
    const most = Math.min(
      before > now ? before - ENDS : Infinity,
      after > now ? after - ENDS : Infinity,
    );
    this.count(upright ? 1 : 0, now, from, to);
    let best = REACH;
    let fewest = Infinity;

    // The lane it is in, then one on each side, further and further
    for (let step = 0; step <= REACH * 2; step += 1) {
      const lane = REACH + (step % 2 === 0 ? -step / 2 : (step + 1) / 2);
      const place = now + (lane - REACH) * LANE_GAP;
      const others = this.taken[lane] ?? 0;

      if (
        others < fewest &&
        (step === 0 ||
          (place >= least && place <= most && clear(boxes, boxCount, a, place, from, to)))
      ) {
        best = lane;
        fewest = others;

        if (others === 0) {
          break;
        }
      }
    }

    const place = now + (best - REACH) * LANE_GAP;
    route[i * 2 + a] = place;
    route[i * 2 + 2 + a] = place;
  }

  // The others' segments beside one, counted by lane
  private count(upright: number, now: number, from: number, to: number): void {
    const { taken } = this;
    taken.fill(0);

    for (let i = 0; i < this.listedCount; i += 1) {
      const other = this.listed[i] ?? 0;
      const first = other * SEGMENTS;
      const last = first + (this.counts[other] ?? 0);

      for (let at = first; at < last; at += 1) {
        const away = (this.across[at] ?? 0) - now;

        if (
          this.upright[at] !== upright ||
          Math.abs(away) >= (REACH + 1) * LANE_GAP ||
          (this.from[at] ?? 0) >= to ||
          from >= (this.to[at] ?? 0)
        ) {
          continue;
        }

        // One between two lanes takes both: closer than a gap, two lines read as one
        const lane = away / LANE_GAP + REACH;
        const low = Math.floor(lane + 0.05);
        const high = Math.ceil(lane - 0.05);

        if (low >= 0 && low < taken.length) {
          taken[low] = (taken[low] ?? 0) + 1;
        }

        if (high !== low && high >= 0 && high < taken.length) {
          taken[high] = (taken[high] ?? 0) + 1;
        }
      }
    }
  }

  // The columns made room for a slot, doubled
  private grow(slot: number): void {
    if (slot < this.counts.length) {
      return;
    }

    let length = this.counts.length;

    while (length <= slot) {
      length *= 2;
    }

    const doubles = (column: Float64Array): Float64Array<ArrayBuffer> => {
      const next = new Float64Array(length * SEGMENTS);
      next.set(column);
      return next;
    };
    const { upright, counts, listed, where } = this;
    this.across = doubles(this.across);
    this.from = doubles(this.from);
    this.to = doubles(this.to);
    this.upright = new Uint8Array(length * SEGMENTS);
    this.upright.set(upright);
    this.counts = new Uint8Array(length);
    this.counts.set(counts);
    this.listed = new Int32Array(length);
    this.listed.set(listed);
    this.where = new Int32Array(length).fill(-1);
    this.where.set(where);
  }
}

// Whether no brick gone around is where a segment would be, `a` the coordinate across it
function clear(
  boxes: Float64Array | undefined,
  count: number,
  a: number,
  place: number,
  from: number,
  to: number,
): boolean {
  for (let i = 0; boxes && i < count; i += 1) {
    if (
      place > (boxes[i * 4 + a] ?? 0) + INTO &&
      place < (boxes[i * 4 + 2 + a] ?? 0) - INTO &&
      to > (boxes[i * 4 + 1 - a] ?? 0) + INTO &&
      from < (boxes[i * 4 + 3 - a] ?? 0) - INTO
    ) {
      return false;
    }
  }

  return true;
}
