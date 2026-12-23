// The frames of a recording (docs/specs/session-recorder.md, "The files of a recording"): a row a frame in
// columns made ahead, so that nothing is allocated while a frame is drawn, and the blocks of frames.bin
// they are sent as. Apart from the browser: the tests give the times.
import { DRAW, END, REST, START } from './probe.js';

/** The columns after `at`, in the file's order. */
const COLUMNS = [
  'interval',
  'work',
  'layout',
  'uploads',
  'texts',
  'arrows',
  'plots',
  'draws',
] as const;

const INTERVAL = 0;
const WORK = 1;
const DRAWS = 7;
// The part LAYOUT (3) is the column `layout` (2), and so on
const PART_TO_COLUMN = 1;

// Some 17 s at 240 images a second: sent every two
const ROWS = 4_096;
// The parts done since the last frame, some fifteen a draw
const LAPS = 4_096;

const BLOCK_HEAD = 8;
const ROW_BYTES = 8 + 4 * COLUMNS.length;
// "SRF1", read as a little-endian u32
const BLOCK_MARK = 0x31465253;

/**
 * Frames
 *
 * Usage:  `lap(part)` as each part of the work is done, `frame(at)` at each animation frame, `block()` for
 *         what is to send. A row is written when the next frame arrives, and holds the whole of one: `at`
 *         when it ended, its interval, and the work done inside it.
 * Purpose: a frame's own draw may run before or after this one's callback in the same animation frame, and
 *          the events' work before both: each part is kept with its time, and goes to the frame it was
 *          done in once that frame's start is known
 */
export class Frames {
  /** The rows waiting to be sent. */
  count = 0;
  readonly at = new Float64Array(ROWS);
  readonly columns = COLUMNS.map(() => new Float32Array(ROWS));
  /** How many parts were said since the start, for the recorder's own cost. */
  laps = 0;
  // The frame under way: its start, and its sums by column
  private start: number | undefined;
  private readonly sums = new Float64Array(COLUMNS.length);
  // The parts done since the last frame's callback: when each began and ended, what it was, and for the draw's
  // end, its calls
  private readonly lapFrom = new Float64Array(LAPS);
  private readonly lapTo = new Float64Array(LAPS);
  private readonly lapPart = new Uint8Array(LAPS);
  private readonly lapDraws = new Uint32Array(LAPS);
  private lapCount = 0;
  private drawFrom = 0;
  private last = 0;
  private drawing = false;

  constructor(
    private readonly clock: () => number,
    private readonly draws: () => number,
  ) {}

  /** When the last part was said: what comes after it in the frame is not the board's. */
  get lastLap(): number {
    return this.last;
  }

  lap(part: number): void {
    const now = this.clock();
    this.laps += 1;

    if (part === DRAW) {
      this.drawing = true;
      this.drawFrom = now;
    } else if (part !== START || this.drawing) {
      // Work begun inside the draw: what came before it is the draw's own
      this.keep(part === START ? REST : part, this.last, now, 0);

      if (part === END) {
        // The calls go to the frame the draw began in
        this.keep(DRAW, this.drawFrom, this.drawFrom, this.draws());
        this.drawing = false;
      }
    }

    this.last = now;
  }

  /**
   * frame
   *
   * Args:    at: the animation frame's time, which ends the one before
   * Returns: the row written, -1 for none (the first frame, or no room left)
   */
  frame(at: number): number {
    const { start } = this;
    let row = -1;
    let left = 0;

    // A long draw goes on past the time the browser gives the frame after it: what each part has of this frame
    // is this one's, and the rest is kept for the next
    for (let lap = 0; lap < this.lapCount; lap += 1) {
      const from = this.lapFrom[lap] ?? 0;
      const to = this.lapTo[lap] ?? 0;

      if (from <= at) {
        this.add(lap, Math.min(to, at) - Math.max(from, start ?? at));
      }

      if (to > at) {
        this.lapFrom[left] = Math.max(from, at);
        this.lapTo[left] = to;
        this.lapPart[left] = this.lapPart[lap] ?? 0;
        this.lapDraws[left] = this.lapDraws[lap] ?? 0;
        left += 1;
      }
    }

    this.lapCount = left;

    if (start !== undefined && this.count < ROWS) {
      row = this.count;
      this.count += 1;
      this.at[row] = at;
      this.sums[INTERVAL] = at - start;

      for (let column = 0; column < COLUMNS.length; column += 1) {
        const values = this.columns[column];

        if (values) {
          values[row] = this.sums[column] ?? 0;
        }
      }
    }

    this.sums.fill(0);
    this.start = at;

    return row;
  }

  /** The window is out of sight: what passes until the next frame is no frame. */
  pause(): void {
    this.start = undefined;
    this.lapCount = 0;
  }

  /**
   * block
   *
   * Args:    epoch: the clock's zero, in ms since the epoch
   * Returns: the rows waiting as a block of frames.bin, which leave the columns; none for no row
   */
  block(epoch: number): Uint8Array<ArrayBuffer> | undefined {
    const { count } = this;

    if (count === 0) {
      return undefined;
    }

    const bytes = new Uint8Array(BLOCK_HEAD + count * ROW_BYTES);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, BLOCK_MARK, true);
    view.setUint32(4, count, true);

    for (let row = 0; row < count; row += 1) {
      view.setFloat64(BLOCK_HEAD + row * 8, epoch + (this.at[row] ?? 0), true);
    }

    this.columns.forEach((values, column) => {
      const from = BLOCK_HEAD + count * (8 + 4 * column);

      for (let row = 0; row < count; row += 1) {
        view.setFloat32(from + row * 4, values[row] ?? 0, true);
      }
    });
    this.count = 0;

    return bytes;
  }

  private keep(part: number, from: number, to: number, draws: number): void {
    const lap = this.lapCount;

    if (lap < LAPS) {
      this.lapFrom[lap] = from;
      this.lapTo[lap] = to;
      this.lapPart[lap] = part;
      this.lapDraws[lap] = draws;
      this.lapCount += 1;
    }
  }

  private add(lap: number, spent: number): void {
    const part = this.lapPart[lap] ?? 0;

    if (part === DRAW) {
      this.sums[DRAWS] = (this.sums[DRAWS] ?? 0) + (this.lapDraws[lap] ?? 0);
      return;
    }

    if (spent <= 0) {
      return;
    }

    this.sums[WORK] = (this.sums[WORK] ?? 0) + spent;

    if (part > REST && part < END) {
      const column = part - PART_TO_COLUMN;
      this.sums[column] = (this.sums[column] ?? 0) + spent;
    }
  }
}

/** The longest a frame may last, in ms, whatever the screen: two images missed at 60 a second. */
const LATE_MS = 33;
/** How many of the screen's refreshes a frame may last. */
const LATE_REFRESHES = 3;

/**
 * lateAfter
 *
 * Args:    refresh: the time between two of the screen's images, in ms; undefined while it is not known
 * Returns: the interval past which a frame is late, in ms: the lesser of 33 ms and three refreshes
 */
export function lateAfter(refresh: number | undefined): number {
  return refresh === undefined ? LATE_MS : Math.min(LATE_MS, LATE_REFRESHES * refresh);
}
