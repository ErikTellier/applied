// The icons drawn (docs/specs/icon-library.md, Front): an icon brick is drawn apart from the boxes
// (the bricks' shader skips it, as a stroke or a picture), here, at its brick's depth (depth.ts),
// turned by its angle. Each frame the icons of the chunks drawn and of the live layer are listed,
// those in view kept, and all drawn in one instanced draw from the atlas (icon-atlas.ts), tinted
// by their colour in the shader: an icon costs a quad. Each set of the library (icon-set.ts) is
// loaded on the first icon of it met, a set never met never loaded (docs/specs/icon-sets.md); the
// atlas's cells of Lucide's icons and of the logos are drawn by a worker, a cloud icon's by
// decoding its SVG on the main thread. A logo or a cloud icon in Ink is drawn in its cell's own
// colours, in any other colour tinted as Lucide's are (the instance's tint flag); a frame with no new icon in
// view does no atlas work, and the texture is sent again only when a cell was written in.
// Positions are from the live layer's origin, so they stay small and precise; the instances are
// sent to the GPU only when they changed. An icon's shadow (docs/specs/shadow-and-image-fill.md)
// is its silhouette's, not its square's, which nothing shows: a second draw, made only while an
// icon in view has one, blurs its cell's coverage, one instance a shadow
// (docs/specs/inspector-looks.md, item 10), each the icon's with the shadow in it.
import { NO_SHADOW } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { FLIP_ACROSS, FLIP_DOWN, parseStyle, type StyleMore } from '@applied/contracts/style-more';
import {
  Buffer,
  BufferUsage,
  CanvasSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  State,
  Texture,
} from 'pixi.js';
import { parentAtIndex, type ChunkIcons } from './chunk-load.js';
import type { ClipTable } from './clips.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import { effectsOf, type Shade } from './effect-kinds.js';
import { angleAt, COLOR_OFFSET, INSTANCE_BYTES, shadowAt } from './gpu-layout.js';
import {
  ATLAS_SIDE,
  CELL_ICON_SHARE,
  cellThresholded,
  drawImageCell,
  IconAtlas,
  iconDrawRequest,
  iconLevel,
  sizedSvg,
  type AtlasCell,
  type IconDrawAnswer,
  type IconDrawRequest,
} from './icon-atlas.js';
import {
  iconTinted,
  loadIconSet,
  setOfName,
  type IconEntry,
  type IconSet,
  type IconSetId,
} from './icon-set.js';
import { isIcon, type BakedChunk, type LiveLayer } from './live-layer.js';
import { boardPaints, PALETTES_GLSL } from './palette-glsl.js';
import type { Rect } from './rect.js';
import { SHADOW_REACH } from './shadows.js';
import { stylesOf } from './style-table.js';

/**
 * The bytes of an icon's instance: its box, angle, rank, its cell, and its style (its colour,
 * whether its cell is thresholded, whether it is tinted, its shadow's opacity) and its shadow, packed as
 * board.brick.ts packs it.
 */
const ICON_INSTANCE_BYTES = 52;
const ICON_FLOATS = ICON_INSTANCE_BYTES / 4;

// The word of an instance its shadow is, its last
const SHADOW_WORD = ICON_FLOATS - 2;

// The word of an instance its style is
const STYLE_WORD = 10;

const NO_DROPS: readonly Shade[] = [];

// Where the slot of its frame lies (clips.ts)
const CLIP_WORD = ICON_FLOATS - 1;

// A chunk's instance: its floats
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader: the icon's cell (its box and the margin around it), turned about its centre,
// at its depth
const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in float aAngle;
in float aRank;
in vec4 aCell;
in vec4 aStyle;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vUv;
flat out vec3 vInk;
flat out float vSdf;
flat out float vTint;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  vec2 offset = (aPosition - 0.5) * aRect.zw / ${CELL_ICON_SHARE.toFixed(8)};
  float turn = aAngle * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = centre + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, brickDepth(aRank), 1.0);
  vUv = mix(aCell.xy, aCell.zw, aPosition);
  // Its brick's colour
  vInk = paintAt(COLOR_ROW, int(aStyle.r * 255.0 + 0.5)).rgb;
  vSdf = aStyle.g;
  vTint = aStyle.b;
}
`);

// The fragment shader, its colour premultiplied: a tinted icon is the cell's coverage in the
// icon's colour, an untinted one (a logo or a cloud icon in Ink) its cell's own colours, which the
// atlas holds premultiplied; a cell of Lucide's strokes at 512 is blurred, so its coverage is
// thresholded at a half, over about a pixel, and stays sharp however large it is drawn. A pixel
// wholly seen through is left out
const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
in vec2 vUv;
flat in vec3 vInk;
flat in float vSdf;
flat in float vTint;
uniform sampler2D uAtlas;

out vec4 finalColor;

void main() {
  vec4 texel = texture(uAtlas, vUv);
  float a = texel.a;

  if (vSdf > 0.5) {
    float w = max(fwidth(a) * 0.7, 0.004);
    a = smoothstep(0.5 - w, 0.5 + w, a);
  }

  if (a < 1.0 / 255.0) {
    discard;
  }

  finalColor = vTint > 0.5 ? vec4(vInk * a, a) : texel;
}
`);

