// The arrows drawn (docs/specs/arrows.md, Front): one instanced mesh for every arrow of the page,
// one draw call; an instance is a straight piece of a route, a rounded corner (a quarter circle),
// a curve's quadratic piece, or a head of one of sixteen kinds (arrow-heads.ts, whose sizes the
// head's distance below draws; docs/specs/arrow-heads-and-curves.md), written by the arrows' store (arrows.ts) in board units from its
// origin, as the live bricks are. The quad of an instance is its piece's box, widened by the
// line's half width and a pixel, and the fragment shader draws the line from the distance to the
// piece, smoothed over one pixel; a dashed line takes the bricks' dash along the whole route, a
// dotted one round dots as wide as the line (docs/specs/arrow-free-values.md), every width's heads
// at their scale. A see-through colour draws the line and its heads once: a head leaves out what
// the line under it already drew, so the two are never darker where they meet. The
// line keeps one pixel at least, fainter as it gets thinner; it is drawn in its arrow's colour
// (docs/specs/diamond-and-colours.md), or in the selection's when its arrow is selected, the same
// shape. Drawn over every brick and text, under the overlay; an arrow with a place among the bricks
// (docs/specs/layouts-without-limits.md, item 10) is drawn there, hidden by those over it (depth.ts). The arrow being drawn is one of these (Key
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
import { HEAD_ACROSS } from './arrow-heads.js';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import { ARROW_INSTANCE_FLOATS, type ArrowStore } from './arrows.js';
import { boardPaints, PALETTES_GLSL } from './palette-glsl.js';

const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);
const INSTANCE_BYTES = ARROW_INSTANCE_FLOATS * 4;

// What the shaders below draw of a database's relation (docs/specs/database-diagram.md), told here as a
// comment inside them is sent with the first script:
// - relationCover: to come, in dashes; not enforced, in round dots; both, a dash then a dot. The pattern
//   grows as the board is reduced, by steps, so that it never blends into a plain line: the three are told
//   apart at any zoom. Its dots may be wider than the line, so its quads and its cut leave them room;
// - its two small heads, many rows (14) and one (15), left out from afar (0.45, FAR_UNDER in
//   database/table-paint.ts), where the line alone is drawn, paler as there are more of them in view;
// - it is fainter still while another relation is lit up.
const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aEnds;
in vec4 aMore;
in vec4 aKind;
// Its chunk, then its order among the bricks, negative for over them all
in vec3 aCell;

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

