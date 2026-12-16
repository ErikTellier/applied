// The bricks' effects as they are drawn, apart from PixiJS (docs/specs/inspector-looks.md, step 2):
// what a brick's `shadow` and `styleMore` ask for, and, a pass at a time, the instances that draw it
// gathered in a list of their own: the drop shadows, one an instance (shadows.ts), the inner
// shadows, the bodies a layer blur softens, and the boxes that blur what lies behind them. A chunk
// whose bricks have none of a pass has no list for it, and the bricks' own buffer and shader know
// nothing of them, but for the mark that leaves a softened body out of its chunk's mesh.
//
// A gathered instance is a live brick's (its 32 bytes, its rank, the slot of its frame), so one
// vertex shader reads them all (board-bricks.ts), then its style's place (style-table.ts), so an effect
// follows its corners, its sides, its flip and its fills. What a shadow needs past its 32 packed bits goes in
// the bytes of the brick that its drawing has no use for: the fill's holds its spread, the colour's
// its opacity, the text's own size how far the brick's edge is softened.
import { NO_SHADOW, SHAPE_ICON, SHAPE_IMAGE } from '@applied/contracts/brick';
import { type ChunkExtras, type ChunkParents, NO_IMAGE_INDEX } from '@applied/contracts/chunk';
import { opacityOf } from '@applied/contracts/look';
import { effectKinds, effectsOf, NOTHING, softened, SPREAD_ZERO } from './effect-kinds.js';
import {
  COLOR_OFFSET,
  FILL_OFFSET,
  INSTANCE_BYTES,
  SHADOW_OFFSET,
  shapeAt,
  TEXT_PX_OFFSET,
} from './gpu-layout.js';

// The words of a brick's instance, and those of a gathered one: its rank, its frame's slot
// and its style's place last
const WORDS = INSTANCE_BYTES / 4;
export const EFFECT_WORDS = WORDS + 3;

/** The passes the effects are drawn in, one list of instances each. */
export type EffectPass = 'drop' | 'inner' | 'soft' | 'glass';

/**
 * EffectList
 *
 * Usage:  instances gathered for a pass, EFFECT_WORDS each, the first `count` drawn: reset() then
 *         gather() a brick at a time. Kept from one frame to the next: nothing is made while it does
 *         not grow.
 */
export class EffectList {
  data: Float32Array<ArrayBuffer>;
  count = 0;
  private words: Uint32Array;
  private bytes: Uint8Array;

  constructor(capacity = 16) {
    this.data = new Float32Array(capacity * EFFECT_WORDS);
    this.words = new Uint32Array(this.data.buffer);
    this.bytes = new Uint8Array(this.data.buffer);
  }

  /** The list emptied, its room kept. */
  reset(): void {
    this.count = 0;
  }

  /**
   * gather
   *
   * Args:
   *   - pass:      which effects
   *   - from, at:  the brick's instance: words, and where it starts among them
   *   - rank, clip: its order and the slot of its frame
   *   - shape, pictured, shadow, styleMore: the brick's
   *   - place: its style's in the table, 0 for none; a picture has neither corners nor sides
   *
   * Purpose: one instance a shadow, or one for the body or the box, added for what the pass draws of it
   */
  gather(
    pass: EffectPass,
    from: Uint32Array,
    at: number,
    rank: number,
    clip: number,
    shape: number,
    pictured: boolean,
    shadow: number,
    styleMore: string | undefined,
    place = 0,
  ): void {
    const style = shape === SHAPE_IMAGE ? 0 : place;
    const effects = effectsOf(styleMore);

    if (shadow === NO_SHADOW && effects === NOTHING) {
      return;
    }

    const soft = softened(shape, pictured, styleMore);

    if (pass === 'soft') {
      if (soft > 0) {
        this.body(this.add(from, at, rank, clip, style), soft);
      }

      return;
    }

    const kinds = effectKinds(shape, pictured);

    if (pass === 'glass') {
      if (effects.background > 0 && kinds.includes('background')) {
        const slot = this.add(from, at, rank, clip, style);
        this.body(slot, effects.background);
        this.bytes[slot * EFFECT_WORDS * 4 + TEXT_PX_OFFSET] = soft;
        // Whether it is seen through whatever its fill says: by its softened edge
        this.bytes[slot * EFFECT_WORDS * 4 + COLOR_OFFSET] = soft > 0 ? 1 : 0;
      }

      return;
    }

    // An icon's are its silhouette's, drawn by the icons' layer (board-icons.ts)
    if (shape === SHAPE_ICON || !kinds.includes(pass)) {
      return;
    }

    if (pass === 'drop' && shadow !== NO_SHADOW) {
      this.shade(this.add(from, at, rank, clip, style), shadow, 0, 100, soft);
    }

    for (const { packed, spread, opacity } of pass === 'drop' ? effects.drops : effects.inners) {
      this.shade(this.add(from, at, rank, clip, style), packed, spread, opacity, soft);
    }
  }

