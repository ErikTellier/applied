// The texts drawn by instancing (docs/specs/brick.md, Front): a cell's glyphs, one quad each,
// drawn once a glyph by the GPU in one draw call. The atlas holds each glyph's signed distance
// field (brick-font.ts): the shader finds the outline where the field crosses SDF_EDGE and
// smooths it over one screen pixel, so a text is sharp at any zoom. The atlas has no mipmaps: an
// average of the field erodes thin strokes (an "i" vanished at 38 %). A glyph drawn smaller than
// its field is instead sampled at several points of the pixel, its outline pushed out a little,
// so a small text keeps every letter, without shimmer (docs/specs/text-sharpness.md). Each
// glyph sits just in front of its brick in the depth buffer and is tested against it
// (depth.ts): it shows where its brick is on top, and is hidden where a later brick covers it.
// Each glyph carries its brick's or its arrow's colour (docs/specs/diamond-and-colours.md) in its
// u0, whole steps of COLOR_STEP above the atlas's coordinate (text-glyphs.ts), and its atlas page in
// its v0, whole steps of PAGE_STEP (docs/specs/typography.md); a mesh draws it
// from the texts' shades, from the lines' colours, or in one colour of its own. The arrows' labels
// (docs/specs/arrow-text.md) are drawn by the same program in their lines' colours, over every
// brick as their arrows are: not depth-tested. A glyph of a turned brick (docs/specs/rotation.md)
// is turned about its brick's centre by the vertex shader. A frame's title is grown about its
// bottom-left corner as the zoom shrinks it, so it stays TITLE_MIN_PX high on the screen
// (docs/specs/text-sharpness.md); its glyphs carry that corner, its size and its frame's width
// in place of the turn (text-glyphs.ts, titleTurn).
import { TEXT_SIZES } from '@applied/contracts/brick';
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
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import { PAGE_PX } from './glyph-pages.js';
import { boardPaints, PALETTES_GLSL } from './palette-glsl.js';
import {
  COLOR_STEP,
  FILLS_INK,
  GLYPH_CLIP,
  GLYPH_FLOATS,
  GLYPH_RANK,
  LINES_FADE,
  LINES_INK,
  PAGE_STEP,
} from './text-glyphs.js';
import { TITLE_MAX_GROWTH, TITLE_MIN_PX } from './text-layout.js';
import {
  GROUND_ALPHA,
  GROUND_ROUND,
  MARK_EMPTY,
  MARK_GROUND,
  MARK_STEP,
  MARK_TICKED,
  SQUARE_LINE,
  SQUARE_ROUND,
  TICK,
  TICK_LINE,
} from './text-marks.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

const GLYPH_BYTES = GLYPH_FLOATS * 4;

// Wider on its page than the solid patch a rule samples (4 px), narrower than any letter's cell, its
// margins within it (12 px and more, brick-font.ts)
const SOLID_SPAN = 8 / PAGE_PX;

// The title sizes, for the vertex shader
const TEXT_SIZES_GLSL = TEXT_SIZES.map((size) => size.toFixed(1)).join(', ');

// A point of a checkbox's tick, for the fragment shader
const tickPoint = (at: 0 | 1 | 2): string =>
  `vec2(${TICK[at][0].toFixed(3)}, ${TICK[at][1].toFixed(3)})`;

