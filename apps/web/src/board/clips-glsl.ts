// The clips as the shaders read them (docs/specs/layouts-without-limits.md, step 3): the table of
// the frames (clips.ts) in a float texture, and where the view is, shared by every program of the
// board. An instance holds the slot of the frame its brick is in, 0 for none; the vertex stage finds
// the first frame from there that clips, the fragment stage takes from what is drawn the part of the
// pixel outside its outline and those of the clips above it, MAX_CLIPS at most. So a chunk stays one
// draw call whatever clips its bricks, with no stencil nor scissor; a brick nothing clips pays one
// comparison a pixel, and toggling, moving or rounding a frame writes three texels. The slot's opacity,
// its frame's times those above it (docs/specs/inspector-looks.md, item 8), multiplies what is drawn
// within it. What is hidden lies
// in a slot whose sides are negative (clips.ts): its vertices are put out of the view. A slot's shift,
// its frames' scrolls in Play (docs/specs/variables-and-prefabs.md, item 37), moves the vertices of
// what is drawn within it once they are placed, in board units turned to clip space: no brick is
// written again to scroll a list.
import { BufferImageSource, UniformGroup } from 'pixi.js';
import type { View, Viewport } from './camera.js';
import { CLIP_CELL, CLIP_FLOATS, CLIP_ROW, ClipTable, MAX_CLIPS } from './clips.js';

// The texels of a slot
const TEXELS = CLIP_FLOATS / 4;

// What both stages read: the table, a texel of it by its place
const TABLE_GLSL = `uniform highp sampler2D uClips;
highp vec4 clipTexel(int slot, int part) {
  int at = (slot - 1) * ${String(TEXELS)} + part;
  return texelFetch(uClips, ivec2(at % ${String(CLIP_ROW * TEXELS)}, at / ${String(CLIP_ROW * TEXELS)}), 0);
}`;

/**
 * clippedVertex
 *
 * Args:    source: a vertex shader, whose instances or vertices have an `aClip`: the slot of the
 *          frame their brick is in and one, 0 for none
 * Returns: the same, telling the fragment stage the first clip above the brick
 */
export function clippedVertex(source: string): string {
  return `${withHeader(source, `in highp float aClip;\nflat out highp float vClip;\nflat out float vFade;\nuniform highp vec2 uClipDepths;\nuniform highp vec3 uClipPixels;\n${TABLE_GLSL}`)}
void main() {
  unclipped();
  vClip = 0.0;
  vFade = 1.0;
  int slot = int(aClip + 0.5);

  if (slot > 0) {
    vec4 frame = clipTexel(slot, 1);
    vClip = frame.z >= 0.0 ? float(slot) : frame.w;
    vFade = abs(frame.z) - 1.0;

    // Hidden, or held by a hidden frame: out of the view, so that not a pixel of it is asked
    if (frame.x < 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    } else {
      // Scrolled: board units to clip space, the canvas's half sides in device pixels
      highp vec2 shift = clipTexel(slot, 3).xy;

      if (shift.x != 0.0 || shift.y != 0.0) {
        gl_Position.xy += vec2(shift.x, -shift.y) * uClipPixels.z / uClipPixels.xy * gl_Position.w;
      }
    }
  }

  // Out of the part of the order drawn now (setDepths)
  if (gl_Position.z < uClipDepths.x || gl_Position.z >= uClipDepths.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
}
`;
}

/**
 * clippedFragment
 *
 * Args:    source: a fragment shader writing a premultiplied `finalColor`
 * Returns: the same, its colour cut to the clips of its brick, their edges smoothed over a pixel
 */
export function clippedFragment(source: string): string {
  return `${withHeader(
    source,
    `flat in highp float vClip;
flat in float vFade;
${TABLE_GLSL}
// The view's centre: its cell, and its place in it
uniform highp vec4 uClipCentre;
// The canvas's centre, and the pixels of a board unit, all in the device's pixels
uniform highp vec3 uClipPixels;

// The share of the pixel seen through the clips from a slot up
float clipShare(int slot) {
  highp vec2 at = vec2(gl_FragCoord.x - uClipPixels.x, uClipPixels.y - gl_FragCoord.y) / uClipPixels.z;
  float share = 1.0;

  for (int i = 0; i < ${String(MAX_CLIPS)} && slot > 0; i++) {
    highp vec4 place = clipTexel(slot, 0);
    highp vec4 frame = clipTexel(slot, 1);
    highp vec2 corner = (place.xy - uClipCentre.xy) * ${CLIP_CELL.toFixed(1)} + (place.zw - uClipCentre.zw);
    highp vec2 from = at - corner - frame.xy * 0.5;
    highp vec2 q = abs(from) - frame.xy * 0.5;
    highp float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    // Each corner round over its own square, as a box's (corneredBox, board-bricks.ts)
    highp vec4 radii = clipTexel(slot, 2);

    for (int i = 0; i < 4; i++) {
      highp vec2 gap = frame.xy * 0.5 - from * vec2(i == 1 || i == 2 ? 1.0 : -1.0, i > 1 ? 1.0 : -1.0);
      highp float r = radii[i];

      if (gap.x < r && gap.y < r) {
        d = max(d, length(r - gap) - r);
      }
    }

    share *= clamp(0.5 - d * uClipPixels.z, 0.0, 1.0);
    slot = int(frame.w + 0.5);
  }

  return share;
}`,
  )}
void main() {
  unclipped();

  if (vClip > 0.5) {
    float share = clipShare(int(vClip + 0.5));

    // Nor its depth: what lies under shows
    if (share <= 0.0) {
      discard;
    }

    finalColor *= share;
  }

  if (vFade < 1.0) {
    if (vFade <= 0.0) {
      discard;
    }

    finalColor *= vFade;
  }
#ifdef SOLID_PASS
  // The pixels that hide what is under them, alone (board-styled.ts)
  if (finalColor.a < 0.999) {
    discard;
  }
#endif
#ifdef CLEAR_PASS
  // The others
  if (finalColor.a >= 0.9995) {
    discard;
  }
#endif
}
`;
}

