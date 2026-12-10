// The bricks drawn by instancing (docs/specs/brick.md, Front): one quad, drawn once a brick by the
// GPU, the brick's place, size, fill, colour and style read from its chunk's buffer, the fills and
// the colours (docs/specs/diamond-and-colours.md) held by the shader as two palettes. A chunk is one Mesh
// and one draw call; its buffer reaches the GPU once, when it arrives; no JavaScript runs a brick,
// ever. The fragment shader draws the shape from the distance to the brick's edge, its rounded box
// or, for an ellipse (docs/specs/ellipse.md) or a diamond, the shape inscribed in that box: the
// fill, the border in the brick's colour (none, thin or thick, solid or dashed) and, for a
// rectangle or a diamond, the rounded corners, each edge smoothed over one pixel. A note (docs/specs/note.md) is a box with square corners (2 units)
// and a soft shadow below it; a frame (docs/specs/frames.md) a box with square corners, drawn behind
// the other bricks by its depth (depth.ts); two blurred copies of its box drawn in its quad's margin, widened by
// SHADOW_REACH for notes alone; the shadow is paint only, outside the brick's box. A brick smaller than two pixels is drawn as its fill on one pixel at
// least, as transparent as the share of it it covers, so the board keeps the look of its preview
// tiles when it switches. Each brick writes its rank in the drawing order to the depth buffer
// (depth.ts), so the texts drawn after all the bricks show only where no later brick covers them.
// The live layer (docs/specs/live-layer.md) draws its bricks with the same shader, each with its
// own rank (LIVE_INSTANCE_BYTES), from a buffer rewritten when they change. A turned brick
// (docs/specs/rotation.md) has its quad turned about its centre by the vertex shader; the fragment
// shader works in the brick's own frame, so its shape, border, dashes and shadow are drawn as for
// a brick not turned.
import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, State } from 'pixi.js';
import { DEPTH_GLSL } from './depth.js';
import { ANGLE_OFFSET, FILL_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';
import { PALETTES_GLSL } from './palette-glsl.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader. The mesh's transform holds the view: the chunk's origin moved and scaled
// (worked out in JavaScript's doubles, so it stays small and precise), the instances being
// relative to that origin. The quad is the brick widened by a pixel all round, so its smoothed
// edge is drawn whole; a tiny brick's quad is its size, one pixel at least. GLSL ES 3.00 (WebGL 2,
// which the engine requires), for the flat varyings and the integer operations
const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in vec4 aFill;
// Each brick's angle, in turns, clockwise on the screen (docs/specs/rotation.md)
in float aAngle;
// Each brick's rank, its order (docs/specs/stacking-order.md)
in float aRank;
#define RANK aRank

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vLocal;
flat out vec2 vHalf;
flat out float vScale;
flat out vec3 vFill;
flat out vec3 vInk;
flat out float vBorder;
flat out float vDashed;
flat out float vShape;
flat out float vCoverage;

// How far a note's shadow reaches past its box, in board units (the deeper layer's offset and blur)
const float SHADOW_REACH = 20.0;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // Screen pixels per board unit
  float scale = length(model[0].xy);
  vec2 sizePixels = aRect.zw * scale;
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  bool tiny = min(sizePixels.x, sizePixels.y) < 2.0;
  int style = int(aFill.a * 255.0 + 0.5);
  int lettering = int(aFill.b * 255.0 + 0.5);
  // A frame (docs/specs/frames.md, its lettering's bit 6) is a box of square corners, drawn in the
  // frames' band behind every other brick
  bool frame = (lettering & 64) != 0;
  int shape = frame ? 4 : (style >> 5) & 3;
  // A note's quad holds its shadow too
  float margin = 2.0 / scale + (shape == 2 ? 2.0 * SHADOW_REACH : 0.0);
  vec2 quad = tiny ? max(sizePixels, 1.0) / scale : aRect.zw + margin;
  // The quad's corner in the brick's own frame, then turned about its centre (y points down, so
  // a positive angle turns clockwise on the screen); an angle of 0 leaves it where it was
  vec2 offset = (aPosition - 0.5) * quad;
  float turn = aAngle * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = centre + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
    brickDepth(depthRank(RANK, frame)),
    1.0
  );

  // A free text (docs/specs/free-text.md, its lettering's bit 5) has no body, and a stroke
  // (docs/specs/pencil.md, bit 7) is drawn apart (board-strokes.ts): its quad is put out of the
  // clip space, so no fragment is drawn and no branch is added per pixel
  if ((lettering & 160) != 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }

  int border = style & 3;
  vLocal = offset;
  vHalf = aRect.zw * 0.5;
  vScale = scale;
  // The fill's and the colour's indices, the codec keeping each within its palette
  vFill = FILLS[int(aFill.r * 255.0 + 0.5) & 7];
  vInk = COLORS[int(aFill.g * 255.0 + 0.5) & 7];
  vBorder = border == 2 ? 3.0 : (border == 1 ? 1.5 : 0.0);
  vDashed = float((style >> 2) & 1);
  vShape = float(shape);
  // The share of the pixel a tiny brick covers; -1 for a brick drawn with its shape
  vCoverage = tiny ? min(sizePixels.x, 1.0) * min(sizePixels.y, 1.0) : -1.0;
}
`;

// The fragment shader, its colours premultiplied, as PixiJS blends
const FRAGMENT = `#version 300 es
in vec2 vLocal;
flat in vec2 vHalf;
flat in float vScale;
flat in vec3 vFill;
flat in vec3 vInk;
flat in float vBorder;
flat in float vDashed;
flat in float vShape;
flat in float vCoverage;

