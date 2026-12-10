// The texts drawn by instancing (docs/specs/brick.md, Front): a cell's glyphs, one quad each,
// drawn once a glyph by the GPU in one draw call. The atlas holds each glyph's signed distance
// field (brick-font.ts): the shader finds the outline where the field crosses SDF_EDGE and
// smooths it over one screen pixel, so a text is sharp at any zoom and clean when small. Each
// glyph sits just in front of its brick in the depth buffer and is tested against it
// (depth.ts): it shows where its brick is on top, and is hidden where a later brick covers it.
// Each glyph carries its brick's or its arrow's colour (docs/specs/diamond-and-colours.md) in its
// u0, whole steps of COLOR_STEP above the atlas's coordinate (text-glyphs.ts); a mesh draws it
// from the texts' shades, from the lines' colours, or in one colour of its own. The arrows' labels
// (docs/specs/arrow-text.md) are drawn by the same program in their lines' colours, over every
// brick as their arrows are: not depth-tested. A glyph of a turned brick (docs/specs/rotation.md)
// is turned about its brick's centre by the vertex shader.
import {
  Buffer,
  BufferUsage,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  State,
  type TextureSource,
  UniformGroup,
} from 'pixi.js';
import { DEPTH_GLSL } from './depth.js';
import { PALETTES_GLSL } from './palette-glsl.js';
import { COLOR_STEP, GLYPH_FLOATS, GLYPH_RANK } from './text-glyphs.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

const GLYPH_BYTES = GLYPH_FLOATS * 4;

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aGlyph;
in vec4 aUv;
in float aRank;
// The brick's centre and angle, in turns: the glyph turned about it (docs/specs/rotation.md)
in vec3 aTurn;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// Where a glyph's colour comes from: 0 the texts' shades, 1 the lines' colours, 2 uColor
uniform float uPalette;
uniform vec3 uColor;

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vUv;
flat out vec3 vInk;

void main() {
  // The colour's index, whole steps above u0 (which lies within the atlas, from 0 to 1)
  float color = floor(aUv.x / ${COLOR_STEP.toFixed(1)});
  vec4 uv = vec4(aUv.x - color * ${COLOR_STEP.toFixed(1)}, aUv.yzw);
  int index = int(color + 0.5) & 7;
  vInk = uPalette < 0.5 ? TEXT_COLORS[index] : (uPalette < 1.5 ? COLORS[index] : uColor);
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  vec2 corner = aGlyph.xy + aPosition * aGlyph.zw;
  float turn = aTurn.z * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 d = corner - aTurn.xy;
  corner = aTurn.xy + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
    textDepth(aRank),
    1.0
  );
  vUv = mix(uv.xy, uv.zw, aPosition);
}
`;

// The field's value on the outline: 1 - SDF_CUTOFF (brick-font.ts)
const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
flat in vec3 vInk;

uniform sampler2D uAtlas;

out vec4 finalColor;

const float SDF_EDGE = 0.75;

void main() {
  float distance = texture(uAtlas, vUv).r;
  // Half a screen pixel of the field, either side of the outline
  float smoothing = max(fwidth(distance) * 0.5, 1e-4);
  float coverage = smoothstep(SDF_EDGE - smoothing, SDF_EDGE + smoothing, distance);

  if (coverage <= 0.0) {
    discard;
  }

  finalColor = vec4(vInk * coverage, coverage);
}
`;

/**
 * GlyphsKit
 *
 * Usage:  what every glyph mesh shares: the program, the quad's buffers, where the colours come
 * from.
 */
export interface GlyphsKit {
  program: GlProgram;
  corners: Buffer;
  triangles: Buffer;
  colour: UniformGroup;
}

/**
 * createGlyphsKit
 *
 * Returns: the program and the quad, built once for the whole board
 */
export function createGlyphsKit(): GlyphsKit {
  return {
    program: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }),
    corners: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
    triangles: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    colour: colourGroup(0, 0),
  };
}

/**
 * withLineColours
 *
 * Args:    kit: the shared program and quad
 * Returns: the same program and quad drawing each glyph in its line's colour, not its text's
 * shade (an arrow's label)
 */
export function withLineColours(kit: GlyphsKit): GlyphsKit {
  return { ...kit, colour: colourGroup(1, 0) };
}

/**
 * withColour
 *
 * Args:    kit: the shared program and quad; color: a colour, 0xRRGGBB
 * Returns: the same program and quad drawing every glyph in that colour
 */
export function withColour(kit: GlyphsKit, color: number): GlyphsKit {
  return { ...kit, colour: colourGroup(2, color) };
}

// The uniforms of a palette (0 texts, 1 lines, 2 the colour given), and of that colour
function colourGroup(palette: number, color: number): UniformGroup {
  const colour = [
    ((color >>> 16) & 0xff) / 255,
    ((color >>> 8) & 0xff) / 255,
    (color & 0xff) / 255,
  ];

  return new UniformGroup({
    uPalette: { value: palette, type: 'f32' },
    uColor: { value: new Float32Array(colour), type: 'vec3<f32>' },
  });
}

/**
 * createGlyphMesh
 *
 * Args:    kit: the shared program and quad; atlas: the font's distance fields; glyphs: the instances,
 *          GLYPH_FLOATS floats each (text-glyphs.ts); depthTest: whether the glyphs are hidden
 *          where a later brick covers them (a brick's text), or drawn over everything (a label)
 * Returns: one instanced draw of the glyphs, in the chunk's coordinates, not writing depth
 */
export function createGlyphMesh(
  kit: GlyphsKit,
  atlas: TextureSource,
  glyphs: Float32Array<ArrayBuffer>,
  depthTest = true,
): Mesh<Geometry, Shader> {
  const buffer = new Buffer({ data: glyphs, usage: BufferUsage.VERTEX | BufferUsage.STATIC });
  const instance = (format: 'float32x4' | 'float32x3' | 'float32', offset: number) => ({
    buffer,
    format,
    stride: GLYPH_BYTES,
    offset,
    instance: true,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: kit.corners, format: 'float32x2' },
      aGlyph: instance('float32x4', 0),
      aUv: instance('float32x4', 16),
      aRank: instance('float32', GLYPH_RANK * 4),
      aTurn: instance('float32x3', (GLYPH_RANK + 1) * 4),
    },
    indexBuffer: kit.triangles,
    instanceCount: glyphs.length / GLYPH_FLOATS,
  });
  const shader = new Shader({
    glProgram: kit.program,
    resources: { uAtlas: atlas, uSampler: atlas.style, text: kit.colour },
  });
  const state = State.for2d();
  state.depthTest = depthTest;
  state.depthMask = false;

  return new Mesh({ geometry, shader, state });
}

/**
 * setGlyphs
 *
 * Args:    mesh: a glyph mesh; glyphs: its new instances, GLYPH_FLOATS floats each
 * Purpose: the mesh's glyphs replaced, sent to the GPU at the next render (the live layer's,
 * written again when its bricks change)
 */
export function setGlyphs(mesh: Mesh<Geometry, Shader>, glyphs: Float32Array<ArrayBuffer>): void {
  mesh.geometry.getBuffer('aGlyph').data = glyphs;
  mesh.geometry.instanceCount = glyphs.length / GLYPH_FLOATS;
}
