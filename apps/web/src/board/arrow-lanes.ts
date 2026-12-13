// The lanes of a Database page's relations (docs/specs/database-tables.md, item 10): two relations
// whose routes would run down the same channel (their inner vertical segments at the same x,
// over the same heights), as two relations leaving the same side of a table for the same other
// table do, are moved apart, each to its lane, LANE_GAP apart, rather than drawn on top of each
// other. Two from the same row share theirs, and read as one line branching out (as workbench's
// `Lanes` do). The arrows' store places a relation's route here each time it routes it, and
// takes it out when it is deleted; a lane is never given back to the others, which keep theirs
// until they are routed again. Allocation free: the segments are kept in columns by slot.

/** The space between two lanes of a channel, in board units. */
export const LANE_GAP = 8;

// The lanes tried, in order, around the channel's own (0): one each side, then two
const LANES = [0, 1, -1, 2, -2] as const;

// The inner vertical segments kept for a route: the first ones, an elbow between two rows
// having one, two when it goes around a table
const SEGMENTS = 3;

/**
 * Lanes
 *
 * Usage:  place() each relation's route as it is routed, remove() it once it is not one; clear()
 *         when the page shown is no longer a Database page.
 */
export class Lanes {
  // By slot: its segments' channel (the x routed), top and bottom, and lane; its number of
  // segments, and its source (the row it leaves)
  private xs = new Float64Array(SEGMENTS * 16);
  private tops = new Float64Array(SEGMENTS * 16);
  private bottoms = new Float64Array(SEGMENTS * 16);
  private lanes = new Int8Array(SEGMENTS * 16);
  private counts = new Uint8Array(16);
  private sources = new Float64Array(16);
  // The slots with segments, densely, and where each is in that list (-1 for none)
  private listed = new Int32Array(16);
  private listedCount = 0;
  private where = new Int32Array(16).fill(-1);

  /**
   * place
   *
   * Args:
   *   - slot:   the relation's slot in the arrows' store
   *   - source: what it leaves (its first end's brick): routes of one source share their lanes
   *   - route:  its route's points, x then y, from the start, moved in place to their lanes
   *   - count:  its number of points
   *
   * Purpose: each inner vertical segment of the route (neither the first nor the last segment)
   * moved across to the first lane of its channel no other source's segment takes over the same
   * heights, or to the lane of a segment of its own source there
   */
  place(slot: number, source: number, route: Float64Array, count: number): void {
    this.remove(slot);
    this.grow(slot);
    let kept = 0;

    for (let i = 1; i + 2 < count && kept < SEGMENTS; i += 1) {
      const x = route[i * 2] ?? 0;

      if (x !== route[i * 2 + 2]) {
        continue;
      }

      const ya = route[i * 2 + 1] ?? 0;
      const yb = route[i * 2 + 3] ?? 0;
      const top = Math.min(ya, yb);
      const bottom = Math.max(ya, yb);
      const lane = this.laneFor(slot, source, x, top, bottom);
      const at = slot * SEGMENTS + kept;
      this.xs[at] = x;
      this.tops[at] = top;
      this.bottoms[at] = bottom;
      this.lanes[at] = lane;
      kept += 1;
      route[i * 2] = x + lane * LANE_GAP;
      route[i * 2 + 2] = x + lane * LANE_GAP;
    }

    this.counts[slot] = kept;
    this.sources[slot] = source;

    if (kept > 0) {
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

  /**
   * clear
   *
   * Purpose: every route forgotten (another page shown)
   */
  clear(): void {
    for (let i = 0; i < this.listedCount; i += 1) {
      const slot = this.listed[i] ?? 0;
      this.where[slot] = -1;
      this.counts[slot] = 0;
    }

    this.listedCount = 0;
  }

  // The lane of a segment on channel x from top to bottom: its source's there, else the first
  // the other sources' segments over those heights leave free (the channel's own when all are
  // taken)
  private laneFor(slot: number, source: number, x: number, top: number, bottom: number): number {
    let taken = 0;

    for (let i = 0; i < this.listedCount; i += 1) {
      const other = this.listed[i] ?? 0;

      if (other === slot) {
        continue;
      }

      const segments = this.counts[other] ?? 0;

      for (let j = 0; j < segments; j += 1) {
        const at = other * SEGMENTS + j;

        if (
          Math.abs((this.xs[at] ?? 0) - x) >= 0.5 ||
          (this.tops[at] ?? 0) >= bottom ||
          top >= (this.bottoms[at] ?? 0)
        ) {
          continue;
        }

        const lane = this.lanes[at] ?? 0;

        if (this.sources[other] === source) {
          return lane;
        }

        taken |= 1 << (lane + 2);
      }
    }

    for (const lane of LANES) {
      if ((taken & (1 << (lane + 2))) === 0) {
        return lane;
      }
    }

    return 0;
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

    const grown = <T extends Float64Array | Int8Array | Uint8Array | Int32Array>(
      column: T,
      size: number,
      fill = 0,
    ): T => {
      const next = new (column.constructor as new (n: number) => T)(size);
      next.fill(fill);
      next.set(column);
      return next;
    };

    this.xs = grown(this.xs, length * SEGMENTS);
    this.tops = grown(this.tops, length * SEGMENTS);
    this.bottoms = grown(this.bottoms, length * SEGMENTS);
    this.lanes = grown(this.lanes, length * SEGMENTS);
    this.counts = grown(this.counts, length);
    this.sources = grown(this.sources, length);
    this.listed = grown(this.listed, length);
    this.where = grown(this.where, length, -1);
  }
}
