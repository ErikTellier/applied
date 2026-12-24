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
// a brick not turned. A brick's look (docs/specs/shape-settings.md) adds one path: a rectangle
// whose look sets an outline (a pill, a parallelogram, a hexagon) is drawn from the distance to a
// rounded convex polygon of 4 or 6 vertices, worked out once a vertex as board.look.ts's outline()
// does, and any body's fill is drawn at the look's opacity, its border staying opaque. A brick's
// own shadow (docs/specs/shadow-and-image-fill.md) is drawn by a pass of its own after the bricks,
// from the bricks that have one alone (shadows.ts): in the bricks' pass it would need a larger quad
// for every brick, and would write its depth over the texts and the pictures it falls on. A box
// filled with a picture is left to the pictures' layer, which draws it whole with this shader.
import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, State } from 'pixi.js';
import { ALL_SIDES } from '@applied/contracts/style-more';
import { clippedFragment, clippedVertex, clipResources } from './clips-glsl.js';
import { DEPTH_GLSL } from './depth.js';
import {
  ANGLE_OFFSET,
  BORDER_HALVES_MASK,
  FILL_OFFSET,
  INSTANCE_BYTES,
  LOOK_OFFSET,
  OWN_SHADOW_FLAG,
  PICTURE_FLAG,
  SHADOW_OFFSET,
} from './gpu-layout.js';
import { SPREAD_ZERO } from './effect-kinds.js';
import { boardPaints, PALETTES_GLSL } from './palette-glsl.js';
import { STYLES_GLSL } from './styles-glsl.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The vertex shader. The mesh's transform holds the view: the chunk's origin moved and scaled
// (worked out in JavaScript's doubles, so it stays small and precise), the instances being
// relative to that origin. The quad is the brick widened by a pixel all round, so its smoothed
// edge is drawn whole; a tiny brick's quad is its size, one pixel at least. GLSL ES 3.00 (WebGL 2,
// which the engine requires), for the flat varyings and the integer operations.
// The same source makes three programs (docs/specs/shadow-and-image-fill.md), so a shadow and a
// picture follow a brick's outline to the bit: the bricks' own, with no define; the shadows', with
// SHADOW_PASS, whose quad is the brick widened by its shadow's reach; and the boxes' filled with a
// picture, with PICTURE_FILL. The bricks' own holds none of the others' work: a million bricks pay
// nothing for the shadows they do not have. STYLED adds to any of them what a brick's style says past
// its columns (docs/specs/inspector-looks.md): its fills, its corners and sides one by one, its flip,
// read from the table of the styles (styles-glsl.ts). The effects (step 2 of the same spec) are drawn
// from the same source too, each pass from a list of instances of its own (GATHERED, effects.ts), a
// style with them: the drop shadows' (SHADOW_PASS), the inner shadows' (INNER_PASS), the softened
// bodies' (SOFT_PASS) and the boxes' that blur what lies behind them (GLASS_PASS)
// A group of a database (`grouped`; docs/specs/database-diagram.md, step DB6), told here as a comment inside
// the shader is sent with the first script: a frame with the mark of an own shadow, which no frame has. Its
// ground and its line are pale shades of its colour over the board's own white (PAPER, BOARD_BACKGROUND),
// whatever its page's background.
const VERTEX = /* glsl */ `
in vec2 aPosition;
in vec4 aRect;
in vec4 aFill;
// Each brick's angle, a uint16 of 65536 a turn, clockwise on the screen (docs/specs/rotation.md),
// then its sizes: its border's width in half units, and a byte kept for its text's size
// (docs/specs/free-values.md), both normalised
in vec2 aAngle;
// Each brick's rank, its order (docs/specs/stacking-order.md)
in float aRank;
#define RANK aRank
// Each brick's look (docs/specs/shape-settings.md, free-values.md), its uint32's two halves
// normalised, the lock in bit 30
in vec2 aLook;
#ifdef GATHERED
// The shadow, as board.brick.ts packs it: its two offsets (signed bytes), its blur and
// its colour (docs/specs/shadow-and-image-fill.md), normalised; the blur alone in the other passes
in vec4 aShadow;
#endif
#ifdef STYLED
// Its style's place in the table
in float aStyled;
#endif
#ifdef PICTURE_FILL
// The picture's average colour, and the share of it a box's sides span: past 1, it is contained
in vec4 aAverage;
in vec2 aSpan;
#endif

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

${PALETTES_GLSL}

#ifdef STYLED
${STYLES_GLSL}
flat out highp float vStyled;
// Its four corners' radii as drawn, below 0 when its look's one says them all
flat out vec4 vCorners;
// The four radii its sides stop at, whatever says them, and the sides drawn, as bits
flat out vec4 vRounds;
flat out float vSides;
#endif

out vec2 vLocal;
flat out vec2 vHalf;
flat out float vScale;
flat out vec3 vFill;
flat out vec4 vInk;
flat out float vBorder;
flat out float vDashed;
flat out float vShape;
flat out float vCoverage;
// An outlined rectangle's polygon, its corners already moved in by its radius (6 vertices, the
// last repeated for 4), in the brick's own frame from its centre
flat out vec4 vPoly0;
flat out vec4 vPoly1;
flat out vec4 vPoly2;
// Whether the brick is drawn from that polygon (1) or not (0), its corners' radius, and its
// fill's opacity
flat out vec3 vLook;
#ifdef GATHERED
// The shadow's offset and blur, in board units, its colour, its spread, and how far the brick's own
// edge is softened (docs/specs/inspector-looks.md, item 11)
flat out vec3 vShadow;
flat out vec4 vShade;
flat out float vSpread;
flat out float vSoft;
#endif
#ifdef PICTURE_FILL
out vec2 vUv;
flat out vec2 vSpan;
flat out vec3 vAverage;
// The look's opacity, the picture's as well as the fill's
flat out float vOpacity;
#endif

// The look's values, as board.look.ts holds them
const float SLANTS[5] = float[5](0.0, 0.15, 0.3, -0.15, -0.3);
const float POINTS[4] = float[4](0.0, 0.15, 0.25, 0.5);
const float OPACITIES[4] = float[4](1.0, 0.75, 0.5, 0.25);
const float CORNER_RADII[3] = float[3](8.0, 0.0, 16.0);

// The unit normal of the edge a → b pointing towards the centre, the origin; none for an edge of
// no length
vec2 inwardNormal(vec2 a, vec2 b) {
  vec2 e = b - a;
  float l = length(e);

  if (l == 0.0) {
    return vec2(0.0);
  }

  vec2 n = vec2(-e.y, e.x) / l;
  return dot(n, -a) >= 0.0 ? n : -n;
}

// A look's values, as board.look.ts's lookValues() reads them from its two halves: the corners'
// radius (-1 for a pill), the slant and the points as shares of the height, the fill's opacity.
// A look whose bit 31 is set holds its values (docs/specs/free-values.md); a smaller one indexes
// the presets of before (docs/specs/shape-settings.md). Its figure (docs/specs/more-shapes.md), in a
// free look's bits 27 to 30, 0 for none
void lookValues(int lo, int hi, out float radius, out float share, out float points, out float opacity, out int figure) {
  figure = 0;

  if ((hi & 0x8000) != 0) {
    figure = (hi >> 11) & 15;
    int look = lo | ((hi & 0x7ff) << 16);
    int corners = look & 127;
    radius = corners == 64 ? -1.0 : float(corners);
    share = float(((look >> 7) & 127) - 40) / 100.0;
    points = float((look >> 14) & 63) / 100.0;
    opacity = float(100 - ((look >> 20) & 127)) / 100.0;
    return;
  }

  int corners = lo & 3;
  radius = corners == 3 ? -1.0 : CORNER_RADII[corners];
  share = SLANTS[min((lo >> 2) & 7, 4)];
  points = POINTS[(lo >> 5) & 3];
  opacity = OPACITIES[(lo >> 7) & 3];
}

// An outlined rectangle's polygon and radius, step by step as board.look.ts's outline() and
// shrunk() work them out, the box centred on the origin: run for the few bricks with an outline.
// A triangle (docs/specs/more-shapes.md) is its apex at the top's middle and the bottom's corners,
// its slant and points unused; its three vertices are padded to six with the last
void outlineOf(float corner, float share, float pointed, int figure, vec2 size, out vec2 region[6], out float radius) {
  float w = size.x;
  float h = size.y;
  share = figure == 0 ? share : 0.0;
  float lean = min(abs(share) * h, w / 2.0);
  float wide = w - lean;
  float deep = figure == 0 ? min(pointed * h, wide / 2.0) : 0.0;
  vec2 v[6];
  int n = figure == 1 ? 3 : (deep > 0.0 ? 6 : 4);

  if (n == 3) {
    v = vec2[6](vec2(w / 2.0, 0.0), vec2(w, h), vec2(0.0, h), vec2(0.0, h), vec2(0.0, h), vec2(0.0, h));
  } else if (n == 6) {
    v = vec2[6](
      vec2(deep, 0.0),
      vec2(wide - deep, 0.0),
      vec2(wide, h / 2.0),
      vec2(wide - deep, h),
      vec2(deep, h),
      vec2(0.0, h / 2.0)
    );
  } else {
    v = vec2[6](vec2(0.0), vec2(wide, 0.0), vec2(wide, h), vec2(0.0, h), vec2(0.0, h), vec2(0.0, h));
  }

  float inradius = 1e9;

  for (int i = 0; i < 6; i++) {
    // A positive slant moves the top right, a negative one the bottom
    float shift = share > 0.0 ? lean * (1.0 - v[i].y / h) : (share < 0.0 ? lean * v[i].y / h : 0.0);
    v[i] = vec2(v[i].x + shift, v[i].y) - size * 0.5;
  }

  for (int i = 0; i < 6; i++) {
    if (i >= n) {
      break;
    }

    vec2 a = v[i];
    vec2 b = v[(i + 1) % n];
    vec2 e = b - a;
    float l = length(e);
    inradius = min(inradius, l == 0.0 ? length(a) : abs(a.x * e.y - a.y * e.x) / l);
  }

  float wanted = corner < 0.0 ? min(wide, h) / 2.0 : corner;
  radius = max(0.0, min(wanted, inradius));

  // The polygon moved in by the radius: clipped by each edge's line moved in (Sutherland–Hodgman).
  // A radius at the inradius (a pill's) leaves a segment whose points lie on the next lines, which
  // float32 puts a bit either side: a point within near (a share of the box's extent, larger than
  // outline()'s float64 one) of a line is kept as it is, and points that close are one
  float near = 1e-4 * max(w, h);
  vec2 kept[12];
  int count = n;

  for (int i = 0; i < 6; i++) {
    kept[i] = v[i];
  }

  if (radius > 0.0) {
    for (int e = 0; e < 6; e++) {
      if (e >= n) {
        break;
      }

      vec2 a = v[e];
      vec2 b = v[(e + 1) % n];

      // An edge of no length (a hexagon whose top is all point) bounds nothing
      if (a == b) {
        continue;
      }

      vec2 normal = inwardNormal(a, b);
      float offset = dot(normal, a) + radius;
      vec2 next[12];
      int k = 0;

      for (int i = 0; i < 12; i++) {
        if (i >= count) {
          break;
        }

        vec2 p = kept[i];
        vec2 q = kept[(i + 1) % count];
        float dp = dot(normal, p) - offset;
        float dq = dot(normal, q) - offset;

        if (dp >= -near && k < 12) {
          next[k] = p;
          k++;
        }

        // Cut where the edge crosses the line itself, between a point kept and one left out
        if ((dp >= -near) != (dq >= -near) && k < 12) {
          next[k] = p + (q - p) * clamp(dp / (dp - dq), 0.0, 1.0);
          k++;
        }
      }

      kept = next;
      count = k;
    }
  }

  // The points within near of the one before dropped, the last against the first too
  vec2 distinct[12];
  int d = 0;

  for (int i = 0; i < 12; i++) {
    if (i >= count) {
      break;
    }

    vec2 gap = d == 0 ? vec2(1e9) : abs(kept[i] - distinct[d - 1]);

    if (max(gap.x, gap.y) > near) {
      distinct[d] = kept[i];
      d++;
    }
  }

  for (int i = 0; i < 12; i++) {
    vec2 gap = abs(distinct[0] - distinct[max(d - 1, 0)]);

    if (d <= 1 || max(gap.x, gap.y) > near) {
      break;
    }

    d--;
  }

  kept = distinct;
  count = d;

  // Held to a point at the centre when nothing is left
  if (count == 0) {
    kept[0] = vec2(0.0);
    count = 1;
  }

  for (int i = 0; i < 6; i++) {
    region[i] = kept[min(i, min(count, n) - 1)];
  }
}

// How far a note's shadow reaches past its box, in board units (the deeper layer's offset and blur)
const float SHADOW_REACH = 20.0;
const vec3 PAPER = vec3(248.0, 249.0, 250.0) / 255.0;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // Screen pixels per board unit
  float scale = length(model[0].xy);
  vec2 sizePixels = aRect.zw * scale;
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  bool tiny = min(sizePixels.x, sizePixels.y) < 2.0;
  int style = int(aFill.a * 255.0 + 0.5);
  int lettering = int(aFill.b * 255.0 + 0.5);
  // A frame (docs/specs/frames.md, its lettering's bit 6) is a box of square corners unless its look
  // gives it some
  bool frame = (lettering & 64) != 0;
  // A page card (docs/specs/page-cards-tile.md) is drawn apart's last shape (bits 3): its box is a
  // rectangle's, its icon and texts drawn over it (board-portals.ts)
  bool card = (lettering & 128) != 0 && ((style >> 5) & 3) == 3;
  int shape = frame ? 4 : card ? 0 : (style >> 5) & 3;
  // The border's byte: its width, then its marks (gpu-layout.ts)
  int border = int(aAngle.y * 65535.0 + 0.5);
#ifdef GATHERED
  // A picture, drawn apart, is a box of square corners, as a frame
  bool picture = !card && (lettering & 128) != 0 && ((style >> 5) & 3) == 1;
  shape = picture ? 4 : shape;
  vec4 packed_ = floor(aShadow * 255.0 + 0.5);
  vec2 drop = packed_.xy - 256.0 * step(128.0, packed_.xy);
  vShadow = vec3(drop, packed_.z);
#ifdef SOFT_PASS
  vSoft = packed_.z;
  vShade = vec4(0.0);
  vSpread = 0.0;
#else
  // In the bytes a shadow has no use for (effects.ts): the fill's, the colour's and the text's size
  vSoft = float((border >> 8) & 255);
  vShade = paintAt(COLOR_ROW, int(packed_.w));
  vShade.a *= floor(aFill.g * 255.0 + 0.5) / 100.0;
  vSpread = floor(aFill.r * 255.0 + 0.5) - ${SPREAD_ZERO.toFixed(1)};
#endif
  // How far the shadow shows past the brick's outline, or within it
  vec2 thrown = packed_.z + abs(drop) + max(vSpread, 0.0);
#ifdef SHADOW_PASS
  // The quad holds the shadow: its blur on every side, its offsets, its spread
  vec2 margin = 2.0 / scale + 2.0 * thrown;
#else
  vec2 margin = vec2(2.0 / scale + 2.0 * vSoft);
#endif
#else
  // A note with a shadow of its own has no fixed one (docs/specs/shadow-and-image-fill.md)
  bool own = (border & ${String(OWN_SHADOW_FLAG)}) != 0;
  // A note's quad holds its shadow too
  float margin = 2.0 / scale + (shape == 2 && !own ? 2.0 * SHADOW_REACH : 0.0);
#endif
  vec2 quad = tiny ? max(sizePixels, 1.0) / scale : aRect.zw + margin;
  // The quad's corner in the brick's own frame, then turned about its centre (y points down, so
  // a positive angle turns clockwise on the screen); an angle of 0 leaves it where it was
  vec2 offset = (aPosition - 0.5) * quad;
  float turn = aAngle.x * (65535.0 / 65536.0) * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  vec2 corner = centre + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(corner, 1.0)).xy,
#ifdef SHADOW_PASS
    // Half a rank in front of its brick, as its text: over what lies under the brick, under what
    // lies over it
    textDepth(RANK),
#elif defined(INNER_PASS)
    // Over its brick's body, under its text
    effectDepth(RANK),
#else
    brickDepth(RANK),
#endif
    1.0
  );

  // The look: an outline for a rectangle, or a frame's corners, an opacity for every body
  float rounding;
  float share;
  float pointed;
  float opacity;
  int figure;
  // The look's two halves
  lookValues(
    int(aLook.x * 65535.0 + 0.5),
    int(aLook.y * 65535.0 + 0.5),
    rounding,
    share,
    pointed,
    opacity,
    figure
  );
  vec2 region[6] = vec2[6](vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0));
  float radius = 0.0;
  bool outlined = (shape == 0 || shape == 4) && (rounding != 8.0 || share != 0.0 || pointed != 0.0 || figure != 0);
#ifndef GATHERED
  bool grouped = shape == 4 && own;
  outlined = outlined || grouped;
#endif
  // A frame's radius of 0 stands for 8, its square corners being the default (board.look.ts,
  // frameRadius)
  rounding = shape == 4 && rounding == 0.0 ? 8.0 : rounding;

  // A star (docs/specs/more-shapes.md) is no convex polygon: the fragment stage draws it from the
  // half size of the star its radius rounds, as board.look.ts's outline() holds the radius
  bool starred = outlined && figure == 2;
  // A cross: its two bars' half sizes, each moved in by the radius (a sixth of the shorter side
  // at most), as outline() holds them
  bool crossed = outlined && figure == 3;
  // An arrow, a callout, a document, a cylinder, a cloud: the half size of its box shrunk by the
  // radius (none for the curved ones), and the figure, for the fragment stage's polygon
  bool drawn = outlined && figure >= 4;

  if (drawn) {
    float least = min(aRect.z, aRect.w);
    float most = figure < 6 ? least / 6.0 : 0.0;
    radius = clamp(rounding < 0.0 ? least / 2.0 : rounding, 0.0, most);
    region[0] = aRect.zw * 0.5 - radius;
    region[1] = vec2(float(figure), 0.0);
  } else if (crossed) {
    float least = min(aRect.z, aRect.w);
    radius = clamp(rounding < 0.0 ? least / 2.0 : rounding, 0.0, least / 6.0);
    region[0] = vec2(aRect.z * 0.5 - radius, aRect.w / 6.0 - radius);
    region[1] = vec2(aRect.z / 6.0 - radius, aRect.w * 0.5 - radius);
  } else if (starred) {
    float least = min(aRect.z, aRect.w);
    radius = clamp(rounding < 0.0 ? least / 2.0 : rounding, 0.0, least / 4.0);
    region[0] = aRect.zw * 0.5 - radius;
  } else if (outlined) {
    outlineOf(rounding, share, pointed, figure, aRect.zw, region, radius);
  }

#ifdef STYLED
  vStyled = aStyled;
  vec4 marks = styleTexel(int(aStyled + 0.5), 1);
  vCorners = vec4(-1.0);
  vSides = ${ALL_SIDES.toFixed(1)};
  bool plain = shape == 4 || (shape == 0 && share == 0.0 && pointed == 0.0 && figure == 0);
  // Mirrored in its own frame: the fragment stage draws every part of it from there. A note and a
  // frame are not flipped
  vec2 mirror = shape == 2 || shape == 4
    ? vec2(1.0)
    : 1.0 - 2.0 * vec2(float(int(marks.y) & 1), float((int(marks.y) >> 1) & 1));
#ifdef GATHERED
  // The light does not turn round with it: its shadow falls where it did
  vShadow.xy *= mirror;
#endif

  if (plain) {
    vec4 asked = styleTexel(int(aStyled + 0.5), 0);
    vRounds = vec4(outlined ? radius : shape == 4 ? 0.0 : min(8.0, min(aRect.z, aRect.w) * 0.5));
    vSides = marks.x;

    // As cornersIn (board.corners.ts): shrunk together when two do not fit along a side
    if (asked.x >= 0.0) {
      vec4 along = asked + asked.yzwx;
      vec4 fits = aRect.zwzw / max(along, vec4(1e-6));
      vCorners = asked * min(1.0, min(min(fits.x, fits.y), min(fits.z, fits.w)));
      vRounds = vCorners;
    }
  }
#else
  const vec2 mirror = vec2(1.0);
#endif

  vPoly0 = vec4(region[0], region[1]);
  vPoly1 = vec4(region[2], region[3]);
  vPoly2 = vec4(region[4], region[5]);
  // The fill's own opacity (docs/specs/free-values.md) times the look's
  vec4 fillPaint = paintAt(FILL_ROW, int(aFill.r * 255.0 + 0.5));
  vLook = vec3(
    drawn ? 4.0 : (crossed ? 3.0 : (starred ? 2.0 : (outlined ? 1.0 : 0.0))),
    radius,
    opacity * fillPaint.a
  );

#ifdef SHADOW_PASS
  // Only a box has a shadow: not a free text, a stroke nor an icon (board-icons.ts draws its own),
  // nor a brick without one or too small to tell
  if (tiny || max(thrown.x, thrown.y) * scale < 0.5 || (lettering & 32) != 0 || ((lettering & 128) != 0 && !card && !picture)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
#elif defined(INNER_PASS)
  if (tiny || max(thrown.x, thrown.y) * scale < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
#elif defined(GATHERED)
  // The bodies these passes draw are chosen when they are gathered (effects.ts)
#elif defined(PICTURE_FILL)
  vSpan = aSpan;
  vUv = offset * mirror / aRect.zw * aSpan + 0.5;
#ifdef STYLED
  // Its crop: a share of the way from the picture's start to its end, what the box spans left out
  vec4 crop = styleTexel(int(aStyled + 0.5), 2);

  if (crop.w > 0.5) {
    vUv += (crop.xy - 0.5) * (1.0 - aSpan);
  }
#endif
  vAverage = aAverage.rgb;
  vOpacity = opacity;
#elif !defined(STYLED_ONLY)
  // A free text (docs/specs/free-text.md, its lettering's bit 5) has no body, and a stroke
  // (docs/specs/pencil.md, bit 7), a picture or an icon is drawn apart (board-strokes.ts): its quad
  // is put out of the clip space, so no fragment is drawn and no branch is added per pixel. So is a
  // box filled with a picture, which the pictures' layer draws whole (board-images.ts)
  if (((lettering & 160) != 0 && !card) || (border & ${String(PICTURE_FLAG)}) != 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
#endif

  vLocal = offset * mirror;
  vHalf = aRect.zw * 0.5;
  vScale = scale;
  // The fill's and the colour's paints, the theme's or the board's own
  vFill = fillPaint.rgb;
  vInk = paintAt(COLOR_ROW, int(aFill.g * 255.0 + 0.5));
#ifndef GATHERED
  if (grouped) {
    vFill = mix(PAPER, vInk.rgb, 0.05);
    vInk = vec4(mix(PAPER, vInk.rgb, 0.24), 1.0);
    vLook.z = 1.0;
  }
#endif
  vBorder = float(border & ${String(BORDER_HALVES_MASK)}) * 0.5;
  vDashed = float((style >> 2) & 1);
#ifdef GATHERED
  vShape = float(shape);
#else
  // A note without the fixed shadow, as 2.4: a note for all the rest
  vShape = own && !grouped ? 2.4 : float(shape);
#endif
  // The share of the pixel a tiny brick covers; -1 for a brick drawn with its shape
  vCoverage = tiny ? min(sizePixels.x, 1.0) * min(sizePixels.y, 1.0) : -1.0;
}
`;