${DEPTH_GLSL}
const float CHUNK = ${CHUNK_SIZE.toFixed(1)};
const float ACROSS = ${HEAD_ACROSS.toFixed(1)};

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // From the instance's chunk to the mesh's: whole chunks, exact in float32
  vec2 shift = (aCell.xy - uOriginCell) * CHUNK;
  float depth = arrowDepth(aCell.z);
  vec4 ends = vec4(aEnds.xy + shift, int(aKind.x + 0.5) == 2 ? aEnds.zw : aEnds.zw + shift);
  vec4 more = vec4(int(aKind.x + 0.5) == 2 ? aMore.xy : aMore.xy + shift, aMore.zw);
  float scale = length(model[0].xy);
  int kind = int(aKind.x + 0.5);
  // The line's half width on the screen, one pixel wide at least, fainter when thinner
  float pixels = aMore.w * scale;
  float halfWidth = max(pixels, 1.0) * 0.5 / scale;
  float margin = halfWidth + ((int(aKind.y + 0.5) & 16384) != 0 ? 2.5 : 1.0) / scale;
  vec2 low;
  vec2 high;

  if (kind == 2) {
    // A head: the box from its tip back to its reach, as wide as the widest head, turned along
    // its direction
    vec2 tip = ends.xy;
    vec2 dir = ends.zw;
    vec2 across = vec2(-dir.y, dir.x);
    float pad = margin + 1.0 / scale;
    float back = mix(-pad, aKind.w + pad, aPosition.x);
    float side = mix(-1.0, 1.0, aPosition.y) * (ACROSS * aKind.z + pad);
    vec2 corner = tip - dir * back + across * side;

    gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, depth, 1.0);
    vPoint = corner;
    vEnds = ends;
    vMore = more;
    vKind = aKind;
    vScale = scale;
    vHalf = halfWidth;
    vAlpha = min(pixels, 1.0);
    return;
  } else if (kind == 3) {
    low = vec2(0.0);
    high = vec2(0.0);
  } else if (kind == 4) {
    // A quadratic piece: within the box of its ends and its control point
    low = min(min(ends.xy, ends.zw), more.xy) - margin;
    high = max(max(ends.xy, ends.zw), more.xy) + margin;
  } else {
    low = min(ends.xy, ends.zw) - margin;
    high = max(ends.xy, ends.zw) + margin;
  }

  vec2 corner = mix(low, high, aPosition);
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, depth, 1.0);
  vPoint = corner;
  vEnds = ends;
  vMore = more;
  vKind = aKind;
  vScale = scale;
  vHalf = halfWidth;
  vAlpha = (int(aKind.y + 0.5) & 32768) != 0 ? 1.0 : min(pixels, 1.0);
}
`);

// The colours premultiplied, as PixiJS blends. Told here rather than inside, for the same reason as above:
// - quadratic: the distance from p to the piece from a to c through the control b, and the place along it
//   nearest p (the closed form: the roots of a cubic), as (distance, t);
// - lineCover: what a line's kind leaves of its coverage at a place, along its route, across it from its
//   middle; its dots' period when it has some. The dashes and the dots too small for the screen blend into
//   their mean rather than shimmer;
// - the line under a see-through head, drawn before it, is left out of the head: its back from the tip (a
//   dotted line's runs to the tip, its period in its place), its phase counted from the tip.
const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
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
const vec3 RELATION = vec3(154.0, 162.0, 175.0) / 255.0;
const float DASH = 8.0;
const float PERIOD = 14.0;
// The share of a dot's square its disc covers
const float ROUND = 0.785398163;
const float QUARTER = 1.5707963;

// The distance from p to the segment from a to b
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
  return length(p - a - ab * t);
}

// The signed distance from p to the triangle (0, 0), (len, -wide), (len, wide): exact inside,
// a bound outside, enough for its edge
float triangle(vec2 p, float len, float wide) {
  float side = (abs(p.y) * len - p.x * wide) / sqrt(len * len + wide * wide);
  return max(side, p.x - len);
}

// The signed distance from p to the diamond (0, 0), (len / 2, ±wide), (len, 0)
float diamond(vec2 p, float len, float wide) {
  float h = len * 0.5;
  return (abs(p.x - h) * wide + abs(p.y) * h - h * wide) / sqrt(h * h + wide * wide);
}

// A head's signed distance, in its frame (p.x back from the tip, p.y across), thin; w is the
// line's half width: the shapes of arrow-heads.ts (headShapes), filled, ringed or stroked
float headDistance(int head, vec2 p, float w) {
  vec2 q = vec2(p.x, abs(p.y));

  if (head == 1) {
    return triangle(p, 12.0, 5.5);
  } else if (head == 2) {
    return segment(q, vec2(0.0), vec2(11.0, 6.0)) - w;
  } else if (head == 3) {
    return abs(triangle(p, 15.0, 7.0) + w) - w;
  } else if (head == 4) {
    return diamond(p, 20.0, 6.0);
  } else if (head == 5) {
    return abs(diamond(p, 20.0, 6.0) + w) - w;
  } else if (head == 6) {
    return length(p - vec2(5.0, 0.0)) - 5.0;
  } else if (head == 7) {
    return abs(length(p - vec2(5.0, 0.0)) - 5.0 + w) - w;
  } else if (head == 8) {
    return segment(q, vec2(6.0, 0.0), vec2(6.0, 7.0)) - w;
  }

  // The data model's heads: a crow's foot, bars, a ring and the line through to the anchor
  float foot = min(segment(q, vec2(14.0, 0.0), vec2(0.0, 9.0)), segment(q, vec2(0.0), vec2(14.0, 0.0)));
  float bar8 = segment(q, vec2(8.0, 0.0), vec2(8.0, 7.0));

  if (head == 9) {
    return foot - w;
  } else if (head == 10) {
    return min(bar8, segment(q, vec2(14.0, 0.0), vec2(14.0, 7.0))) - w;
  } else if (head == 11) {
    float ring = abs(length(p - vec2(20.0, 0.0)) - 5.0);
    return min(min(bar8, ring), segment(q, vec2(0.0), vec2(15.0, 0.0))) - w;
  } else if (head == 12) {
    return min(foot, segment(q, vec2(18.0, 0.0), vec2(18.0, 7.0))) - w;
  } else if (head == 13) {
    float ring = abs(length(p - vec2(24.0, 0.0)) - 5.0);
    return min(min(foot, ring), segment(q, vec2(0.0), vec2(19.0, 0.0))) - w;
  }

  else if (head == 14) {
    return segment(q, vec2(8.0, 0.0), vec2(0.0, 4.5)) - w;
  } else if (head == 15) {
    return segment(q, vec2(6.0, 0.0), vec2(6.0, 4.0)) - w;
  }

  return 1e6;
}

vec2 quadratic(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e = b - a;
  vec2 f = a - 2.0 * b + c;
  vec2 g = e * 2.0;
  vec2 d = a - p;
  float ff = dot(f, f);

  if (ff < 1e-8) {
    vec2 ac = c - a;
    float t = clamp(dot(p - a, ac) / max(dot(ac, ac), 1e-9), 0.0, 1.0);
    return vec2(length(p - a - ac * t), t);
  }

  float kk = 1.0 / ff;
  float kx = kk * dot(e, f);
  float ky = kk * (2.0 * dot(e, e) + dot(d, f)) / 3.0;
  float kz = kk * dot(d, e);
  float pp = ky - kx * kx;
  float q = kx * (2.0 * kx * kx - 3.0 * ky) + kz;
  float h = q * q + 4.0 * pp * pp * pp;

  if (h >= 0.0) {
    h = sqrt(h);
    vec2 x = (vec2(h, -h) - q) / 2.0;
    vec2 uv = sign(x) * pow(abs(x), vec2(1.0 / 3.0));
    float t = clamp(uv.x + uv.y - kx, 0.0, 1.0);
    vec2 r = d + (g + f * t) * t;
    return vec2(length(r), t);
  }

  float z = sqrt(-pp);
  float v = acos(clamp(q / (pp * z * 2.0), -1.0, 1.0)) / 3.0;
  float m = cos(v);
  float n = sin(v) * 1.732050808;
  vec2 t = clamp(vec2(m + m, -n - m) * z - kx, 0.0, 1.0);
  vec2 rx = d + (g + f * t.x) * t.x;
  vec2 ry = d + (g + f * t.y) * t.y;
  float dx = dot(rx, rx);
  float dy = dot(ry, ry);
  return dx < dy ? vec2(sqrt(dx), t.x) : vec2(sqrt(dy), t.y);
}

// How far past the ends of its piece a place is, negative between them
float beyond;

float relationCover(float cover, float along, float across, int flags) {
  float unit = exp2(ceil(log2(max(0.8 / vScale, 1.0)) * 2.0) * 0.5);
  bool planned = (flags & 8192) != 0;
  bool loose = (flags & 16384) != 0;
  float period = (planned && loose ? 19.0 : planned ? 13.0 : 4.0) * unit;
  float at = mod(along, period);
  float drawn = 0.0;

  if (planned) {
    float dash = 8.0 * unit;
    drawn = cover * clamp(0.5 + (dash * 0.5 - abs(at - dash * 0.5)) * vScale, 0.0, 1.0);
  }

  if (loose) {
    float centre = (planned ? 13.5 : 2.0) * unit;
    float radius = max(vHalf, 0.5 / vScale) + 0.15 * unit;
    float d = max(length(vec2(at - centre, across)) - min(radius, vHalf + 1.5 / vScale), beyond);
    drawn = max(drawn, clamp(0.5 - d * vScale, 0.0, 1.0));
  }

  return drawn;
}

float lineCover(float cover, float along, float across, float period, int flags) {
  if ((flags & 24576) != 0) {
    return relationCover(cover, along, across, flags);
  }

  if ((flags & 1024) != 0) {
    float width = vMore.w;
    float from = mod(along + (period - width) * 0.5, period) - period * 0.5;
    float dotted = clamp(0.5 - (length(vec2(from, across)) - vHalf) * vScale, 0.0, 1.0);
    float mean = cover * min(ROUND * width / period, 1.0);
    return mix(mean, min(cover, dotted), clamp((period * vScale - 1.5) / 1.5, 0.0, 1.0));
  }

  if ((flags & 1) != 0) {
    float dash = step(mod(along, PERIOD), DASH);
    // Smaller than two pixels, the dashes blend into their mean
    return cover * mix(DASH / PERIOD, dash, clamp(DASH * vScale * 0.5 - 0.5, 0.0, 1.0));
  }

  return cover;
}

void main() {
  int kind = int(vKind.x + 0.5);
  int flags = int(vKind.y + 0.5);
  float d;
  float along = 0.0;
  float lateral = 0.0;
  beyond = -1e6;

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
    lateral = across;
    beyond = max(-t, t - span);
    d = max(across - vHalf, beyond);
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

    lateral = abs(length(p) - radius);
    d = lateral - vHalf;
    float angle = acos(clamp(dot(normalize(p), normalize(a)), -1.0, 1.0));
    along = vMore.z + angle * radius;
  } else if (kind == 2) {
    // A head, in its frame: back from the tip along its direction, across it; at its scale
    vec2 dir = vEnds.zw;
    vec2 p = vEnds.xy - vPoint;
    float headScale = vKind.z;
    vec2 local = vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x))) / headScale;
    d = headDistance(int(vMore.z + 0.5), local, vHalf / headScale) * headScale;
  } else if (kind == 4) {
    // A quadratic piece: the distance to the curve, cut square at its ends as a straight piece
    vec2 a = vEnds.xy;
    vec2 c = vEnds.zw;
    vec2 b = vMore.xy;
    vec2 near = quadratic(vPoint, a, b, c);
    lateral = near.x;
    d = near.x - vHalf;

    if (near.y <= 0.0) {
      vec2 dir = normalize(b - a);
      d = max(abs(dot(vPoint - a, vec2(-dir.y, dir.x))) - vHalf, -dot(vPoint - a, dir));
    } else if (near.y >= 1.0) {
      vec2 dir = normalize(c - b);
      d = max(abs(dot(vPoint - c, vec2(-dir.y, dir.x))) - vHalf, dot(vPoint - c, dir));
    }

    along = vMore.z + near.y * vKind.z;
  } else {
    discard;
  }

  float cover = clamp(0.5 - d * vScale, 0.0, 1.0);

  if (cover <= 0.0 && (kind == 2 || (flags & 16384) == 0)) {
    discard;
  }

  // A filled head keeps its full colour, however thin its line
  int head = int(vMore.z + 0.5);

  if (kind == 2 && head > 13 && vScale < 0.45) {
    discard;
  }

  bool filled = kind == 2 && (head == 1 || head == 4 || head == 6);
  // A colour of the board's own may be see-through (docs/specs/free-values.md)
  vec4 paint = (flags & 2) != 0
    ? vec4(SELECTED, 1.0)
    : (flags & 32768) != 0 ? vec4(RELATION, clamp(vScale * 2.2, 0.45, 1.0)) : paintAt(COLOR_ROW, (flags >> 2) & 255);
  float drawn;

  if (kind == 2) {
    drawn = filled ? cover : cover * vAlpha;

    if (paint.a < 1.0) {
      bool dotted = (flags & 1024) != 0;
      vec2 p = vEnds.xy - vPoint;
      float back = dot(p, vEnds.zw);
      float across = abs(dot(p, vec2(-vEnds.w, vEnds.z)));
      float edge = max(across - vHalf, (dotted ? 0.0 : vMore.x) - back);
      float under = clamp(0.5 - edge * vScale, 0.0, 1.0);
      float phase = (flags & 2048) != 0 ? vMore.y - back : vMore.y + back;
      drawn = max(drawn - lineCover(under, phase, across, vMore.x, flags) * vAlpha, 0.0);
    }
  } else {
    drawn = lineCover(cover, along, lateral, vKind.w, flags) * vAlpha;
  }

  float alpha = drawn * paint.a * ((flags & 4096) != 0 ? 0.3 : 1.0);
  finalColor = vec4(paint.rgb * alpha, alpha);
}
`);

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
      aCell: { ...instanced(48), format: 'float32x3' as const },
      aClip: { ...instanced(60), format: 'float32' as const },
    },
    indexBuffer: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    instanceCount: count,
  });
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = false;
  const glProgram = GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT });

  const place = new UniformGroup({
    uOriginCell: { value: new Float32Array(2), type: 'vec2<f32>' },
  });

  return new Mesh({
    geometry,
    shader: new Shader({
      glProgram,
      resources: { place, uPalette: boardPaints.source, ...clipResources() },
    }),
    state,
  });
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