out vec4 finalColor;

// The corners' radius, a note's, a dash and a dash with its gap, in board units
const float RADIUS = 8.0;
const float NOTE_RADIUS = 2.0;
const float DASH = 8.0;
const float PERIOD = 14.0;

// The signed distance from p to a box of half-size h centred on 0, corners rounded by r
float roundedBox(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// The signed distance from p to the diamond of half diagonals h centred on 0, sharp-cornered
// (Inigo Quilez's rhombus)
float diamond(vec2 p, vec2 h) {
  vec2 q = abs(p);
  vec2 b = h - 2.0 * q;
  float t = clamp((b.x * h.x - b.y * h.y) / dot(h, h), -1.0, 1.0);
  float d = length(q - 0.5 * h * vec2(1.0 - t, 1.0 + t));
  return d * sign(q.x * h.y + q.y * h.x - h.x * h.y);
}

// The same diamond with its corners rounded by r: a smaller one, its sides moved in by r, widened
// by r again, so its sides stay where they were and only its corners turn round
float roundedDiamond(vec2 p, vec2 h, float r) {
  float edge = h.x * h.y / length(h);
  return diamond(p, h * (1.0 - r / edge)) - r;
}

const float PI = 3.14159265;
const float HALF_PI = 1.57079633;

// The length of the outline of the ellipse of half axes h, from its right point (angle 0) to the
// point of angle t (0 to HALF_PI) on the circle it is squashed from: Simpson's rule on 8 steps,
// within a hundredth of a unit for the bricks' sizes
float arc(vec2 h, float t) {
  float step_ = t / 8.0;
  float sum = 0.0;

  for (int i = 0; i <= 8; i++) {
    float u = float(i) * step_;
    float weight = i == 0 || i == 8 ? 1.0 : (i % 2 == 1 ? 4.0 : 2.0);
    sum += weight * length(vec2(h.x * sin(u), h.y * cos(u)));
  }

  return sum * step_ / 3.0;
}

// The signed distance from p to the ellipse of half axes h centred on 0, to first order: exact on
// the outline, close within a few board units of it, where the edge and the border are drawn
float ellipse(vec2 p, vec2 h) {
  float k0 = length(p / h);
  float k1 = length(p / (h * h));
  return k0 < 1e-4 ? -min(h.x, h.y) : k0 * (k0 - 1.0) / k1;
}

// A note's shadow: the text's colour, #1D2128 (BRICK_TEXT_COLOR), and its two layers, each the
// note's box moved down by an offset and blurred over a width, of an opacity (as CSS draws
// "0 1px 2px" and "0 6px 14px" at 10 %)
const vec3 SHADOW = vec3(29.0, 33.0, 40.0) / 255.0;

float shadowLayer(vec2 p, vec2 h, float offset, float blur, float opacity) {
  float d = roundedBox(p - vec2(0.0, offset), h, NOTE_RADIUS);
  return opacity * (1.0 - smoothstep(-blur, blur, d));
}

void main() {
  if (vCoverage >= 0.0) {
    finalColor = vec4(vFill * vCoverage, vCoverage);
    return;
  }

  bool ellipseShape = abs(vShape - 1.0) < 0.5;
  bool note = abs(vShape - 2.0) < 0.5;
  bool diamondShape = abs(vShape - 3.0) < 0.5;
  // A frame's corners are square (4, as the vertex shader gives it)
  float radius = vShape > 3.5 ? 0.0 : note ? NOTE_RADIUS : RADIUS;
  // A diamond's corners rounded as a rectangle's, but a small one's by a quarter of its side
  float d = ellipseShape
    ? ellipse(vLocal, vHalf)
    : diamondShape
    ? roundedDiamond(vLocal, vHalf, min(RADIUS, 0.25 * min(vHalf.x, vHalf.y)))
    : roundedBox(vLocal, vHalf, min(radius, min(vHalf.x, vHalf.y)));
  // The share of the pixel inside the brick, and inside its border's inner edge
  float outer = clamp(0.5 - d * vScale, 0.0, 1.0);
  float inner = clamp(0.5 - (d + vBorder) * vScale, 0.0, 1.0);
  // Under a note, its shadow; elsewhere none
  float shade = note
    ? shadowLayer(vLocal, vHalf, 1.0, 2.0, 0.1) + shadowLayer(vLocal, vHalf, 6.0, 14.0, 0.1)
    : 0.0;
  // Outside the brick and its shadow, nothing drawn and no depth written: the quad's margin and
  // the rounded corners hide no text
  if (outer <= 0.0) {
    if (shade * (1.0 - outer) < 1.0 / 255.0) {
      discard;
    }

    finalColor = vec4(SHADOW * shade, shade);
    return;
  }

  float ring = outer - inner;
  float on = 1.0;

  // Dashes only where the border is drawn: the arc's integral is not run for the fill
  if (vDashed > 0.5 && ring > 0.0) {
    float dash;

    if (ellipseShape) {
      // Along the outline, by its length from its right point: as many whole periods as the
      // perimeter holds, so the dashes close up, each as long wherever it lies
      float quarter = arc(vHalf, HALF_PI);
      float periods = max(1.0, floor(4.0 * quarter / PERIOD + 0.5));
      float angle = atan(vLocal.y / vHalf.y, vLocal.x / vHalf.x);
      angle += angle < 0.0 ? 2.0 * PI : 0.0;
      float k = min(floor(angle / HALF_PI), 3.0);
      // An odd quarter runs as the first one with the axes swapped (the outline's symmetry)
      vec2 axes = mod(k, 2.0) > 0.5 ? vHalf.yx : vHalf;
      float along = k * quarter + arc(axes, angle - k * HALF_PI);
      dash = step(fract(along / (4.0 * quarter) * periods), DASH / PERIOD);
    } else if (diamondShape) {
      // Along each side from the top or bottom corner, as many whole periods as a side holds, the
      // four sides mirrored, so the dashes meet at the corners
      float side = length(vHalf);
      float periods = max(1.0, floor(side / PERIOD + 0.5));
      float along = dot(abs(vLocal) - vec2(0.0, vHalf.y), vec2(vHalf.x, -vHalf.y) / side);
      dash = step(fract(along / side * periods), DASH / PERIOD);
    } else {
      // Along the nearest edge: the dashes run along x on the top and bottom, along y on the sides
      vec2 gap = vHalf - abs(vLocal);
      float along = gap.x < gap.y ? vLocal.y : vLocal.x;
      dash = step(mod(along, PERIOD), DASH);
    }

    // Smaller than two pixels, the dashes blend into their mean rather than shimmer
    on = mix(DASH / PERIOD, dash, clamp(DASH * vScale * 0.5 - 0.5, 0.0, 1.0));
  }

  // The brick over its shadow, along its smoothed edge
  vec4 brick = vec4(vFill * (inner + ring * (1.0 - on)) + vInk * ring * on, outer);
  finalColor = brick + vec4(SHADOW * shade, shade) * (1.0 - outer);
}
`;

/**
 * BricksKit
 *
 * Usage:  what every chunk's mesh shares: the shader, and the quad's buffers.
 */
export interface BricksKit {
  program: GlProgram;
  corners: Buffer;
  triangles: Buffer;
}

/** The bytes of a live brick: a chunk's instance (its angle last), then its rank (float32), its order. */
export const LIVE_INSTANCE_BYTES = INSTANCE_BYTES + 4;

/**
 * createBricksKit
 *
 * Returns: the shader and the quad, built once for the whole board
 */
export function createBricksKit(): BricksKit {
  return {
    program: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
    corners: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
    triangles: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
  };
}

/**
 * createChunkMesh
 *
 * Args:
 *   - kit:       the shared program and quad
 *   - instances: a chunk in the GPU layout
 *   - order:     its bricks' orders, their ranks (a buffer of its own beside the instances)
 *
 * Returns: the chunk's mesh: one instanced draw of all its bricks, in their order, each writing
 * its rank to the depth buffer; its position and scale are the view's, set before each frame
 */
export function createChunkMesh(
  kit: BricksKit,
  instances: ArrayBuffer,
  order: Uint32Array,
): Mesh<Geometry, Shader> {
  // Written once: static buffers, the driver told so
  const buffer = new Buffer({
    data: new Float32Array(instances),
    usage: BufferUsage.VERTEX | BufferUsage.STATIC,
  });
  const ranks = new Buffer({
    data: Float32Array.from(order),
    usage: BufferUsage.VERTEX | BufferUsage.STATIC,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: kit.corners, format: 'float32x2' },
      aRect: {
        buffer,
        format: 'float32x4',
        stride: INSTANCE_BYTES,
        offset: 0,
        instance: true,
      },
      aFill: {
        buffer,
        format: 'unorm8x4',
        stride: INSTANCE_BYTES,
        offset: FILL_OFFSET,
        instance: true,
      },
      aAngle: {
        buffer,
        format: 'float32',
        stride: INSTANCE_BYTES,
        offset: ANGLE_OFFSET,
        instance: true,
      },
      aRank: { buffer: ranks, format: 'float32', stride: 4, offset: 0, instance: true },
    },
    indexBuffer: kit.triangles,
    instanceCount: instances.byteLength / INSTANCE_BYTES,
  });

  const shader = new Shader({ glProgram: kit.program });
  // Tested and written: each brick passes over the ones before it (depth.ts)
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;

  return new Mesh({ geometry, shader, state });
}

/**
 * createLiveMesh
 *
 * Args:    kit: the shared programs and quad; instances: the live bricks, LIVE_INSTANCE_BYTES
 *          each (positions from the live layer's origin), room for more after `count`
 * Returns: the live layer's mesh, drawing `count` bricks; its buffer is written again, and its
 * count set, when the live bricks change (setLiveInstances)
 */
export function createLiveMesh(
  kit: BricksKit,
  instances: Float32Array<ArrayBuffer>,
  count: number,
): Mesh<Geometry, Shader> {
  const buffer = new Buffer({
    data: instances,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
  });
  const instanced = (format: 'float32x4' | 'unorm8x4' | 'float32', offset: number) => ({
    buffer,
    format,
    stride: LIVE_INSTANCE_BYTES,
    offset,
    instance: true,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: kit.corners, format: 'float32x2' },
      aRect: instanced('float32x4', 0),
      aFill: instanced('unorm8x4', FILL_OFFSET),
      aAngle: instanced('float32', ANGLE_OFFSET),
      aRank: instanced('float32', INSTANCE_BYTES),
    },
    indexBuffer: kit.triangles,
    instanceCount: count,
  });
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;

  return new Mesh({ geometry, shader: new Shader({ glProgram: kit.program }), state });
}

/**
 * setLiveInstances
 *
 * Args:    mesh: the live layer's; instances: its bricks (the same array, or a larger one once
 *          grown); count: how many are drawn
 * Purpose: the buffer sent to the GPU again at the next render, a few kilobytes for hundreds of
 * bricks; the mesh hidden when it draws none
 */
export function setLiveInstances(
  mesh: Mesh<Geometry, Shader>,
  instances: Float32Array<ArrayBuffer>,
  count: number,
): void {
  const buffer = mesh.geometry.getBuffer('aRect');

  if (buffer.data !== instances) {
    buffer.data = instances;
  } else {
    buffer.update();
  }

  mesh.geometry.instanceCount = count;
  mesh.renderable = count > 0;
}

/**
 * updateChunkInstances
 *
 * Args:    mesh: a chunk's, whose instances were changed in place (a brick hidden or shown again)
 * Purpose: its buffer sent to the GPU again at the next render
 */
export function updateChunkInstances(mesh: Mesh<Geometry, Shader>): void {
  mesh.geometry.getBuffer('aRect').update();
}