// The shadows' vertex shader: the cell widened by the shadow's reach, half a rank in front of the
// icon (as a box's shadow, board-bricks.ts); an icon without a shadow put out of the clip space
const SHADOW_VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in float aAngle;
in float aRank;
in vec4 aCell;
in vec4 aStyle;
in vec4 aShadow;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vLocal;
flat out vec4 vCell;
flat out vec2 vSide;
flat out float vSdf;
flat out vec3 vShadow;
flat out vec4 vShade;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  vec4 shadow = floor(aShadow * 255.0 + 0.5);
  vec2 drop = shadow.xy - 256.0 * step(128.0, shadow.xy);
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  vSide = aRect.zw / ${CELL_ICON_SHARE.toFixed(8)};
  vLocal = (aPosition - 0.5) * (vSide + 2.0 * (shadow.z + abs(drop)));
  float turn = aAngle * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = centre + vec2(vLocal.x * c - vLocal.y * s, vLocal.x * s + vLocal.y * c);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, textDepth(aRank), 1.0);

  if (shadow == vec4(0.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }

  vCell = aCell;
  vSdf = aStyle.g;
  vShadow = vec3(drop, shadow.z);
  vShade = paintAt(COLOR_ROW, int(shadow.w));
  vShade.a *= floor(aStyle.a * 255.0 + 0.5) / 100.0;
}
`);

// The shadows' fragment shader: the cell's coverage, moved by the offset, its mean over a disk of
// the blur's radius weighted towards its centre (a fixed spiral of taps, so it does not shimmer),
// outside the icon's own strokes
const SHADOW_FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
in vec2 vLocal;
flat in vec4 vCell;
flat in vec2 vSide;
flat in float vSdf;
flat in vec3 vShadow;
flat in vec4 vShade;
uniform sampler2D uAtlas;

out vec4 finalColor;

const int TAPS = 40;

// The icon's coverage at a point of its own frame, none outside its cell
float coverage(vec2 p) {
  vec2 at = p / vSide + 0.5;

  if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) {
    return 0.0;
  }

  float a = textureLod(uAtlas, mix(vCell.xy, vCell.zw, at), 0.0).a;
  return vSdf > 0.5 ? smoothstep(0.45, 0.55, a) : a;
}

void main() {
  vec2 centre = vLocal - vShadow.xy;
  float sum = 0.0;
  float weights = 0.0;

  for (int i = 0; i < TAPS; i++) {
    float share = (float(i) + 0.5) / float(TAPS);
    float angle = float(i) * 2.39996323;
    float weight = exp(-2.0 * share);
    sum += weight * coverage(centre + sqrt(share) * vShadow.z * vec2(cos(angle), sin(angle)));
    weights += weight;
  }

  float shade = vShade.a * sum / weights * (1.0 - coverage(vLocal));

  if (shade < 0.5 / 255.0) {
    discard;
  }

  finalColor = vec4(vShade.rgb * shade, shade);
}
`);

// Instances to draw, those last sent to the GPU, and the geometry drawing them
interface Batch {
  data: Float32Array<ArrayBuffer>;
  bytes: Uint8Array;
  words: Uint32Array;
  sent: Uint32Array;
  sentCount: number;
  count: number;
  geometry: Geometry;
}

// The draws of the atlas's worker waiting for their answer
interface Waiting {
  resolve: (bitmap: ImageBitmap) => void;
  reject: (error: Error) => void;
}

/**
 * BoardIcons
 *
 * Usage:  the icons' layer: `layer` goes in the stage after the bricks; update() each frame.
 */
