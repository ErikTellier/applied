// The timeline drawn on a canvas (docs/specs/session-recorder.md, item 10): the lanes one under the other, each
// thing as high as it lasted, so that what is late stands out by its height; the strip of the whole session; and
// the frames round one of them. What is looked at is found in lanes.ts; nothing here goes over the whole session.
import type { Span } from '@applied/contracts/session-recording';
import {
  barsIn,
  lowerBound,
  type BarLane,
  type Bars,
  type Curve,
  type Lanes,
  type Stretch,
} from './lanes.js';
import { clock, duration, shortRoute } from './words.js';

/** The window's colours, the ones of tokens.css and of the canvas chosen. */
export const COLOURS = {
  text: '#1d2128',
  muted: '#5b6270',
  line: '#d5d9df',
  faint: '#eceef1',
  calm: '#c9d0da',
  page: '#2563eb',
  server: '#0f8f80',
  database: '#c2620c',
  late: '#b42318',
} as const;

/** The timeline's lanes, from the top. */
export type LaneName = 'actions' | 'openings' | 'frames' | 'requests' | 'server' | 'memory';

/** Where a lane is drawn, in px from the canvas's top. */
export interface LaneBox {
  name: LaneName;
  top: number;
  height: number;
}

// The canvas chosen's, on 498 px, and how what is left of a larger window is shared out
const DESIGNED: readonly (LaneBox & { grows: number })[] = [
  { name: 'actions', top: 24, height: 72, grows: 0.2 },
  { name: 'openings', top: 104, height: 24, grows: 0 },
  { name: 'frames', top: 136, height: 132, grows: 0.4 },
  { name: 'requests', top: 276, height: 74, grows: 0.18 },
  { name: 'server', top: 358, height: 74, grows: 0.18 },
  { name: 'memory', top: 440, height: 54, grows: 0.04 },
];
const DESIGNED_HEIGHT = 498;
const TICKS_HEIGHT = 20;

/**
 * laneBoxes
 *
 * Args:    height: the canvas's
 * Returns: where each lane is: as designed, higher in a larger window, all of them lower in a smaller one
 */
export function laneBoxes(height: number): LaneBox[] {
  const more = Math.max(0, height - DESIGNED_HEIGHT);
  const shrunk = Math.min(1, (height - TICKS_HEIGHT) / (DESIGNED_HEIGHT - TICKS_HEIGHT));
  let pushed = 0;

  return DESIGNED.map(({ name, top, height: designed, grows }) => {
    const box = {
      name,
      top: TICKS_HEIGHT + (top - TICKS_HEIGHT) * shrunk + pushed,
      height: designed * shrunk + more * grows,
    };
    pushed += more * grows;
    return box;
  });
}

/** What of the lanes is said beside them: up to what each is drawn, ms (0 for nothing in sight), and memory. */
export interface Scales {
  actions: number;
  requests: number;
  server: number;
  frames: number;
  page: number;
  served: number;
}

