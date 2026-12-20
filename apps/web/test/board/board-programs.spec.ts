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
    programs.attach(gl, onReady);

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
    programs.attach(gl, vi.fn());

    expect(programs.ready(PROGRAM)).toBe(true);
    expect(links()).toBe(0);
  });

  it('waits for nothing once detached', () => {
    const programs = new Programs();
    const { gl, finish } = context(true);
    const onReady = vi.fn();
    programs.attach(gl, onReady);
    programs.ready(PROGRAM);
    programs.detach();
    finish();
    vi.advanceTimersByTime(200);

    expect(onReady).not.toHaveBeenCalled();
  });
});
