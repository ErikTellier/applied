// The blocks' plots drawn (docs/specs/plots-and-algebra.md, "Drawing"): each plot in view is one mesh, its
// squares, its axes and its curves being segments with round ends (plots.ts), drawn just over its block's body and
// under its text, cut to its area. A mesh is made for a block's plot and its size, and kept while it is seen: a frame that
// only moves the view builds and sends nothing. The numbers along the axes are the texts' (text-layout.ts).
import { borderHalves, SHAPE_NOTE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { FIGURE_NONE, figureOf, lookValues } from '@applied/contracts/look';
import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  State,
  UniformGroup,
} from 'pixi.js';
import { textAt } from './chunk-load.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import {
  angleAt,
  borderHalvesAt,
  INSTANCE_BYTES,
  letteringAt,
  lookAt,
  shapeAt,
} from './gpu-layout.js';
import type { BakedChunk, LiveLayer } from './live-layer.js';
import { plotAreaOf, plotIn, SEGMENT_FLOATS, segmentsOf, shownIn } from './plots.js';
import type { Rect } from './rect.js';
import { textSharesOf, textSizeOf } from './text-layout.js';

const FLOATS = INSTANCE_BYTES / 4;

// The bytes a plot starts with in a text (PLOT_MARK, in UTF-8)
const MARK = [0xee, 0x80, 0x88] as const;

