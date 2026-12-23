// The GPU programs compiled apart from the frames (docs/specs/inspector-looks.md, "As built, the three
// together"). PixiJS compiles a program at the first draw that uses it and waits for it: up to half a
// second for each of those a brick with a style, a shadow or a blur takes, the page frozen meanwhile.
// Here the same source is given to the driver first, which compiles it on threads of its own; what it
// draws stays hidden until then, and PixiJS's own compilation then finds it done in the driver's
// cache. That one still waits 2 to 9 ms a program, so it is made here too once the board is open, one
// a task, rather than all of a page's in the frame that opens it. A browser that cannot tell when a
// program is done compiles as PixiJS always did.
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
 *         says whether it may; the first call starts its compilation. prepare() starts it ahead, for a program
 *         that draws without asking. opened() once the board is.
 */
export class Programs<P extends Source> {
  private gl: CompileContext | undefined;
  private done: number | undefined;
  private onReady: () => void = () => undefined;
  private make: (program: P) => void = () => undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private compiling = new Map<P, WebGLProgram>();
  // Those the driver has done, PixiJS's own not made yet; and those made, to be drawn together
  private making: P[] = [];
  private made: P[] = [];
  // While the board opens, what the driver has done draws at once, and PixiJS's own are made after, unless drawn by then
  private opening = true;
  private compiled = new WeakSet<P>();

  /**
   * attach
   *
   * Args:    gl: the board's context; onReady: called each time programs are done, to draw a frame; make: makes
   *          PixiJS's own
   */
  attach(gl: CompileContext, onReady: () => void, make: (program: P) => void): void {
    this.detach();
    this.gl = gl;
    this.onReady = onReady;
    this.make = make;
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
    this.making = [];
    this.made = [];
    this.opening = true;
    this.compiled = new WeakSet();
  }

  /** The board is open: PixiJS's own programs may be made, which would have made its opening longer. */
  opened(): void {
    this.opening = false;

    if (this.making.length > 0) {
      this.makeNext();
    }
  }

  /**
   * prepare
   *
   * Args:    programs: some that will draw, whether or not they are ready by then
   * Purpose: each compiled and made before the frame that needs it, when that frame leaves the time
   */
  prepare(programs: Iterable<P>): void {
    for (const program of programs) {
      this.ready(program);
    }
  }

  /**
   * ready
   *
   * Args:    program: one about to draw
   * Returns: whether it draws without a wait; true too where the browser cannot tell
   */
  ready(program: P): boolean {
    const { gl, done } = this;

    if (!gl || done === undefined || this.compiled.has(program)) {
      return true;
    }

    if (
      !this.compiling.has(program) &&
      !this.making.includes(program) &&
      !this.made.includes(program)
    ) {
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

  // Those done since the last look have PixiJS's own made, then may draw
  private look(): void {
    const { gl, done } = this;

    if (!gl || done === undefined) {
      return;
    }

    const idle = this.making.length === 0;
    let some = false;

    for (const [program, compiled] of this.compiling) {
      if (gl.getProgramParameter(compiled, done) === true) {
        this.compiling.delete(program);
        this.making.push(program);
        some = true;

        if (this.opening) {
          this.compiled.add(program);
        }
      }
    }

    if (this.compiling.size > 0) {
      this.wait();
    }

    if (some && this.opening) {
      this.onReady();
    } else if (some && idle) {
      this.makeNext();
    }
  }

  // One program made a task, so that a frame may come between two. All of them may draw at once, once the last is
  // made: a page that uses several does not show in pieces
  private makeNext(): void {
    const { gl } = this;

    setTimeout(() => {
      const program = this.gl === gl ? this.making[0] : undefined;

      if (!program) {
        return;
      }

      this.making.shift();
      this.made.push(program);

      try {
        this.make(program);
      } finally {
        // One that cannot be made does not keep the others from drawing
        if (this.making.length > 0) {
          this.makeNext();
        } else {
          this.letDraw();
        }
      }
    });
  }

  private letDraw(): void {
    for (const program of this.made) {
      this.compiled.add(program);
    }

    this.made = [];
    this.onReady();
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
export const boardPrograms = new Programs<GlProgram>();