/**
 * What the fragment shaders share: the brick's varyings and the distance to its outline, whatever
 * its shape and its look.
 */
export const OUTLINE_GLSL = /* glsl */ `
in vec2 vLocal;
flat in vec2 vHalf;
flat in float vScale;
flat in vec3 vFill;
flat in vec4 vInk;
flat in float vBorder;
flat in float vDashed;
flat in float vShape;
flat in float vCoverage;
flat in vec4 vPoly0;
flat in vec4 vPoly1;
flat in vec4 vPoly2;
flat in vec3 vLook;
#ifdef STYLED
flat in highp float vStyled;
flat in vec4 vCorners;
flat in vec4 vRounds;
flat in float vSides;
#endif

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

#ifdef STYLED
// The corners' places from the centre, the top left one first and clockwise
const vec2 CORNERS[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));

// The signed distance from p to a box of half size h whose four corners have each its radius. One may
// be longer than half a side: a corner is round over its own square, wherever the centre lies
float corneredBox(vec2 p, vec2 h, vec4 radii) {
  vec2 q = abs(p) - h;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);

  for (int i = 0; i < 4; i++) {
    vec2 gap = h - p * CORNERS[i];
    float r = radii[i];

    if (gap.x < r && gap.y < r) {
      d = max(d, length(r - gap) - r);
    }
  }

  return d;
}
#endif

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

// The signed distance from p to the convex polygon of the six vertices (Inigo Quilez's polygon),
// an edge of no length (a repeated vertex) left out of the winding
float polygon(vec2 p) {
  vec2 v[6] = vec2[6](vPoly0.xy, vPoly0.zw, vPoly1.xy, vPoly1.zw, vPoly2.xy, vPoly2.zw);
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;

  for (int i = 0, j = 5; i < 6; j = i, i++) {
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);

    if (all(c) || all(not(c))) {
      s = -s;
    }
  }

  return s * sqrt(d);
}

// A five-point star's vertices fitted to the box of half size h centred on 0, as board.look.ts's
// starPoints(): its valleys at STAR_VALLEY of its points' reach, a point up
const float STAR_VALLEY = 0.381966011;
const float STAR_HALF_WIDTH = 0.951056516;
const float STAR_BELOW = 0.809016994;

// The signed distance from p to that star (docs/specs/more-shapes.md): its ten edges' nearest,
// inside by the crossings of a ray to the right
float star(vec2 p, vec2 h) {
  float d = 1e20;
  bool inside = false;
  vec2 previous = vec2(0.0);

  for (int i = 0; i <= 10; i++) {
    float angle = -1.57079633 + float(i) * 0.628318531;
    float reach = (i % 2 == 0) ? 1.0 : STAR_VALLEY;
    vec2 unit = vec2(cos(angle), sin(angle)) * reach;
    vec2 v = vec2(
      unit.x / STAR_HALF_WIDTH * h.x,
      ((unit.y + 1.0) / (1.0 + STAR_BELOW) * 2.0 - 1.0) * h.y
    );

    if (i > 0) {
      vec2 e = v - previous;
      vec2 w = p - previous;
      vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
      d = min(d, dot(b, b));

      if ((previous.y > p.y) != (v.y > p.y) && p.x < previous.x + (p.y - previous.y) * e.x / e.y) {
        inside = !inside;
      }
    }

    previous = v;
  }

  return (inside ? -1.0 : 1.0) * sqrt(d);
}

// The signed distance from p to a cross (docs/specs/more-shapes.md): its two bars' union, of half
// sizes across and down, centred on 0: exact outside, its inner corners sharp
float boxDistance(vec2 p, vec2 h) {
  vec2 q = abs(p) - h;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float crossShape(vec2 p, vec2 across, vec2 down) {
  return min(boxDistance(p, across), boxDistance(p, down));
}

// The figures drawn as one polygon (docs/specs/more-shapes.md), as board.look.ts's shapePoints()
// fits them to a box, here of half size h centred on 0: their vertex counts, and vertex i
const float WAVE_DEPTH = 0.08;
const int WAVE_STEPS = 24;
const int CAP_STEPS = 16;
const float CLOUD_BUMPS = 8.0;
const int CLOUD_STEPS = 48;
const float CLOUD_VALLEY = 0.82;

int figureCount(int figure) {
  return figure == 4 || figure == 5
    ? 7
    : figure == 6
    ? WAVE_STEPS + 3
    : figure == 7
    ? 2 * (CAP_STEPS + 1)
    : CLOUD_STEPS;
}

vec2 figureVertex(int figure, int i, vec2 h) {
  float x = -h.x;
  float y = -h.y;
  float w = 2.0 * h.x;
  float t = 2.0 * h.y;

  if (figure == 4) {
    float base = x + w - min(0.45 * w, 0.6 * t);
    vec2 v[7] = vec2[7](
      vec2(x, y + t * 0.25),
      vec2(base, y + t * 0.25),
      vec2(base, y),
      vec2(x + w, y + t * 0.5),
      vec2(base, y + t),
      vec2(base, y + t * 0.75),
      vec2(x, y + t * 0.75)
    );
    return v[i];
  }

  if (figure == 5) {
    float bottom = y + 0.8 * t;
    vec2 v[7] = vec2[7](
      vec2(x, y),
      vec2(x + w, y),
      vec2(x + w, bottom),
      vec2(x + 0.4 * w, bottom),
      vec2(x + 0.15 * w, y + t),
      vec2(x + 0.2 * w, bottom),
      vec2(x, bottom)
    );
    return v[i];
  }

  if (figure == 6) {
    if (i < 2) {
      return vec2(i == 0 ? x : x + w, y);
    }

    float u = 1.0 - float(i - 2) / float(WAVE_STEPS);
    return vec2(x + u * w, y + (1.0 - WAVE_DEPTH + WAVE_DEPTH * sin(6.28318531 * u)) * t);
  }

  if (figure == 7) {
    float cap = min(t / 6.0, w / 4.0);
    bool top = i <= CAP_STEPS;
    float angle = (top ? 3.14159265 : 0.0) + 3.14159265 * float(top ? i : i - CAP_STEPS - 1) / float(CAP_STEPS);
    return vec2(h.x * cos(angle), (top ? y + cap : y + t - cap) + cap * sin(angle));
  }

  float turn = 6.28318531 * float(i) / float(CLOUD_STEPS);
  float reach = CLOUD_VALLEY + (1.0 - CLOUD_VALLEY) * abs(cos(CLOUD_BUMPS * 0.5 * turn));
  float angle = turn - 1.57079633;
  return h * reach * vec2(cos(angle), sin(angle));
}

// The signed distance from p to a figure's polygon: its edges' nearest, inside by the crossings
float figurePolygon(vec2 p, int figure, vec2 h) {
  int n = figureCount(figure);
  float d = 1e20;
  bool inside = false;
  vec2 previous = figureVertex(figure, n - 1, h);

  for (int i = 0; i < 48; i++) {
    if (i >= n) {
      break;
    }

    vec2 v = figureVertex(figure, i, h);
    vec2 e = v - previous;
    vec2 w = p - previous;
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    d = min(d, dot(b, b));

    if ((previous.y > p.y) != (v.y > p.y) && p.x < previous.x + (p.y - previous.y) * e.x / e.y) {
      inside = !inside;
    }

    previous = v;
  }

  return (inside ? -1.0 : 1.0) * sqrt(d);
}

// The signed distance from p, in the brick's own frame, to its outline
float bodyDistance(vec2 p) {
#ifdef STYLED
  if (vCorners.x >= 0.0) {
    return corneredBox(p, vHalf, vCorners);
  }
#endif
  // A frame's corners are square (4, as the vertex shader gives it) unless its look rounds them
  float radius = vShape > 3.5 ? 0.0 : abs(vShape - 2.0) < 0.5 ? NOTE_RADIUS : RADIUS;
  // A diamond's corners rounded as a rectangle's, but a small one's by a quarter of its side
  return vLook.x > 3.5
    ? figurePolygon(p, int(vPoly0.z + 0.5), vPoly0.xy) - vLook.y
    : vLook.x > 2.5
    ? crossShape(p, vPoly0.xy, vPoly0.zw) - vLook.y
    : vLook.x > 1.5
    ? star(p, vPoly0.xy) - vLook.y
    : vLook.x > 0.5
    ? polygon(p) - vLook.y
    : abs(vShape - 1.0) < 0.5
    ? ellipse(p, vHalf)
    : abs(vShape - 3.0) < 0.5
    ? roundedDiamond(p, vHalf, min(RADIUS, 0.25 * min(vHalf.x, vHalf.y)))
    : roundedBox(p, vHalf, min(radius, min(vHalf.x, vHalf.y)));
}
`;

