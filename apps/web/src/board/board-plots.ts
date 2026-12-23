// The blocks' plots drawn (docs/specs/plots-and-algebra.md, "Drawing"): each plot in view is one mesh, its
// squares, its axes and its curves being segments with round ends (plots.ts), drawn just over its block's body and
// under its text, cut to its area. A mesh is made for a block's plot and its size, and kept while it is seen: a frame that
// only moves the view builds and sends nothing. The numbers along the axes are the texts' (text-layout.ts).
import { Buffer, BufferUsage, Container, Geometry, GlProgram, Mesh, Shader, State } from 'pixi.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import type { LiveLayer } from './live-layer.js';
import {
  AREA_GLSL,
  areaOf,
  eachPlot,
  KEPT_FRAMES,
  madeOf,
  place,
  PLACED_GLSL,
  placeUniforms,
  type PlaceUniforms,
  type PlotBlock,
} from './plot-blocks.js';
import { plotIn, SEGMENT_FLOATS, segmentsOf, shownIn } from './plots.js';
import type { Rect } from './rect.js';

const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aEnds;
in vec2 aInk;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// The block's centre and half sides; its angle (turns), its rank and its area's corners' radius
uniform vec4 uBox;
uniform vec4 uPlace;

${DEPTH_GLSL}
${PLACED_GLSL}

out vec2 vAt;
flat out vec4 vEnds;
flat out float vHalf;
flat out float vScale;
flat out vec3 vInk;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float scale = length(model[0].xy);
  float reach = aInk.x * 0.5 + 1.0 / scale;
  vec2 along = aEnds.zw - aEnds.xy;
  float size = length(along);
  vec2 way = size > 0.0 ? along / size : vec2(1.0, 0.0);
  vec2 at = mix(aEnds.xy - way * reach, aEnds.zw + way * reach, aPosition.x)
    + vec2(-way.y, way.x) * (aPosition.y * 2.0 - 1.0) * reach;
  // A filled shape (plots.ts): a box between its ends, or a slice around its centre
  if (aInk.x < 0.0) {
    float past = 1.0 / scale;
    vec4 around = aInk.x > -1.0
      ? vec4(aEnds.xy - past, aEnds.zw + past)
      : vec4(aEnds.xy - aEnds.z - past, aEnds.xy + aEnds.z + past);
    at = mix(around.xy, around.zw, aPosition);
  }

  gl_Position = vec4((uProjectionMatrix * model * vec3(placed(at), 1.0)).xy, effectDepth(uPlace.y), 1.0);
  vAt = at;
  vEnds = aEnds;
  vHalf = aInk.x < 0.0 ? aInk.x : aInk.x * 0.5;
  vScale = scale;
  // White is the last whole number a float holds: half more would be another colour
  int ink = int(round(aInk.y));
  vInk = vec3(ink >> 16, (ink >> 8) & 255, ink & 255) / 255.0;
}
`);

// A segment's body, its edge smoothed over a pixel, cut to the plot's area and its round corners
const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
in highp vec2 vAt;
flat in highp vec4 vEnds;
flat in highp float vHalf;
flat in highp float vScale;
flat in vec3 vInk;
// Said as in the vertex shader, whose numbers are precise: a program refuses one uniform said two ways
precision highp float;
uniform highp vec4 uArea;
uniform highp vec4 uPlace;

${AREA_GLSL}

out vec4 finalColor;

void main() {
  vec2 along = vEnds.zw - vEnds.xy;
  float share = clamp(dot(vAt - vEnds.xy, along) / max(dot(along, along), 1e-9), 0.0, 1.0);
  float d = length(vAt - vEnds.xy - along * share);
  // A line thinner than a pixel is drawn a pixel wide, and paler
  float wide = max(vHalf, 0.5 / vScale);
  float body = clamp(0.5 - (d - wide) * vScale, 0.0, 1.0) * min(vHalf / wide, 1.0);

  if (vHalf <= -1.0) {
    // How far past its two sides, along the circle, then past the circle
    vec2 from = vAt - vEnds.xy;
    float sweep = -1.0 - vHalf;
    float turn = fract(atan(from.x, -from.y) / 6.28318531 - vEnds.w);
    float past = turn < sweep ? -min(turn, sweep - turn) : min(turn - sweep, 1.0 - turn);
    float side = sweep > 0.9999 ? -1e6 : past * 6.28318531 * length(from);
    body = clamp(0.5 - max(side, length(from) - vEnds.z) * vScale, 0.0, 1.0);
  } else if (vHalf < 0.0) {
    vec2 out_ = max(vEnds.xy - vAt, vAt - vEnds.zw);
    body = clamp(0.5 - max(out_.x, out_.y) * vScale, 0.0, 1.0);
  }

  float alpha = body * areaShare(vAt, vScale);

  if (alpha < 1.0 / 255.0) {
    discard;
  }

  finalColor = vec4(vInk, 1.0) * alpha;
}
`);

