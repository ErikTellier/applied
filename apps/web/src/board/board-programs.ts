// The GPU programs compiled apart from the frames (docs/specs/inspector-looks.md, "As built, the three
// together"). PixiJS compiles a program at the first draw that uses it and waits for it: up to half a
// second for each of those a brick with a style, a shadow or a blur takes, the page frozen meanwhile.
// Here the same source is given to the driver first, which compiles it on threads of its own; what it
// draws stays hidden until then, and PixiJS's own compilation then finds it done in the driver's
// cache. A browser that cannot tell when a program is done compiles as PixiJS always did.
import type { GlProgram } from 'pixi.js';

/** The part of a WebGL 2 context read here. */
export type CompileContext = Pick<
  WebGL2RenderingContext,
  | 'VERTEX_SHADER'
  | 'FRAGMENT_SHADER'
  | 'attachShader'
  | 'compileShader'
  | 'createProgram'
  | 'createShader'
  | 'getExtension'
  | 'getProgramParameter'
  | 'linkProgram'
  | 'shaderSource'
>;

type Source = Pick<GlProgram, 'vertex' | 'fragment'>;

// The time between two looks at what is compiling
const POLL_MS = 30;

/**
 * Programs
 *
 * Usage:  attach() with the board's context, detach() with its end. Before a program draws, ready()
 *         says whether it may; the first call starts its compilation.
 */
export class Programs {
  private gl: CompileContext | undefined;
  private done: number | undefined;
  private onReady: () => void = () => undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private compiling = new Map<Source, WebGLProgram>();
  private compiled = new WeakSet<Source>();

  /**
   * attach
   *
   * Args:    gl: the board's context; onReady: called each time programs are done, to draw a frame
   */
  attach(gl: CompileContext, onReady: () => void): void {
    this.detach();
    this.gl = gl;
    this.onReady = onReady;
    const extension = gl.getExtension('KHR_parallel_shader_compile') as {
      COMPLETION_STATUS_KHR: number;
    } | null;
    this.done = extension?.COMPLETION_STATUS_KHR;
  }

  /** The board gone: nothing more to wait for. */
  detach(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.gl = undefined;
    this.done = undefined;
    this.compiling = new Map();
    this.compiled = new WeakSet();
  }

  /**
   * ready
   *
   * Args:    program: one about to draw
   * Returns: whether it draws without a wait; true too where the browser cannot tell
   */
  ready(program: Source): boolean {
    const { gl, done } = this;

    if (!gl || done === undefined || this.compiled.has(program)) {
      return true;
    }

    if (!this.compiling.has(program)) {
      this.compiling.set(program, compile(gl, program));
      this.wait();
    }

    return false;
  }

  private wait(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.look();
    }, POLL_MS);
  }

  // Those done since the last look may draw: a frame is asked for
  private look(): void {
    const { gl, done } = this;

    if (!gl || done === undefined) {
      return;
    }

    let some = false;

    for (const [program, compiled] of this.compiling) {
      if (gl.getProgramParameter(compiled, done) === true) {
        this.compiling.delete(program);
        this.compiled.add(program);
        some = true;
      }
    }

    if (this.compiling.size > 0) {
      this.wait();
    }

    if (some) {
      this.onReady();
    }
  }
}

// A program given to the driver, nothing about it asked: any question would wait for its end
function compile(gl: CompileContext, { vertex, fragment }: Source): WebGLProgram {
  const program = gl.createProgram();

  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);

    if (shader) {
      gl.shaderSource(shader, text ?? '');
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
  }

  gl.linkProgram(program);
  return program;
}

/** The board's. */
export const boardPrograms = new Programs();
