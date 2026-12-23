// The tables, the enums and the named types drawn on the board (docs/specs/database-diagram.md, look A):
// each is painted once on a canvas (table-paint.ts), at the pixels it shows at, and drawn as one textured
// rectangle at its brick's depth, so that a note laid over a table hides it. Moving the view or a table
// paints and sends nothing: a texture is made again when its definition changes, or once the zoom has
// come to rest at another scale, a few milliseconds a frame at most, the picture of before being stretched
// meanwhile. The memory they take is about the screen's: a table of a hundred rows, seen from near, is
// painted for the part in view alone.
import type { Level } from '@applied/contracts/database';
import { typeLayout, type TableLayout, type TypeLayout } from '@applied/contracts/database-layout';
import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  ImageSource,
  Mesh,
  Shader,
  State,
  UniformGroup,
} from 'pixi.js';
import { clippedFragment, clippedVertex, clipResources } from '../board/clips-glsl.js';
import type { Slips } from './slips.js';
import { DEPTH_GLSL } from '../board/depth.js';
import { boardPaints, COLOR_ROW } from '../board/palette-glsl.js';
import type { SeenBlock } from './blocks.js';
import type { Placed } from './hover.js';
import { layoutOf } from './model.js';
import { detailAt, paintBlock, type Brush, type Detail } from './table-paint.js';

// What the painting of a frame may take; one block at least is painted
const PAINT_MS = 4;
// How long the zoom rests before the pictures are painted at its scale, and how far from it they may be
// stretched before that
const REST_MS = 90;
const STRETCHED = 2.2;
// The frames a picture out of the view is kept
const KEPT_FRAMES = 240;
// The largest side of a texture, and how far past the view the part painted of a tall block goes
const MOST_PIXELS = 4_096;
const BEYOND_PIXELS = 700;
// How much is left of a block that is not lit up
const DIMMED = 0.3;
// And while the page shows one state alone
const FAINT = 0.12;
const FADE_MS = 130;

// An instance: its box; its rank, its frame's slot and how lit it is; the part painted; whether it is sharp
const FLOATS = 13;

// The block's box widened for its shadow; its corner on a whole pixel when its picture is at the very
// scale it shows at, so that each texel falls on one
const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aBox;
in vec4 aLook;
in vec4 aPart;
in float aSharp;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}
const float REACH = 12.0;

out vec2 vLocal;
flat out vec2 vSize;
flat out vec4 vPart;
flat out float vLit;
flat out float vScale;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float scale = length(model[0].xy);
  vec2 local = mix(vec2(-REACH), aBox.zw + REACH, aPosition);
  vec2 corner = (uProjectionMatrix * model * vec3(aBox.xy, 1.0)).xy;
  vec2 placed = (uProjectionMatrix * model * vec3(aBox.xy + local, 1.0)).xy;

  if (aSharp > 0.5) {
    vec2 pixels = (corner * 0.5 + 0.5) * uClipPixels.xy * 2.0;
    placed += (floor(pixels + 0.5) - pixels) / uClipPixels.xy;
  }

  gl_Position = vec4(placed, textDepth(aLook.x), 1.0);
  vLocal = local;
  vSize = aBox.zw;
  vPart = aPart;
  vLit = aLook.z;
  vScale = scale;
}
`);

const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
in vec2 vLocal;
flat in vec2 vSize;
flat in vec4 vPart;
flat in float vLit;
flat in float vScale;

uniform sampler2D uPicture;
uniform vec4 uBoard;

out vec4 finalColor;

float edge(vec2 at, float radius) {
  vec2 q = abs(at - vSize * 0.5) - vSize * 0.5 + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

void main() {
  float d = edge(vLocal, 8.0);
  float inside = clamp(0.5 - d * vScale, 0.0, 1.0);
  float under = edge(vLocal - vec2(0.0, 2.0), 9.0);
  float shadow = (1.0 - smoothstep(-3.0, 9.0, under)) * uBoard.a * vLit;
  vec4 color = vec4(0.0, 0.0, 0.0, shadow);

  if (inside > 0.0) {
    // Its part painted: where it starts down the block, then the texture's pixels a unit, and its sides
    vec2 at = vec2(vLocal.x, vLocal.y - vPart.x) * vPart.y / vPart.zw;
    vec3 body = texture(uPicture, clamp(at, 0.0, 1.0)).rgb;
    color = mix(color, vec4(mix(uBoard.rgb, body, vLit), 1.0), inside);
  }

  if (color.a < 1.0 / 255.0) {
    discard;
  }

  finalColor = color;
}
`);

