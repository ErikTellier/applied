// The work lines drawn by the GPU (docs/specs/overlay-lines.md): one instanced Mesh of shapes in
// device pixels, as the bricks are drawn (board-bricks.ts). Each shape is a quad; its fragment
// shader draws a rounded rectangle (a line inside its edge, a fill inside the line), an ellipse
// (the halo of an ellipse, docs/specs/ellipse.md), a diamond (the halo of a diamond,
// docs/specs/diamond-and-colours.md) or a segment from its distance to the edge, smoothed over one device pixel: corners round and smooth at any
// size, without the renderer's antialiasing, which is off. The shapes are written into one
// Float32Array, kept and grown by doubling, and sent to the GPU only when they changed. A box may
// be turned about its centre (docs/specs/rotation.md): its quad is turned by the vertex shader, and
// the fragment shader draws it in its own frame.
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
import type { DeviceBox } from './overlay-geometry.js';

// A shape: its box (x0, y0, x1, y1), then radius, line, kind and its angle about the box's centre
// (in turns, clockwise on the screen; 0 for a segment), then its line's colour and its fill's
// (r, g, b, a each, 0 to 1): 16 floats
const FLOATS = 16;
const BYTES = FLOATS * 4;

// The kinds of shape
const ROUNDED = 0;
const SEGMENT = 1;
const ELLIPSE = 2;
const DIAMOND = 3;

// The quad's corners and triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader: the quad is the shape's box widened by a device pixel all round (its
// smoothed edge drawn whole), in device pixels, divided by the ratio into the stage's CSS pixels
const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aBox;
in vec4 aShape;
in vec4 aLine;
in vec4 aFill;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform float uRatio;

out vec2 vPixel;
flat out vec4 vBox;
flat out vec4 vShape;
flat out vec4 vLine;
flat out vec4 vFill;

void main() {
  // A segment's line stands across its ends; a box's lies inside it
  float margin = abs(aShape.z - 1.0) < 0.5 ? aShape.y * 0.5 + 1.0 : 1.0;
  vec2 low = min(aBox.xy, aBox.zw) - margin;
  vec2 high = max(aBox.xy, aBox.zw) + margin;
  vec2 pixel = mix(low, high, aPosition);
  // Turned about the box's centre; the fragment shader works on the pixel unturned
  vec2 centre = (aBox.xy + aBox.zw) * 0.5;
  float turn = aShape.w * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 d = pixel - centre;
  vec2 placed = centre + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((uProjectionMatrix * model * vec3(placed / uRatio, 1.0)).xy, 0.0, 1.0);
  vPixel = pixel;
  vBox = aBox;
  vShape = aShape;
  vLine = aLine;
  vFill = aFill;
}
`;

// The fragment shader, its colours premultiplied, as PixiJS blends
const FRAGMENT = /* glsl */ `#version 300 es
in vec2 vPixel;
flat in vec4 vBox;
flat in vec4 vShape;
flat in vec4 vLine;
flat in vec4 vFill;

out vec4 finalColor;

// The signed distance from p to a box of half-size h centred on 0, corners rounded by r
float roundedBox(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// The signed distance from p to the ellipse of half axes h centred on 0, to first order: exact on
// the outline, close near it (as board-bricks.ts draws an ellipse)
float ellipse(vec2 p, vec2 h) {
  float k0 = length(p / h);
  float k1 = length(p / (h * h));
  return k0 < 1e-4 ? -min(h.x, h.y) : k0 * (k0 - 1.0) / k1;
}

// The signed distance from p to the diamond of half diagonals h centred on 0, its corners rounded
// by r (as board-bricks.ts draws a diamond)
float diamond(vec2 p, vec2 h, float r) {
  vec2 s = h * (1.0 - r / (h.x * h.y / length(h)));
  vec2 q = abs(p);
  vec2 b = s - 2.0 * q;
  float t = clamp((b.x * s.x - b.y * s.y) / dot(s, s), -1.0, 1.0);
  float d = length(q - 0.5 * s * vec2(1.0 - t, 1.0 + t));
  return d * sign(q.x * s.y + q.y * s.x - s.x * s.y) - r;
}

// The distance from p to the segment from a to b
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}

