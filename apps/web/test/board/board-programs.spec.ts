// The programs compiled apart from the frames (src/board/board-programs.ts): hidden until the driver says
// they are done, each compiled once, and never waited for where the browser cannot tell.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Programs, type CompileContext } from '../../src/board/board-programs.js';

const PROGRAM = { vertex: 'vertex', fragment: 'fragment' };

function context(parallel: boolean): {
  gl: CompileContext;
  finish: () => void;
  links: () => number;
} {
  let done = false;
  const linkProgram = vi.fn();
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    attachShader: vi.fn(),
    compileShader: vi.fn(),
    createProgram: () => ({}),
    createShader: () => ({}),
    getExtension: () => (parallel ? { COMPLETION_STATUS_KHR: 3 } : null),
    getProgramParameter: () => done,
    linkProgram,
    shaderSource: vi.fn(),
  } as unknown as CompileContext;

  return {
    gl,
    finish: () => {
      done = true;
    },
    links: () => linkProgram.mock.calls.length,
  };
}

describe('Programs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds a program back until it is done, then asks for one frame', () => {
    const programs = new Programs();
    const { gl, finish, links } = context(true);
    const onReady = vi.fn();
    programs.attach(gl, onReady, vi.fn());

    expect(programs.ready(PROGRAM)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(programs.ready(PROGRAM)).toBe(false);
    expect(onReady).not.toHaveBeenCalled();

    finish();
    vi.advanceTimersByTime(200);
    expect(programs.ready(PROGRAM)).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(links()).toBe(1);
  });

  it('lets every program draw where the browser cannot tell', () => {
    const programs = new Programs();
    const { gl, links } = context(false);
    programs.attach(gl, vi.fn(), vi.fn());

    expect(programs.ready(PROGRAM)).toBe(true);
    expect(links()).toBe(0);
  });

  it('waits for nothing once detached', () => {
    const programs = new Programs();
    const { gl, finish } = context(true);
    const onReady = vi.fn();
    programs.attach(gl, onReady, vi.fn());
    programs.ready(PROGRAM);
    programs.detach();
    finish();
    vi.advanceTimersByTime(200);

    expect(onReady).not.toHaveBeenCalled();
  });

  it("makes PixiJS's own of each in a task of its own, and lets them draw together", () => {
    const programs = new Programs();
    const { gl, finish } = context(true);
    const onReady = vi.fn();
    const make = vi.fn();
    const other = { ...PROGRAM };
    programs.attach(gl, onReady, make);
    programs.opened();
    programs.prepare([PROGRAM, other]);
    finish();
    vi.advanceTimersToNextTimer();
    expect(make).not.toHaveBeenCalled();

    vi.advanceTimersToNextTimer();
    expect(make.mock.calls).toEqual([[PROGRAM]]);
    // Not before the other: a page that draws with both would show in pieces
    expect(programs.ready(PROGRAM)).toBe(false);
    expect(onReady).not.toHaveBeenCalled();

    vi.advanceTimersToNextTimer();
    expect(make.mock.calls).toEqual([[PROGRAM], [other]]);
    expect(programs.ready(PROGRAM) && programs.ready(other)).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('lets each draw as soon as it is done while the board opens, and makes them after', () => {
    const programs = new Programs();
    const { gl, finish } = context(true);
    const onReady = vi.fn();
    const make = vi.fn();
    programs.attach(gl, onReady, make);
    programs.prepare([PROGRAM]);
    finish();
    vi.runAllTimers();
    expect(programs.ready(PROGRAM)).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(make).not.toHaveBeenCalled();

    programs.opened();
    vi.runAllTimers();
    expect(make.mock.calls).toEqual([[PROGRAM]]);
  });

  it('makes nothing for a board that is gone', () => {
    const programs = new Programs();
    const { gl, finish } = context(true);
    const make = vi.fn();
    programs.attach(gl, vi.fn(), make);
    programs.opened();
    programs.prepare([PROGRAM]);
    finish();
    vi.advanceTimersToNextTimer();
    programs.detach();
    vi.runAllTimers();
    expect(make).not.toHaveBeenCalled();
  });
});