/** What the layer needs of a frame: the view's scale, the device's pixels a CSS pixel, the part of the
 * board in view from top to bottom, the page's background, and whether it is a dark one. */
export interface PictureFrame {
  scale: number;
  ratio: number;
  minY: number;
  maxY: number;
  background: number;
  dark: boolean;
}

/** What the layer asks of the board: a texture sent at once, and another frame. */
export interface PictureHost {
  upload: (source: ImageSource) => void;
  redraw: () => void;
}

// A block drawn: what it was painted from, its texture, its instance, the last frame that showed it
interface Drawn {
  key: string;
  block: SeenBlock;
  mesh: Mesh<Geometry, Shader> | undefined;
  buffer: Buffer | undefined;
  data: Float32Array<ArrayBuffer>;
  source: ImageSource | undefined;
  layout: TableLayout | TypeLayout;
  level: Level;
  linked: ReadonlySet<number> | undefined;
  color: number;
  hinted: boolean;
  slips: Slips | undefined;
  // The stamp its picture was painted at (types, theme, font), the scale, the detail and the part of it
  stamp: number;
  scale: number;
  detail: Detail | undefined;
  from: number;
  to: number;
  seen: number;
  lit: number;
}

/**
 * BlockLayer
 *
 * Usage:  `layer` in the stage, over the bricks, its origin the live layer's; each frame, begin(), show()
 *         for each block in view, then end(), which gives how many were drawn; `lit` says which blocks are
 *         lit up, the others being dimmed; destroy() at the end.
 */
export class BlockLayer {
  readonly layer = new Container();
  /** The blocks lit up, every one when undefined: read at each frame. */
  lit: ReadonlySet<string> | undefined;
  /** The tables that show where to write what they are for: read at each frame. */
  hinted: ReadonlySet<string> | undefined;
  /** The words underlined, by block: read at each frame. */
  slips: ReadonlyMap<string, Slips> | undefined;
  /** Whether what is not lit is left as a mere ground. */
  faint = false;
  private host: PictureHost | undefined;
  private readonly drawn = new Map<string, Drawn>();
  private readonly waiting: Drawn[] = [];
  private frame = 0;
  private count = 0;
  private stamp = 1;
  private view: PictureFrame = {
    scale: 1,
    ratio: 1,
    minY: 0,
    maxY: 0,
    background: 0xffffff,
    dark: false,
  };
  private originX = 0;
  private originY = 0;
  // The scale of the last frame, when it was first so, and whether the pictures may follow it
  private scale = 0;
  private scaleAt = 0;
  private resting = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  // How much of the time to dim, or to light up, has passed since the last frame
  private stepAt = 0;
  private step = 1;
  private moving = false;
  private colorOf: (type: string) => number | undefined = () => undefined;
  private canvas: HTMLCanvasElement | undefined;
  private brush: Brush | null = null;
  private readonly board = new Float32Array(4);
  private shared:
    { program: GlProgram; corners: Buffer; triangles: Buffer; look: UniformGroup } | undefined;
  private paints = -1;

  /** Given the board to draw on: before that, blocks are counted and laid out, and nothing is painted. */
  attach(host: PictureHost): void {
    this.host = host;
    // Painted again in the right letters once they are there
    void Promise.all(
      ['400 13px Inter', '600 13px Inter'].map((font) => document.fonts.load(font)),
    ).then(
      () => {
        this.repaint();
      },
      () => undefined,
    );
  }

  /** Every picture is made again, as the frames leave the time: the types' colours or the font changed. */
  repaint(colorOf = this.colorOf): void {
    this.colorOf = colorOf;
    this.stamp += 1;
    this.host?.redraw();
  }

  /** A block as drawn at the last frame, with its parts' boxes, by its key; undefined out of the view. */
  placedAt(key: string): Placed | undefined {
    const drawn = this.drawn.get(key);
    return drawn?.seen === this.frame ? drawn : undefined;
  }