void main() {
  float line = vShape.y;
  vec4 colour;

  if (abs(vShape.z - 1.0) < 0.5) {
    float cover = clamp(0.5 - (segment(vPixel, vBox.xy, vBox.zw) - line * 0.5), 0.0, 1.0);
    colour = vec4(vLine.rgb, 1.0) * vLine.a * cover;
  } else {
    vec2 half_ = (vBox.zw - vBox.xy) * 0.5;
    float radius = min(vShape.x, min(half_.x, half_.y));
    vec2 p = vPixel - (vBox.xy + half_);
    // A diamond's line lies outside the diamond inscribed in the box shrunk by the line, the same
    // width all round, as a halo hugs the brick's outline
    vec2 inside = max(half_ - line, 0.5);
    float d = vShape.z > 2.5
      ? diamond(p, inside, clamp(vShape.x - line, 0.0, 0.25 * min(inside.x, inside.y))) - line
      : vShape.z > 1.5
      ? ellipse(p, max(half_, 0.5))
      : roundedBox(p, half_, radius);
    // The share of the pixel inside the shape, and inside its line's inner edge
    float outer = clamp(0.5 - d, 0.0, 1.0);
    float inner = line > 0.0 ? clamp(0.5 - (d + line), 0.0, 1.0) : outer;
    colour =
      vec4(vLine.rgb, 1.0) * vLine.a * (outer - inner) + vec4(vFill.rgb, 1.0) * vFill.a * inner;
  }

  if (colour.a <= 0.0) {
    discard;
  }

  finalColor = colour;
}
`;

/**
 * Rgba
 *
 * Usage:  a colour as 0xRRGGBB and its opacity, 0 to 1.
 */
export interface Rgba {
  color: number;
  alpha: number;
}

/** No colour: a shape without a line, or without a fill. */
export const NONE: Rgba = { color: 0, alpha: 0 };

/**
 * OverlayShapes
 *
 * Usage:  add `mesh` to the stage; begin(), then rounded() and segment() for each shape, then
 *         end(), when the shapes changed. Nothing is drawn while there is none.
 */
export class OverlayShapes {
  readonly mesh: Mesh<Geometry, Shader>;
  private data = new Float32Array(16 * FLOATS);
  private count = 0;
  private readonly buffer: Buffer;
  private readonly overlay: UniformGroup;

  constructor(program: GlProgram, corners: Buffer, triangles: Buffer, ratio: number) {
    this.buffer = new Buffer({
      data: this.data,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const instanced = (offset: number) => ({
      buffer: this.buffer,
      format: 'float32x4' as const,
      stride: BYTES,
      offset,
      instance: true,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: corners, format: 'float32x2' },
        aBox: instanced(0),
        aShape: instanced(16),
        aLine: instanced(32),
        aFill: instanced(48),
      },
      indexBuffer: triangles,
      instanceCount: 0,
    });
    this.overlay = new UniformGroup({ uRatio: { value: ratio, type: 'f32' } });
    const shader = new Shader({ glProgram: program, resources: { overlay: this.overlay } });
    this.mesh = new Mesh({ geometry, shader, state: State.for2d() });
    this.mesh.renderable = false;
  }

  /** setRatio: the device pixels per CSS pixel, when the screen's density changed. */
  setRatio(ratio: number): void {
    this.overlay.uniforms['uRatio'] = ratio;
  }

  /** begin: the shapes to be written again from none. */
  begin(): void {
    this.count = 0;
  }

  /**
   * rounded
   *
   * Args:
   *   - box:    its outer edge, in device pixels
   *   - radius: its outer corners, in device pixels
   *   - line:   the width of its line, inside the edge, in device pixels (0: none)
   *   - stroke, fill: the line's colour, and the fill's inside it
   *   - angle:  how far it is turned about its centre, in turns (docs/specs/rotation.md)
   */
  rounded(box: DeviceBox, radius: number, line: number, stroke: Rgba, fill: Rgba, angle = 0): void {
    this.write(box.x0, box.y0, box.x1, box.y1, radius, line, ROUNDED, stroke, fill, angle);
  }

  /**
   * ellipse
   *
   * Args:
   *   - box:    the box it is inscribed in, its outer edge, in device pixels
   *   - line:   the width of its line, inside the edge, in device pixels (0: none)
   *   - stroke, fill: the line's colour, and the fill's inside it
   *   - angle:  how far it is turned about its centre, in turns
   */
  ellipse(box: DeviceBox, line: number, stroke: Rgba, fill: Rgba, angle = 0): void {
    this.write(box.x0, box.y0, box.x1, box.y1, 0, line, ELLIPSE, stroke, fill, angle);
  }

  /**
   * diamond
   *
   * Args:
   *   - box:    the brick's box grown by `line` all round, in device pixels
   *   - radius: the brick's corners plus `line`, in device pixels
   *   - line:   the width of its line, outside the brick's diamond, in device pixels (0: none)
   *   - stroke, fill: the line's colour, and the fill's inside it
   *   - angle:  how far it is turned about its centre, in turns
   */
  diamond(box: DeviceBox, radius: number, line: number, stroke: Rgba, fill: Rgba, angle = 0): void {
    this.write(box.x0, box.y0, box.x1, box.y1, radius, line, DIAMOND, stroke, fill, angle);
  }

  /**
   * segment
   *
   * Args:    ends: [x0, y0, x1, y1] in device pixels; line: its width; stroke: its colour
   */
  segment(ends: readonly number[], line: number, stroke: Rgba): void {
    this.write(
      ends[0] ?? 0,
      ends[1] ?? 0,
      ends[2] ?? 0,
      ends[3] ?? 0,
      0,
      line,
      SEGMENT,
      stroke,
      NONE,
    );
  }

  /** end: the shapes sent to the GPU at the next render; the mesh hidden when there is none. */
  end(): void {
    const buffer = this.mesh.geometry.getBuffer('aBox');

    if (buffer.data !== this.data) {
      buffer.data = this.data;
    } else {
      buffer.update(this.count * BYTES);
    }

    this.mesh.geometry.instanceCount = this.count;
    this.mesh.renderable = this.count > 0;
  }

  /** How many shapes were written since begin(). */
  get size(): number {
    return this.count;
  }

  private write(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    line: number,
    kind: number,
    stroke: Rgba,
    fill: Rgba,
    angle = 0,
  ): void {
    if ((this.count + 1) * FLOATS > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }

    const at = this.count * FLOATS;
    const d = this.data;
    d[at] = x0;
    d[at + 1] = y0;
    d[at + 2] = x1;
    d[at + 3] = y1;
    d[at + 4] = radius;
    d[at + 5] = line;
    d[at + 6] = kind;
    d[at + 7] = angle;
    writeColour(d, at + 8, stroke);
    writeColour(d, at + 12, fill);
    this.count += 1;
  }
}

/**
 * createOverlayProgram
 *
 * Returns: the overlay's shader program and quad, shared by its meshes
 */
export function createOverlayProgram(): {
  program: GlProgram;
  corners: Buffer;
  triangles: Buffer;
} {
  return {
    program: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
    corners: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
    triangles: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
  };
}

// A colour's r, g, b and its alpha, 0 to 1, at `at`
function writeColour(data: Float32Array, at: number, rgba: Rgba): void {
  data[at] = ((rgba.color >> 16) & 0xff) / 255;
  data[at + 1] = ((rgba.color >> 8) & 0xff) / 255;
  data[at + 2] = (rgba.color & 0xff) / 255;
  data[at + 3] = rgba.alpha;
}