/**
 * What the styled bricks' fragment shaders share (docs/specs/inspector-looks.md), after OUTLINE_GLSL in a
 * program with STYLED: the share of a pixel within an edge, sharp or softened, and the inside a
 * border leaves when some of its sides are not drawn.
 */
export const SIDES_GLSL = /* glsl */ `
// The share inside an edge at the signed distance d: smoothed over a pixel, or over soft units on
// both sides of it
float within(float d, float soft) {
  return soft > 0.0
    ? 1.0 - smoothstep(-max(soft, 0.5 / vScale), max(soft, 0.5 / vScale), d)
    : clamp(0.5 - d * vScale, 0.0, 1.0);
}

// What the sides not drawn leave of the inside: where only some are, a pixel is past the border's
// inner edge of those beside it alone, and a rounded corner has a border when both its sides do;
// soft: how far the edges are softened, in board units
float sidedInner(vec2 p, float inner, float soft) {
  int sides = int(vSides + 0.5);
  float left = 1.0;
  bool round_ = false;

  for (int i = 0; i < 4; i++) {
    vec2 gap = vHalf - p * CORNERS[i];

    if (gap.x < vRounds[i] && gap.y < vRounds[i]) {
      // The sides a corner joins: the one before it, clockwise from the left, and its own
      bool both = (sides & (1 << ((i + 3) % 4))) != 0 && (sides & (1 << i)) != 0;
      left = both ? min(left, inner) : left;
      round_ = true;
    }
  }

  if (round_) {
    return left;
  }

  // From the top, the right, the bottom and the left edge
  vec4 gaps = vec4(vHalf.y + p.y, vHalf.x - p.x, vHalf.y - p.y, vHalf.x + p.x);

  for (int i = 0; i < 4; i++) {
    if ((sides & (1 << i)) != 0) {
      left = min(left, within(vBorder - gaps[i], soft));
    }
  }

  return left;
}
`;

