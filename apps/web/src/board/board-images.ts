// The pictures drawn (docs/specs/images.md, Front): an image brick is drawn apart from the boxes
// (the bricks' shader skips it, as a stroke), here, at its brick's depth (depth.ts), turned by its
// angle, its border over it. Each frame the image bricks of the chunks drawn and of the live layer
// are listed, those in view kept; a picture large enough on the screen is drawn with its texture
// (image-cache.ts: the level its size needs, loaded six at once, nearest the view's centre first,
// within a memory budget), one draw each; the others, and those whose texture is not loaded yet,
// are drawn in their average colour, all in one instanced draw. Positions are from the live
// layer's origin, a chunk's corner near the view's centre, so they stay small and precise; a
// buffer is sent to the GPU only when what it holds changed. A box filled with a picture
// (docs/specs/shadow-and-image-fill.md) is found by the same walk, its texture taken from the same
// cache and counted with the pictures'; it is drawn whole, cut to its outline, by
// board-picture-fills.ts.
import { borderHalves, NO_IMAGE, SHAPE_IMAGE } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import {
  FLIP_ACROSS,
  FLIP_DOWN,
  NO_STYLE,
  parseStyle,
  type StyleMore,
} from '@applied/contracts/style-more';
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
  Texture,
} from 'pixi.js';
import { LIVE_INSTANCE_BYTES } from './board-bricks.js';
import { PictureFills, type FilledBox } from './board-picture-fills.js';
import type { ClipTable } from './clips.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import {
  angleAt,
  borderHalvesAt,
  COLOR_OFFSET,
  INSTANCE_BYTES,
  lineColorOf,
  shapeAt,
} from './gpu-layout.js';
import { ImageCache, imageUrl, levelFor, type Loaded } from './image-cache.js';
import { pictureSpan, setPart, WHOLE_SPAN, type PicturePart } from './images.js';
import { isImage, type BakedChunk, type LiveLayer } from './live-layer.js';
import { boardPaints, PALETTES_GLSL } from './palette-glsl.js';
import type { Rect } from './rect.js';
import { stylesOf } from './style-table.js';

/** The bytes of a picture's instance: its box, angle, rank, average colour, border, the slot of the
 * frame it is drawn within (clips.ts), then the part of the picture its box shows: its centre, and
 * its sides, below 0 when it is mirrored (docs/specs/inspector-looks.md, items 5 and 6). */
const IMAGE_INSTANCE_BYTES = 52;
const IMAGE_FLOATS = IMAGE_INSTANCE_BYTES / 4;

/** The pictures drawn with their texture at most, one draw each; the others in their colour. */
const MAX_TEXTURED = 400;

/** The smallest side on the screen, in device pixels, a picture is drawn with its texture at. */
const MIN_TEXTURED_PX = 12;

// A chunk's instance: its floats
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// A live brick's words
const LIVE_WORDS = LIVE_INSTANCE_BYTES / 4;

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader: the brick's box widened by a pixel, turned about its centre, at its depth
const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in float aAngle;
in float aRank;
in vec4 aAverage;
in vec4 aStyle;
in vec4 aPart;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vLocal;
out vec2 vUv;
flat out vec2 vHalf;
flat out float vScale;
flat out vec3 vAverage;
flat out vec3 vInk;
flat out float vBorder;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float scale = length(model[0].xy);
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  vec2 quad = aRect.zw + 2.0 / scale;
  vec2 offset = (aPosition - 0.5) * quad;
  float turn = aAngle * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = centre + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, brickDepth(aRank), 1.0);
  vLocal = offset;
  vUv = offset / aRect.zw * aPart.zw + aPart.xy;
  vHalf = aRect.zw * 0.5;
  vScale = scale;
  vAverage = aAverage.rgb;
  int border = int(aStyle.r * 255.0 + 0.5);
  // The border's width, in half units (docs/specs/free-values.md)
  vBorder = float(border) * 0.5;
  vInk = paintAt(COLOR_ROW, int(aStyle.g * 255.0 + 0.5)).rgb;
}
`);

// The fragment shader, its colours premultiplied: inside the border, the picture (its texture,
// or its average colour); the border over it in the brick's colour. A pixel wholly seen through
// is left out, so what lies under it shows
const fragment = (textured: boolean): string =>
  clippedFragment(/* glsl */ `#version 300 es