  /** The instances gathered, no longer than they are. */
  taken(): Float32Array<ArrayBuffer> {
    return this.data.slice(0, this.count * EFFECT_WORDS);
  }

  // A brick's instance copied, as words: a colour's bytes may read as NaN as a float, whose bits a
  // copy may change
  private add(from: Uint32Array, at: number, rank: number, clip: number, style: number): number {
    const slot = this.count;
    const to = slot * EFFECT_WORDS;

    if (to + EFFECT_WORDS > this.words.length) {
      const grown = new Float32Array(this.data.length * 2);
      const words = new Uint32Array(grown.buffer);
      words.set(this.words);
      this.data = grown;
      this.words = words;
      this.bytes = new Uint8Array(grown.buffer);
    }

    for (let word = 0; word < WORDS; word += 1) {
      this.words[to + word] = from[at + word] ?? 0;
    }

    this.data[to + WORDS] = rank;
    this.data[to + WORDS + 1] = clip;
    this.data[to + WORDS + 2] = style;
    this.count += 1;

    return slot;
  }

  private shade(slot: number, packed: number, spread: number, opacity: number, soft: number): void {
    const at = slot * EFFECT_WORDS;
    this.words[at + SHADOW_OFFSET / 4] = packed;
    this.bytes[at * 4 + FILL_OFFSET] = spread + SPREAD_ZERO;
    this.bytes[at * 4 + COLOR_OFFSET] = opacity;
    this.bytes[at * 4 + TEXT_PX_OFFSET] = soft;
  }

  private body(slot: number, blur: number): void {
    this.words[slot * EFFECT_WORDS + SHADOW_OFFSET / 4] = blur << 16;
  }
}

/** What a chunk says of its bricks that the effects are gathered from. */
export interface EffectsSource {
  readonly instances: ArrayBuffer;
  readonly order: Uint32Array;
  readonly extras?: Pick<ChunkExtras, 'index' | 'shadow'> | undefined;
  readonly parents?: Pick<ChunkParents, 'index' | 'style'> | undefined;
  /** Each brick's picture, NO_IMAGE_INDEX for none. */
  readonly images?: { readonly index: Uint16Array } | undefined;
}

/**
 * ChunkEffects
 *
 * Usage:  what a pass draws of a chunk: each instance's brick, by its index in the chunk, in the
 *         drawing order, and the instances.
 */
export interface ChunkEffects {
  readonly index: Uint32Array;
  readonly instances: Float32Array<ArrayBuffer>;
}

const PASSES: readonly EffectPass[] = ['drop', 'inner', 'soft', 'glass'];

/**
 * gatherEffects
 *
 * Args:    chunk: a chunk just loaded; frames: the slots of its bricks' frames
 *          (ClipTable.chunkSlots), undefined when none is in one; places: their styles' in the
 *          table, by index (StyledLayer.add)
 * Returns: what each pass draws of it; undefined for a pass with nothing to draw
 * Purpose: its few bricks with a shadow or a look's settings are read, not the others
 */