/**
 * The fills of a style, one over another, after OUTLINE_GLSL in a program with STYLED, and after
 * pictureAt() in one with PICTURE_FILL.
 */
export const FILLS_GLSL = /* glsl */ `
${PALETTES_GLSL}
${STYLES_GLSL}

// A gradient's colour at a share of its way, premultiplied: mixed so, a stop seen through does not
// darken the way to it
vec4 gradientAt(int place, int texel, int count, float share) {
  vec4 before = styleTexel(place, texel + 1);
  vec4 after = before;

  for (int i = 1; i < count && after.x < share; i++) {
    before = after;
    after = styleTexel(place, texel + 1 + i);
  }

  float way = clamp((share - before.x) / max(after.x - before.x, 1e-5), 0.0, 1.0);
  vec4 from = paintAt(FILL_ROW, int(before.y + 0.5));
  vec4 to = paintAt(FILL_ROW, int(after.y + 0.5));
  float a = from.a * before.z;
  float b = to.a * after.z;
  return mix(vec4(from.rgb * a, a), vec4(to.rgb * b, b), way);
}

// What the style's fills, one over another, leave of the colour under them, premultiplied; at p, in
// the brick's own frame
vec4 styledOver(vec4 under, vec2 p) {
  int place = int(vStyled + 0.5);
  int count = int(styleTexel(place, 1).z + 0.5);
  vec4 body = under;

  for (int i = 0; i < count; i++) {
    int texel = STYLE_HEAD + i * FILL_TEXELS;
    vec4 fill = styleTexel(place, texel);
    int kind = int(fill.x + 0.5);
    vec4 over = vec4(0.0);

    if (kind == FILL_COLOUR) {
      vec4 paint = paintAt(FILL_ROW, int(fill.z + 0.5));
      float a = paint.a * fill.y;
      over = vec4(paint.rgb * a, a);
    } else if (kind == FILL_LINEAR) {
      // As CSS lays it: its line long enough for its ends to lie at the box's corners
      vec2 way = vec2(sin(fill.y), -cos(fill.y));
      float share = dot(p, way) / (2.0 * dot(abs(way), vHalf)) + 0.5;
      over = gradientAt(place, texel, int(fill.z + 0.5), share);
    } else if (kind == FILL_RADIAL) {
      over = gradientAt(place, texel, int(fill.z + 0.5), length(p / vHalf));
    } else {
#ifdef PICTURE_FILL
      over = pictureAt(fill.y);
#endif
    }

    body = over + body * (1.0 - over.a);
  }

  return body;
}
`;

