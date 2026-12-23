// The blocks that hold a plot, as both of their layers find them and place them (docs/specs/plots-and-algebra.md,
// "Drawing"): the curves' (board-plots.ts) and the surfaces' (board-surfaces.ts). A chunk's texts are looked through once,
// and what they hold is kept with them: a frame that only moves the view decodes nothing.
import { borderHalves, SHAPE_NOTE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { FIGURE_NONE, figureOf, lookValues } from '@applied/contracts/look';
import { UniformGroup } from 'pixi.js';
import { textAt } from './chunk-load.js';
import {
  angleAt,
  borderHalvesAt,
  INSTANCE_BYTES,
  letteringAt,
  lookAt,
  shapeAt,
} from './gpu-layout.js';
import type { BakedChunk, LiveLayer } from './live-layer.js';
import { holdsPlot, holdsSurface, nextPlot } from './plot-code.js';
import { plotAreaOf, type PlotArea } from './plots.js';
import type { Rect } from './rect.js';
import { textSharesOf, textSizeOf } from './text-layout.js';

const FLOATS = INSTANCE_BYTES / 4;

/** The frames what is drawn of a block is kept once it is out of the view: a pan back and forth makes none again. */
export const KEPT_FRAMES = 240;

/** A block with a plot, as the chunks and the live layer say it. */
export interface PlotBlock {
  key: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  rank: number;
  clip: number;
  shape: number;
  look: number;
  textSize: number;
  halves: number;
}

// The bricks of a chunk that hold a plot, and their texts
interface Found {
  brick: number;
  text: string;
  surface: boolean;
}

const FOUND = new WeakMap<Uint8Array, readonly Found[]>();

function plotsIn(chunk: BakedChunk): readonly Found[] {
  const { bytes, offsets } = chunk.texts;
  let found = FOUND.get(bytes);

  if (!found) {
    const bricks: Found[] = [];
    let i = 0;

    for (
      let at = nextPlot(bytes, 0);
      at >= 0;
      at = nextPlot(bytes, offsets[i + 1] ?? bytes.length)
    ) {
      while (i + 1 < offsets.length && (offsets[i + 1] ?? 0) <= at) {
        i += 1;
      }

      // The rest of its text is points: on to the next brick's
      const text = textAt(chunk.texts, i);
      bricks.push({ brick: i, text, surface: holdsSurface(text) });
    }

    found = bricks;
    FOUND.set(bytes, found);
  }

  return found;
}

/** The texts of a chunk that hold surfaces. */
export const surfacesIn = (chunk: BakedChunk): string[] =>
  plotsIn(chunk).flatMap(({ surface, text }) => (surface ? [text] : []));

/**
 * eachPlot
 *
 * Args:    squares: the chunks drawn this frame as squares, undefined far out, where no brick is, the live ones neither;
 *          live: the live layer, whose blocks count where no chunk is drawn too (a page just written, not baked yet);
 *          rect: the board's visible rect; surfaces: whether the blocks of surfaces are wanted, or those of curves;
 *          show: given each block in view
 */
export function eachPlot(
  squares: readonly { cx: number; cy: number }[] | undefined,
  live: LiveLayer,
  rect: Rect,
  surfaces: boolean,
  show: (block: PlotBlock) => void,
): void {
  if (!squares) {
    return;
  }

  for (const { cx, cy } of squares) {
    const chunk = live.chunkAt(cx, cy);
    const found = chunk ? plotsIn(chunk) : [];

    if (!chunk || !found.some(({ surface }) => surface === surfaces)) {
      continue;
    }

    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);

    for (const { brick: i, text, surface } of found) {
      const at = i * FLOATS;
      const width = floats[at + 2] ?? 0;

      // None left is drawn by the live layer
      if (width > 0 && surface === surfaces) {
        const block = {
          key: `${chunk.key}:${String(i)}`,
          text,
          x: chunk.cx * CHUNK_SIZE + (floats[at] ?? 0),
          y: chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
          width,
          height: floats[at + 3] ?? 0,
          angle: angleAt(shorts, i),
          rank: chunk.order[i] ?? 0,
          clip: chunk.frames?.[i] ?? 0,
          shape: shapeAt(bytes, i),
          look: lookAt(shorts, i),
          textSize: letteringAt(bytes, i).textSize,
          halves: borderHalvesAt(bytes, i),
        };

        if (inView(block, rect)) {
          show(block);
        }
      }
    }
  }

  for (const { key, fields, clip } of live.drawn) {
    if (fields?.rich === true && holdsPlot(fields.text) && holdsSurface(fields.text) === surfaces) {
      const block = {
        key,
        text: fields.text,
        x: fields.x,
        y: fields.y,
        width: fields.width,
        height: fields.height,
        angle: fields.angle,
        rank: fields.order,
        clip,
        shape: fields.shape,
        look: fields.look ?? 0,
        textSize: fields.textSize,
        halves: borderHalves(fields.border, fields.borderWidth),
      };

      if (inView(block, rect)) {
        show(block);
      }
    }
  }
}