export function gatherEffects(
  chunk: EffectsSource,
  frames?: Float32Array,
  places?: ReadonlyMap<number, number>,
): Partial<Record<EffectPass, ChunkEffects>> {
  const { extras, parents, images } = chunk;
  const styled = parents?.style.some((style) => style !== '') === true;

  if (!extras && !styled) {
    return {};
  }

  const words = new Uint32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);
  const lists = PASSES.map((pass) => ({ pass, list: new EffectList(), index: [] as number[] }));
  let e = 0;
  let p = 0;

  // Both lists by increasing index, as the bricks are drawn: read side by side
  for (;;) {
    const nextExtra = extras?.index[e] ?? Infinity;
    const nextStyle = styled ? (parents.index[p] ?? Infinity) : Infinity;
    const i = Math.min(nextExtra, nextStyle);

    if (i === Infinity) {
      break;
    }

    const shadow = nextExtra === i ? (extras?.shadow[e] ?? NO_SHADOW) : NO_SHADOW;
    const style = nextStyle === i ? (parents?.style[p] ?? '') : '';
    e += nextExtra === i ? 1 : 0;
    p += nextStyle === i ? 1 : 0;

    if (shadow === NO_SHADOW && style === '') {
      continue;
    }

    const shape = shapeAt(bytes, i);
    const pictured = (images?.index[i] ?? NO_IMAGE_INDEX) !== NO_IMAGE_INDEX;

    for (const { pass, list, index } of lists) {
      const before = list.count;
      list.gather(
        pass,
        words,
        i * WORDS,
        chunk.order[i] ?? 0,
        frames?.[i] ?? 0,
        shape,
        pictured,
        shadow,
        style,
        places?.get(i),
      );

      for (let n = before; n < list.count; n += 1) {
        index.push(i);
      }
    }
  }

  return Object.fromEntries(
    lists
      .filter(({ list }) => list.count > 0)
      .map(({ pass, list, index }) => [
        pass,
        { index: Uint32Array.from(index), instances: list.taken() },
      ]),
  );
}

/**
 * refreshEffects
 *
 * Args:    effects: what a pass draws of a chunk; instances: the chunk's, as they are now
 * Purpose: the sides of its instances copied again after the live layer hid or showed some of the
 *          chunk's bricks: a hidden brick has no size, and no effect
 */
export function refreshEffects(effects: ChunkEffects, instances: ArrayBuffer): void {
  const from = new Float32Array(instances);

  effects.index.forEach((i, n) => {
    effects.instances[n * EFFECT_WORDS + 2] = from[i * WORDS + 2] ?? 0;
    effects.instances[n * EFFECT_WORDS + 3] = from[i * WORDS + 3] ?? 0;
  });
}

/** The boxes whose background is blurred at once at most, and the least side of one on the screen,
 * in pixels (docs/specs/inspector-looks.md, item 12). */
export const MAX_GLASS = 8;
export const MIN_GLASS_PX = 24;

/**
 * Glass
 *
 * Usage:  a box whose background is blurred this frame: its instance (`data` from word `at`), the
 *         board point the instance is placed from, its order, and the part of the screen it covers,
 *         in CSS pixels, its blur too.
 */
export interface Glass {
  data: Float32Array<ArrayBuffer>;
  at: number;
  originX: number;
  originY: number;
  rank: number;
  blur: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const noGlass = (): Glass => ({
  data: new Float32Array(0),
  at: 0,
  originX: 0,
  originY: 0,
  rank: 0,
  blur: 0,
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
});

const areaOf = (glass: Glass): number => (glass.right - glass.left) * (glass.bottom - glass.top);

/**
 * GlassPicker
 *
 * Usage:  begin() a frame with its view, offer() each list of boxes that ask for a blurred background,
 *         then end(): `picked`, its first `count`, the largest on the screen, from the lowest to the
 *         highest. Nothing is made a frame.
 */
export class GlassPicker {
  readonly picked: Glass[] = [];
  count = 0;
  private spare: Glass = noGlass();
  private centerX = 0;
  private centerY = 0;
  private scale = 1;
  private width = 0;
  private height = 0;

  /** A frame starts: the view's centre and its scale, in CSS pixels a board unit, and its size. */
  begin(centerX: number, centerY: number, scale: number, width: number, height: number): void {
    this.count = 0;
    this.centerX = centerX;
    this.centerY = centerY;
    this.scale = scale;
    this.width = width;
    this.height = height;
  }