const VERTEX = clippedVertex(/* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aGlyph;
in vec4 aUv;
in float aRank;
// The brick's centre and angle, in turns: the glyph turned about it (docs/specs/rotation.md)
in vec3 aTurn;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// Where a glyph's colour comes from: 0 the texts' shades, 1 the lines' colours, 2 uInk
uniform float uInkRow;
// Not named uColor, which PixiJS sets itself on a mesh, as a vec4
uniform vec3 uInk;
// The view's zoom, CSS pixels a board unit: a frame's title grows as it shrinks
uniform float uZoom;

const float TEXT_SIZES[8] = float[8](${TEXT_SIZES_GLSL});

${DEPTH_GLSL}

${PALETTES_GLSL}

out vec2 vUv;
flat out vec4 vInk;
// The atlas's page the glyph lies on
flat out float vPage;
// A square or a link's ground (text-marks.ts): where the point is from its middle, in board units, half its width
// and height, and which it is, 0 for a letter
out vec2 vAt;
flat out vec3 vMark;

void main() {
  // The colour's index, whole steps above u0 (which lies within the atlas, from 0 to 1)
  float color = floor(aUv.x / ${COLOR_STEP.toFixed(1)});
  // The page, whole steps above v0 (which lies within the page, from 0 to 1)
  vPage = floor(aUv.y / ${PAGE_STEP.toFixed(1)});
  vec4 uv = vec4(
    aUv.x - color * ${COLOR_STEP.toFixed(1)},
    aUv.y - vPage * ${PAGE_STEP.toFixed(1)},
    aUv.zw
  );
  // A text's colour or a line's, the theme's or the board's own (docs/specs/free-values.md)
  int index = int(color + 0.5);
  // A small table's fills and lines have steps of their own above the marks'
  int mark = index >= ${String(FILLS_INK)} ? 0 : index / ${String(MARK_STEP)};
  vMark = vec3(aGlyph.zw * 0.5, float(mark));
  vAt = (aPosition - 0.5) * aGlyph.zw;
  // A small table's fills and lines have their own rows of the palette (text-glyphs.ts, FILLS_INK)
  vInk = index >= ${String(LINES_INK)}
    ? paintAt(COLOR_ROW, index) * vec4(1.0, 1.0, 1.0, ${LINES_FADE.toFixed(2)})
    : index >= ${String(FILLS_INK)}
    ? paintAt(FILL_ROW, index)
    : uInkRow < 0.5
    ? paintAt(TEXT_ROW, index)
    : (uInkRow < 1.5 ? paintAt(COLOR_ROW, index) : vec4(uInk, 1.0));
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  vec4 box = aGlyph;

  // A rule, the solid patch stretched (no letter is as narrow on its page): thinner than a pixel it
  // would fall between two rows of the screen, so it is a pixel thick, and as much lighter
  if (mark == 0 && uv.z - uv.x < ${SOLID_SPAN.toFixed(6)} && box.w * uZoom < 1.0) {
    vInk.a *= max(box.w * uZoom, 0.5);
    box.y += (box.w - 1.0 / uZoom) * 0.5;
    box.w = 1.0 / uZoom;
  }

  // One that stands, between a small table's columns
  if (mark == 0 && uv.z - uv.x < ${SOLID_SPAN.toFixed(6)} && box.z * uZoom < 1.0) {
    vInk.a *= max(box.z * uZoom, 0.5);
    box.x += (box.z - 1.0 / uZoom) * 0.5;
    box.z = 1.0 / uZoom;
  }

  vec2 corner = box.xy + aPosition * box.zw;

  if (aTurn.z < -0.5) {
    // A frame's title: its size code and its frame's width packed as -(1 + code + 256 × width);
    // a code past the presets is a size of its own, in units (docs/specs/free-values.md)
    float packed = -aTurn.z - 1.0;
    float code = mod(packed, 256.0);
    float frameWidth = (packed - code) / 256.0;
    int index = int(code + 0.5);
    float shown = (index < 8 ? TEXT_SIZES[index & 7] : code) * uZoom;
    float growth = clamp(${TITLE_MIN_PX.toFixed(1)} / max(shown, 1e-6), 1.0, ${TITLE_MAX_GROWTH.toFixed(1)});

    // A glyph that would end past its frame's width once grown is not drawn
    if ((aGlyph.x + aGlyph.z - aTurn.x) * growth > frameWidth + 0.5) {
      corner = aTurn.xy;
    } else {
      corner = aTurn.xy + (corner - aTurn.xy) * growth;
    }
  } else {
    float turn = aTurn.z * 6.28318531;
    float c = cos(turn);
    float s = sin(turn);
    vec2 d = corner - aTurn.xy;
    corner = aTurn.xy + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  }
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
    aRank < 0.0 ? -1.0 : textDepth(aRank),
    1.0
  );
  vUv = mix(uv.xy, uv.zw, aPosition);
}
`);

// The field's value on the outline: 1 - SDF_CUTOFF (brick-font.ts)
const FRAGMENT = clippedFragment(/* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
flat in vec4 vInk;
flat in float vPage;

uniform mediump sampler2DArray uAtlas;

out vec4 finalColor;

const float SDF_EDGE = 0.75;

// The field's step a texel (its radius, SDF_RADIUS texels from saturated to the edge: 1/8)
const float FIELD_PER_TEXEL = 0.125;
// The curve of the outline's coverage: above 1, the edges lighter, as the browser draws them
const float TEXT_GAMMA = 1.55;

in vec2 vAt;
flat in vec3 vMark;

float fromLine(vec2 p, vec2 a, vec2 b) {
  vec2 along = b - a;
  return length(p - a - along * clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0));
}

// How much of a pixel a mark covers, that many board units wide
float markCoverage(float pixel) {
  bool ground = vMark.z < ${(MARK_GROUND + 0.5).toFixed(1)};
  float side = vMark.y * 2.0;
  float radius = side * (ground ? ${GROUND_ROUND.toFixed(3)} : ${SQUARE_ROUND.toFixed(3)});
  vec2 q = abs(vAt) - vMark.xy + radius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float inside = clamp(0.5 - d / pixel, 0.0, 1.0);

  if (ground) {
    return inside * ${GROUND_ALPHA.toFixed(3)};
  }

  if (vMark.z < ${(MARK_EMPTY + 0.5).toFixed(1)}) {
    float line = max(side * ${SQUARE_LINE.toFixed(3)}, pixel);
    return inside - clamp(0.5 - (d + line) / pixel, 0.0, 1.0);
  }

  // ${String(MARK_TICKED)}: ticked, the tick a hole
  vec2 at = vAt / side + 0.5;
  float tick = min(
    fromLine(at, ${tickPoint(0)}, ${tickPoint(1)}),
    fromLine(at, ${tickPoint(1)}, ${tickPoint(2)})
  );
  return inside * (1.0 - clamp(0.5 - (tick - ${(TICK_LINE / 2).toFixed(3)}) * side / pixel, 0.0, 1.0));
}

// The coverage of the outline at a point of the atlas, at the edge given, smoothed over smoothing
float coverageAt(vec2 uv, float edge, float smoothing) {
  return smoothstep(edge - smoothing, edge + smoothing, texture(uAtlas, vec3(uv, vPage)).r);
}

void main() {
  vec2 dx = dFdx(vUv);
  vec2 dy = dFdy(vUv);
  float pixel = max(length(vec2(dFdx(vAt.x), dFdy(vAt.x))), 1e-4);

  if (vMark.z > 0.5) {
    float marked = markCoverage(pixel) * vInk.a;

    if (marked <= 0.0) {
      discard;
    }

    finalColor = vec4(vInk.rgb * marked, marked);
    return;
  }

  // Atlas texels a screen pixel spans: above 1 the glyph is drawn smaller than its field
  float texels = max(length(dx), length(dy)) * float(textureSize(uAtlas, 0).x);
  // Half a screen pixel of the field, either side of the outline
  float smoothing = max(texels * FIELD_PER_TEXEL * 0.5, 1e-4);
  float coverage;

  if (texels <= 1.5) {
    coverage = coverageAt(vUv, SDF_EDGE, max(fwidth(texture(uAtlas, vec3(vUv, vPage)).r) * 0.5, 1e-4));
  } else {
    // Small: the outline pushed out by a tenth of a pixel, so stems thinner than a
    // pixel still show; the pixel sampled at four points of a rotated grid, eight when tiny
    float edge = SDF_EDGE - min(texels * FIELD_PER_TEXEL * 0.1, 0.1);
    float sharp = smoothing * 0.5;
    coverage = 0.25 * (
      coverageAt(vUv + dx * 0.125 + dy * 0.375, edge, sharp) +
      coverageAt(vUv - dx * 0.375 + dy * 0.125, edge, sharp) +
      coverageAt(vUv - dx * 0.125 - dy * 0.375, edge, sharp) +
      coverageAt(vUv + dx * 0.375 - dy * 0.125, edge, sharp)
    );

    if (texels > 6.0) {
      coverage = 0.5 * coverage + 0.125 * (
        coverageAt(vUv + dx * 0.375 + dy * 0.375, edge, sharp) +
        coverageAt(vUv - dx * 0.375 + dy * 0.375, edge, sharp) +
        coverageAt(vUv - dx * 0.375 - dy * 0.375, edge, sharp) +
        coverageAt(vUv + dx * 0.375 - dy * 0.375, edge, sharp)
      );
    }
  }

  if (coverage <= 0.0) {
    discard;
  }

  // The edge's coverage blended as the browser blends its texts' (its gamma): a text keeps its
  // weight when the browser takes it over (docs/specs/text-sharpness.md). A small text, sampled
  // over many texels a pixel, keeps its full coverage: it is thin enough already
  coverage = pow(coverage, mix(TEXT_GAMMA, 1.0, smoothstep(4.0, 8.0, texels)));
  float inked = coverage * vInk.a;
  finalColor = vec4(vInk.rgb * inked, inked);
}
`);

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
  /** The view's zoom, set at each frame (setGlyphsZoom). */
  zoom: UniformGroup;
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
    zoom: new UniformGroup({ uZoom: { value: 1, type: 'f32' } }),
  };
}