export class BoardIcons {
  readonly layer = new Container();
  private readonly atlas: IconAtlas<ImageBitmap>;
  private readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  // Its 2D context, taken once: the cells drawn are written through it
  private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private readonly source: CanvasSource;
  private readonly mesh: Mesh<Geometry, Shader>;
  private readonly icons = batch();
  // Their shadows, one an instance, made at the first icon with one
  private shadows: Batch | undefined;
  private shadowMesh: Mesh<Geometry, Shader> | undefined;
  // The sets loaded (null: a cloud pack not built), and those asked for
  private readonly sets = new Map<IconSetId, IconSet | null>();
  private readonly asked = new Set<IconSetId>();
  private worker: Worker | undefined;
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();
  // Where each slot of the frames is drawn: moved from where it lies by a scroll of Play
  private clips: ClipTable | undefined;
  // The frame's view, for the walk: the visible rect from the origin, device pixels a unit
  private left = 0;
  private top = 0;
  private right = 0;
  private bottom = 0;
  private pixels = 1;
  // A chunk's instances as floats and bytes, made once a chunk
  private readonly views = new WeakMap<
    ArrayBuffer,
    {
      floats: Float32Array;
      bytes: Uint8Array;
      shorts: Uint16Array;
      words: Uint32Array;
      styles: ReadonlyMap<number, StyleMore> | undefined;
    }
  >();

  constructor(
    private readonly requestFrame: () => void,
    draw?: (name: string, level: number) => Promise<ImageBitmap>,
  ) {
    this.atlas = new IconAtlas<ImageBitmap>(
      draw ?? ((name, level) => this.drawCell(name, level)),
      requestFrame,
      (bitmap) => {
        bitmap.close();
      },
    );
    if (typeof document === 'undefined') {
      const offscreen = new OffscreenCanvas(ATLAS_SIDE, ATLAS_SIDE);
      this.canvas = offscreen;
      this.context = offscreen.getContext('2d');
    } else {
      const element = Object.assign(document.createElement('canvas'), {
        width: ATLAS_SIDE,
        height: ATLAS_SIDE,
      });
      this.canvas = element;
      this.context = element.getContext('2d');
    }

    this.source = new CanvasSource({
      resource: this.canvas,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
    });
    this.mesh = this.makeMesh(new Texture({ source: this.source }));
    this.layer.addChild(this.mesh);
  }

  /**
   * update
   *
   * Args:
   *   - squares: the chunks drawn this frame as squares (none from far out, where the preview
   *              paints the icons as light squares)
   *   - live:    the live layer (its loaded chunks; its origin is the layer's)
   *   - rect:    the board's visible rect
   *   - scale:   the view's, screen pixels a board unit; ratio: device pixels a screen pixel
   *
   * Returns: the draws made: one when some icon is drawn, one more when some has a shadow
   */
  update(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    rect: Rect,
    scale: number,
    ratio: number,
  ): number {
    const origin = live.origin;
    this.left = rect.minX - origin.x;
    this.top = rect.minY - origin.y;
    this.right = rect.maxX - origin.x;
    this.bottom = rect.maxY - origin.y;
    this.pixels = scale * ratio;
    this.icons.count = 0;
    this.clips = live.clips;

    if (this.shadows) {
      this.shadows.count = 0;
    }

    this.atlas.begin();

    for (const { cx, cy } of squares) {
      const chunk = live.chunkAt(cx, cy);

      if (chunk?.icons) {
        this.walkChunk(chunk, chunk.icons, origin);
      }
    }

    for (const brick of live.drawn) {
      const fields = brick.fields;

      if (!fields || !isIcon(fields)) {
        continue;
      }

      this.draw(
        fields.text,
        fields.x - origin.x,
        fields.y - origin.y,
        fields.width,
        fields.height,
        fields.angle,
        fields.order,
        fields.color,
        fields.shadow ?? NO_SHADOW,
        brick.clip,
        parseStyle(fields.styleMore).flip ?? 0,
        effectsOf(fields.styleMore).drops,
      );
    }

    this.writeCells();
    send(this.icons);
    this.mesh.renderable = this.icons.count > 0;
    this.showShadows();

    return (this.icons.count > 0 ? 1 : 0) + ((this.shadows?.count ?? 0) > 0 ? 1 : 0);
  }

  /** The icons drawn on the last frame. */
  get drawn(): number {
    return this.icons.count;
  }

