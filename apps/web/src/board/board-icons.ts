// The icons drawn (docs/specs/icon-library.md, Front): an icon brick is drawn apart from the boxes
// (the bricks' shader skips it, as a stroke or a picture), here, at its brick's depth (depth.ts),
// turned by its angle. Each frame the icons of the chunks drawn and of the live layer are listed,
// those in view kept, and all drawn in one instanced draw from the atlas (icon-atlas.ts), tinted
// by their colour in the shader: an icon costs a quad. The library itself (icon-set.ts) is loaded
// on the first icon met, and the atlas's cells are drawn by a worker; a frame with no new icon in
// view does no atlas work, and the texture is sent again only when a cell was written in.
// Positions are from the live layer's origin, so they stay small and precise; the instances are
// sent to the GPU only when they changed. A Database page's blocks (board-blocks.ts) add their
// own icons, a header's and a badge's, drawn white (docs/specs/database-tables.md).
import { CHUNK_SIZE } from '@applied/contracts/chunk';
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
import type { ChunkIcons } from './chunk-load.js';
import { depthRank, DEPTH_GLSL } from './depth.js';
import { ANGLE_FLOAT, COLOR_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';
import {
  ATLAS_SIDE,
  CELL_ICON_SHARE,
  IconAtlas,
  iconLevel,
  type AtlasCell,
  type IconDrawAnswer,
  type IconDrawRequest,
} from './icon-atlas.js';
import { loadIcons, type IconSet } from './icon-set.js';
import { isIcon, type BakedChunk, type LiveLayer } from './live-layer.js';
import { PALETTES_GLSL } from './palette-glsl.js';
import type { Rect } from './rect.js';

/** The bytes of an icon's instance: its box, angle, rank, its cell and its colour. */
export const ICON_INSTANCE_BYTES = 48;
const ICON_FLOATS = ICON_INSTANCE_BYTES / 4;

// A chunk's instance: its floats
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader: the icon's cell (its box and the margin around it), turned about its centre,
// at its depth
const VERTEX = /* glsl */ `#version 300 es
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
  // White for a block's icon (its third byte), else its brick's colour
  vInk = aStyle.b > 0.5 ? vec3(1.0) : COLORS[int(aStyle.r * 255.0 + 0.5) & 7];
  vSdf = aStyle.g;
}
`;

// The fragment shader, its colour premultiplied: the cell's coverage in the icon's colour; a cell
// of 512 is blurred, so its coverage is thresholded at a half, over about a pixel, and stays sharp
// however large it is drawn. A pixel wholly seen through is left out
const FRAGMENT = /* glsl */ `#version 300 es
in vec2 vUv;
flat in vec3 vInk;
flat in float vSdf;
uniform sampler2D uAtlas;

out vec4 finalColor;

void main() {
  float a = texture(uAtlas, vUv).a;

  if (vSdf > 0.5) {
    float w = max(fwidth(a) * 0.7, 0.004);
    a = smoothstep(0.5 - w, 0.5 + w, a);
  }

  if (a < 1.0 / 255.0) {
    discard;
  }

  finalColor = vec4(vInk * a, a);
}
`;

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
  private data: Float32Array<ArrayBuffer> = new Float32Array(64 * ICON_FLOATS);
  private bytes = new Uint8Array(this.data.buffer);
  private words = new Uint32Array(this.data.buffer);
  private sent = new Uint32Array(64 * ICON_FLOATS);
  private sentCount = 0;
  private count = 0;
  // The library, once loaded; whether it was asked for
  private set: IconSet | undefined;
  private asked = false;
  private worker: Worker | undefined;
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();
  // The frame's view, for the walk: the visible rect from the origin, device pixels a unit
  private left = 0;
  private top = 0;
  private right = 0;
  private bottom = 0;
  private pixels = 1;
  // A chunk's instances as floats and bytes, made once a chunk
  private readonly views = new WeakMap<ArrayBuffer, { floats: Float32Array; bytes: Uint8Array }>();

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
   *   - extra:   the blocks' own icons (board-blocks.ts), added through blockIcon()
   *
   * Returns: the draws made: one when some icon is drawn, else none
   */
  update(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    rect: Rect,
    scale: number,
    ratio: number,
    extra?: (icons: BoardIcons) => void,
  ): number {
    const origin = live.origin;
    this.left = rect.minX - origin.x;
    this.top = rect.minY - origin.y;
    this.right = rect.maxX - origin.x;
    this.bottom = rect.maxY - origin.y;
    this.pixels = scale * ratio;
    this.count = 0;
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
        depthRank(fields.order, false),
        fields.color,
      );
    }

    extra?.(this);
    this.writeCells();
    this.send();

    return this.count > 0 ? 1 : 0;
  }

  /**
   * blockIcon
   *
   * Args:    name: a Lucide icon's name; x, y, side: its box, from the live layer's origin, in
   *          board units; rank: its depth rank (depth.ts)
   * Purpose: a block's icon (a header's, a badge's key or link) drawn white this frame, from
   *          within update()'s `extra` (docs/specs/database-tables.md)
   */
  blockIcon(name: string, x: number, y: number, side: number, rank: number): void {
    this.draw(name, x, y, side, side, 0, rank, 0, true);
  }

  /** The icons drawn on the last frame. */
  get drawn(): number {
    return this.count;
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
      views = { floats: new Float32Array(chunk.instances), bytes: new Uint8Array(chunk.instances) };
      this.views.set(chunk.instances, views);
    }

    const { floats, bytes } = views;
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
        floats[at + ANGLE_FLOAT] ?? 0,
        depthRank(chunk.order[i] ?? 0, false),
        bytes[at * 4 + COLOR_OFFSET] ?? 0,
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
    white = false,
  ): void {
    // The circle holding the icon's cell turned, against the view
    const half = Math.max(width, height) / CELL_ICON_SHARE / 2;
    const reach = half * Math.SQRT2;
    const cx = x + width / 2;
    const cy = y + height / 2;

    if (
      cx + reach < this.left ||
      cx - reach > this.right ||
      cy + reach < this.top ||
      cy - reach > this.bottom
    ) {
      return;
    }

    if (!this.set) {
      this.load();
      return;
    }

    const cell = this.atlas.want(name, iconLevel(Math.max(width, height) * this.pixels));

    if (!cell) {
      return;
    }

    if ((this.count + 1) * ICON_FLOATS > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
      this.bytes = new Uint8Array(grown.buffer);
      this.words = new Uint32Array(grown.buffer);
    }

    writeIcon(this.data, this.count * ICON_FLOATS, x, y, width, height, angle, rank);
    writeCell(this.data, this.bytes, this.count * ICON_FLOATS, cell, color, white);
    this.count += 1;
  }

  // The library asked for once, a frame asked for when it is in
  private load(): void {
    if (this.asked) {
      return;
    }

    this.asked = true;
    loadIcons().then(
      (set) => {
        this.set = set;
        this.requestFrame();
      },
      () => {
        // Asked again at the next icon met
        this.asked = false;
      },
    );
  }

  // A cell drawn by the worker: the icon's paths, none for a name the library does not hold
  private drawCell(name: string, level: number): Promise<ImageBitmap> {
    this.worker ??= this.startWorker();
    const id = this.nextId++;
    const request: IconDrawRequest = {
      id,
      paths: this.set?.byName.get(name)?.d ?? null,
      level,
    };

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

  // The instances sent, when they changed
  private send(): void {
    const count = this.count;
    const floats = count * ICON_FLOATS;
    const buffer = this.mesh.geometry.getBuffer('aRect');

    if (buffer.data !== this.data) {
      buffer.data = this.data;
    } else if (count !== this.sentCount || !sameWords(this.words, this.sent, floats)) {
      buffer.update();
    }

    if (this.sent.length < this.words.length) {
      this.sent = new Uint32Array(this.words.length);
    }

    this.sent.set(this.words.subarray(0, floats));
    this.sentCount = count;
    this.mesh.geometry.instanceCount = count;
    this.mesh.renderable = count > 0;
  }

  private makeMesh(texture: Texture): Mesh<Geometry, Shader> {
    const buffer = new Buffer({
      data: this.data,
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
      },
      indexBuffer: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
      instanceCount: 0,
    });
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
      resources: { uAtlas: texture.source, uSampler: texture.source.style },
    });
    // Tested and written, as a brick is: an icon covers what lies under its strokes
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = true;
    const mesh = new Mesh({ geometry, shader, state });
    mesh.renderable = false;

    return mesh;
  }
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

// An icon's cell and colour written at `at`
function writeCell(
  target: Float32Array,
  bytes: Uint8Array,
  at: number,
  cell: AtlasCell,
  color: number,
  white: boolean,
): void {
  target[at + 6] = cell.u0;
  target[at + 7] = cell.v0;
  target[at + 8] = cell.u1;
  target[at + 9] = cell.v1;
  const b = (at + 10) * 4;
  bytes[b] = color;
  bytes[b + 1] = cell.sdf ? 255 : 0;
  bytes[b + 2] = white ? 255 : 0;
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
