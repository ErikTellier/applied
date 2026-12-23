// The blocks' surfaces drawn (docs/specs/plots-and-algebra.md, items 15c and "Drawing"): each in view is a picture of its
// own, laid over its block's body and under its text as a plot's curves are. The picture is made by the board's own
// WebGL context, off the canvas, in one antialiased target with a depth buffer that all of them share, then kept in the
// block's texture: it is made again when the surface, its turn, its size on the screen or the place pointed at changes,
// and never otherwise. A frame that only moves the view builds and sends nothing.
//
// The triangles of a surface are sent once, however it is turned: its text starts with its turn, and they are kept by
// what follows it (surfaces.ts). When the context is lost, PixiJS sends the buffers again; the pictures are made again here.
import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  RenderTarget,
  Shader,
  State,
  Texture,
  TextureSource,
  UniformGroup,
  type WebGLRenderer,
} from 'pixi.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import type { BakedChunk, LiveLayer } from './live-layer.js';
import {
  AREA_GLSL,
  areaOf,
  eachPlot,
  KEPT_FRAMES,
  madeOf,
  place,
  PLACED_GLSL,
  placeUniforms,
  surfacesIn,
  type PlaceUniforms,
  type PlotBlock,
} from './plot-blocks.js';
import { NUMBER_SIZE } from './plots.js';
import type { Rect } from './rect.js';
import { CORNER_FLOATS, meshesOf, type SurfaceMesh } from './surface-mesh.js';
import {
  FLAT_FLOATS,
  flatOf,
  frameOf,
  MOST_FLAT,
  netOf,
  RAMPS,
  surfaceIn,
  type SeenSurface,
} from './surfaces.js';

// The pictures are made at sizes this far apart, so that a zoom does not make them again at each of its frames
const SIZE_STEP = Math.SQRT2;
// A picture's longest side, and how much the target they are made in grows at once, in pixels
const MOST_SIDE = 2048;
const TARGET_STEP = 256;
// The pictures made in a frame at most: the others keep the one they had until the next
const MOST_MADE = 8;
// The surfaces whose triangles are made before they are seen, about a megabyte each
const MOST_AHEAD = 12;
// Under these sides on the screen, in CSS pixels, a surface has no lines nor floor, then no thinner lines
const LEAST_LINED = 44;
const FINE_WIDTH = 200;
const FINE_HEIGHT = 150;
// The least height of the numbers, in CSS pixels, for the axes to be drawn: without them they say nothing
const LEAST_NUMBER = 3;

const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform highp vec4 uBox;
uniform highp vec4 uPlace;
uniform highp vec4 uArea;

${DEPTH_GLSL}
${PLACED_GLSL}

out vec2 vAt;
out vec2 vShare;
flat out float vScale;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  vShare = aPosition;
  vAt = uArea.xy + aPosition * uArea.zw;
  vScale = length(model[0].xy);
  gl_Position = vec4((uProjectionMatrix * model * vec3(placed(vAt), 1.0)).xy, effectDepth(uPlace.y), 1.0);
}
`);

const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
in highp vec2 vAt;
in highp vec2 vShare;
flat in highp float vScale;
precision highp float;
uniform highp vec4 uArea;
uniform highp vec4 uPlace;
uniform sampler2D uImage;

${AREA_GLSL}

out vec4 finalColor;

void main() {
  finalColor = texture(uImage, vShare) * areaShare(vAt, vScale);

  if (finalColor.a < 1.0 / 255.0) {
    discard;
  }
}
`);

// A place of the block's room, in board units, in the corner of the target its picture is made in: the target's first
// row is the picture's top
const SHOWN_GLSL = /* glsl */ `
uniform vec4 uRoom;
vec4 shown(vec2 at, float far) {
  return vec4(at * uRoom.xy - 1.0, far, 1.0);
}
`;

