// The arrows drawn (docs/specs/arrows.md, Front): one instanced mesh for every arrow of the page,
// one draw call; an instance is a straight piece of a route, a rounded corner (a quarter circle)
// or a head (a filled triangle), written by the arrows' store (arrows.ts) in board units from its
// origin, as the live bricks are. The quad of an instance is its piece's box, widened by the
// line's half width and a pixel, and the fragment shader draws the line from the distance to the
// piece, smoothed over one pixel; a dashed line takes the bricks' dash along the whole route. The
// line keeps one pixel at least, fainter as it gets thinner; it is drawn in its arrow's colour
// (docs/specs/diamond-and-colours.md), or in the selection's when its arrow is selected, the same
// shape. Drawn over every brick and text,
// under the overlay, without the depth test. The arrow being drawn is one of these (Key
// functionality 5): what is drawn is the final arrow.
import {
  Buffer,
  BufferUsage,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  State,
  UniformGroup,
  type WebGLRenderer,
} from 'pixi.js';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { ARROW_INSTANCE_FLOATS, type ArrowStore } from './arrows.js';
import { PALETTES_GLSL } from './palette-glsl.js';

const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);
const INSTANCE_BYTES = ARROW_INSTANCE_FLOATS * 4;

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aEnds;
in vec4 aMore;
in vec4 aKind;
in vec2 aCell;

uniform mat3 uProjectionMatrix;
// The chunk whose corner the mesh is placed at: an instance's places are from its own chunk's
uniform vec2 uOriginCell;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec2 vPoint;
flat out vec4 vEnds;
flat out vec4 vMore;
flat out vec4 vKind;
flat out float vScale;
flat out float vHalf;
flat out float vAlpha;

const float CHUNK = ${CHUNK_SIZE.toFixed(1)};

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // From the instance's chunk to the mesh's: whole chunks, exact in float32
  vec2 shift = (aCell - uOriginCell) * CHUNK;
  vec4 ends = vec4(aEnds.xy + shift, int(aKind.x + 0.5) == 2 ? aEnds.zw : aEnds.zw + shift);
  vec4 more = vec4(aMore.xy + shift, aMore.zw);
  float scale = length(model[0].xy);
  int kind = int(aKind.x + 0.5);
  // The line's half width on the screen, one pixel wide at least, fainter when thinner
  float pixels = aMore.w * scale;
  float halfWidth = max(pixels, 1.0) * 0.5 / scale;
  float margin = halfWidth + 1.0 / scale;
  vec2 low;
  vec2 high;

  if (kind == 2) {
    // A head: its tip, its base's two corners
    vec2 tip = ends.xy;
    vec2 dir = ends.zw;
    vec2 across = vec2(-dir.y, dir.x);
    vec2 base = tip - dir * aKind.w;
    vec2 a = base + across * aKind.z;
    vec2 b = base - across * aKind.z;
    low = min(tip, min(a, b)) - 1.0 / scale;
    high = max(tip, max(a, b)) + 1.0 / scale;
  } else if (kind == 3) {
    low = vec2(0.0);
    high = vec2(0.0);
  } else {
    low = min(ends.xy, ends.zw) - margin;
    high = max(ends.xy, ends.zw) + margin;
  }

  vec2 corner = mix(low, high, aPosition);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, 0.0, 1.0);
  vPoint = corner;
  vEnds = ends;
  vMore = more;
  vKind = aKind;
  vScale = scale;
  vHalf = halfWidth;
  vAlpha = min(pixels, 1.0);
}
`;

// The colours premultiplied, as PixiJS blends
const FRAGMENT = /* glsl */ `#version 300 es
in vec2 vPoint;
flat in vec4 vEnds;
flat in vec4 vMore;
flat in vec4 vKind;
flat in float vScale;
flat in float vHalf;
flat in float vAlpha;

out vec4 finalColor;

// The colours, and the selection's, #2563EB; the bricks' dash and its period, in board units
${PALETTES_GLSL}
const vec3 SELECTED = vec3(37.0, 99.0, 235.0) / 255.0;
const float DASH = 8.0;
const float PERIOD = 14.0;
const float QUARTER = 1.5707963;