// The bricks' fragment shader, its colours premultiplied, as PixiJS blends; with PICTURE_FILL, a
// box's whose fill holds a picture (docs/specs/shadow-and-image-fill.md): its texture, or its
// average colour with PICTURE_FLAT
const FRAGMENT = /* glsl */ `
${OUTLINE_GLSL}

#ifdef PICTURE_FILL
in vec2 vUv;
flat in vec2 vSpan;
flat in vec3 vAverage;
flat in float vOpacity;
#ifndef PICTURE_FLAT
uniform sampler2D uImage;
#endif

// The picture, premultiplied, at an opacity: whole and centred when it is contained (a span past 1),
// its sides then smoothed over a pixel
vec4 pictureAt(float opacity) {
#ifdef PICTURE_FLAT
  return vec4(vAverage, 1.0) * opacity;
#else
  vec2 edge = (0.5 - abs(vUv - 0.5)) * 2.0 * vHalf * vScale / vSpan + 0.5;
  vec2 within = mix(vec2(1.0), clamp(edge, 0.0, 1.0), step(1.0001, vSpan));
  return texture(uImage, clamp(vUv, 0.0, 1.0)) * opacity * within.x * within.y;
#endif
}

#endif

#ifdef STYLED
${FILLS_GLSL}
${SIDES_GLSL}
#endif

#ifdef PICTURE_FILL
// The box's fill, premultiplied: the picture over the fill's colour
vec4 pictured() {
  vec4 under = vec4(vFill, 1.0) * vLook.z;
#ifdef STYLED
  // Among the fills, at its own opacity, rather than under them all
  if (styleTexel(int(vStyled + 0.5), 1).w > 0.5) {
    return under;
  }
#endif
  vec4 picture = pictureAt(vOpacity);
  return picture + under * (1.0 - picture.a);
}
#endif

#ifdef STYLED
#endif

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
#ifdef STYLED
#ifdef PICTURE_FILL
    finalColor = styledOver(pictured(), vec2(0.0)) * vCoverage;
#else
    finalColor = styledOver(vec4(vFill, 1.0) * vLook.z, vec2(0.0)) * vCoverage;
#endif
#elif defined(PICTURE_FILL)
    finalColor = vec4(vAverage, 1.0) * vCoverage * vOpacity;
#else
    finalColor = vec4(vFill * vCoverage, vCoverage) * vLook.z;
#endif
    return;
  }

  bool ellipseShape = abs(vShape - 1.0) < 0.5;
  // A note with a shadow of its own (2.4, as the vertex shader gives it) has no fixed one
  bool note = abs(vShape - 2.0) < 0.2;
  bool diamondShape = abs(vShape - 3.0) < 0.5;
  float d = bodyDistance(vLocal);
  // The share of the pixel inside the brick, and inside its border's inner edge
  float outer = clamp(0.5 - d * vScale, 0.0, 1.0);
  float inner = clamp(0.5 - (d + vBorder) * vScale, 0.0, 1.0);
#ifdef STYLED
  if (vSides < ${(ALL_SIDES - 0.5).toFixed(1)}) {
    inner = min(outer, sidedInner(vLocal, inner, 0.0));
  }
#endif

  // A cylinder's top rim, its front half, drawn as its border (docs/specs/more-shapes.md)
  if (vLook.x > 3.5 && int(vPoly0.z + 0.5) == 7) {
    float cap = min(vHalf.y / 3.0, vHalf.x / 2.0);
    vec2 rim = vLocal - vec2(0.0, -vHalf.y + cap);

    if (rim.y > 0.0) {
      float line = abs(ellipse(rim, vec2(vHalf.x, cap))) - vBorder * 0.5;
      inner = min(inner, clamp(0.5 + line * vScale, 0.0, 1.0));
    }
  }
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
#ifdef STYLED
      // A side not drawn is never the nearest
      int sides = int(vSides + 0.5);
      gap.y += (sides & (vLocal.y < 0.0 ? 1 : 4)) != 0 ? 0.0 : 1e6;
      gap.x += (sides & (vLocal.x < 0.0 ? 8 : 2)) != 0 ? 0.0 : 1e6;
#endif
      float along = gap.x < gap.y ? vLocal.y : vLocal.x;
      dash = step(mod(along, PERIOD), DASH);
    }

    // Smaller than two pixels, the dashes blend into their mean rather than shimmer
    on = mix(DASH / PERIOD, dash, clamp(DASH * vScale * 0.5 - 0.5, 0.0, 1.0));
  }

  // The brick over its shadow, along its smoothed edge, its fill at its opacity, its border opaque
  float inked = ring * on * vInk.a;
#ifdef STYLED
#ifdef PICTURE_FILL
  vec4 body = styledOver(pictured(), vLocal);
#else
  vec4 body = styledOver(vec4(vFill, 1.0) * vLook.z, vLocal);
#endif
  body = body * (inner + ring * (1.0 - on)) + vec4(vInk.rgb * inked, inked);
  finalColor = body + vec4(SHADOW * shade, shade) * (1.0 - outer);
#elif defined(PICTURE_FILL)
  finalColor = pictured() * (inner + ring * (1.0 - on)) + vec4(vInk.rgb * inked, inked);
#else
  float fill = (inner + ring * (1.0 - on)) * vLook.z;
  vec4 brick = vec4(vFill * fill + vInk.rgb * inked, fill + inked);
  finalColor = brick + vec4(SHADOW * shade, shade) * (1.0 - outer);
#endif

  // Where nothing shows (a fill at 0 %, as a frame that only arranges its bricks), no depth either:
  // it would hide what is drawn after it and lies under it, a shadow or a live brick
  if (finalColor.a < 0.5 / 255.0) {
    discard;
  }
}
`;