const SURFACE_VERTEX = /* glsl */ `#version 300 es
in vec3 aSpot;
in vec3 aFaces;
in vec2 aShares;
in vec3 aOver;

uniform vec4 uTurn;
uniform vec4 uSides;
uniform vec4 uMiddle;
${SHOWN_GLSL}

out vec3 vFaces;
out vec3 vSpot;
out vec2 vShares;
out vec3 vOver;

// Turned round, then tilted: across, up, and how far
vec3 turned(vec3 at) {
  float across = at.x * uTurn.y - at.y * uTurn.x;
  float deep = at.x * uTurn.x + at.y * uTurn.y;
  return vec3(across, at.z * uTurn.w + deep * uTurn.z, deep * uTurn.w - at.z * uTurn.z);
}

void main() {
  vec3 at = turned((aSpot * 2.0 - 1.0) * uSides.xyz);
  gl_Position = shown(uMiddle.xy + vec2(at.x, -at.y) * uMiddle.z, at.z * uSides.w);
  vec3 way = turned(aFaces);
  vFaces = vec3(way.xy, -way.z);
  vSpot = aSpot;
  vShares = aShares;
  vOver = aOver;
}
`;

// Its colour by height, a dull light, the lines at the numbers and half way between, its edge and its outline, where it
// meets another, and the two cuts through the place pointed at
const SURFACE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec3 vFaces;
in vec3 vSpot;
in vec2 vShares;
in vec3 vOver;

uniform vec4 uRamp[4];
uniform vec4 uNet;
// Its lines' width in pixels, 0 for none; whether there are thinner ones; which of its letters go round
uniform vec4 uLines;
// The shares pointed at, and whether there are any; how many surfaces it may meet
uniform vec4 uHeld;

out vec4 finalColor;

const vec3 INK = vec3(0.114, 0.129, 0.157);

float on(float away, float wide) {
  return 1.0 - smoothstep(wide * 0.5 - 0.5, wide * 0.5 + 0.5, abs(away) / max(fwidth(away), 1e-6));
}

// The lines at each whole number, none where they are too near to be told apart
float rule(float at, float wide) {
  float gap = max(fwidth(at), 1e-6);
  float away = abs(fract(at + 0.5) - 0.5) / gap;
  return (1.0 - smoothstep(wide * 0.5 - 0.5, wide * 0.5 + 0.5, away))
    * clamp((1.0 / gap - 3.0 * uLines.x) / (4.0 * max(uLines.x, 1e-3)), 0.0, 1.0);
}