// The frames a mesh is kept once it is out of the view: a pan back and forth makes none again
const KEPT_FRAMES = 240;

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

  vec2 offset = at - uBox.zw;
  float turn = uPlace.x * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = uBox.xy + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, effectDepth(uPlace.y), 1.0);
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

  vec2 half_ = uArea.zw * 0.5;
  // The top corners under a title are square
  float radius = vAt.y < uArea.y + half_.y ? uPlace.w : uPlace.z;
  vec2 q = abs(vAt - uArea.xy - half_) - half_ + radius;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float alpha = body * clamp(0.5 - edge * vScale, 0.0, 1.0);

  if (alpha < 1.0 / 255.0) {
    discard;
  }

  finalColor = vec4(vInk, 1.0) * alpha;
}
`);

// A block with a plot, as the chunks and the live layer say it
interface Block {
  key: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  rank: number;
  clip: number;
  shape: number;
  look: number;
  textSize: number;
  halves: number;
}

// A plot's mesh, what it was made for, and the last frame that showed it
interface Drawn {
  mesh: Mesh<Geometry, Shader>;
  box: UniformGroup;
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
  // The bricks of a chunk that hold a plot, looked for once in its texts
  private readonly found = new WeakMap<Uint8Array, readonly number[]>();
  private frame = 0;
  private count = 0;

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

    for (const { cx, cy } of squares ?? []) {
      const chunk = live.chunkAt(cx, cy);

      if (chunk) {
        this.walk(chunk, live.origin, rect);
      }
    }

    for (const brick of squares ? live.drawn : []) {
      const fields = brick.fields;

      if (fields?.rich === true && plotIn(fields.text)) {
        this.show(
          {
            key: brick.key,
            text: fields.text,
            x: fields.x,
            y: fields.y,
            width: fields.width,
            height: fields.height,
            angle: fields.angle,
            rank: fields.order,
            clip: brick.clip,
            shape: fields.shape,
            look: fields.look ?? 0,
            textSize: fields.textSize,
            halves: borderHalves(fields.border, fields.borderWidth),
          },
          live.origin,
          rect,
        );
      }
    }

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

  private walk(chunk: BakedChunk, origin: { x: number; y: number }, rect: Rect): void {
    let bricks = this.found.get(chunk.texts.bytes);

    if (!bricks) {
      bricks = plotsIn(chunk);
      this.found.set(chunk.texts.bytes, bricks);
    }

    if (bricks.length === 0) {
      return;
    }

    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);

    for (const i of bricks) {
      const at = i * FLOATS;
      const width = floats[at + 2] ?? 0;

      // Drawn by the live layer
      if (width === 0) {
        continue;
      }

      this.show(
        {
          key: `${chunk.key}:${String(i)}`,
          text: textAt(chunk.texts, i),
          x: chunk.cx * CHUNK_SIZE + (floats[at] ?? 0),
          y: chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
          width,
          height: floats[at + 3] ?? 0,
          angle: angleAt(shorts, i),
          rank: chunk.order[i] ?? 0,
          clip: chunk.frames?.[i] ?? 0,
          shape: shapeAt(bytes, i),
          look: lookAt(shorts, i),
          textSize: letteringAt(bytes, i).textSize,
          halves: borderHalvesAt(bytes, i),
        },
        origin,
        rect,
      );
    }
  }

  // A block's plot shown where the block is, its mesh made again when its text, its size or its look changed
  private show(block: Block, origin: { x: number; y: number }, rect: Rect): void {
    const centreX = block.x + block.width / 2;
    const centreY = block.y + block.height / 2;
    const reach = Math.hypot(block.width, block.height) / 2;

    // What a frame's scroll moves in Play is not left out: it may be anywhere
    if (
      block.clip === 0 &&
      (centreX + reach < rect.minX ||
        centreX - reach > rect.maxX ||
        centreY + reach < rect.minY ||
        centreY - reach > rect.maxY)
    ) {
      return;
    }

    const { width, height, shape, look, textSize, halves, clip } = block;
    const made = [width, height, shape, look, textSize, halves, clip].join();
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
    const uniforms = drawn.box.uniforms as { uBox: Float32Array; uPlace: Float32Array };
    const { uBox, uPlace } = uniforms;
    uBox[0] = centreX - origin.x;
    uBox[1] = centreY - origin.y;
    uPlace[0] = block.angle;
    uPlace[1] = block.rank;
  }

  private make(block: Block, made: string): Drawn | undefined {
    const whole = plotIn(block.text);

    if (!whole) {
      return undefined;
    }

    const { width, height, shape, look } = block;
    const inset = block.halves / 2;
    const shares = textSharesOf(shape, look);
    const fontSize = textSizeOf(block.textSize);
    const area = plotAreaOf(block.text, width, height, fontSize, shares, inset);
    // The words are laid out with no border (text-layout.ts)
    const words = plotAreaOf(block.text, width, height, fontSize, shares, 0);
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
    const boxed =
      shape === SHAPE_NOTE || (shape === SHAPE_RECTANGLE && figureOf(look) === FIGURE_NONE);
    const own = shape === SHAPE_RECTANGLE ? lookValues(look).radius : 0;
    const round = boxed ? Math.max(Math.min(own ?? Infinity, width / 2, height / 2) - inset, 0) : 0;
    const box = new UniformGroup({
      uBox: { value: Float32Array.of(0, 0, width / 2, height / 2), type: 'vec4<f32>' },
      uPlace: {
        value: Float32Array.of(0, 0, round, area.y > inset ? 0 : round),
        type: 'vec4<f32>',
      },
      uArea: {
        value: Float32Array.of(area.x, area.y, area.width, area.height),
        type: 'vec4<f32>',
      },
    });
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

// The bricks of a chunk whose text holds a plot
function plotsIn(chunk: BakedChunk): readonly number[] {
  const { bytes, offsets } = chunk.texts;
  const bricks: number[] = [];
  let i = 0;

  for (let at = bytes.indexOf(MARK[0]); at >= 0; at = bytes.indexOf(MARK[0], at + 1)) {
    if (bytes[at + 1] === MARK[1] && bytes[at + 2] === MARK[2]) {
      while (i + 1 < offsets.length && (offsets[i + 1] ?? 0) <= at) {
        i += 1;
      }

      bricks.push(i);
      // The rest of its text is points: on to the next brick's
      at = (offsets[i + 1] ?? bytes.length) - 1;
    }
  }

  return bricks;
}
