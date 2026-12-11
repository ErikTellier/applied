// The dotted board (docs/specs/interface-shell.md, Key functionality 6): a dot of #D5D9DF every
// GRID_STEP board units, on the multiples of GRID_STEP, under every brick. One quad covers the
// screen, and its fragment shader draws each pixel's share of the nearest dot. The dot is a round
// dot of 1 CSS pixel's radius at any zoom, smoothed over one device pixel, like the design's
// `radial-gradient(#D5D9DF 1px, transparent 1px)` at 20 px. A frame sets the grid's uniforms:
// no allocation, one draw call, no depth written. The dots fade out as their gap on the screen
// shrinks from GRID_FULL_PX to GRID_GONE_PX, and are not drawn under it.
import {
  Buffer,
  BufferUsage,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  State,
  UniformGroup,
} from 'pixi.js';
import type { View, Viewport } from './camera.js';

/** The gap between two dots, in board units. */
export const GRID_STEP = 20;

/** The dots' colour, the design's (tokens.css's --color-dot). */
export const GRID_DOT_COLOR = 0xd5d9df;

/** The gap on the screen, in CSS pixels, from which the dots are fully shown. */
export const GRID_FULL_PX = 10;

/** The gap on the screen, in CSS pixels, at and under which the dots are hidden. */
export const GRID_GONE_PX = 5;

/**
 * GridLook
 *
 * Usage:  what a frame draws of the grid.
 * Fields:
 *   - gap:     the dots' gap on the screen, in CSS pixels
 *   - offsetX, offsetY: the screen place of a dot, in [0, gap): every other dot is a whole
 *              number of gaps from it
 *   - alpha:   the dots' opacity, 0 when hidden
 */
export interface GridLook {
  gap: number;
  offsetX: number;
  offsetY: number;
  alpha: number;
}

/**
 * gridOf
 *
 * Args:    view, viewport: the view now
 * Returns: the grid as the frame draws it. The offset is worked out from the view's centre
 * taken modulo GRID_STEP, in doubles, so a far board keeps its dots in place
 */
export function gridOf(view: View, viewport: Viewport): GridLook {
  const gap = GRID_STEP * view.scale;
  const alpha = Math.min(Math.max((gap - GRID_GONE_PX) / (GRID_FULL_PX - GRID_GONE_PX), 0), 1);
  // The screen place of the grid's point nearest the view's centre, at or before it
  const before = (centre: number) => (((centre % GRID_STEP) + GRID_STEP) % GRID_STEP) * view.scale;
  const wrap = (x: number) => ((x % gap) + gap) % gap;

  return {
    gap,
    offsetX: wrap(viewport.width / 2 - before(view.centerX)),
    offsetY: wrap(viewport.height / 2 - before(view.centerY)),
    alpha,
  };
}

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uSize;

out vec2 vScreen;

void main() {
  vScreen = aPosition * uSize;
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((uProjectionMatrix * model * vec3(vScreen, 1.0)).xy, 0.0, 1.0);
}
`;

const rgb = (color: number): string =>
  [(color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff]
    .map((channel) => (channel / 255).toFixed(4))
    .join(', ');

// The colour premultiplied by each pixel's share of the dot, as PixiJS blends
const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vScreen;

uniform float uGap;
uniform vec2 uOffset;
uniform float uAlpha;
uniform float uDevicePixel;

out vec4 finalColor;

const vec3 DOT = vec3(${rgb(GRID_DOT_COLOR)});

void main() {
  // The distance to the nearest dot, in CSS pixels
  vec2 local = mod(vScreen - uOffset + 0.5 * uGap, uGap) - 0.5 * uGap;
  float d = length(local);
  // A dot of 1 CSS pixel's radius, smoothed over one device pixel
  float cover = clamp((1.0 - d) / uDevicePixel + 0.5, 0.0, 1.0) * uAlpha;

  if (cover <= 0.0) {
    discard;
  }

  finalColor = vec4(DOT * cover, cover);
}
`;

/**
 * BoardGrid
 *
 * Usage:  `new BoardGrid(resolution)`; its `mesh` added first to the stage; update() before
 *         each frame; destroyed with the stage.
 */
export class BoardGrid {
  readonly mesh: Mesh<Geometry, Shader>;
  /** The dots' opacity at the last update, 0 when hidden. */
  alpha = 0;
  private readonly uniforms: UniformGroup<{
    uSize: { value: Float32Array; type: 'vec2<f32>' };
    uGap: { value: number; type: 'f32' };
    uOffset: { value: Float32Array; type: 'vec2<f32>' };
    uAlpha: { value: number; type: 'f32' };
    uDevicePixel: { value: number; type: 'f32' };
  }>;

  constructor(resolution: number) {
    const geometry = new Geometry({
      attributes: {
        aPosition: {
          buffer: new Buffer({
            data: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
            usage: BufferUsage.VERTEX,
          }),
          format: 'float32x2',
        },
      },
      indexBuffer: new Buffer({ data: Uint16Array.of(0, 1, 2, 0, 2, 3), usage: BufferUsage.INDEX }),
    });
    this.uniforms = new UniformGroup({
      uSize: { value: new Float32Array(2), type: 'vec2<f32>' },
      uGap: { value: GRID_STEP, type: 'f32' },
      uOffset: { value: new Float32Array(2), type: 'vec2<f32>' },
      uAlpha: { value: 1, type: 'f32' },
      uDevicePixel: { value: 1 / resolution, type: 'f32' },
    });
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
      resources: { grid: this.uniforms },
    });
    // Under everything: no depth tested nor written
    const state = State.for2d();
    state.depthTest = false;
    state.depthMask = false;
    this.mesh = new Mesh({ geometry, shader, state });
  }

  /** setResolution: the dots smoothed over one device pixel, when the screen's density changed. */
  setResolution(resolution: number): void {
    this.uniforms.uniforms.uDevicePixel = 1 / resolution;
  }
  /**
   * update
   *
   * Args:    view, viewport: the view now
   * Returns: whether the dots are drawn
   */
  update(view: View, viewport: Viewport): boolean {
    const look = gridOf(view, viewport);
    const shown = look.alpha > 0;
    this.alpha = look.alpha;
    this.mesh.visible = shown;

    if (shown) {
      const values = this.uniforms.uniforms;
      values.uSize[0] = viewport.width;
      values.uSize[1] = viewport.height;
      values.uGap = look.gap;
      values.uOffset[0] = look.offsetX;
      values.uOffset[1] = look.offsetY;
      values.uAlpha = look.alpha;
      this.uniforms.update();
    }

    return shown;
  }
}