  /** Whether an icon of the last frame is still to come: its set, or its cell. */
  get busy(): boolean {
    return this.asked.size > this.sets.size || this.atlas.busy;
  }

  /** The atlas's cells held or being drawn. */
  get cells(): number {
    return this.atlas.cells;
  }

  /**
   * destroy
   *
   * Purpose: the worker stopped, the atlas and buffers given back to the GPU
   */
  destroy(): void {
    this.worker?.terminate();
    this.layer.destroy({ children: true, texture: true, textureSource: true });
  }

  // A chunk's icons: those in view drawn, those its live bricks hide (their size set to 0) left
  private walkChunk(chunk: BakedChunk, icons: ChunkIcons, origin: { x: number; y: number }): void {
    let views = this.views.get(chunk.instances);

    if (!views) {
      views = {
        floats: new Float32Array(chunk.instances),
        bytes: new Uint8Array(chunk.instances),
        shorts: new Uint16Array(chunk.instances),
        words: new Uint32Array(chunk.instances),
        styles: stylesOf(chunk.parents),
      };
      this.views.set(chunk.instances, views);
    }

    const { floats, bytes, shorts, words, styles } = views;
    const chunkX = chunk.cx * CHUNK_SIZE - origin.x;
    const chunkY = chunk.cy * CHUNK_SIZE - origin.y;

    for (let k = 0; k < icons.bricks.length; k++) {
      const i = icons.bricks[k] ?? 0;
      const at = i * CHUNK_FLOATS;
      const width = floats[at + 2] ?? 0;

      if (width === 0) {
        continue;
      }

      this.draw(
        icons.names[k] ?? '',
        chunkX + (floats[at] ?? 0),
        chunkY + (floats[at + 1] ?? 0),
        width,
        floats[at + 3] ?? 0,
        angleAt(shorts, at / (INSTANCE_BYTES / 4)),
        chunk.order[i] ?? 0,
        bytes[at * 4 + COLOR_OFFSET] ?? 0,
        shadowAt(words, i),
        chunk.frames?.[i] ?? 0,
        styles?.get(i)?.flip ?? 0,
        chunk.parents
          ? effectsOf(chunk.parents.style[parentAtIndex(chunk.parents, i)]).drops
          : NO_DROPS,
      );
    }
  }

  // An icon in view written, from its cell when one of its sizes is in the atlas
  private draw(
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    angle: number,
    rank: number,
    color: number,
    shadow: number,
    clip: number,
    flip: number,
    drops: readonly Shade[],
  ): void {
    // The circle holding the icon's cell turned, against the view, widened by its shadow's reach
    const half = Math.max(width, height) / CELL_ICON_SHARE / 2;
    const reach =
      half * Math.SQRT2 +
      (shadow === NO_SHADOW && drops.length === 0 ? 0 : SHADOW_REACH * Math.SQRT2);
    // Where Play's scroll draws it (docs/specs/variables-and-prefabs.md, item 37)
    const shift = this.clips?.shiftOf(clip);
    const cx = x + width / 2 + (shift?.x ?? 0);
    const cy = y + height / 2 + (shift?.y ?? 0);

    if (
      cx + reach < this.left ||
      cx - reach > this.right ||
      cy + reach < this.top ||
      cy - reach > this.bottom
    ) {
      return;
    }

    const id = setOfName(name);
    const set = this.sets.get(id);

    if (set === undefined) {
      this.load(id);
      return;
    }

    const icon = set?.byName.get(name);
    const cell = this.atlas.want(name, iconLevel(Math.max(width, height) * this.pixels));

    if (!cell) {
      return;
    }

    const icons = this.icons;
    const at = room(icons);
    writeIcon(icons.data, at, x, y, width, height, angle, rank);
    writeCell(
      icons.data,
      icons.bytes,
      at,
      cell,
      color,
      cellThresholded(cell, icon?.kind ?? 'stroke'),
      iconTinted(icon, color),
      flip,
    );
    icons.data[at + CLIP_WORD] = clip;

    if (shadow !== NO_SHADOW) {
      this.drawShadow(at, shadow, 100);
    }

    for (const drop of drops) {
      this.drawShadow(at, drop.packed, drop.opacity);
    }
  }