// A program's source: its version and its defines, then the shared text
function source(text: string, ...defines: string[]): string {
  const whole = ['#version 300 es', ...defines.map((name) => `#define ${name}`), text].join('\n');
  // Cut to the frames that clip the brick (docs/specs/layouts-without-limits.md, step 3)
  return text === VERTEX ? clippedVertex(whole) : clippedFragment(whole);
}

/**
 * effectProgram
 *
 * Args:    fragment: a fragment shader over OUTLINE_GLSL (board-effects.ts); defines: its pass
 *          (SHADOW_PASS, INNER_PASS, SOFT_PASS or GLASS_PASS), and what its own text asks for
 * Returns: the program drawing a list of gathered instances (effects.ts) with it, its vertex stage
 *          the bricks' own, so an effect follows its brick's outline
 */
export function effectProgram(fragment: string, ...defines: string[]): GlProgram {
  return GlProgram.from({
    vertex: source(VERTEX, 'STYLED', 'GATHERED', ...defines),
    fragment: source(fragment, 'STYLED', ...defines),
  });
}

/**
 * BricksKit
 *
 * Usage:  what every chunk's mesh shares: the bricks' program and the quad's buffers.
 */
export interface BricksKit {
  program: GlProgram;
  corners: Buffer;
  triangles: Buffer;
  /** One zero, read by every brick of a chunk that no frame holds any of (createChunkMesh). */
  unheld: Buffer;
}

