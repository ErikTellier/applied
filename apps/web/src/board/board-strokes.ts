// The strokes drawn (docs/specs/pencil.md, Front): a chunk's strokes are one triangle strip, built
// in its worker (stroke-shape.ts), drawn by one Mesh in the bricks' layer right after the chunk's
// own bricks, each vertex writing its stroke's rank to the depth buffer as the bricks do (depth.ts),
// so a later brick covers a stroke and a stroke covers an earlier brick. The highlighters are a
// second strip, see-through: tested against the depth, never writing it, so a highlighter's
// stroke blends once over what lies under it. The live layer's strokes, and the line the Pencil is
// drawing, are strips of their own, ranked as their bricks. The line's edges are smoothed over a
// pixel from the distance across it, the strip being widened by a pixel each side for it; a vertex
// whose kind is KIND_HIDDEN (its stroke drawn by the live layer) is put out of the clip space.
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
import { PALETTES_GLSL } from './palette-glsl.js';
import {
  HALF_STEPS,
  INFO_OFFSET,
  KIND_HIDDEN,
  NORMAL_OFFSET,
  RANK_OFFSET,
  STROKE_VERTEX_BYTES,
} from './stroke-shape.js';

// The vertex shader: the strip's vertex moved off its line's centre by its half width and a pixel,
// along its normal (stored halved, so a miter fits), on its side
const VERTEX = /* glsl */ `#version 300 es
in vec2 aCentre;
in vec2 aNormal;
in vec4 aInfo;
in float aRank;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// The rank of the chunk's first brick, 0 for the live strokes (ranked by the board)
uniform float uOrderBase;

${DEPTH_GLSL}

${PALETTES_GLSL}

out float vAcross;
flat out float vHalf;
flat out float vScale;
flat out vec4 vInk;

// A highlighter's opacity
const float HIGHLIGHTER_ALPHA = 0.35;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float scale = length(model[0].xy);
  float halfWidth = aInfo.b * 255.0 / ${HALF_STEPS.toFixed(1)};
  float pixel = 1.0 / scale;
  float side = aInfo.a > 0.5 ? 1.0 : -1.0;
  vec2 corner = aCentre + aNormal * 2.0 * side * (halfWidth + pixel);
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
    brickDepth(depthRank(uOrderBase + aRank, false)),
    1.0
  );

  int kind = int(aInfo.g * 255.0 + 0.5);

  if (kind == ${String(KIND_HIDDEN)}) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }

  vAcross = side * (halfWidth + pixel);
  vHalf = halfWidth;
  vScale = scale;
  vec3 ink = COLORS[int(aInfo.r * 255.0 + 0.5) & 7];
  float alpha = kind == 1 ? HIGHLIGHTER_ALPHA : 1.0;
  vInk = vec4(ink * alpha, alpha);
}
`;

// The fragment shader: the share of the pixel within the line, its colour premultiplied; outside
// it, nothing (no depth written either)
const FRAGMENT = /* glsl */ `#version 300 es
in float vAcross;
flat in float vHalf;
flat in float vScale;
flat in vec4 vInk;

out vec4 finalColor;

void main() {
  // A line thinner than a pixel is drawn a pixel wide, as faint as it is thin
  float halfWidth = max(vHalf, 0.5 / vScale);
  float faint = min(1.0, vHalf * vScale * 2.0);
  float coverage = clamp((halfWidth - abs(vAcross)) * vScale + 0.5, 0.0, 1.0) * faint;

  if (coverage <= 0.0) {
    discard;
  }

  finalColor = vInk * coverage;
}
`;

/**
 * StrokesKit
 *
 * Usage:  the program every stroke mesh shares, compiled once.
 */
export interface StrokesKit {
  program: GlProgram;
}

/**
 * createStrokesKit
 *
 * Returns: the strokes' program
 */
export function createStrokesKit(): StrokesKit {
  return { program: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }) };
}

/**
 * createStrokeMesh
 *
 * Args:
 *   - kit:         the shared program
 *   - vertices:    a strip, STROKE_VERTEX_BYTES a vertex, positions from its origin
 *   - orderBase:   the rank of its chunk's first brick (0 for the live strokes)
 *   - highlighter: whether it holds highlighters (blended over, no depth written)
 *   - changing:    whether it is written again often (the live strokes, the line drawn)
 *
 * Returns: the strip's mesh, one draw call; its position and scale are the view's, set each frame
 */
export function createStrokeMesh(
  kit: StrokesKit,
  vertices: Float32Array<ArrayBuffer>,
  orderBase: number,
  highlighter: boolean,
  changing = false,
): Mesh<Geometry, Shader> {
  const buffer = new Buffer({
    data: vertices,
    usage: BufferUsage.VERTEX | (changing ? BufferUsage.COPY_DST : BufferUsage.STATIC),
  });
  const attribute = (
    format: 'float32x2' | 'snorm16x2' | 'unorm8x4' | 'float32',
    offset: number,
  ) => ({
    buffer,
    format,
    stride: STROKE_VERTEX_BYTES,
    offset,
  });
  const geometry = new Geometry({
    attributes: {
      aCentre: attribute('float32x2', 0),
      aNormal: attribute('snorm16x2', NORMAL_OFFSET),
      aInfo: attribute('unorm8x4', INFO_OFFSET),
      aRank: attribute('float32', RANK_OFFSET),
    },
    topology: 'triangle-strip',
  });
  const shader = new Shader({
    glProgram: kit.program,
    resources: {
      chunk: new UniformGroup({ uOrderBase: { value: orderBase, type: 'f32' } }),
    },
  });
  // A pen's line hides what lies behind it, as a brick does; a highlighter's is seen through
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = !highlighter;

  return new Mesh({ geometry, shader, state });
}

/**
 * setStrokeVertices
 *
 * Args:    mesh: a changing strip's; vertices: its vertices now (a view as long as those drawn)
 * Purpose: sent to the GPU at the next render; the mesh hidden when it draws none
 */
export function setStrokeVertices(
  mesh: Mesh<Geometry, Shader>,
  vertices: Float32Array<ArrayBuffer>,
): void {
  const buffer = mesh.geometry.getBuffer('aCentre');

  if (buffer.data !== vertices) {
    buffer.data = vertices;
  } else {
    buffer.update();
  }

  mesh.renderable = vertices.length > 0;
}

/**
 * updateStrokeVertices
 *
 * Args:    mesh: a chunk's strip, whose vertices were changed in place (a stroke hidden or shown)
 * Purpose: its buffer sent to the GPU again at the next render
 */
export function updateStrokeVertices(mesh: Mesh<Geometry, Shader>): void {
  mesh.geometry.getBuffer('aCentre').update();
}

/**
 * setStrokesOrderBase
 *
 * Args:    mesh: a chunk's strip; orderBase: the rank of its chunk's first brick now
 */
export function setStrokesOrderBase(mesh: Mesh<Geometry, Shader>, orderBase: number): void {
  const group = mesh.shader?.resources['chunk'] as UniformGroup<{
    uOrderBase: { value: number; type: 'f32' };
  }>;
  group.uniforms.uOrderBase = orderBase;
}

/**
 * destroyStrokeMesh
 *
 * Args:    mesh: a strip's
 * Purpose: its buffer freed on the GPU with it
 */
export function destroyStrokeMesh(mesh: Mesh<Geometry, Shader>): void {
  mesh.geometry.getBuffer('aCentre').destroy();
  mesh.destroy();
}