// What a frame's scroll moves in Play is not left out: it may be anywhere
function inView({ x, y, width, height, clip }: PlotBlock, rect: Rect): boolean {
  const reach = Math.hypot(width, height) / 2;
  const [centreX, centreY] = [x + width / 2, y + height / 2];

  return (
    clip !== 0 ||
    (centreX + reach >= rect.minX &&
      centreX - reach <= rect.maxX &&
      centreY + reach >= rect.minY &&
      centreY - reach <= rect.maxY)
  );
}

/** What a block's drawing depends on beside its text and its place. */
export const madeOf = ({ width, height, shape, look, textSize, halves, clip }: PlotBlock): string =>
  [width, height, shape, look, textSize, halves, clip].join();

/** Where a plot is in its block, `inset` the room its border takes. */
export const areaOf = (
  { text, width, height, shape, look, textSize }: PlotBlock,
  inset: number,
): PlotArea =>
  plotAreaOf(text, width, height, textSizeOf(textSize), textSharesOf(shape, look), inset);

/** The names of the uniforms below, as a program reads them (PLACE_GLSL). */
export type PlaceUniforms = UniformGroup<{
  uBox: { value: Float32Array; type: 'vec4<f32>' };
  uPlace: { value: Float32Array; type: 'vec4<f32>' };
  uArea: { value: Float32Array; type: 'vec4<f32>' };
}>;

/**
 * placeUniforms
 *
 * Args:    block; area: where its plot is
 * Returns: the uniforms that place it: the block's centre and half sides; its angle in turns, its rank and the radii of its
 *          area's corners, those at the bottom then those at the top; its area
 */
export function placeUniforms(block: PlotBlock, area: PlotArea): PlaceUniforms {
  const { width, height, shape, look } = block;
  const inset = block.halves / 2;
  const boxed =
    shape === SHAPE_NOTE || (shape === SHAPE_RECTANGLE && figureOf(look) === FIGURE_NONE);
  const own = shape === SHAPE_RECTANGLE ? lookValues(look).radius : 0;
  const round = boxed ? Math.max(Math.min(own ?? Infinity, width / 2, height / 2) - inset, 0) : 0;

  return new UniformGroup({
    uBox: { value: Float32Array.of(0, 0, width / 2, height / 2), type: 'vec4<f32>' },
    uPlace: {
      value: Float32Array.of(0, 0, round, area.y > inset ? 0 : round),
      type: 'vec4<f32>',
    },
    uArea: { value: Float32Array.of(area.x, area.y, area.width, area.height), type: 'vec4<f32>' },
  });
}

/** The block placed for this frame, from the layer's origin. */
export function place(
  group: PlaceUniforms,
  { x, y, width, height, angle, rank }: PlotBlock,
  origin: { x: number; y: number },
): void {
  const { uBox, uPlace } = group.uniforms;
  uBox[0] = x + width / 2 - origin.x;
  uBox[1] = y + height / 2 - origin.y;
  uPlace[0] = angle;
  uPlace[1] = rank;
}

/** In a vertex shader, after `uBox` and `uPlace`: a place of the block, from its corner, on the layer. */
export const PLACED_GLSL = /* glsl */ `
vec2 placed(vec2 at) {
  vec2 offset = at - uBox.zw;
  float turn = uPlace.x * 6.28318531;
  float c = cos(turn);
  float s = sin(turn);
  return uBox.xy + vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
}
`;

/** In a fragment shader, after `uArea` and `uPlace`: how much of a place of the block is in the plot's area, its corners
 * round, a board unit being `scale` pixels. */
export const AREA_GLSL = /* glsl */ `
float areaShare(vec2 at, float scale) {
  vec2 half_ = uArea.zw * 0.5;
  // The top corners under a title are square
  float radius = at.y < uArea.y + half_.y ? uPlace.w : uPlace.z;
  vec2 q = abs(at - uArea.xy - half_) - half_ + radius;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  return clamp(0.5 - edge * scale, 0.0, 1.0);
}
`;