  // A shadow of the icon written at `from`: its instance, with the shadow and its opacity
  private drawShadow(from: number, shadow: number, opacity: number): void {
    const shadows = (this.shadows ??= batch());
    const at = room(shadows);

    for (let word = 0; word < ICON_FLOATS; word += 1) {
      shadows.words[at + word] = this.icons.words[from + word] ?? 0;
    }

    shadows.words[at + SHADOW_WORD] = shadow;
    shadows.bytes[(at + STYLE_WORD) * 4 + 3] = opacity;
  }

  // A set asked for once, a frame asked for when it is in
  private load(id: IconSetId): void {
    if (this.asked.has(id)) {
      return;
    }

    this.asked.add(id);
    loadIconSet(id).then(
      (set) => {
        this.sets.set(id, set);
        this.requestFrame();
      },
      () => {
        // Asked again at the next icon of the set met
        this.asked.delete(id);
      },
    );
  }

  // A cell drawn: a cloud icon's SVG decoded here (a "?" when it cannot be), the others by the
  // worker (none for a name its set does not hold)
  private drawCell(name: string, level: number): Promise<ImageBitmap> {
    const icon: IconEntry | undefined = this.sets.get(setOfName(name))?.byName.get(name);

    if (icon?.kind === 'image' && icon.svg !== undefined) {
      return decodeImageCell(icon.svg, level).catch(() => this.drawByWorker(undefined, level));
    }

    return this.drawByWorker(icon, level);
  }

  // A cell asked of the worker
  private drawByWorker(icon: IconEntry | undefined, level: number): Promise<ImageBitmap> {
    this.worker ??= this.startWorker();
    const id = this.nextId++;
    const request: IconDrawRequest = iconDrawRequest(id, icon, level);

    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker?.postMessage(request);
    });
  }

  private startWorker(): Worker {
    const worker = new Worker(new URL('./icon-atlas.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent<IconDrawAnswer>) => {
      const { id, bitmap, error } = event.data;
      const waiting = this.waiting.get(id);
      this.waiting.delete(id);

      if (bitmap) {
        waiting?.resolve(bitmap);
      } else {
        waiting?.reject(new Error(error ?? 'No cell'));
      }
    });

    return worker;
  }

  // The cells drawn since the last frame written into the atlas, and the texture sent once
  private writeCells(): void {
    const writes = this.atlas.takeWrites();

    if (writes.length === 0) {
      return;
    }

    const context = this.context;

    for (const { picture, x, y } of writes) {
      context?.clearRect(x, y, picture.width, picture.height);
      context?.drawImage(picture, x, y);
      picture.close();
    }

    this.source.update();
  }

  // The shadows drawn while some icon in view has one, after the icons: each falls on those under
  // its own, and hides nothing (no depth written)
  private showShadows(): void {
    if (!this.shadows) {
      return;
    }

    send(this.shadows);

    if (!this.shadowMesh) {
      const state = State.for2d();
      state.depthTest = true;
      state.depthMask = false;
      this.shadowMesh = new Mesh({
        geometry: this.shadows.geometry,
        shader: new Shader({
          glProgram: GlProgram.from({ vertex: SHADOW_VERTEX, fragment: SHADOW_FRAGMENT }),
          resources: {
            uAtlas: this.source,
            uSampler: this.source.style,
            uPalette: boardPaints.source,
            ...clipResources(),
          },
        }),
        state,
      });
      this.layer.addChild(this.shadowMesh);
    }

    this.shadowMesh.renderable = this.shadows.count > 0;
  }

  private makeMesh(texture: Texture): Mesh<Geometry, Shader> {
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
      resources: {
        uAtlas: texture.source,
        uSampler: texture.source.style,
        uPalette: boardPaints.source,
        ...clipResources(),
      },
    });
    // Tested and written, as a brick is: an icon covers what lies under its strokes
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = true;
    const mesh = new Mesh({ geometry: this.icons.geometry, shader, state });
    mesh.renderable = false;

    return mesh;
  }
}

// Room for instances, and the geometry drawing them
function batch(): Batch {
  const data = new Float32Array(64 * ICON_FLOATS);
  const buffer = new Buffer({
    data,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
  });
  const instanced = (format: 'float32x4' | 'unorm8x4' | 'float32', offset: number) => ({
    buffer,
    format,
    stride: ICON_INSTANCE_BYTES,
    offset,
    instance: true,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: {
        buffer: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
        format: 'float32x2',
      },
      aRect: instanced('float32x4', 0),
      aAngle: instanced('float32', 16),
      aRank: instanced('float32', 20),
      aCell: instanced('float32x4', 24),
      aStyle: instanced('unorm8x4', 40),
      // Read by the shadows' program alone
      aShadow: instanced('unorm8x4', SHADOW_WORD * 4),
      aClip: instanced('float32', CLIP_WORD * 4),
    },
    indexBuffer: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    instanceCount: 0,
  });

  return {
    data,
    bytes: new Uint8Array(data.buffer),
    words: new Uint32Array(data.buffer),
    sent: new Uint32Array(64 * ICON_FLOATS),
    sentCount: 0,
    count: 0,
    geometry,
  };
}