void main() {
  int kind = int(vKind.x + 0.5);
  int flags = int(vKind.y + 0.5);
  float d;
  float along = 0.0;

  if (kind == 0) {
    // A straight piece: the distance across it, and beyond its ends
    vec2 a = vEnds.xy;
    vec2 b = vEnds.zw;
    vec2 axis = b - a;
    float span = length(axis);
    vec2 dir = span > 0.0 ? axis / span : vec2(1.0, 0.0);
    vec2 p = vPoint - a;
    float t = dot(p, dir);
    float across = abs(dot(p, vec2(-dir.y, dir.x)));
    d = max(across - vHalf, max(-t, t - span));
    along = vMore.z + clamp(t, 0.0, span);
  } else if (kind == 1) {
    // A corner: the distance to its quarter circle, within the quarter
    vec2 centre = vMore.xy;
    float radius = vKind.z;
    vec2 p = vPoint - centre;
    vec2 a = vEnds.xy - centre;
    vec2 b = vEnds.zw - centre;

    if (dot(p, a) < 0.0 || dot(p, b) < 0.0) {
      discard;
    }

    d = abs(length(p) - radius) - vHalf;
    float angle = acos(clamp(dot(normalize(p), normalize(a)), -1.0, 1.0));
    along = vMore.z + angle * radius;
  } else if (kind == 2) {
    // A head: inside the triangle from its tip to its base
    vec2 dir = vEnds.zw;
    vec2 p = vEnds.xy - vPoint;
    float u = dot(p, dir);
    float v = abs(dot(p, vec2(-dir.y, dir.x)));
    float len = vKind.w;
    float halfBase = vKind.z;
    float side = (v * len - u * halfBase) / sqrt(len * len + halfBase * halfBase);
    d = max(side, u - len);
  } else {
    discard;
  }

  float cover = clamp(0.5 - d * vScale, 0.0, 1.0);

  if (cover <= 0.0) {
    discard;
  }

  float on = 1.0;

  if ((flags & 1) != 0 && kind != 2) {
    float dash = step(mod(along, PERIOD), DASH);
    // Smaller than two pixels, the dashes blend into their mean rather than shimmer
    on = mix(DASH / PERIOD, dash, clamp(DASH * vScale * 0.5 - 0.5, 0.0, 1.0));
  }

  float alpha = cover * on * (kind == 2 ? 1.0 : vAlpha);
  finalColor = vec4(((flags & 2) != 0 ? SELECTED : COLORS[(flags >> 2) & 7]) * alpha, alpha);
}
`;

/**
 * createArrowsMesh
 *
 * Args:    instances: the arrows' instances (ARROW_INSTANCE_FLOATS each); count: how many drawn
 * Returns: the mesh of every arrow: one instanced draw; its buffer written again, and its count
 * set, when the arrows change (setArrowInstances); its position and scale set to the view
 */
export function createArrowsMesh(
  instances: Float32Array<ArrayBuffer>,
  count: number,
): Mesh<Geometry, Shader> {
  const buffer = new Buffer({
    data: instances,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
  });
  const instanced = (offset: number) => ({
    buffer,
    format: 'float32x4' as const,
    stride: INSTANCE_BYTES,
    offset,
    instance: true,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: {
        buffer: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
        format: 'float32x2',
      },
      aEnds: instanced(0),
      aMore: instanced(16),
      aKind: instanced(32),
      aCell: { ...instanced(48), format: 'float32x2' as const },
    },
    indexBuffer: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    instanceCount: count,
  });
  const state = State.for2d();
  state.depthTest = false;
  state.depthMask = false;
  const glProgram = GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT });

  const place = new UniformGroup({
    uOriginCell: { value: new Float32Array(2), type: 'vec2<f32>' },
  });

  return new Mesh({ geometry, shader: new Shader({ glProgram, resources: { place } }), state });
}

/**
 * setArrowsOrigin
 *
 * Args:    mesh: the arrows' mesh; x, y: the board point it is placed at, a chunk's corner
 * Purpose: the instances' places, each from its own chunk, drawn from that point
 */
export function setArrowsOrigin(mesh: Mesh<Geometry, Shader>, x: number, y: number): void {
  const place = mesh.shader?.resources['place'] as UniformGroup<{
    uOriginCell: { value: Float32Array; type: 'vec2<f32>' };
  }>;
  const cell = place.uniforms.uOriginCell;
  const cx = x / CHUNK_SIZE;
  const cy = y / CHUNK_SIZE;

  if (cell[0] !== cx || cell[1] !== cy) {
    cell[0] = cx;
    cell[1] = cy;
    place.update();
  }
}

// The instances each arrows' buffer was last sent whole, so a range is only sent into a buffer
// the GPU already holds at their size (a mesh never drawn has none)
const uploaded = new WeakMap<Buffer, Float32Array>();

/**
 * setArrowInstances
 *
 * Args:
 *   - gl:     the renderer
 *   - mesh:   the arrows' mesh
 *   - arrows: the arrows' store, its instances written since its last clean()
 *
 * Purpose: the instances the store wrote sent to the GPU: the whole buffer when it is another
 * one (grown), only the range written otherwise (an arrow rerouted sends its own instances, not
 * the 100 000 arrows'); then drawn up to `used`
 */
export function setArrowInstances(
  gl: WebGLRenderer,
  mesh: Mesh<Geometry, Shader>,
  arrows: Pick<
    ArrowStore,
    'instances' | 'used' | 'dirtyFrom' | 'dirtyTo' | 'dirtyRanges' | 'dirtyCount'
  >,
): void {
  const buffer = mesh.geometry.getBuffer('aEnds');
  const { instances, used, dirtyFrom, dirtyTo, dirtyRanges, dirtyCount } = arrows;

  if (uploaded.get(buffer) !== instances) {
    uploaded.set(buffer, instances);
    buffer.data = instances;
    // Sent now, whole, so the ranges written later can be sent into it
    gl.buffer.updateBuffer(buffer);
  } else if (dirtyTo > dirtyFrom) {
    const context = gl.gl;
    context.bindBuffer(context.ARRAY_BUFFER, gl.buffer.getGlBuffer(buffer).buffer);

    // Each range written, not the span from the first to the last
    for (let i = 0; i < dirtyCount; i += 1) {
      const from = dirtyRanges[i * 2] ?? 0;
      const to = dirtyRanges[i * 2 + 1] ?? 0;

      if (to > from) {
        context.bufferSubData(
          context.ARRAY_BUFFER,
          from * INSTANCE_BYTES,
          instances,
          from * ARROW_INSTANCE_FLOATS,
          (to - from) * ARROW_INSTANCE_FLOATS,
        );
      }
    }
  }

  mesh.geometry.instanceCount = used;
  mesh.renderable = used > 0;
}