void main() {
  // Past the box it is cut at its side
  if (any(lessThan(vSpot, vec3(-1e-4))) || any(greaterThan(vSpot, vec3(1.0001)))) {
    discard;
  }

  vec3 way = normalize(vFaces);
  bool under = way.z < 0.0;
  way = under ? -way : way;
  float height = clamp(vSpot.z, 0.0, 1.0);
  float place = height * 3.0;
  vec3 own = place < 1.0
    ? mix(uRamp[0].rgb, uRamp[1].rgb, place)
    : place < 2.0
      ? mix(uRamp[1].rgb, uRamp[2].rgb, place - 1.0)
      : mix(uRamp[2].rgb, uRamp[3].rgb, place - 2.0);
  vec3 dark = uRamp[3].rgb * 0.75;
  float light = max(dot(way, normalize(vec3(-0.5, 0.75, 0.6))), 0.0);
  vec3 color = own * (0.8 + 0.26 * light);
  bool closed = uLines.z > 0.5 && uLines.w > 0.5;

  if (under && !closed) {
    color = mix(color, vec3(0.55, 0.58, 0.64), 0.5);
  }

  // Asked for wherever a pixel goes: a derivative has no meaning in a branch only some of them take
  vec2 net = (vShares - uNet.xz) / uNet.yw;
  float fine = max(rule(net.x * 2.0, 0.75 * uLines.x), rule(net.y * 2.0, 0.75 * uLines.x));
  float main_ = max(rule(net.x, 1.25 * uLines.x), rule(net.y, 1.25 * uLines.x));
  float cut = max(on(vShares.x - uHeld.x, 2.25 * uLines.x), on(vShares.y - uHeld.y, 2.25 * uLines.x));
  vec3 met = vec3(on(vOver.x, 2.5 * uLines.x), on(vOver.y, 2.5 * uLines.x), on(vOver.z, 2.5 * uLines.x));
  vec2 edge = min(vShares, 1.0 - vShares) / max(fwidth(vShares), vec2(1e-6));
  edge += uLines.zw * 1e6;
  float rim = 1.0 - smoothstep(uLines.x - 0.5, uLines.x + 0.5, min(edge.x, edge.y));
  rim = max(rim, 1.0 - smoothstep(0.6 * uLines.x, 1.4 * uLines.x, way.z / max(fwidth(way.z), 1e-6)));

  if (uLines.x > 0.0) {
    vec3 line = height > 0.68 ? mix(color, vec3(1.0), 0.42) : mix(color, dark, 0.55);
    color = mix(color, line, fine * 0.4 * uLines.y);
    color = mix(color, line, main_ * 0.95);
    color = mix(color, INK, cut * uHeld.z);
    color = mix(color, dark, rim * 0.85);
    color = mix(color, INK, max(met.x * step(0.5, uHeld.w), max(met.y * step(1.5, uHeld.w), met.z * step(2.5, uHeld.w))));
  }

  finalColor = vec4(color, 1.0);
}
`;

const FLAT_VERTEX = /* glsl */ `#version 300 es
in vec3 aAt;
in vec3 aColor;
${SHOWN_GLSL}
out vec3 vColor;

void main() {
  gl_Position = shown(aAt.xy, aAt.z * 1.98 - 0.99);
  vColor = aColor;
}
`;

const FLAT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 finalColor;

void main() {
  finalColor = vec4(vColor, 1.0);
}
`;

/** The place of an entered surface under the pointer: which of its surfaces, and its shares of the grid. */
export interface Pointed {
  part: number;
  shares: readonly [number, number];
}

let pointed: Pointed | undefined;
let pointings = 0;
let ask: () => void = () => undefined;

/**
 * pointSurface
 *
 * Args:    at: the place of the surface entered that is pointed at, undefined for none
 * Purpose: the two cuts through it drawn at the next frame
 */
export function pointSurface(at: Pointed | undefined): void {
  if (at !== pointed) {
    pointed = at;
    pointings += 1;
    ask();
  }
}

// A surface's triangles on the GPU, and the last frame that drew them: none can be after it for those made ahead
interface Model {
  meshes: readonly SurfaceMesh[];
  geometries: readonly Geometry[];
  seen: number;
}

// A block's picture: where it is laid, what it was made for, and the last frame that showed it
interface Drawn {
  mesh: Mesh<Geometry, Shader>;
  corners: Buffer;
  box: PlaceUniforms;
  room: { width: number; height: number };
  image: Texture;
  text: string;
  made: string;
  model: Model | undefined;
  // The picture's own: its text, whether it says it is entered, its size, and the place pointed at
  drawn: string;
  entered: boolean;
  size: number;
  pointings: number;
  seen: number;
}

type Uniforms = UniformGroup<{
  uTurn: { value: Float32Array; type: 'vec4<f32>' };
  uSides: { value: Float32Array; type: 'vec4<f32>' };
  uMiddle: { value: Float32Array; type: 'vec4<f32>' };
  uRoom: { value: Float32Array; type: 'vec4<f32>' };
  uRamp: { value: Float32Array; type: 'vec4<f32>'; size: number };
  uNet: { value: Float32Array; type: 'vec4<f32>' };
  uLines: { value: Float32Array; type: 'vec4<f32>' };
  uHeld: { value: Float32Array; type: 'vec4<f32>' };
}>;

