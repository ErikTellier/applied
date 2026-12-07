// The bricks drawn by instancing (docs/specs/brick.md, Front): one quad, drawn once a brick by the
// GPU, the brick's place, size, fill and style read from its chunk's buffer. A chunk is one Mesh
// and one draw call; its buffer reaches the GPU once, when it arrives; no JavaScript runs a brick,
// ever. The fragment shader draws the shape from the distance to the brick's rounded edge: the
// fill, the border (none, thin or thick, solid or dashed) and the rounded corners, each edge
// smoothed over one pixel. A brick smaller than two pixels is drawn as its fill on one pixel at
// least, as transparent as the share of it it covers, so the board keeps the look of its preview
// tiles when it switches. Each brick writes its rank in the drawing order to the depth buffer
// (depth.ts), so the texts drawn after all the bricks show only where no later brick covers them.
// The live layer (docs/specs/live-layer.md) draws its bricks with the same shader, each with its
// own rank (LIVE_INSTANCE_BYTES), from a buffer rewritten when they change.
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
import { DEPTH_GLSL } from './depth.js';
import { FILL_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader. The mesh's transform holds the view: the chunk's origin moved and scaled
// (worked out in JavaScript's doubles, so it stays small and precise), the instances being
// relative to that origin. The quad is the brick widened by a pixel all round, so its smoothed
// edge is drawn whole; a tiny brick's quad is its size, one pixel at least. GLSL ES 3.00 (WebGL 2,
// which the engine requires), for the flat varyings and the integer operations
const vertex = (rank: 'chunk' | 'live'): string => /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in vec4 aFill;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
${
  rank === 'chunk'
    ? `// The rank of the chunk's first brick in the board's drawing order
uniform float uOrderBase;
#define RANK (uOrderBase + float(gl_InstanceID))`
    : `// Each live brick's own rank
in float aRank;
#define RANK aRank`
}

${DEPTH_GLSL}

out vec2 vLocal;
flat out vec2 vHalf;
flat out float vScale;
flat out vec3 vFill;
flat out float vBorder;
flat out float vDashed;
flat out float vCoverage;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // Screen pixels per board unit
  float scale = length(model[0].xy);
  vec2 sizePixels = aRect.zw * scale;
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  bool tiny = min(sizePixels.x, sizePixels.y) < 2.0;
  vec2 quad = tiny ? max(sizePixels, 1.0) / scale : aRect.zw + 2.0 / scale;
  vec2 corner = centre + (aPosition - 0.5) * quad;
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
    brickDepth(RANK),
    1.0
  );

  int style = int(aFill.a * 255.0 + 0.5);
  int border = style & 3;
  vLocal = corner - centre;
  vHalf = aRect.zw * 0.5;
  vScale = scale;
  vFill = aFill.rgb;
  vBorder = border == 2 ? 3.0 : (border == 1 ? 1.5 : 0.0);
  vDashed = float((style >> 2) & 1);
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
flat in float vBorder;
flat in float vDashed;
flat in float vCoverage;

out vec4 finalColor;

// The border's colour, #3B4250 (BRICK_BORDER_COLOR)
const vec3 BORDER = vec3(59.0, 66.0, 80.0) / 255.0;
// The corners' radius, a dash and a dash with its gap, in board units
const float RADIUS = 8.0;
const float DASH = 8.0;
const float PERIOD = 14.0;

// The signed distance from p to a box of half-size h centred on 0, corners rounded by r
float roundedBox(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  if (vCoverage >= 0.0) {
    finalColor = vec4(vFill * vCoverage, vCoverage);
    return;
  }

  float d = roundedBox(vLocal, vHalf, min(RADIUS, min(vHalf.x, vHalf.y)));
  // The share of the pixel inside the brick, and inside its border's inner edge
  float outer = clamp(0.5 - d * vScale, 0.0, 1.0);
  float inner = clamp(0.5 - (d + vBorder) * vScale, 0.0, 1.0);
  // Outside the brick, nothing drawn and no depth written: the quad's margin and the rounded
  // corners hide no text
  if (outer <= 0.0) {
    discard;
  }

  float ring = outer - inner;
  float on = 1.0;

  if (vDashed > 0.5) {
    // Along the nearest edge: the dashes run along x on the top and bottom, along y on the sides
    vec2 gap = vHalf - abs(vLocal);
    float along = gap.x < gap.y ? vLocal.y : vLocal.x;
    float dash = step(mod(along, PERIOD), DASH);
    // Smaller than two pixels, the dashes blend into their mean rather than shimmer
    on = mix(DASH / PERIOD, dash, clamp(DASH * vScale * 0.5 - 0.5, 0.0, 1.0));
  }

  finalColor = vec4(vFill * (inner + ring * (1.0 - on)) + BORDER * ring * on, outer);
}
`;

/**
 * BricksKit
 *
 * Usage:  what every chunk's mesh shares: the shader, and the quad's buffers.
 */
export interface BricksKit {
  program: GlProgram;
  liveProgram: GlProgram;
  corners: Buffer;
  triangles: Buffer;
}

/** The bytes of a live brick: a chunk's instance, then its rank (float32). */
export const LIVE_INSTANCE_BYTES = INSTANCE_BYTES + 4;

/**
 * createBricksKit
 *
 * Returns: the shader and the quad, built once for the whole board
 */
export function createBricksKit(): BricksKit {
  return {
    program: GlProgram.from({ vertex: vertex('chunk'), fragment: FRAGMENT }),
    liveProgram: GlProgram.from({ vertex: vertex('live'), fragment: FRAGMENT }),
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
 *   - orderBase: the rank of its first brick in the board's drawing order
 *
 * Returns: the chunk's mesh: one instanced draw of all its bricks, in their order, each writing
 * its rank to the depth buffer; its position and scale are the view's, set before each frame
 */
export function createChunkMesh(
  kit: BricksKit,
  instances: ArrayBuffer,
  orderBase: number,
): Mesh<Geometry, Shader> {
  // Written once: a static buffer, the driver told so
  const buffer = new Buffer({
    data: new Float32Array(instances),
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
    },
    indexBuffer: kit.triangles,
    instanceCount: instances.byteLength / INSTANCE_BYTES,
  });

  const shader = new Shader({
    glProgram: kit.program,
    resources: {
      chunk: new UniformGroup({ uOrderBase: { value: orderBase, type: 'f32' } }),
    },
  });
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
      aRank: instanced('float32', INSTANCE_BYTES),
    },
    indexBuffer: kit.triangles,
    instanceCount: count,
  });
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;

  return new Mesh({ geometry, shader: new Shader({ glProgram: kit.liveProgram }), state });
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
 * setOrderBase
 *
 * Args:    mesh: a chunk's; orderBase: the rank of its first brick, once the chunks before it
 *          changed their counts
 */
export function setOrderBase(mesh: Mesh<Geometry, Shader>, orderBase: number): void {
  const group = mesh.shader?.resources['chunk'] as UniformGroup<{
    uOrderBase: { value: number; type: 'f32' };
  }>;
  group.uniforms.uOrderBase = orderBase;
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
