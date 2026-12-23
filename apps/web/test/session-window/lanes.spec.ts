// The timeline's lanes (docs/specs/session-recorder.md, item 10): the highest of any run found in a few steps as by
// going over it, the stretch kept inside the session, and what is under a moment.
import {
  Peaks,
  barsIn,
  frameAt,
  held,
  lanesOf,
  lowerBound,
  nearestBar,
  nextLate,
  zoomed,
} from '@/session-window/lanes.js';
import { StretchShown } from '@/session-window/stretch.js';
import { recordingOf } from './recording.js';

describe('Peaks', () => {
  it('gives the highest of any run, as going over it does', () => {
    const values = Float32Array.from({ length: 5_003 }, (_, i) => (i * 7919) % 1_009);
    const peaks = new Peaks(values);

    for (let i = 0; i < 400; i++) {
      const from = (i * 7_333) % values.length;
      const to = Math.min(values.length, from + ((i * 389) % 2_600));
      expect(peaks.most(from, to)).toBe(
        values.subarray(from, to).reduce((a, b) => Math.max(a, b), 0),
      );
    }

    expect(peaks.most(0, values.length)).toBe(1_008);
    expect(peaks.most(12, 12)).toBe(0);
    expect(new Peaks(new Float32Array(0)).most(0, 0)).toBe(0);
  });
});

describe('a stretch', () => {
  const whole = { from: 1_000, to: 61_000 };

  it('is kept inside the session, its length kept at the ends', () => {
    expect(held({ from: 0, to: 10_000 }, whole)).toEqual({ from: 1_000, to: 11_000 });
    expect(held({ from: 58_000, to: 68_000 }, whole)).toEqual({ from: 51_000, to: 61_000 });
    expect(held({ from: -9e9, to: 9e9 }, whole)).toEqual(whole);
  });

  it('shows no less than a few frames, round its middle', () => {
    expect(held({ from: 5_000, to: 5_002 }, whole)).toEqual({ from: 4_991, to: 5_011 });
  });

  it('is zoomed round a moment that stays where it is', () => {
    const next = zoomed({ from: 10_000, to: 20_000 }, 0.5, 12_000);
    expect(next).toEqual({ from: 11_000, to: 16_000 });
    expect((12_000 - next.from) / (next.to - next.from)).toBeCloseTo(0.2);
  });

  it('tells those that follow it only when it moved', () => {
    const shown = new StretchShown(whole);
    const told = vi.fn();
    const leave = shown.follow(told);
    shown.zoom(2);
    expect(told).not.toHaveBeenCalled();
    shown.around(30_000, 4_000);
    shown.pan(0.5);
    expect(shown.value).toEqual({ from: 30_000, to: 34_000 });
    expect(told).toHaveBeenCalledTimes(2);
    leave();
    shown.show(whole);
    expect(told).toHaveBeenCalledTimes(2);
  });
});

describe('lanesOf', () => {
  const recording = recordingOf({ texts: 40 });
  const lanes = lanesOf(recording);

  it('puts each thing in one lane, in time’s order', () => {
    for (const bars of [lanes.actions, lanes.openings, lanes.requests, lanes.server]) {
      expect(bars.spans.length).toBeGreaterThan(0);
      expect([...bars.start]).toEqual([...bars.start].sort((a, b) => a - b));
    }

    expect(lanes.actions.spans.every(({ name }) => name.startsWith('action '))).toBe(true);
    expect(lanes.server.spans.every(({ service }) => service === 'applied-server')).toBe(true);
  });

  it('goes from one late frame to the next, and to none past the last', () => {
    const { frames, lates, late } = lanes;
    expect(lates.length).toBeGreaterThan(1);
    expect([...lates].every((row) => Number(frames.interval[row]) > late)).toBe(true);
    const [first, second] = [Number(lates[0]), Number(lates[1])];
    expect(nextLate(lanes, lanes.from, 1)).toBe(first);
    expect(nextLate(lanes, Number(frames.at[first]), 1)).toBe(second);
    expect(nextLate(lanes, Number(frames.at[second]), -1)).toBe(first);
    expect(nextLate(lanes, Number(frames.at[first]), -1)).toBeUndefined();
    expect(nextLate(lanes, lanes.to, 1)).toBeUndefined();
  });

  it('finds the late frame near a moment rather than the short one just there', () => {
    const row = Number(lanes.lates[0]);
    const end = Number(lanes.frames.at[row]);
    expect(frameAt(lanes, end + 40, 60)).toBe(row);
    expect(frameAt(lanes, end + 40, 5)).toBe(lowerBound(lanes.frames.at, end + 40));
    expect(frameAt(lanes, lanes.to + 1e6, 5)).toBeUndefined();
  });

  it('finds the bar under a moment, the nearest within reach, or none', () => {
    const { requests } = lanes;
    const span = requests.spans[3];
    const stretch = { from: lanes.from, to: lanes.to };
    expect(span).toBeDefined();
    const middle = Number(requests.start[3]) + Number(requests.lasts[3]) / 2;
    expect(nearestBar(requests, stretch, middle, 1)?.name).toBe(span?.name);
    expect(nearestBar(requests, stretch, lanes.to + 1e6, 10)).toBeUndefined();
  });

  it('keeps a bar begun before the stretch and not over', () => {
    const { requests } = lanes;
    const from = Number(requests.start[2]) + Number(requests.lasts[2]) / 2;
    const [first] = barsIn(requests, { from, to: from + 1 });
    expect(first).toBeLessThanOrEqual(2);
  });
});