/** The bytes of a live brick: a chunk's instance (its angle last), its rank (float32), its order,
 * then the slot of the frame it is drawn within (float32, clips.ts). */
export const LIVE_INSTANCE_BYTES = INSTANCE_BYTES + 8;

/** Where the slot of its frame lies in a live brick's instance. */
export const CLIP_OFFSET = INSTANCE_BYTES + 4;

// More instances than a draw ever has: an attribute that moves on every so many stays on its first
// value
const ONCE_A_DRAW = 0x3fffffff;

/**
 * createBricksKit
 *
 * Returns: the shader and the quad, built once for the whole board
 */
export function createBricksKit(): BricksKit {
  return {
    program: GlProgram.from({ vertex: source(VERTEX), fragment: source(FRAGMENT) }),
    corners: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
    triangles: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    unheld: new Buffer({ data: new Float32Array(1), usage: BufferUsage.VERTEX }),
  };
}

/**
 * pictureFillProgram
 *
 * Args:    flat: whether the box shows its picture's average colour rather than its texture
 * Returns: the program drawing a box filled with a picture (docs/specs/shadow-and-image-fill.md):
 *          the bricks' own, its fill a picture over its colour
 * Purpose: the pictures' layer (board-images.ts) draws those boxes whole, outline, border and
 * dashes included
 */