// One more instance in a batch, which grows when it is full: its first float
function room(to: Batch): number {
  const at = to.count * ICON_FLOATS;

  if (at + ICON_FLOATS > to.data.length) {
    const grown = new Float32Array(to.data.length * 2);
    const words = new Uint32Array(grown.buffer);
    words.set(to.words);
    to.data = grown;
    to.bytes = new Uint8Array(grown.buffer);
    to.words = words;
  }

  to.count += 1;

  return at;
}

// A batch's instances sent, when they changed
function send(of: Batch): void {
  const floats = of.count * ICON_FLOATS;
  const buffer = of.geometry.getBuffer('aRect');

  if (buffer.data !== of.data) {
    buffer.data = of.data;
  } else if (of.count !== of.sentCount || !sameWords(of.words, of.sent, floats)) {
    buffer.update();
  }

  if (of.sent.length < of.words.length) {
    of.sent = new Uint32Array(of.words.length);
  }

  of.sent.set(of.words.subarray(0, floats));
  of.sentCount = of.count;
  of.geometry.instanceCount = of.count;
}

// An icon's box, angle and rank written at `at`
function writeIcon(
  target: Float32Array,
  at: number,
  x: number,
  y: number,
  width: number,
  height: number,
  angle: number,
  rank: number,
): void {
  target[at] = x;
  target[at + 1] = y;
  target[at + 2] = width;
  target[at + 3] = height;
  target[at + 4] = angle;
  target[at + 5] = rank;
}

/**
 * decodeImageCell
 *
 * Args:    svg: a cloud icon's SVG; level: the cell's size
 * Returns: the cell's picture: the SVG decoded by an image at the size it takes in the cell (on
 *          the main thread, as a worker has no image decoder for SVG), drawn in the cell's box
 */
async function decodeImageCell(svg: string, level: number): Promise<ImageBitmap> {
  const side = Math.round(level * CELL_ICON_SHARE);
  const url = URL.createObjectURL(new Blob([sizedSvg(svg, side)], { type: 'image/svg+xml' }));

  try {
    const image = new Image(side, side);
    image.src = url;
    await image.decode();
    const canvas = new OffscreenCanvas(level, level);
    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('No 2D context');
    }

    drawImageCell(context, image, level);

    return canvas.transferToImageBitmap();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * writeCell
 *
 * Args:
 *   - target, bytes: the instances, as floats and bytes; at: the instance's first float
 *   - cell:          its cell; color: its brick's colour
 *   - thresholded:   whether its cell's coverage is thresholded (cellThresholded)
 *   - tinted:        whether it is drawn in its colour, else in its cell's own colours
 *   - flip:          whether it is mirrored (docs/specs/inspector-looks.md, item 6), FLIP_ bits: its
 *                    cell is read from its other side, by its shadow too
 *
 * Purpose: an icon's cell and style written into its instance (exported for its tests)
 */
export function writeCell(
  target: Float32Array,
  bytes: Uint8Array,
  at: number,
  cell: AtlasCell,
  color: number,
  thresholded: boolean,
  tinted: boolean,
  flip = 0,
): void {
  const across = (flip & FLIP_ACROSS) !== 0;
  const down = (flip & FLIP_DOWN) !== 0;
  target[at + 6] = across ? cell.u1 : cell.u0;
  target[at + 7] = down ? cell.v1 : cell.v0;
  target[at + 8] = across ? cell.u0 : cell.u1;
  target[at + 9] = down ? cell.v0 : cell.v1;
  const b = (at + 10) * 4;
  bytes[b] = color;
  bytes[b + 1] = thresholded ? 255 : 0;
  bytes[b + 2] = tinted ? 255 : 0;
  bytes[b + 3] = 0;
  target[at + 11] = 0;
}

// Whether two instances' first `count` words are the same, compared as bits
function sameWords(a: Uint32Array, b: Uint32Array, count: number): boolean {
  for (let i = 0; i < count; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}