// A shader's source with declarations after its version and its precisions, and its own main()
// renamed to unclipped()
function withHeader(source: string, declarations: string): string {
  const [version = '', ...rest] = source.split('\n');

  return [
    version,
    declarations,
    rest.join('\n').replace(/\bvoid main\(\)/, 'void unclipped()'),
  ].join('\n');
}

/**
 * BoardClips
 *
 * Usage:  the table's texture and the view's uniforms, in the resources of every program of the
 *         board (clipResources); setView() and setTable() before a frame is drawn.
 */
class BoardClips {
  private texture: BufferImageSource | undefined;
  private table: ClipTable | undefined;
  private group: UniformGroup | undefined;
  private readonly centre = new Float32Array(4);
  private readonly pixels = new Float32Array([0, 0, 1]);
  // Past both ends of the clip space: everything drawn
  private readonly depths = new Float32Array([-2, 3]);

  /** The table's texture, made the first time a program asks for it. */
  get source(): BufferImageSource {
    this.texture ??= new BufferImageSource({
      resource: this.table?.data ?? new ClipTable().data,
      width: CLIP_ROW * TEXELS,
      height: (this.table?.data.length ?? CLIP_ROW * CLIP_FLOATS) / (CLIP_ROW * CLIP_FLOATS),
      format: 'rgba32float',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
    });

    return this.texture;
  }

  /** Where the view is, for the fragment stages. */
  get view(): UniformGroup {
    this.group ??= new UniformGroup(
      {
        uClipCentre: { value: this.centre, type: 'vec4<f32>' },
        uClipPixels: { value: this.pixels, type: 'vec3<f32>' },
        uClipDepths: { value: this.depths, type: 'vec2<f32>' },
      },
      // Sent to a program when it changed, not at each draw call
      { isStatic: true },
    );

    return this.group;
  }

  /**
   * setView
   *
   * Args:    view, viewport: what is drawn; ratio: the device's pixels a CSS pixel
   */
  setView(view: View, viewport: Viewport, ratio: number): void {
    const cellX = Math.floor(view.centerX / CLIP_CELL);
    const cellY = Math.floor(view.centerY / CLIP_CELL);
    const values = [
      cellX,
      cellY,
      view.centerX - cellX * CLIP_CELL,
      view.centerY - cellY * CLIP_CELL,
      (viewport.width * ratio) / 2,
      (viewport.height * ratio) / 2,
      view.scale * ratio,
    ].map(Math.fround);

    if (values.every((value, i) => value === (i < 4 ? this.centre[i] : this.pixels[i - 4]))) {
      return;
    }

    this.centre.set(values.slice(0, 4));
    this.pixels.set(values.slice(4));
    this.view.update();
  }

  /**
   * setDepths
   *
   * Args:    near, far: clip-space depths (depth.ts); none for the whole order
   * Purpose: only what lies from `near` to `far`, excluded, is drawn until the next call: a box that
   *          blurs what is behind it has the page drawn in parts (docs/specs/inspector-looks.md,
   *          item 12)
   */
  setDepths(near = -2, far = 3): void {
    if (near !== this.depths[0] || far !== this.depths[1]) {
      this.depths[0] = near;
      this.depths[1] = far;
      this.view.update();
    }
  }

  /**
   * setTable
   *
   * Args:    table: the frames, as they are now
   * Purpose: the texture sent what changed since the last frame, whole when it grew
   */
  setTable(table: ClipTable): void {
    table.refresh();
    const { source } = this;

    if (source.resource !== table.data) {
      this.table = table;
      source.resource = table.data;

      // Sent whole either way: a change of size sends it too
      if (!source.resize(CLIP_ROW * TEXELS, table.data.length / (CLIP_ROW * CLIP_FLOATS))) {
        source.update();
      }
    } else if (table.dirtyTo > table.dirtyFrom) {
      source.update(table.dirtyFrom * TEXELS, table.dirtyTo * TEXELS);
    }

    table.clean();
  }
}

/** The clips the board is drawn with. */
export const boardClips = new BoardClips();

/**
 * clipResources
 *
 * Returns: what a program made by clippedVertex and clippedFragment reads, for its shader's
 *          resources
 */
export function clipResources(): { uClips: BufferImageSource; clipView: UniformGroup } {
  return { uClips: boardClips.source, clipView: boardClips.view };
}
