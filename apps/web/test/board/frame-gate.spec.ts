// The board's frames and the engine's sleep (docs/specs/variables-pages.md, "No engine on this
// page"): one frame for many asks, no animation frame asked for while asleep, the one cancelled at
// the sleep, and a frame drawn at once at the wake, whatever was asked for meanwhile.
import { FrameGate } from '../../src/board/frame-gate.js';

// An animation frame's queue the test runs by hand
function frames(): {
  schedule: (callback: () => void) => number;
  cancel: (frame: number) => void;
  pending: () => number;
  run: () => void;
} {
  const queue = new Map<number, () => void>();
  let next = 1;

  return {
    schedule: (callback) => {
      queue.set(next, callback);
      return next++;
    },
    cancel: (frame) => {
      queue.delete(frame);
    },
    pending: () => queue.size,
    run: () => {
      const callbacks = [...queue.values()];
      queue.clear();
      callbacks.forEach((callback) => {
        callback();
      });
    },
  };
}

describe('FrameGate', () => {
  it('draws one frame for many asks', () => {
    const clock = frames();
    const draw = vi.fn();
    const gate = new FrameGate(draw, clock.schedule, clock.cancel);

    gate.request();
    gate.request();
    gate.request();
    expect(clock.pending()).toBe(1);
    clock.run();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(gate.drawn).toBe(1);
  });

  it('asks for no frame while asleep, and cancels the one asked for', () => {
    const clock = frames();
    const draw = vi.fn();
    const gate = new FrameGate(draw, clock.schedule, clock.cancel);

    gate.request();
    gate.sleep();
    expect(clock.pending()).toBe(0);
    expect(gate.waiting).toBe(true);

    // The board changed many times while out of sight: nothing asked for, nothing drawn
    for (let i = 0; i < 10; i += 1) {
      gate.request();
    }

    clock.run();
    expect(clock.pending()).toBe(0);
    expect(draw).not.toHaveBeenCalled();
  });

  it('draws at once at the wake, even when nothing was asked for meanwhile', () => {
    const clock = frames();
    const draw = vi.fn();
    const gate = new FrameGate(draw, clock.schedule, clock.cancel);

    gate.sleep();
    expect(gate.wake()).toBe(true);
    expect(clock.pending()).toBe(1);
    clock.run();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(gate.waiting).toBe(false);

    // Awake already: no second frame for a wake
    expect(gate.wake()).toBe(false);
    expect(clock.pending()).toBe(0);
  });

  it('asks for nothing once stopped', () => {
    const clock = frames();
    const gate = new FrameGate(vi.fn(), clock.schedule, clock.cancel);

    gate.request();
    gate.stop();
    gate.request();
    expect(clock.pending()).toBe(0);
  });
});