// The place where the pictures are made: the flat shapes, then each surface, and their target
interface Studio {
  root: Container;
  flat: Mesh<Geometry, Shader>;
  corners: Buffer;
  room: UniformGroup<{ uRoom: { value: Float32Array; type: 'vec4<f32>' } }>;
  parts: { mesh: Mesh<Geometry, Shader>; uniforms: Uniforms }[];
  target: RenderTarget | undefined;
}

const NOWHERE = { x: 0, y: 0 };

/**
 * BoardSurfaces
 *
 * Usage:  the surfaces' layer: `layer` goes in the stage after the bricks; update() each frame, before the page is drawn.
 *         requestFrame: asked for when more pictures are to be made.
 */
export class BoardSurfaces {
  readonly layer = new Container();
  /** The pictures made since the start, for the tests: none on a frame that only moves the view. */
  made = 0;
  private readonly corners = new Buffer({
    data: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    usage: BufferUsage.VERTEX,
  });
  private readonly triangles = new Buffer({
    data: Uint16Array.of(0, 1, 2, 0, 2, 3),
    usage: BufferUsage.INDEX,
  });
  private readonly program = GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT });
  private readonly models = new Map<string, Model>();
  private readonly drawn = new Map<string, Drawn>();
  private readonly flat = new Float32Array(MOST_FLAT * FLAT_FLOATS);
  private studio: Studio | undefined;
  private frame = 0;
  private count = 0;
  private left = 0;
  private late = 0;

  constructor(
    private readonly gl: WebGLRenderer,
    private readonly requestFrame: () => void,
  ) {
    ask = requestFrame;
    gl.runners.contextChange.add(this);
  }

  /** What it draws with, to be made ahead (board-programs.ts). */
  get programs(): GlProgram[] {
    return [this.program, flatProgram(), surfaceProgram()];
  }

  /**
   * prepare
   *
   * Args:    chunks: those the page holds
   * Returns: whether it made the triangles of a surface of theirs not seen yet: one a call, the longest part of
   *          showing it. They are kept until it is seen, MOST_AHEAD at once
   */
  prepare(chunks: Iterable<BakedChunk>): boolean {
    let ahead = 0;

    for (const { seen } of this.models.values()) {
      ahead += seen === Infinity ? 1 : 0;
    }

    if (ahead >= MOST_AHEAD) {
      return false;
    }

    for (const chunk of chunks) {
      for (const text of surfacesIn(chunk)) {
        const seen = surfaceIn(text);

        if (seen && !this.models.has(seen.body)) {
          this.modelOf(seen).seen = Infinity;
          return true;
        }
      }
    }

    return false;
  }

  /** The context lost and given back: PixiJS sends the buffers again, the pictures are to be made again. */
  contextChange(): void {
    for (const drawn of this.drawn.values()) {
      drawn.drawn = '';
    }

    this.requestFrame();
  }

  /**
   * update
   *
   * Args:    squares, live, rect: as BoardPlots.update's; scale: the CSS pixels of a board unit
   * Returns: the draws made, one a block in view
   */
  update(
    squares: readonly { cx: number; cy: number }[] | undefined,
    live: LiveLayer,
    rect: Rect,
    scale: number,
  ): number {
    this.frame += 1;
    this.count = 0;
    this.left = MOST_MADE;
    this.late = 0;

    eachPlot(squares, live, rect, true, (block) => {
      this.show(block, live.origin, scale);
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

    for (const [body, model] of this.models) {
      if (model.seen < this.frame - KEPT_FRAMES) {
        this.models.delete(body);
        freeModel(model);
      }
    }

    if (this.late > 0) {
      this.requestFrame();
    }

    return this.count;
  }

  /**
   * destroy
   *
   * Purpose: the pictures, the triangles and the target given back to the GPU
   */
  destroy(): void {
    ask = () => undefined;
    this.gl.runners.contextChange.remove(this);

    for (const drawn of this.drawn.values()) {
      this.free(drawn);
    }

    for (const model of this.models.values()) {
      freeModel(model);
    }

    this.drawn.clear();
    this.models.clear();
    this.studio?.target?.colorTexture.destroy();
    this.studio?.target?.destroy();
    this.studio?.root.destroy({ children: true });
    this.layer.destroy({ children: true });
  }

  private show(block: PlotBlock, origin: { x: number; y: number }, scale: number): void {
    const made = madeOf(block);
    let drawn = this.drawn.get(block.key);

    if (drawn?.made !== made) {
      if (drawn) {
        this.free(drawn);
      }

      drawn = this.make(block, made);
      this.drawn.set(block.key, drawn);
    }

    drawn.seen = this.frame;
    drawn.text = block.text;
    place(drawn.box, block, origin);
    const size = this.sizeOf(drawn, scale);
    // The place pointed at is that of the one entered
    const pointedAt = drawn.entered && drawn.pointings !== pointings;

    if (drawn.drawn !== block.text || drawn.size !== size || pointedAt) {
      this.paint(drawn, size);
    } else if (drawn.model) {
      drawn.model.seen = this.frame;
    }

    drawn.mesh.renderable = drawn.size > 0;
    this.count += drawn.mesh.renderable ? 1 : 0;
  }

  // The pixels of a board unit in a block's picture
  private sizeOf({ room }: Drawn, scale: number): number {
    const wanted = scale * this.gl.resolution;
    const step = SIZE_STEP ** Math.ceil(Math.log(wanted) / Math.log(SIZE_STEP) - 1e-6);
    return Math.min(step, MOST_SIDE / Math.max(room.width, room.height, 1));
  }

  private make(block: PlotBlock, made: string): Drawn {
    const area = areaOf(block, block.halves / 2);
    // The words are laid out with no border (text-layout.ts): the picture is as large as theirs, cut at the border
    const room = areaOf(block, 0);
    const box = placeUniforms(block, area);
    const { uArea } = box.uniforms;
    const image = new Texture({
      source: new TextureSource({
        width: 1,
        height: 1,
        format: 'bgra8unorm',
        scaleMode: 'linear',
        addressMode: 'clamp-to-edge',
      }),
    });
    const data = new Float32Array(4).fill(block.clip);
    const corners = new Buffer({ data, usage: BufferUsage.VERTEX });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.corners, format: 'float32x2' },
        aClip: { buffer: corners, format: 'float32' },
      },
      indexBuffer: this.triangles,
    });
    uArea.set([room.x, room.y, room.width, room.height]);
    const shader = new Shader({
      glProgram: this.program,
      resources: { surfacePlace: box, uImage: image.source, ...clipResources() },
    });
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = false;
    const mesh = new Mesh({ geometry, shader, state });
    this.layer.addChild(mesh);

    return {
      mesh,
      corners,
      box,
      room: { width: room.width, height: room.height },
      image,
      text: block.text,
      made,
      model: undefined,
      drawn: '',
      entered: false,
      size: 0,
      pointings: -1,
      seen: this.frame,
    };
  }

  private modelOf(seen: SeenSurface): Model {
    let model = this.models.get(seen.body);

    if (!model) {
      const meshes = meshesOf(seen.surface);
      model = {
        meshes,
        geometries: meshes.map(({ corners, triangles }) => {
          const buffer = new Buffer({ data: corners, usage: BufferUsage.VERTEX });
          const part = (format: 'float32x3' | 'float32x2', offset: number) => ({
            buffer,
            format,
            stride: CORNER_FLOATS * 4,
            offset: offset * 4,
          });
          return new Geometry({
            attributes: {
              aSpot: part('float32x3', 0),
              aFaces: part('float32x3', 3),
              aShares: part('float32x2', 6),
              aOver: part('float32x3', 8),
            },
            indexBuffer: new Buffer({ data: triangles, usage: BufferUsage.INDEX }),
          });
        }),
        seen: this.frame,
      };
      this.models.set(seen.body, model);
    }

    model.seen = this.frame;
    return model;
  }

  // A block's picture made, in the shared target, then kept in its texture
  private paint(drawn: Drawn, size: number): void {
    const seen = surfaceIn(drawn.text);

    if (!seen) {
      drawn.size = 0;
      drawn.drawn = drawn.text;
      return;
    }

    const model = this.modelOf(seen);
    drawn.model = model;

    if (this.left === 0) {
      this.late += 1;
      return;
    }

    this.left -= 1;
    this.made += 1;
    const { width, height } = drawn.room;
    const columns = Math.max(Math.round(width * size), 1);
    const rows = Math.max(Math.round(height * size), 1);
    const studio = (this.studio ??= newStudio(this.flat));
    const target = targetOf(studio, columns, rows);
    // The room in clip space: its top-left corner in the target's
    const roomX = (2 * columns) / width / target.pixelWidth;
    const roomY = (2 * rows) / height / target.pixelHeight;
    const frame = frameOf(seen, width, height);
    const ratio = this.gl.resolution;
    const shown = size / ratio;
    const lined = Math.min(width, height) * shown >= LEAST_LINED;
    const fine = width * shown >= FINE_WIDTH && height * shown >= FINE_HEIGHT;
    const axes = frame.numbered && NUMBER_SIZE * shown >= LEAST_NUMBER;
    // Its lines grow with the block, and never thin past what is seen
    const wide = lined ? ratio * Math.max(shown, 1) : 0;
    const flat = flatOf(seen, frame, { floor: lined, axes, least: 1 / shown }, this.flat);
    four(studio.room.uniforms.uRoom, roomX, roomY, 0, 0);
    studio.room.update();
    // The corners not used are all the same one: they draw nothing
    this.flat.fill(0, flat * FLAT_FLOATS);
    studio.corners.update();
    const heights = seen.surface.parts.filter(({ placed }) => !placed).length;

    seen.surface.parts.forEach((part, nth) => {
      const geometry = model.geometries[nth];
      const own = (studio.parts[nth] ??= newPart(studio.root));

      if (!geometry) {
        return;
      }

      own.mesh.geometry = geometry;
      own.mesh.visible = true;
      const { uniforms } = own.uniforms;
      const { turn, tilt, sides } = frame;
      four(uniforms.uTurn, turn[0], turn[1], tilt[0], tilt[1]);
      four(
        uniforms.uSides,
        sides[0],
        sides[1],
        sides[2],
        0.5 / Math.hypot(sides[0], sides[1], sides[2]),
      );
      four(uniforms.uMiddle, frame.middleX, frame.middleY, frame.scale, 0);
      four(uniforms.uRoom, roomX, roomY, 0, 0);
      (RAMPS[part.color % RAMPS.length] ?? []).forEach((color, i) => {
        for (let one = 0; one < 3; one++) {
          uniforms.uRamp[4 * i + one] = (color[one] ?? 0) / 255;
        }
      });
      uniforms.uNet.set(netOf(seen, nth));
      four(uniforms.uLines, wide, Number(fine), Number(part.joined[0]), Number(part.joined[1]));
      const held = seen.entered && pointed?.part === nth ? pointed.shares : undefined;
      const met = part.placed ? 0 : heights - 1;
      four(uniforms.uHeld, held?.[0] ?? 0, held?.[1] ?? 0, held ? 1 : 0, met);
      own.uniforms.update();
    });

    for (const { mesh } of studio.parts.slice(seen.surface.parts.length)) {
      mesh.visible = false;
    }

    this.gl.render({ container: studio.root, target, clear: true, clearColor: [0, 0, 0, 0] });

    const { source } = drawn.image;

    if (source.pixelWidth !== columns || source.pixelHeight !== rows) {
      source.resize(columns, rows);
    }

    // Bound afresh: PixiJS copies into the unit last used, which is another's when this one was bound before
    this.gl.texture.unbind(source);
    this.gl.renderTarget.copyToTexture(
      target,
      drawn.image,
      NOWHERE,
      { width: columns, height: rows },
      NOWHERE,
    );
    drawn.drawn = drawn.text;
    drawn.entered = seen.entered;
    drawn.size = size;
    drawn.pointings = pointings;
  }

  private free({ mesh, image, corners }: Drawn): void {
    mesh.geometry.destroy();
    corners.destroy();
    mesh.shader?.destroy();
    mesh.destroy();
    image.destroy(true);
  }
}