// A plot's mesh, what it was made for, and the last frame that showed it
interface Drawn {
  mesh: Mesh<Geometry, Shader>;
  box: PlaceUniforms;
  text: string;
  made: string;
  seen: number;
}

/**
 * BoardPlots
 *
 * Usage:  the plots' layer: `layer` goes in the stage after the bricks; update() each frame.
 */
export class BoardPlots {
  readonly layer = new Container();
  private readonly corners = new Buffer({
    data: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    usage: BufferUsage.VERTEX,
  });
  private readonly triangles = new Buffer({
    data: Uint16Array.of(0, 1, 2, 0, 2, 3),
    usage: BufferUsage.INDEX,
  });
  private program: GlProgram | undefined;

  /** compile: gives the curves' program, asked for once; another where there is no GPU (the tests). */
  constructor(
    private readonly compile = (): GlProgram =>
      GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
  ) {}
  private readonly drawn = new Map<string, Drawn>();
  private frame = 0;
  private count = 0;

  /** What it draws with, to be made ahead (board-programs.ts). */
  get programs(): GlProgram[] {
    return [(this.program ??= this.compile())];
  }

  /**
   * update
   *
   * Args:    squares: the chunks drawn this frame as squares, undefined far out, where no brick is, the live ones
   *          neither; live: the live layer, whose blocks count where no chunk is drawn too (a page just written,
   *          not baked yet), and whose origin is the layer's; rect: the board's visible rect
   * Returns: the draws made, one a plot in view
   */
  update(
    squares: readonly { cx: number; cy: number }[] | undefined,
    live: LiveLayer,
    rect: Rect,
  ): number {
    this.frame += 1;
    this.count = 0;

    eachPlot(squares, live, rect, false, (block) => {
      this.show(block, live.origin);
    });

    for (const [key, drawn] of this.drawn) {
      if (drawn.seen !== this.frame) {
        drawn.mesh.renderable = false;

        if (drawn.seen < this.frame - KEPT_FRAMES) {
          this.drawn.delete(key);
          this.free(drawn);
        }
      }
    }

    return this.count;
  }

  /**
   * destroy
   *
   * Purpose: the buffers given back to the GPU
   */
  destroy(): void {
    for (const drawn of this.drawn.values()) {
      this.free(drawn);
    }

    this.drawn.clear();
    this.layer.destroy({ children: true });
  }

  // A block's plot shown where the block is, its mesh made again when its text, its size or its look changed
  private show(block: PlotBlock, origin: { x: number; y: number }): void {
    const made = madeOf(block);
    let drawn = this.drawn.get(block.key);

    if (drawn?.made !== made || drawn.text !== block.text) {
      if (drawn) {
        this.free(drawn);
      }

      drawn = this.make(block, made);

      if (!drawn) {
        this.drawn.delete(block.key);
        return;
      }

      this.drawn.set(block.key, drawn);
    }

    drawn.seen = this.frame;
    drawn.mesh.renderable = true;
    this.count += 1;
    place(drawn.box, block, origin);
  }

  private make(block: PlotBlock, made: string): Drawn | undefined {
    const whole = plotIn(block.text);

    if (!whole) {
      return undefined;
    }

    const area = areaOf(block, block.halves / 2);
    // The words are laid out with no border (text-layout.ts)
    const words = areaOf(block, 0);
    const segments = segmentsOf(shownIn(whole, words.width, words.height), area, words);
    const count = segments.length / SEGMENT_FLOATS;
    // Each segment, and the frame's slot its block is in
    const stride = SEGMENT_FLOATS + 1;
    const data = new Float32Array(count * stride);

    for (let i = 0; i < count; i++) {
      data.set(segments.subarray(i * SEGMENT_FLOATS, (i + 1) * SEGMENT_FLOATS), i * stride);
      data[i * stride + SEGMENT_FLOATS] = block.clip;
    }

    const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const instanced = (format: 'float32x4' | 'float32x2' | 'float32', offset: number) => ({
      buffer,
      format,
      stride: stride * 4,
      offset,
      instance: true,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.corners, format: 'float32x2' },
        aEnds: instanced('float32x4', 0),
        aInk: instanced('float32x2', 16),
        aClip: instanced('float32', 24),
      },
      indexBuffer: this.triangles,
      instanceCount: count,
    });
    const box = placeUniforms(block, area);
    this.program ??= this.compile();
    const shader = new Shader({
      glProgram: this.program,
      resources: { plotUniforms: box, ...clipResources() },
    });
    // Hidden by what is over its block, hiding nothing itself
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = false;
    const mesh = new Mesh({ geometry, shader, state });
    this.layer.addChild(mesh);

    return { mesh, box, text: block.text, made, seen: this.frame };
  }

  private free({ mesh }: Drawn): void {
    mesh.geometry.getBuffer('aEnds').destroy();
    mesh.destroy();
  }
}