  /** All of them. */
  *placed(): Generator<Placed> {
    for (const drawn of this.drawn.values()) {
      if (drawn.seen === this.frame) {
        yield drawn;
      }
    }
  }

  begin(view: PictureFrame = this.view, origin: { x: number; y: number } = { x: 0, y: 0 }): void {
    const now = performance.now();
    this.frame += 1;
    this.count = 0;
    this.waiting.length = 0;
    this.originX = origin.x;
    this.originY = origin.y;

    if (view.dark !== this.view.dark || boardPaints.revision !== this.paints) {
      this.paints = boardPaints.revision;
      this.stamp += 1;
    }

    Object.assign(this.view, view);
    this.setBoard();
    const scale = view.scale * view.ratio;

    if (scale !== this.scale) {
      // The first scale is one at rest
      this.scaleAt = this.scale === 0 ? 0 : now;
      this.scale = scale;
    }

    this.resting = now - this.scaleAt >= REST_MS;

    if (!this.resting) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.host?.redraw();
      }, REST_MS);
    }

    this.step = this.moving ? Math.min(1, (now - this.stepAt) / FADE_MS) : 1 / 8;
    this.stepAt = now;
    this.moving = false;
  }

  /**
   * show
   *
   * Args:    block: one in view, whose fields may be read during the call alone; key: the one the model
   *          knows it by; level: the page's level of detail; linked: the columns of the table a relation
   *          joins
   */
  show(block: SeenBlock, key: string, level: Level, linked: ReadonlySet<number> | undefined): void {
    let drawn = this.drawn.get(key);

    if (!drawn) {
      drawn = {
        key,
        block: { ...block, key },
        mesh: undefined,
        buffer: undefined,
        data: new Float32Array(FLOATS),
        source: undefined,
        layout: layoutFor(block, level, linked),
        level,
        linked,
        color: -1,
        hinted: false,
        slips: undefined,
        stamp: 0,
        scale: 0,
        detail: undefined,
        from: 0,
        to: 0,
        seen: 0,
        lit: this.isLit(key) ? 1 : 0,
      };
      this.drawn.set(key, drawn);
    } else if (
      drawn.block.def !== block.def ||
      drawn.level !== level ||
      !sameSet(drawn.linked, linked)
    ) {
      drawn.layout = layoutFor(block, level, linked);
      drawn.level = level;
      drawn.linked = linked;
      drawn.stamp = 0;
    }

    Object.assign(drawn.block, block);
    drawn.block.key = key;
    drawn.seen = this.frame;
    this.count += 1;

    if (block.color !== drawn.color) {
      drawn.color = block.color;
      drawn.stamp = 0;
    }

    const hinted = this.hinted?.has(key) === true;

    if (hinted !== drawn.hinted) {
      drawn.hinted = hinted;
      drawn.stamp = 0;
    }

    const slips = this.slips?.get(key);

    if (slips !== drawn.slips && !sameSet(slips, drawn.slips)) {
      drawn.stamp = 0;
    }

    drawn.slips = slips;
    this.fade(drawn);

    if (this.wants(drawn)) {
      this.waiting.push(drawn);
    }

    if (drawn.mesh) {
      drawn.mesh.renderable = true;
      this.place(drawn);
    }
  }

  end(): number {
    this.paintSome();

    for (const [key, drawn] of this.drawn) {
      if (drawn.seen !== this.frame) {
        if (drawn.mesh) {
          drawn.mesh.renderable = false;
        }

        if (drawn.seen < this.frame - KEPT_FRAMES) {
          this.free(drawn);
          this.drawn.delete(key);
        }
      }
    }

    if (this.moving) {
      this.host?.redraw();
    }

    return this.count;
  }

  /** What it draws with, to be made ahead (board-programs.ts). */
  get programs(): GlProgram[] {
    return [this.kit.program];
  }

  /** The bytes of the textures held, for the bench and the tests. */
  get bytes(): number {
    let total = 0;

    for (const { source } of this.drawn.values()) {
      total += source ? source.pixelWidth * source.pixelHeight * 4 : 0;
    }

    return total;
  }

  destroy(): void {
    clearTimeout(this.timer);

    for (const drawn of this.drawn.values()) {
      this.free(drawn);
    }

    this.drawn.clear();
    this.layer.destroy({ children: true });
  }

  private get kit() {
    this.shared ??= {
      program: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
      corners: new Buffer({
        data: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
        usage: BufferUsage.VERTEX,
      }),
      triangles: new Buffer({
        data: Uint16Array.of(0, 1, 2, 0, 2, 3),
        usage: BufferUsage.INDEX,
      }),
      look: new UniformGroup(
        { uBoard: { value: this.board, type: 'vec4<f32>' } },
        { isStatic: true },
      ),
    };

    return this.shared;
  }

  private isLit(key: string): boolean {
    return this.lit === undefined || this.lit.has(key);
  }

  // The board's colour, which a dimmed block is mixed with, and the strength of the shadows on it
  private setBoard(): void {
    const { background, dark } = this.view;
    const { board } = this;
    const red = Math.fround((background >>> 16) / 255);
    const green = Math.fround(((background >>> 8) & 0xff) / 255);
    const blue = Math.fround((background & 0xff) / 255);
    const shadow = Math.fround(dark ? 0.34 : 0.1);

    if (red !== board[0] || green !== board[1] || blue !== board[2] || shadow !== board[3]) {
      board[0] = red;
      board[1] = green;
      board[2] = blue;
      board[3] = shadow;
      this.shared?.look.update();
    }
  }

  private fade(drawn: Drawn): void {
    const wanted = this.isLit(drawn.key) ? 1 : 0;

    if (drawn.lit !== wanted) {
      drawn.lit =
        wanted > drawn.lit
          ? Math.min(wanted, drawn.lit + this.step)
          : Math.max(wanted, drawn.lit - this.step);
      this.moving = true;
    }
  }

  // The part of a block to have painted, from its top, in its units: all of it, or what the view shows
  // of one too tall for a texture
  private wants(drawn: Drawn): boolean {
    const { scale, view } = this;

    if (!drawn.mesh || drawn.stamp !== this.stamp) {
      return true;
    }

    const stretched = drawn.scale / scale;

    if (drawn.detail !== detailAt(view.scale) || stretched !== 1) {
      return this.resting || stretched > STRETCHED || stretched < 1 / STRETCHED;
    }

    const { y } = drawn.block;
    const { height } = drawn.layout;

    return (
      (drawn.from > 0 && view.minY - y < drawn.from) ||
      (drawn.to < height && view.maxY - y > drawn.to)
    );
  }

  // Those that wait are painted, the ones with no picture yet first, within the frame's time
  private paintSome(): void {
    const { host, waiting } = this;

    if (!host || waiting.length === 0) {
      return;
    }

    const start = performance.now();
    let painted = 0;

    for (const missing of [true, false]) {
      for (const drawn of waiting) {
        if ((drawn.mesh === undefined || drawn.stamp === 0) !== missing) {
          continue;
        }

        if (painted > 0 && performance.now() - start > PAINT_MS) {
          host.redraw();
          return;
        }

        this.paint(drawn, host);
        painted += 1;
      }
    }
  }

  private paint(drawn: Drawn, host: PictureHost): void {
    const { view, scale } = this;
    const { block, layout } = drawn;
    this.canvas ??= document.createElement('canvas');
    // On the processor: the picture is read back at once, to be sent to the GPU
    this.brush ??= this.canvas.getContext('2d', { alpha: false, willReadFrequently: true });

    if (!this.brush) {
      return;
    }

    let from = 0;
    let to = layout.height;

    if (layout.height * scale > MOST_PIXELS / 2) {
      const beyond = BEYOND_PIXELS / scale;
      from = Math.max(0, Math.floor(view.minY - block.y - beyond));
      to = Math.min(layout.height, Math.ceil(view.maxY - block.y + beyond));
    }

    const pixels = Math.min(
      scale,
      MOST_PIXELS / layout.width,
      MOST_PIXELS / Math.max(1, to - from),
    );
    const width = Math.max(1, Math.ceil(layout.width * pixels));
    const height = Math.max(1, Math.ceil((to - from) * pixels));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    paintBlock(
      this.brush,
      {
        def: block.def,
        layout,
        color: boardPaints.rgba(COLOR_ROW, block.color) >>> 8,
        dark: view.dark,
        linked: drawn.linked,
        colorOf: this.colorOf,
        hinted: drawn.hinted,
        slips: drawn.slips,
      },
      pixels,
      view.scale,
      from,
      to,
    );

    this.send(drawn, host, this.canvas);
    drawn.stamp = this.stamp;
    drawn.scale = scale;
    drawn.detail = detailAt(view.scale);
    drawn.from = from;
    drawn.to = to;
    const { data } = drawn;
    data[9] = pixels;
    data[8] = from;
    data[10] = width;
    data[11] = height;
    // Told apart from what place() writes, for the buffer to be sent
    data[12] = NaN;
    this.place(drawn);
  }

  // The canvas in the block's texture: the same one while its size stays
  private send(drawn: Drawn, host: PictureHost, canvas: HTMLCanvasElement): void {
    const held = drawn.source;

    if (held?.pixelWidth === canvas.width && held.pixelHeight === canvas.height) {
      held.update();
      return;
    }

    const source = new ImageSource({
      resource: canvas,
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'linear',
      autoGarbageCollect: false,
    });
    host.upload(source);
    drawn.source = source;

    if (drawn.mesh?.shader) {
      drawn.mesh.shader.resources['uPicture'] = source;
    } else {
      this.make(drawn, source);
    }

    held?.destroy();
  }

  private make(drawn: Drawn, source: ImageSource): void {
    const { program, corners, triangles, look } = this.kit;
    const buffer = new Buffer({
      data: drawn.data,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const instanced = (format: 'float32x4' | 'float32', at: number) => ({
      buffer,
      format,
      stride: FLOATS * 4,
      offset: at * 4,
      instance: true,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: corners, format: 'float32x2' },
        aBox: instanced('float32x4', 0),
        aLook: instanced('float32x4', 4),
        aPart: instanced('float32x4', 8),
        aSharp: instanced('float32', 12),
        aClip: instanced('float32', 5),
      },
      indexBuffer: triangles,
      instanceCount: 1,
    });
    const shader = new Shader({
      glProgram: program,
      resources: { uPicture: source, look, ...clipResources() },
    });
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = false;
    drawn.buffer = buffer;
    drawn.mesh = new Mesh({ geometry, shader, state });
    this.layer.addChild(drawn.mesh);
  }

  // Its instance: where it is, its rank, its clip, how lit it is; sent only when one of them changed
  private place(drawn: Drawn): void {
    const { block, data, layout, buffer } = drawn;
    const least = this.faint ? FAINT : DIMMED;
    const lit = least + (1 - least) * drawn.lit;
    const sharp = drawn.scale === this.scale && data[9] === Math.fround(this.scale) ? 1 : 0;
    const x = Math.fround(block.x - this.originX);
    const y = Math.fround(block.y - this.originY);
    const bright = Math.fround(lit);

    if (
      data[0] === x &&
      data[1] === y &&
      data[2] === layout.width &&
      data[3] === layout.height &&
      data[4] === Math.fround(block.rank) &&
      data[5] === block.clip &&
      data[6] === bright &&
      data[12] === sharp
    ) {
      return;
    }

    data[0] = x;
    data[1] = y;
    data[2] = layout.width;
    data[3] = layout.height;
    data[4] = block.rank;
    data[5] = block.clip;
    data[6] = bright;
    data[12] = sharp;
    buffer?.update();
  }

  private free({ mesh, buffer, source }: Drawn): void {
    // A mesh leaves its shader and its geometry: the shader lets the picture go before it is destroyed. The
    // program and the corners, shared by all, stay
    const shader = mesh?.shader;
    const geometry = mesh?.geometry;
    mesh?.destroy();
    shader?.destroy();
    geometry?.destroy();
    buffer?.destroy();
    source?.destroy();
  }
}

const layoutFor = (
  { def }: SeenBlock,
  level: Level,
  linked: ReadonlySet<number> | undefined,
): TableLayout | TypeLayout =>
  def.kind === 'table' ? layoutOf(def, level, linked) : typeLayout(def, level);

function sameSet<T>(a: ReadonlySet<T> | undefined, b: ReadonlySet<T> | undefined): boolean {
  if (a === b) {
    return true;
  }

  if ((a?.size ?? 0) !== (b?.size ?? 0)) {
    return false;
  }

  for (const one of a ?? []) {
    if (!b?.has(one)) {
      return false;
    }
  }

  return true;
}