  /**
   * offer
   *
   * Args:    data: instances of the glass pass; count: how many; originX, originY: the board point
   *          they are placed from; alpha: a fill's paint's opacity, 0 to 255; fade: the opacity of
   *          what is drawn in a frame's slot, 0 to 1
   */
  offer(
    data: Float32Array<ArrayBuffer>,
    count: number,
    originX: number,
    originY: number,
    alpha: (paint: number) => number,
    fade: (slot: number) => number,
  ): void {
    for (let n = 0; n < count; n += 1) {
      this.consider(data, n * EFFECT_WORDS, originX, originY, alpha, fade);
    }
  }

  /** The boxes picked put in their order, the lowest first. */
  end(): void {
    // At most MAX_GLASS of them: an insertion sort of the first `count`
    for (let i = 1; i < this.count; i += 1) {
      for (let j = i; j > 0; j -= 1) {
        const over = this.picked[j];
        const under = this.picked[j - 1];

        if (!over || !under || under.rank <= over.rank) {
          break;
        }

        this.picked[j] = under;
        this.picked[j - 1] = over;
      }
    }
  }

  private consider(
    data: Float32Array<ArrayBuffer>,
    at: number,
    originX: number,
    originY: number,
    alpha: (paint: number) => number,
    fade: (slot: number) => number,
  ): void {
    const width = data[at + 2] ?? 0;
    const height = data[at + 3] ?? 0;

    if (Math.min(width, height) * this.scale < MIN_GLASS_PX) {
      return;
    }

    const view = viewOf(data);
    const look = view.getUint32((at + 6) * 4, true);
    const paint = view.getUint8(at * 4 + FILL_OFFSET);
    const clear = view.getUint8(at * 4 + COLOR_OFFSET) > 0;

    // Nothing is seen through an opaque fill
    if (
      !clear &&
      opacityOf(look) === 1 &&
      alpha(paint) === 255 &&
      fade(data[at + WORDS + 1] ?? 0) === 1
    ) {
      return;
    }

    const turn = (view.getUint16(at * 4 + FILL_OFFSET + 4, true) / 65_536) * 2 * Math.PI;
    const cos = Math.abs(Math.cos(turn));
    const sin = Math.abs(Math.sin(turn));
    const soft = view.getUint8(at * 4 + TEXT_PX_OFFSET);
    const halfX = ((width * cos + height * sin) / 2 + soft) * this.scale;
    const halfY = ((width * sin + height * cos) / 2 + soft) * this.scale;
    const x = (originX + (data[at] ?? 0) + width / 2 - this.centerX) * this.scale + this.width / 2;
    const y =
      (originY + (data[at + 1] ?? 0) + height / 2 - this.centerY) * this.scale + this.height / 2;
    const glass = this.spare;
    glass.left = Math.max(0, x - halfX);
    glass.right = Math.min(this.width, x + halfX);
    glass.top = Math.max(0, y - halfY);
    glass.bottom = Math.min(this.height, y + halfY);

    if (glass.right <= glass.left || glass.bottom <= glass.top) {
      return;
    }

    glass.data = data;
    glass.at = at;
    glass.originX = originX;
    glass.originY = originY;
    glass.rank = data[at + WORDS] ?? 0;
    glass.blur = view.getUint8(at * 4 + SHADOW_OFFSET + 2) * this.scale;

    if (this.count < MAX_GLASS) {
      this.spare = this.picked[this.count] ?? noGlass();
      this.picked[this.count] = glass;
      this.count += 1;
      return;
    }

    let least = 0;

    for (let i = 1; i < MAX_GLASS; i += 1) {
      if (areaOf(this.picked[i] ?? glass) < areaOf(this.picked[least] ?? glass)) {
        least = i;
      }
    }

    const smallest = this.picked[least];

    if (smallest && areaOf(smallest) < areaOf(glass)) {
      this.picked[least] = glass;
      this.spare = smallest;
    }
  }
}

// A list's bytes, the view on them made once
const VIEWS = new WeakMap<ArrayBuffer, DataView>();

function viewOf(data: Float32Array<ArrayBuffer>): DataView {
  let view = VIEWS.get(data.buffer);

  if (!view) {
    view = new DataView(data.buffer);
    VIEWS.set(data.buffer, view);
  }

  return view;
}