export function pictureFillProgram(flat: boolean): GlProgram {
  return GlProgram.from({
    vertex: source(VERTEX, 'STYLED', 'PICTURE_FILL'),
    fragment: source(FRAGMENT, 'STYLED', 'PICTURE_FILL', ...(flat ? ['PICTURE_FLAT'] : [])),
  });
}

/**
 * styledProgram
 *
 * Args:    solid: whether it draws the pixels that hide what is under them, or the others
 * Returns: the program drawing a brick with its style (docs/specs/inspector-looks.md): the bricks' own,
 *          with what the table of the styles says past its columns
 * Purpose: the styled layer (board-styled.ts) draws its bricks in these two goes
 */
export function styledProgram(solid: boolean): GlProgram {
  return GlProgram.from({
    vertex: source(VERTEX, 'STYLED', 'STYLED_ONLY'),
    fragment: source(FRAGMENT, 'STYLED', solid ? 'SOLID_PASS' : 'CLEAR_PASS'),
  });
}

/**
 * createChunkMesh
 *
 * Args:
 *   - kit:       the shared program and quad
 *   - instances: a chunk in the GPU layout
 *   - order:     its bricks' orders, their ranks (a buffer of its own beside the instances)
 *   - frames:    the slot of each brick's frame (ClipTable.chunkSlots), in a buffer of its own too;
 *                undefined when no frame holds any, which then costs nothing
 *
 * Returns: the chunk's mesh: one instanced draw of all its bricks, in their order, each writing
 * its rank to the depth buffer; its position and scale are the view's, set before each frame
 */
export function createChunkMesh(
  kit: BricksKit,
  instances: ArrayBuffer,
  order: Uint32Array,
  frames?: Float32Array<ArrayBuffer>,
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
        format: 'unorm16x2',
        stride: INSTANCE_BYTES,
        offset: ANGLE_OFFSET,
        instance: true,
      },
      aLook: {
        buffer,
        format: 'unorm16x2',
        stride: INSTANCE_BYTES,
        offset: LOOK_OFFSET,
        instance: true,
      },
      aRank: { buffer: ranks, format: 'float32', stride: 4, offset: 0, instance: true },
      aClip: {
        buffer: frames
          ? new Buffer({ data: frames, usage: BufferUsage.VERTEX | BufferUsage.STATIC })
          : kit.unheld,
        format: 'float32',
        stride: 4,
        offset: 0,
        instance: true,
        divisor: frames ? 1 : ONCE_A_DRAW,
      },
    },
    indexBuffer: kit.triangles,
    instanceCount: instances.byteLength / INSTANCE_BYTES,
  });

  const shader = new Shader({
    glProgram: kit.program,
    resources: { uPalette: boardPaints.source, ...clipResources() },
  });
  // Tested and written: each brick passes over the ones before it (depth.ts)
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;

  return new Mesh({ geometry, shader, state });
}

/**
 * destroyChunkMesh
 *
 * Args:    kit: the shared quad; mesh: a chunk's
 * Purpose: its buffers given back to the GPU, those it shares left
 */
export function destroyChunkMesh(kit: BricksKit, mesh: Mesh<Geometry, Shader>): void {
  const frames = mesh.geometry.getBuffer('aClip');
  mesh.geometry.getBuffer('aRect').destroy();
  mesh.geometry.getBuffer('aRank').destroy();

  if (frames !== kit.unheld) {
    frames.destroy();
  }

  mesh.destroy();
}

/**
 * liveGeometry
 *
 * Args:    kit: the shared quad; instances: bricks, LIVE_INSTANCE_BYTES each; count: how many are
 *          drawn; styled: whether each is followed by its style's place (a float32), as the
 *          effects' are (effects.ts)
 * Returns: the geometry drawing them, with the bricks' program or the effects'
 */
export function liveGeometry(
  kit: BricksKit,
  instances: Float32Array<ArrayBuffer>,
  count: number,
  styled = false,
): Geometry {
  const buffer = new Buffer({
    data: instances,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
  });
  const instanced = (
    format: 'float32x4' | 'unorm8x4' | 'unorm16x2' | 'float32',
    offset: number,
  ) => ({
    buffer,
    format,
    stride: LIVE_INSTANCE_BYTES + (styled ? 4 : 0),
    offset,
    instance: true,
  });

  return new Geometry({
    attributes: {
      aPosition: { buffer: kit.corners, format: 'float32x2' },
      aRect: instanced('float32x4', 0),
      aFill: instanced('unorm8x4', FILL_OFFSET),
      aAngle: instanced('unorm16x2', ANGLE_OFFSET),
      aLook: instanced('unorm16x2', LOOK_OFFSET),
      // Read by the shadows' program alone (board-effects.ts)
      aShadow: instanced('unorm8x4', SHADOW_OFFSET),
      aRank: instanced('float32', INSTANCE_BYTES),
      aClip: instanced('float32', CLIP_OFFSET),
      ...(styled ? { aStyled: instanced('float32', LIVE_INSTANCE_BYTES) } : {}),
    },
    indexBuffer: kit.triangles,
    instanceCount: count,
  });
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
  const geometry = liveGeometry(kit, instances, count);
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;

  return new Mesh({
    geometry,
    shader: new Shader({
      glProgram: kit.program,
      resources: { uPalette: boardPaints.source, ...clipResources() },
    }),
    state,
  });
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