// PixiJS keeps one for the same sources
const flatProgram = (): GlProgram =>
  GlProgram.from({ vertex: FLAT_VERTEX, fragment: FLAT_FRAGMENT });
const surfaceProgram = (): GlProgram =>
  GlProgram.from({ vertex: SURFACE_VERTEX, fragment: SURFACE_FRAGMENT });

// Four numbers written in a uniform, with no array made for them
function four(into: Float32Array, a: number, b: number, c: number, d: number): void {
  into[0] = a;
  into[1] = b;
  into[2] = c;
  into[3] = d;
}

function freeModel({ geometries }: Model): void {
  for (const geometry of geometries) {
    geometry.destroy(true);
  }
}

function newState(): State {
  const state = new State();
  state.blend = false;
  state.depthTest = true;
  state.depthMask = true;
  return state;
}

function newStudio(flat: Float32Array<ArrayBuffer>): Studio {
  const corners = new Buffer({ data: flat, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  const stride = FLAT_FLOATS * 4;
  const room = new UniformGroup({
    uRoom: { value: new Float32Array(4), type: 'vec4<f32>' },
  });
  const root = new Container();
  const mesh = new Mesh({
    geometry: new Geometry({
      attributes: {
        aAt: { buffer: corners, format: 'float32x3', stride, offset: 0 },
        aColor: { buffer: corners, format: 'float32x3', stride, offset: 12 },
      },
    }),
    shader: new Shader({
      glProgram: flatProgram(),
      resources: { flatRoom: room },
    }),
    state: newState(),
  });
  root.addChild(mesh);
  return { root, flat: mesh, corners, room, parts: [], target: undefined };
}

function newPart(root: Container): Studio['parts'][number] {
  const fresh = () => ({ value: new Float32Array(4), type: 'vec4<f32>' as const });
  const uniforms: Uniforms = new UniformGroup({
    uTurn: fresh(),
    uSides: fresh(),
    uMiddle: fresh(),
    uRoom: fresh(),
    uRamp: { value: new Float32Array(16), type: 'vec4<f32>', size: 4 },
    uNet: fresh(),
    uLines: fresh(),
    uHeld: fresh(),
  });
  const mesh = new Mesh<Geometry, Shader>({
    geometry: new Geometry(),
    shader: new Shader({
      glProgram: surfaceProgram(),
      resources: { surface: uniforms },
    }),
    state: newState(),
  });
  root.addChild(mesh);
  return { mesh, uniforms };
}

// The target the pictures are made in, as large as the largest of them
function targetOf(studio: Studio, columns: number, rows: number): RenderTarget {
  const { target } = studio;
  const grown = (wanted: number, now = 0): number =>
    Math.max(Math.ceil(wanted / TARGET_STEP) * TARGET_STEP, now);
  const width = grown(columns, target?.pixelWidth);
  const height = grown(rows, target?.pixelHeight);

  if (target?.pixelWidth === width && target.pixelHeight === height) {
    return target;
  }

  target?.colorTexture.destroy();
  target?.destroy();
  studio.target = new RenderTarget({
    colorTextures: [
      // The one format of four times eight bits PixiJS gives a sized name to in WebGL, which many samples ask for
      new TextureSource({ width, height, format: 'bgra8unorm', antialias: true }),
    ],
    depth: true,
  });
  return studio.target;
}