in vec2 vLocal;
in vec2 vUv;
flat in vec2 vHalf;
flat in float vScale;
flat in vec3 vAverage;
flat in vec3 vInk;
flat in float vBorder;
${textured ? 'uniform sampler2D uImage;' : ''}

out vec4 finalColor;

void main() {
  vec2 q = abs(vLocal) - vHalf;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  float outer = clamp(0.5 - d * vScale, 0.0, 1.0);
  float inner = clamp(0.5 - (d + vBorder) * vScale, 0.0, 1.0);
  vec4 body = ${textured ? 'texture(uImage, clamp(vUv, 0.0, 1.0))' : 'vec4(vAverage, 1.0)'};
  vec4 color = body * inner + vec4(vInk, 1.0) * (outer - inner);

  if (color.a < 1.0 / 255.0) {
    discard;
  }

  finalColor = color;
}
`);

/**
 * ImageItem
 *
 * Usage:  a picture to draw this frame: its box from the origin, angle (turns), depth rank,
 * border, colour, hash and average colour.
 */
interface ImageItem {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  rank: number;
  /** Its border's width, in half units (docs/specs/free-values.md). */
  border: number;
  color: number;
  hash: string;
  average: number;
  /** The slot of the frame it is drawn within (clips.ts). */
  clip: number;
  /** Its style (docs/specs/inspector-looks.md), NO_STYLE for most, and its place in the table. */
  style: StyleMore;
  place: number;
}

// A chunk's instances as floats, bytes, shorts and words, and its boxes whose picture is contained
interface ChunkViews {
  floats: Float32Array;
  bytes: Uint8Array;
  shorts: Uint16Array;
  words: Uint32Array;
  contained: ReadonlySet<number>;
  styles: ReadonlyMap<number, StyleMore> | undefined;
}

// A mesh drawing one picture with its texture: its instance (as floats, bytes and words, views
// made once) and its texture
interface TexturedSlot {
  mesh: Mesh<Geometry, Shader>;
  data: Float32Array<ArrayBuffer>;
  bytes: Uint8Array;
  words: Uint32Array;
  texture: Texture | undefined;
}

/**
 * BoardImages
 *
 * Usage:  the pictures' layer: `layer` goes in the stage after the bricks; update() each frame.
 * `averages` holds the average colours known by hash (the chunks', the live bricks', the
 * uploads'), drawn while a picture loads.
 */
export class BoardImages {
  readonly layer = new Container();
  readonly cache: ImageCache<Texture>;
  private readonly corners = new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX });
  private readonly triangles = new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX });
  private readonly flatProgram = GlProgram.from({ vertex: VERTEX, fragment: fragment(false) });
  private readonly texturedProgram = GlProgram.from({ vertex: VERTEX, fragment: fragment(true) });
  // The pictures drawn in their colour: their instances, and those last sent
  private flat: Float32Array<ArrayBuffer> = new Float32Array(64 * IMAGE_FLOATS);
  private flatBytes = new Uint8Array(this.flat.buffer);
  private flatWords = new Uint32Array(this.flat.buffer);
  private sent = new Uint32Array(64 * IMAGE_FLOATS);
  private sentCount = 0;
  private readonly flatMesh: Mesh<Geometry, Shader>;
  // The meshes of the pictures drawn with their texture, one each, kept for the next frames
  private readonly textured: TexturedSlot[] = [];
  // The item written by the frame's walk, reused
  private readonly item: ImageItem = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    rank: 0,
    border: 0,
    color: 0,
    hash: '',
    average: 0,
    clip: 0,
    style: NO_STYLE,
    place: 0,
  };
  private flatCount = 0;
  private texturedCount = 0;
  // The boxes filled with a picture, the one the walk writes, and each picture's proportions
  // (its width over its height), known once one of its textures was loaded
  private readonly fills = new PictureFills();
  private readonly box: FilledBox = {
    words: new Uint32Array(0),
    at: 0,
    x: 0,
    y: 0,
    order: 0,
    clip: 0,
    average: 0,
    spanX: 1,
    spanY: 1,
    style: 0,
  };
  private readonly ratios = new Map<string, number>();
  // The part shown of the picture being drawn, reused
  private readonly part: PicturePart = { centreX: 0.5, centreY: 0.5, x: 1, y: 1, flip: 0 };
  // Where each slot of the frames is drawn: moved from where it lies by a scroll of Play
  private clips: ClipTable | undefined;
  // The frame's view, for the walk: the visible rect from the origin, the scale in device pixels
  // and the view's centre from the origin
  private left = 0;
  private top = 0;
  private right = 0;
  private bottom = 0;
  private pixels = 1;
  private centreX = 0;
  private centreY = 0;
  // Made once a chunk
  private readonly views = new WeakMap<ArrayBuffer, ChunkViews>();
  // The live bricks' instances as words, made again when their buffer grew
  private liveWords = new Uint32Array(0);

  constructor(
    requestFrame: () => void,
    private readonly averages: Map<string, number>,
    load = loadLevel,
  ) {
    this.cache = new ImageCache<Texture>(
      load,
      (texture) => {
        texture.destroy(true);
      },
      requestFrame,
    );
    this.flatMesh = this.mesh(this.flat, 0, undefined);
    this.layer.addChild(this.flatMesh, this.fills.layer);
  }

  /** What it draws the pictures with, to be made ahead (board-programs.ts). */
  get programs(): GlProgram[] {
    return [this.flatProgram, this.texturedProgram];
  }

  /**
   * update
   *
   * Args:
   *   - squares: the chunks drawn this frame as squares (none from far out, where the preview
   *              paints the pictures in their colour)
   *   - live:    the live layer (its loaded chunks; its origin is the layer's)
   *   - rect:    the board's visible rect
   *   - scale:   the view's, screen pixels a board unit; ratio: device pixels a screen pixel
   *   - centre:  the view's centre on the board
   *
   * Returns: the draws made (one for the pictures in their colour, one a picture textured, and the
   *          same for the boxes filled with one)
   */
  update(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    rect: Rect,
    scale: number,
    ratio: number,
    centre: { x: number; y: number },
  ): number {
    const origin = live.origin;
    this.left = rect.minX - origin.x;
    this.top = rect.minY - origin.y;
    this.right = rect.maxX - origin.x;
    this.bottom = rect.maxY - origin.y;
    this.pixels = scale * ratio;
    this.centreX = centre.x - origin.x;
    this.centreY = centre.y - origin.y;
    this.flatCount = 0;
    this.texturedCount = 0;
    this.fills.begin();
    this.cache.begin();
    this.clips = live.clips;

    for (const { cx, cy } of squares) {
      const chunk = live.chunkAt(cx, cy);

      if (chunk?.images) {
        this.walkChunk(chunk, origin);
      }
    }

    if (this.liveWords.buffer !== live.instances.buffer) {
      this.liveWords = new Uint32Array(live.instances.buffer);
    }

    for (const brick of live.drawn) {
      const fields = brick.fields;

      if (!fields || (!isImage(fields) && fields.image === NO_IMAGE)) {
        continue;
      }

      const item = this.item;
      item.x = fields.x - origin.x;
      item.y = fields.y - origin.y;
      item.width = fields.width;
      item.height = fields.height;
      item.angle = fields.angle;
      item.rank = fields.order;
      item.border = borderHalves(fields.border, fields.borderWidth);
      item.color = lineColorOf(fields);
      item.hash = fields.image;
      item.average = this.averages.get(fields.image) ?? 0xdde1e6;
      item.clip = brick.clip;
      item.style = parseStyle(fields.styleMore);
      item.place = brick.style ?? 0;

      if (isImage(fields)) {
        this.draw(item);
      } else {
        this.box.words = this.liveWords;
        this.box.at = brick.slot * LIVE_WORDS;
        this.box.order = fields.order;
        this.fill(item, fields.imageFit === 1);
      }
    }

    this.cache.end();
    this.sendFlat();

    for (let i = this.texturedCount; i < this.textured.length; i++) {
      const slot = this.textured[i];

      if (slot) {
        slot.mesh.renderable = false;
      }
    }

    return (this.flatCount > 0 ? 1 : 0) + this.texturedCount + this.fills.end();
  }

  /** Whether a picture of the last frame is still to come. */
  get busy(): boolean {
    return this.cache.busy;
  }

  /** The textures held, in bytes. */
  get textureBytes(): number {
    return this.cache.bytes;
  }

  /** The pictures drawn with their texture on the last frame, the boxes filled with one too. */
  get texturedDrawn(): number {
    return this.texturedCount + this.fills.texturedCount;
  }

  /**
   * destroy
   *
   * Purpose: the textures and buffers given back to the GPU
   */
  destroy(): void {
    this.cache.clear();
    this.layer.destroy({ children: true });
  }

  // A chunk's images: those in view drawn, those its live bricks hide (their size set to 0) left
  private walkChunk(chunk: BakedChunk, origin: { x: number; y: number }): void {
    const images = chunk.images;

    if (!images) {
      return;
    }

    let views = this.views.get(chunk.instances);

    if (!views) {
      views = {
        floats: new Float32Array(chunk.instances),
        bytes: new Uint8Array(chunk.instances),
        shorts: new Uint16Array(chunk.instances),
        words: new Uint32Array(chunk.instances),
        contained: new Set(
          chunk.extras?.index.filter((_, n) => ((chunk.extras?.fit[n] ?? 0) & 1) !== 0),
        ),
        styles: stylesOf(chunk.parents),
      };
      this.views.set(chunk.instances, views);
    }

    const { floats, bytes, shorts, words, contained, styles } = views;
    const chunkX = chunk.cx * CHUNK_SIZE - origin.x;
    const chunkY = chunk.cy * CHUNK_SIZE - origin.y;
    const item = this.item;

    for (const i of images.bricks) {
      const at = i * CHUNK_FLOATS;
      const width = floats[at + 2] ?? 0;

      if (width === 0) {
        continue;
      }

      const picture = images.index[i] ?? 0;
      item.x = chunkX + (floats[at] ?? 0);
      item.y = chunkY + (floats[at + 1] ?? 0);
      item.width = width;
      item.height = floats[at + 3] ?? 0;
      item.angle = angleAt(shorts, at / (INSTANCE_BYTES / 4));
      item.rank = chunk.order[i] ?? 0;
      // Its border's width in half units (docs/specs/free-values.md)
      item.border = borderHalvesAt(bytes, i);
      item.color = bytes[at * 4 + COLOR_OFFSET] ?? 0;
      item.hash = images.hashes[picture] ?? '';
      item.average = images.averages[picture] ?? 0;
      item.clip = chunk.frames?.[i] ?? 0;
      item.style = styles?.get(i) ?? NO_STYLE;
      item.place = chunk.styles?.get(i) ?? 0;

      if (shapeAt(bytes, i) === SHAPE_IMAGE) {
        this.draw(item);
      } else {
        this.box.words = words;
        this.box.at = at;
        this.box.order = chunk.order[i] ?? 0;
        this.fill(item, contained.has(i));
      }
    }
  }

  // A box filled with a picture in view drawn, with its texture as a picture is, its proportions
  // taken from the texture itself
  private fill(item: ImageItem, contain: boolean): void {
    if (!this.inView(item)) {
      return;
    }

    // Zoomed in its box (docs/specs/inspector-looks.md, item 5): the box spans less of it
    const zoom = (item.style.crop?.zoom ?? 100) / 100;
    let ratio = this.ratios.get(item.hash);
    let span = pictureSpan(item.width, item.height, ratio, contain, zoom);
    let texture = this.textureOf(item, span);

    if (texture && ratio === undefined) {
      // The first texture met of this picture tells its proportions, and so the level it needs
      ratio = texture.source.width / texture.source.height;
      this.ratios.set(item.hash, ratio);
      span = pictureSpan(item.width, item.height, ratio, contain, zoom);
      texture = this.textureOf(item, span);
    }

    const box = this.box;
    box.x = item.x;
    box.y = item.y;
    box.average = item.average;
    box.clip = item.clip;
    box.spanX = span.x;
    box.spanY = span.y;
    box.style = item.place;
    this.fills.add(box, texture);
  }

  // The texture to draw a picture with, its box spanning a share of its sides: undefined when it
  // is too small on the screen, not loaded yet, or past the textured draws a frame may take
  private textureOf(item: ImageItem, span?: { x: number; y: number }): Texture | undefined {
    const side = Math.max(item.width / (span?.x ?? 1), item.height / (span?.y ?? 1)) * this.pixels;

    if (side < MIN_TEXTURED_PX || this.texturedDrawn >= MAX_TEXTURED || item.hash === '') {
      return undefined;
    }

    const shift = this.clips?.shiftOf(item.clip);
    const distance = Math.hypot(
      item.x + (shift?.x ?? 0) + item.width / 2 - this.centreX,
      item.y + (shift?.y ?? 0) + item.height / 2 - this.centreY,
    );
    return this.cache.want(item.hash, levelFor(side), distance);
  }

  // Whether a picture's box, turned, may be in the view, where Play's scroll draws it
  // (docs/specs/variables-and-prefabs.md, item 37)
  private inView(item: ImageItem): boolean {
    // The circle holding the brick turned, against the view
    const halfX = item.width / 2;
    const halfY = item.height / 2;
    const reach = Math.hypot(halfX, halfY);
    const shift = this.clips?.shiftOf(item.clip);
    const cx = item.x + halfX + (shift?.x ?? 0);
    const cy = item.y + halfY + (shift?.y ?? 0);

    return (
      cx + reach >= this.left &&
      cx - reach <= this.right &&
      cy + reach >= this.top &&
      cy - reach <= this.bottom
    );
  }

  // A picture in view drawn: with its texture when large enough on the screen and loaded (or a
  // level near it), else in its colour
  private draw(item: ImageItem): void {
    if (!this.inView(item)) {
      return;
    }

    let part = this.partOf(item);
    let texture = this.textureOf(item, part);

    // A crop needs its proportions, told by the first texture met of it
    if (texture && item.style.crop && !this.ratios.has(item.hash)) {
      this.ratios.set(item.hash, texture.source.width / texture.source.height);
      part = this.partOf(item);
      texture = this.textureOf(item, part);
    }

    if (texture) {
      this.drawTextured(item, part, texture);
      return;
    }

    if ((this.flatCount + 1) * IMAGE_FLOATS > this.flat.length) {
      const grown = new Float32Array(this.flat.length * 2);
      grown.set(this.flat);
      this.flat = grown;
      this.flatBytes = new Uint8Array(grown.buffer);
      this.flatWords = new Uint32Array(grown.buffer);
    }

    writeItem(this.flat, this.flatBytes, this.flatCount * IMAGE_FLOATS, item, part);
    this.flatCount += 1;
  }

  // The part of a picture its box shows: the whole of it, as today, unless it is cropped
  private partOf(item: ImageItem): PicturePart {
    const { crop, flip = 0 } = item.style;
    const span = crop
      ? pictureSpan(item.width, item.height, this.ratios.get(item.hash), false, crop.zoom / 100)
      : WHOLE_SPAN;

    return setPart(this.part, span, crop, flip);
  }

  // A picture drawn with its texture, by the next mesh of the pool; its instance and texture sent
  // only when they changed
  private drawTextured(item: ImageItem, part: PicturePart, texture: Texture): void {
    let slot = this.textured[this.texturedCount];

    if (!slot) {
      const data = new Float32Array(IMAGE_FLOATS);
      slot = {
        mesh: this.mesh(data, 1, texture),
        data,
        bytes: new Uint8Array(data.buffer),
        words: new Uint32Array(data.buffer),
        texture,
      };
      this.textured.push(slot);
      this.layer.addChild(slot.mesh);
    }

    this.texturedCount += 1;
    slot.mesh.renderable = true;
    scratch.set(slot.words);
    writeItem(slot.data, slot.bytes, 0, item, part);

    if (!sameWords(scratch, slot.words, IMAGE_FLOATS)) {
      slot.mesh.geometry.getBuffer('aRect').update();
    }

    if (slot.texture !== texture) {
      slot.texture = texture;
      const shader = slot.mesh.shader;

      if (shader) {
        shader.resources['uImage'] = texture.source;
        shader.resources['uSampler'] = texture.source.style;
      }
    }
  }

  // The pictures in their colour sent, when they changed
  private sendFlat(): void {
    const count = this.flatCount;
    const floats = count * IMAGE_FLOATS;
    const buffer = this.flatMesh.geometry.getBuffer('aRect');

    if (buffer.data !== this.flat) {
      buffer.data = this.flat;
    } else if (count !== this.sentCount || !sameWords(this.flatWords, this.sent, floats)) {
      buffer.update();
    }

    if (this.sent.length < this.flatWords.length) {
      this.sent = new Uint32Array(this.flatWords.length);
    }

    this.sent.set(this.flatWords.subarray(0, floats));
    this.sentCount = count;
    this.flatMesh.geometry.instanceCount = count;
    this.flatMesh.renderable = count > 0;
  }

  // A mesh drawing `count` pictures of `data`, with a texture or in their colour
  private mesh(
    data: Float32Array<ArrayBuffer>,
    count: number,
    texture: Texture | undefined,
  ): Mesh<Geometry, Shader> {
    const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const instanced = (format: 'float32x4' | 'unorm8x4' | 'float32', offset: number) => ({
      buffer,
      format,
      stride: IMAGE_INSTANCE_BYTES,
      offset,
      instance: true,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.corners, format: 'float32x2' },
        aRect: instanced('float32x4', 0),
        aAngle: instanced('float32', 16),
        aRank: instanced('float32', 20),
        aAverage: instanced('unorm8x4', 24),
        aStyle: instanced('unorm8x4', 28),
        aClip: instanced('float32', 32),
        aPart: instanced('float32x4', 36),
      },
      indexBuffer: this.triangles,
      instanceCount: count,
    });
    const shader = texture
      ? new Shader({
          glProgram: this.texturedProgram,
          resources: {
            uImage: texture.source,
            uSampler: texture.source.style,
            uPalette: boardPaints.source,
            ...clipResources(),
          },
        })
      : new Shader({
          glProgram: this.flatProgram,
          resources: { uPalette: boardPaints.source, ...clipResources() },
        });
    // Tested and written, as a brick is: a picture covers what lies under it
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = true;
    const mesh = new Mesh({ geometry, shader, state });
    mesh.renderable = count > 0;

    return mesh;
  }
}

// A picture's instance written at `at`: its box, angle, rank, then its average colour and its
// border and colour as bytes, its frame's slot, and the part of it shown
function writeItem(
  target: Float32Array,
  bytes: Uint8Array,
  at: number,
  item: ImageItem,
  part: PicturePart,
): void {
  target[at] = item.x;
  target[at + 1] = item.y;
  target[at + 2] = item.width;
  target[at + 3] = item.height;
  target[at + 4] = item.angle;
  target[at + 5] = item.rank;
  const b = (at + 6) * 4;
  bytes[b] = (item.average >> 16) & 0xff;
  bytes[b + 1] = (item.average >> 8) & 0xff;
  bytes[b + 2] = item.average & 0xff;
  bytes[b + 3] = 255;
  bytes[b + 4] = item.border;
  bytes[b + 5] = item.color;
  bytes[b + 6] = 0;
  bytes[b + 7] = 0;
  target[at + 8] = item.clip;
  target[at + 9] = part.centreX;
  target[at + 10] = part.centreY;
  target[at + 11] = (part.flip & FLIP_ACROSS) === 0 ? part.x : -part.x;
  target[at + 12] = (part.flip & FLIP_DOWN) === 0 ? part.y : -part.y;
}

// The instance a textured mesh held, to tell whether it changed
const scratch = new Uint32Array(IMAGE_FLOATS);

// Whether two instances' first `count` words are the same, compared as bits (the colour bytes
// may read as NaN as floats)
function sameWords(a: Uint32Array, b: Uint32Array, count: number): boolean {
  for (let i = 0; i < count; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}

/**
 * loadLevel
 *
 * Args:    hash, level: a picture's
 * Returns: its texture, decoded off the main thread (createImageBitmap), with mipmaps so a level
 *          drawn smaller than it is never shimmers; its size in bytes, mipmaps counted
 */
async function loadLevel(hash: string, level: number): Promise<Loaded<Texture>> {
  const response = await fetch(imageUrl(hash, level));

  if (!response.ok) {
    throw new Error(`GET ${imageUrl(hash, level)} answered ${String(response.status)}`);
  }

  return textureOf(
    await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' }),
  );
}

/**
 * textureOf
 *
 * Args:    bitmap: a picture decoded, premultiplied
 * Returns: its texture, with mipmaps, and its size in bytes
 */
function textureOf(bitmap: ImageBitmap): Loaded<Texture> {
  return {
    texture: new Texture({
      source: new ImageSource({
        resource: bitmap,
        alphaMode: 'premultiplied-alpha',
        autoGenerateMipmaps: true,
        scaleMode: 'linear',
        mipmapFilter: 'linear',
      }),
    }),
    bytes: Math.ceil((bitmap.width * bitmap.height * 4 * 4) / 3),
  };
}