const NICE = [2, 5, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
const nice = (value: number): number =>
  NICE.find((step) => step >= value) ?? Math.ceil(value / 60_000) * 60_000;

/** Up to what a lane of frames is drawn: 40 ms, or what leaves a late frame room over the line. */
const frameScale = (late: number): number => Math.max(40, Math.ceil(late * 2.4));

// The room kept over a lane's bars for their labels
const LABELS_HEIGHT = 16;
// Under this width a frame is no longer drawn alone
const ALONE_PX = 1.6;
const LATE_PX = 2.5;
// Late frames nearer than this one another are drawn thinner, so that a session of them is not one red block
const LATE_APART_PX = 5;
// Past this many bars in sight, one a pixel is drawn
const BARS_ALONE = 1_500;
const LABELS = 7;
const FONT = 'inter, system-ui, sans-serif';

const TICK_STEPS = [
  5, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 30_000, 60_000, 120_000, 300_000,
  600_000, 1_200_000, 3_600_000,
];

/**
 * ticks
 *
 * Args:    stretch: ms from the session's start; width: px; apart: the least px between two
 * Returns: the moments written along the top, and where
 */
export function ticks(
  { from, to }: Stretch,
  width: number,
  apart = 78,
): { x: number; text: string }[] {
  const step =
    TICK_STEPS.find((one) => ((to - from) / one) * apart <= width) ?? Number(TICK_STEPS.at(-1));
  const digits = step < 10 ? 3 : step < 100 ? 2 : step < 1_000 ? 1 : 0;
  const found: { x: number; text: string }[] = [];

  for (let i = Math.ceil(from / step - 1e-6); i * step <= to; i++) {
    const x = ((i * step - from) / (to - from)) * width;

    // Cut at the right edge, it would be read as another
    if (x <= width - 38) {
      found.push({ x, text: clock(i * step, digits) });
    }
  }

  return found;
}

// Where the frames of a stretch are drawn
interface FramesBox {
  top: number;
  height: number;
  width: number;
  most: number;
}

interface Label {
  x: number;
  top: number;
  text: string;
  strong: boolean;
}

/**
 * paintFrames
 *
 * Args:    to: a canvas; lanes; stretch: ms since the epoch; box: where, and up to how many ms; line: whether
 *          the limit is drawn
 * Returns: the late frames in sight, to be labelled: where, and how long
 */
function paintFrames(
  to: CanvasRenderingContext2D,
  lanes: Lanes,
  stretch: Stretch,
  { top, height, width, most }: FramesBox,
  line: boolean,
): { x: number; top: number; interval: number }[] {
  const { frames, late, lates, calm, work } = lanes;
  const scale = width / (stretch.to - stretch.from);
  const foot = top + height;
  const tall = (ms: number): number => Math.min(height, (ms / most) * height);
  const first = lowerBound(frames.at, stretch.from);
  // The frame under way at the end is in sight too
  const last = Math.min(frames.count, lowerBound(frames.at, stretch.to) + 1);
  const seen: { x: number; top: number; interval: number }[] = [];
  const alone = width / Math.max(1, last - first) >= ALONE_PX;

  if (alone) {
    for (const drawn of ['calm', 'work'] as const) {
      to.fillStyle = drawn === 'calm' ? COLOURS.calm : COLOURS.page;

      for (let row = first; row < last; row++) {
        const interval = Number(frames.interval[row]);
        const ms = drawn === 'calm' ? interval : Number(frames.work[row]);

        if (interval <= late && ms > 0) {
          const wide = interval * scale;
          const x = (Number(frames.at[row]) - interval - stretch.from) * scale;
          to.fillRect(x, foot - tall(ms), wide - Math.min(1.5, wide * 0.22), tall(ms));
        }
      }
    }
  } else {
    // One column a pixel, as high as the longest frame there
    let row = first;

    for (let x = 0; x < width; x++) {
      const next = lowerBound(frames.at, stretch.from + (x + 1) / scale);
      // A pixel without a frame's end is inside the next one
      const until = Math.max(next, Math.min(row + 1, last));
      const longest = calm.most(row, until);

      if (longest > 0) {
        to.fillStyle = COLOURS.calm;
        to.fillRect(x, foot - tall(longest), 1, tall(longest));
        to.fillStyle = COLOURS.page;
        const worked = Math.min(tall(work.most(row, until)), tall(longest));
        to.fillRect(x, foot - worked, 1, worked);
      }

      row = next;
    }
  }

  to.fillStyle = COLOURS.late;
  let place = 0;
  let high = lates.length;

  while (place < high) {
    const middle = (place + high) >> 1;

    if (Number(lates[middle]) < first) {
      place = middle + 1;
    } else {
      high = middle;
    }
  }

  let past = place;

  while (past < lates.length && Number(lates[past]) < last) {
    past++;
  }

  const thin = Math.min(LATE_PX, Math.max(0.5, (width / (past - place) / LATE_APART_PX) * LATE_PX));

  for (; place < past; place++) {
    const row = Number(lates[place]);
    const interval = Number(frames.interval[row]);
    const from = Math.max(0, (Number(frames.at[row]) - interval - stretch.from) * scale);
    const end = Math.min(width, (Number(frames.at[row]) - stretch.from) * scale);

    if (from < width) {
      const wide = Math.max(thin, end - from);
      to.fillRect(Math.min(width - thin, from), foot - tall(interval), wide, tall(interval));
      seen.push({ x: from + wide / 2, top: foot - tall(interval), interval });
    }
  }

  if (line) {
    const y = Math.round(foot - tall(late)) + 0.5;
    to.strokeStyle = COLOURS.muted;
    to.lineWidth = 1.5;
    to.setLineDash([6, 4]);
    to.beginPath();
    to.moveTo(0, y);
    to.lineTo(width, y);
    to.stroke();
    to.setLineDash([]);
    to.lineWidth = 1;
  }

  return seen;
}

/** The strip of the whole session, px. */
export const STRIP_HEIGHT = 72;
const STRIP_FRAMES = { top: 24, height: 33 };

/**
 * paintStrip
 *
 * Args:    to: a canvas, sized; lanes; width: px
 * Purpose: every frame of the session in one line, the late ones over the others, and when
 */
export function paintStrip(to: CanvasRenderingContext2D, lanes: Lanes, width: number): void {
  const foot = STRIP_FRAMES.top + STRIP_FRAMES.height;
  to.clearRect(0, 0, width, STRIP_HEIGHT);
  paintFrames(to, lanes, lanes, { ...STRIP_FRAMES, width, most: frameScale(lanes.late) }, false);
  to.fillStyle = COLOURS.line;
  to.fillRect(0, foot, width, 1);
  to.fillStyle = COLOURS.muted;
  to.font = `11px ${FONT}`;
  to.textBaseline = 'top';

  for (const { x, text } of ticks({ from: 0, to: lanes.to - lanes.from }, width, 90)) {
    to.fillText(text, x, foot + 3);
  }
}

/** The frames round a late one, px. */
export const AROUND_HEIGHT = 138;
const AROUND_TOP = 18;
const AROUND_FOOT = 119;
// Shown before and after the frame, ms
const BEFORE = 200;
const AFTER = 130;

/**
 * paintAround
 *
 * Args:    to: a canvas, sized; lanes; frame: a late one, by its end and how long it lasted; width: px
 * Purpose: it among its neighbours, each as wide and as high as it lasted, over the line of what is late
 */
export function paintAround(
  to: CanvasRenderingContext2D,
  lanes: Lanes,
  { at, interval }: { at: number; interval: number },
  width: number,
): void {
  const stretch = { from: at - interval - BEFORE, to: at + AFTER };
  // A frame far over the others keeps its height, and the line its place under it
  const most = Math.max(frameScale(lanes.late), interval);
  const height = AROUND_FOOT - AROUND_TOP;
  to.clearRect(0, 0, width, AROUND_HEIGHT);
  const seen = paintFrames(to, lanes, stretch, { top: AROUND_TOP, height, width, most }, true);
  to.fillStyle = COLOURS.line;
  to.fillRect(0, AROUND_FOOT, width, 1);
  to.textBaseline = 'top';
  to.font = `11px ${FONT}`;
  to.fillStyle = COLOURS.muted;

  for (const { x, text } of ticks(
    { from: stretch.from - lanes.from, to: stretch.to - lanes.from },
    width,
  )) {
    to.fillText(text, x, AROUND_FOOT + 5);
  }

  const said = `late from ${lanes.late.toFixed(1)} ms`;
  const line = AROUND_FOOT - (lanes.late / most) * height;
  to.fillStyle = '#fff';
  to.fillRect(0, line - 16, to.measureText(said).width + 6, 13);
  to.fillStyle = COLOURS.muted;
  to.fillText(said, 0, line - 15);
  to.font = `600 12px ${FONT}`;
  to.fillStyle = COLOURS.text;

  for (const one of seen) {
    const text = duration(one.interval);
    const half = to.measureText(text).width / 2;
    const x = Math.min(width - 2 * half, Math.max(0, one.x - half));
    to.fillText(text, x, Math.max(0, one.top - 15));
  }
}

const NAMES = {
  actions: (span: Span): string => span.name.replace(/^action /u, ''),
  openings: (span: Span): string => span.name,
  requests: (span: Span): string => shortRoute(span.name),
  server: (span: Span): string => shortRoute(span.name),
} as const;

interface BarsBox {
  top: number;
  height: number;
  width: number;
  colour: string;
  most: number;
}

// The bars of a lane: as high as they lasted, as wide on the axis
function paintBars(
  to: CanvasRenderingContext2D,
  bars: Bars,
  stretch: Stretch,
  { top, height, width, colour, most }: BarsBox,
): void {
  const scale = width / (stretch.to - stretch.from);
  const [first, last] = barsIn(bars, stretch);
  const foot = top + height;
  to.fillStyle = colour;

  if (last - first > BARS_ALONE) {
    let place = lowerBound(bars.start, stretch.from);

    for (let x = 0; x < width; x++) {
      const next = lowerBound(bars.start, stretch.from + (x + 1) / scale);
      const tall = (bars.peaks.most(place, next) / most) * height;
      to.fillRect(x, foot - tall, 1, tall);
      place = next;
    }

    return;
  }

  for (let i = first; i < last; i++) {
    const lasts = Number(bars.lasts[i]);
    const from = Math.max(0, (Number(bars.start[i]) - stretch.from) * scale);
    const end = Math.min(width, (Number(bars.start[i]) + lasts - stretch.from) * scale);

    if (end >= 0) {
      const tall = Math.min(height, (lasts / most) * height);
      to.fillRect(from, foot - tall, Math.max(1.6, end - from), tall);
    }
  }
}

// The longest of a lane in sight, ms
function longestIn(bars: Bars, stretch: Stretch): number {
  const [first, last] = barsIn(bars, stretch);

  if (last - first > BARS_ALONE) {
    return bars.peaks.most(lowerBound(bars.start, stretch.from), last);
  }

  let longest = 0;

  for (let i = first; i < last; i++) {
    if (Number(bars.start[i]) + Number(bars.lasts[i]) > stretch.from) {
      longest = Math.max(longest, Number(bars.lasts[i]));
    }
  }

  return longest;
}

// More bars than this are not put in order to be named: the longest of each part of the width is
const ORDERED = 200;

// The places of the bars worth a name, the longest first
function longestOf(bars: Bars, { from, to }: Stretch, first: number, last: number): number[] {
  const inSight = (i: number): boolean => Number(bars.start[i]) + Number(bars.lasts[i]) > from;
  const longer = (a: number, b: number): number => Number(bars.lasts[b]) - Number(bars.lasts[a]);

  if (last - first <= ORDERED) {
    return Array.from({ length: last - first }, (_, i) => first + i)
      .filter(inSight)
      .sort(longer);
  }

  const best: number[] = [];

  for (let i = first; i < last; i++) {
    if (inSight(i)) {
      const part = Math.max(0, Math.floor(((Number(bars.start[i]) - from) / (to - from)) * LABELS));
      const other = best[part];
      best[part] = other === undefined || longer(other, i) > 0 ? i : other;
    }
  }

  // The parts without a bar are holes, left out
  return best.flatMap((i) => i).sort(longer);
}

// The longest bars in sight named, as far as they do not cover one another
function labelsOf(
  to: CanvasRenderingContext2D,
  bars: Bars,
  lane: BarLane,
  stretch: Stretch,
  box: BarsBox,
): Label[] {
  const { top, height, width, most } = box;
  const scale = width / (stretch.to - stretch.from);
  const [first, last] = barsIn(bars, stretch);

  // So many in sight that no name says which bar is meant
  if (last - first > BARS_ALONE) {
    return [];
  }

  const taken: { from: number; to: number }[] = [];
  const labels: Label[] = [];
  const longest = longestOf(bars, stretch, first, last);

  for (const i of longest) {
    const span = bars.spans[i];

    if (span === undefined || labels.length >= LABELS) {
      break;
    }

    const lasts = Number(bars.lasts[i]);
    const text = `${NAMES[lane](span)} ${duration(lasts)}`;
    const wide = to.measureText(text).width + 8;
    const x = Math.min(width - wide, Math.max(0, (Number(bars.start[i]) - stretch.from) * scale));

    if (!taken.some((one) => x < one.to && x + wide > one.from)) {
      taken.push({ from: x, to: x + wide });
      labels.push({
        x: x + 2,
        top:
          lane === 'openings'
            ? top + 8
            : top + height - Math.min(height, (lasts / most) * height) - LABELS_HEIGHT + 1,
        text,
        strong: labels.length === 0,
      });
    }
  }

  return labels;
}

function paintCurve(
  to: CanvasRenderingContext2D,
  { at, values }: Curve,
  stretch: Stretch,
  { top, height, width, colour, most }: BarsBox,
): void {
  const scale = width / (stretch.to - stretch.from);
  // An hour is 3 600 points, about one a pixel or two
  const step = Math.max(1, Math.floor(at.length / 4_000));
  to.strokeStyle = colour;
  to.lineWidth = 2;
  to.lineJoin = 'round';
  to.beginPath();
  let begun = false;

  for (let i = 0; i < at.length; i += step) {
    const x = (Number(at[i]) - stretch.from) * scale;
    const next = (Number(at[Math.min(at.length - 1, i + step)]) - stretch.from) * scale;

    if (next >= 0) {
      const y = top + height - (Number(values[i]) / most) * height;

      if (begun) {
        to.lineTo(x, y);
      } else {
        to.moveTo(x, y);
        begun = true;
      }
    }

    if (x > width) {
      break;
    }
  }

  to.stroke();
  to.lineWidth = 1;
}

const highestIn = ({ at, values }: Curve, { from, to }: Stretch): number =>
  values.reduce(
    (most, value, i) =>
      (at[i + 1] ?? Infinity) >= from && (at[i - 1] ?? -Infinity) <= to
        ? Math.max(most, value)
        : most,
    0,
  );

/** What is picked on the timeline: a frame, by its row, or a bar of a lane. */
export type Picked = { row: number } | { lane: BarLane; span: Span; lasts: number };

/**
 * Look
 *
 * Usage:  what the timeline shows.
 * Fields: stretch (ms since the epoch); width, height (px); ratio (the screen's px a CSS px); picked
 */
export interface Look {
  stretch: Stretch;
  width: number;
  height: number;
  ratio: number;
  picked: Picked | undefined;
}

/**
 * paintTimeline
 *
 * Args:    to: a canvas, sized; lanes; look: what is shown
 * Returns: up to what each lane is drawn, for the names beside them
 */
export function paintTimeline(to: CanvasRenderingContext2D, lanes: Lanes, look: Look): Scales {
  const { stretch, width, height, ratio, picked } = look;
  const scale = width / (stretch.to - stretch.from);
  const boxes = Object.fromEntries(laneBoxes(height).map((box) => [box.name, box])) as Record<
    LaneName,
    LaneBox
  >;
  to.setTransform(ratio, 0, 0, ratio, 0, 0);
  to.clearRect(0, 0, width, height);
  to.textBaseline = 'top';
  to.font = `11px ${FONT}`;

  // The moments, and a line under each
  const session = { from: stretch.from - lanes.from, to: stretch.to - lanes.from };

  for (const { x, text } of ticks(session, width)) {
    to.fillStyle = COLOURS.faint;
    to.fillRect(Math.round(x), TICKS_HEIGHT, 1, height - TICKS_HEIGHT);
    to.fillStyle = COLOURS.muted;
    to.fillText(text, x + 4, 5);
  }

  to.fillStyle = COLOURS.line;

  for (const { name, top, height: tall } of Object.values(boxes)) {
    if (name !== 'openings') {
      to.fillRect(0, Math.round(top + tall), width, 1);
    }
  }

  const labels: Label[] = [];
  const most = {
    actions: nice(longestIn(lanes.actions, stretch)),
    requests: nice(longestIn(lanes.requests, stretch)),
    server: nice(longestIn(lanes.server, stretch)),
  };
  const boxOf = (lane: BarLane, colour: string): BarsBox => {
    const { top, height: tall } = boxes[lane];

    return lane === 'openings'
      ? { top, height: 8, width, colour, most: 1e-6 }
      : {
          top: top + LABELS_HEIGHT,
          height: tall - LABELS_HEIGHT,
          width,
          colour,
          most: most[lane],
        };
  };
  to.font = `11.5px ${FONT}`;

  for (const [lane, colour] of [
    ['actions', COLOURS.page],
    ['openings', COLOURS.page],
    ['requests', COLOURS.page],
    ['server', COLOURS.server],
  ] as const) {
    const box = boxOf(lane, colour);
    paintBars(to, lanes[lane], stretch, box);
    labels.push(...labelsOf(to, lanes[lane], lane, stretch, box));
  }

  // The database's share, inside the server's bars and on the same scale
  paintBars(to, lanes.database, stretch, boxOf('server', COLOURS.database));

  const { top, height: tall } = boxes.frames;
  const box = { top, height: tall, width, most: frameScale(lanes.late) };
  const seen = paintFrames(to, lanes, stretch, box, true);
  const flagged: number[] = [];

  // As with the bars: of many, the longest of each part of the width
  const parts = seen.length > ORDERED ? LABELS : undefined;
  const named = parts
    ? Array.from({ length: parts }, (_, part) =>
        seen
          .slice((part * seen.length) / parts, ((part + 1) * seen.length) / parts)
          .reduce((most, one) => (one.interval > most.interval ? one : most)),
      )
    : seen;

  for (const { x, top: over, interval } of named.sort((a, b) => b.interval - a.interval)) {
    if (flagged.length >= LABELS) {
      break;
    }

    if (!flagged.some((other) => Math.abs(other - x) < 52)) {
      flagged.push(x);
      labels.push({
        x: Math.min(width - 48, Math.max(0, x - 18)),
        top: Math.max(top - 7, over - 15),
        text: duration(interval),
        strong: true,
      });
    }
  }

  const page = highestIn(lanes.page, stretch);
  const served = highestIn(lanes.served, stretch);
  const memory = { ...boxes.memory, width, most: Math.max(page, served, 1) * 1.2 };
  paintCurve(to, lanes.page, stretch, { ...memory, colour: COLOURS.page });
  paintCurve(to, lanes.served, stretch, { ...memory, colour: COLOURS.server });

  if (picked) {
    const [from, lasts, lane] =
      'row' in picked
        ? ([
            Number(lanes.frames.at[picked.row]) - Number(lanes.frames.interval[picked.row]),
            Number(lanes.frames.interval[picked.row]),
            'frames',
          ] as const)
        : ([picked.span.start, picked.lasts, picked.lane] as const);
    const x = (from - stretch.from) * scale;
    const wide = Math.max(4, lasts * scale) + 6;

    if (x + wide > 0 && x < width) {
      to.strokeStyle = COLOURS.text;
      to.lineWidth = 2;
      to.strokeRect(x - 3, boxes[lane].top - 1, wide, boxes[lane].height + 2);
      to.lineWidth = 1;
    }
  }

  for (const { x, top: over, text, strong } of labels) {
    to.font = `${strong ? '600 ' : ''}11.5px ${FONT}`;
    to.fillStyle = 'rgb(255 255 255 / 92%)';
    to.fillRect(x - 2, over - 1, to.measureText(text).width + 5, 14);
    to.fillStyle = COLOURS.text;
    to.fillText(text, x, over);
  }

  return {
    actions: longestIn(lanes.actions, stretch) > 0 ? most.actions : 0,
    requests: longestIn(lanes.requests, stretch) > 0 ? most.requests : 0,
    server: longestIn(lanes.server, stretch) > 0 ? most.server : 0,
    frames: box.most,
    page,
    served,
  };
}

/**
 * sized
 *
 * Args:    canvas; width, height: CSS px
 * Returns: its context, the canvas made as large as the screen's pixels under it; and their ratio
 */
export function sized(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): { to: CanvasRenderingContext2D; ratio: number } | undefined {
  const ratio = window.devicePixelRatio || 1;
  const [wide, tall] = [Math.round(width * ratio), Math.round(height * ratio)];

  // Sized again only when it changes: it clears the canvas and makes it anew
  if (canvas.width !== wide || canvas.height !== tall) {
    canvas.width = wide;
    canvas.height = tall;
  }

  const to = canvas.getContext('2d');
  to?.setTransform(ratio, 0, 0, ratio, 0, 0);

  return to ? { to, ratio } : undefined;
}