/**
 * setGlyphsZoom
 *
 * Args:    kit: the shared program; scale: the view's zoom
 * Purpose: the zoom every glyph mesh of the kit grows the frames' titles by
 */
export function setGlyphsZoom(kit: GlyphsKit, scale: number): void {
  kit.zoom.uniforms['uZoom'] = scale;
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
    uInkRow: { value: palette, type: 'f32' },
    uInk: { value: new Float32Array(colour), type: 'vec3<f32>' },
  });
}

/**
 * createGlyphMesh
 *
 * Args:    kit: the shared program and quad; atlas: the font's distance fields; glyphs: the instances,
 *          GLYPH_FLOATS floats each (text-glyphs.ts);  their rank that of their
 *          brick (OVER_ALL for a label drawn over everything), hidden where a later brick covers them
 * Returns: one instanced draw of the glyphs, in the chunk's coordinates, not writing depth
 */
export function createGlyphMesh(
  kit: GlyphsKit,
  atlas: TextureSource,
  glyphs: Float32Array<ArrayBuffer>,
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
      aClip: instance('float32', GLYPH_CLIP * 4),
    },
    indexBuffer: kit.triangles,
    instanceCount: glyphs.length / GLYPH_FLOATS,
  });
  const shader = new Shader({
    glProgram: kit.program,
    resources: {
      uAtlas: atlas,
      uSampler: atlas.style,
      uPalette: boardPaints.source,
      text: kit.colour,
      zoom: kit.zoom,
      ...clipResources(),
    },
  });
  const state = State.for2d();
  state.depthTest = true;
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
