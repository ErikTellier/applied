// The columns of a recording's frames (docs/specs/session-recorder.md, step S1): each part in the frame it was
// done in, the parts adding up to the work, and the block as frames.bin has it.
import { Frames, lateAfter } from '@/session/frames.js';
import { ARROWS, DRAW, END, LAYOUT, PLOTS, REST, START, TEXTS, UPLOADS } from '@/session/probe.js';

const setup = (): { frames: Frames; at: (time: number, part?: number) => void } => {
  let now = 0;
  const frames = new Frames(
    () => now,
    () => 7,
  );

  return {
    frames,
    at: (time, part) => {
      now = time;

      if (part !== undefined) {
        frames.lap(part);
      }
    },
  };
};

const row = (frames: Frames, index: number): number[] =>
  frames.columns.map((column) => column[index] ?? NaN);

describe('Frames', () => {
  it('adds the parts of a frame up to its work, and leaves the rest out of them', () => {
    const { frames, at } = setup();
    expect(frames.frame(100)).toBe(-1);
    at(101, DRAW);
    at(103, LAYOUT);
    at(104, UPLOADS);
    at(105, REST);
    at(110, TEXTS);
    at(112, ARROWS);
    at(115, PLOTS);
    at(116, END);

    expect(frames.frame(120)).toBe(0);
    expect(frames.at[0]).toBe(120);
    // interval, work, layout, uploads, texts, arrows, plots, draws
    expect(row(frames, 0)).toEqual([20, 15, 2, 1, 5, 2, 3, 7]);
    // Nothing drawn: a frame all the same, its work 0
    frames.frame(130);
    expect(row(frames, 1)).toEqual([10, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('gives a draw to the frame it was done in, whichever callback of the frame ran first', () => {
    const { frames, at } = setup();
    frames.frame(100);
    // The board's draw before the recorder's callback, in the animation frame of 110
    at(111, DRAW);
    at(114, END);
    frames.frame(110);
    expect(row(frames, 0)[1]).toBe(0);
    // And an event's work after both, still in the frame begun at 110
    at(116, START);
    at(118, LAYOUT);
    frames.frame(120);
    expect(row(frames, 1).slice(0, 3)).toEqual([10, 5, 2]);
    expect(row(frames, 1)[7]).toBe(7);
  });

  it('leaves out what passes between two works, and nothing of a work inside a draw', () => {
    const { frames, at } = setup();
    frames.frame(0);
    at(1, START);
    at(2, LAYOUT);
    at(5, DRAW);
    // A layout asked for by the draw itself, 2 ms after it began
    at(7, START);
    at(8, LAYOUT);
    at(9, END);
    frames.frame(10);
    expect(row(frames, 0).slice(0, 3)).toEqual([10, 5, 2]);
  });

  it('cuts a long draw where its frame ends, so that no work is longer than its frame', () => {
    const { frames, at } = setup();
    frames.frame(0);
    at(11, DRAW);
    at(91, TEXTS);
    at(101, END);
    // The browser gives the frame after a time from before the draw's end
    frames.frame(95);
    frames.frame(100);
    frames.frame(105);
    expect(row(frames, 0)).toEqual([95, 84, 0, 0, 80, 0, 0, 7]);
    expect(row(frames, 1).slice(0, 2)).toEqual([5, 5]);
    expect(row(frames, 2).slice(0, 2)).toEqual([5, 1]);
    expect(row(frames, 1)[7]).toBe(0);
  });

  it('makes no frame of the time a window was out of sight', () => {
    const { frames } = setup();
    frames.frame(0);
    frames.pause();
    expect(frames.frame(5_000)).toBe(-1);
    expect(frames.frame(5_010)).toBe(0);
    expect(row(frames, 0)[0]).toBe(10);
  });

  it('gives its rows as a block of frames.bin, once', () => {
    const { frames, at } = setup();
    frames.frame(0);
    at(1, DRAW);
    at(3.5, TEXTS);
    at(4, END);
    frames.frame(10);
    frames.frame(20);
    const block = frames.block(1_000_000);
    const view = new DataView(block?.buffer ?? new ArrayBuffer(0));
    expect(block?.length).toBe(8 + 2 * 40);
    expect(new TextDecoder().decode(block?.subarray(0, 4))).toBe('SRF1');
    expect(view.getUint32(4, true)).toBe(2);
    expect([view.getFloat64(8, true), view.getFloat64(16, true)]).toEqual([1_000_010, 1_000_020]);
    const column = (index: number): number => view.getFloat32(24 + index * 8, true);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(column)).toEqual([10, 3, 0, 0, 2.5, 0, 0, 7]);
    expect(frames.block(0)).toBeUndefined();
  });

  it('calls a frame late past the lesser of 33 ms and three refreshes', () => {
    expect(lateAfter(undefined)).toBe(33);
    expect(lateAfter(1_000 / 60)).toBe(33);
    expect(lateAfter(1_000 / 180)).toBeCloseTo(16.7, 1);
  });
});
