// A page card drawn as a tile (docs/specs/page-cards-names.md): its page's name at the top left, large,
// and at the bottom its type's icon, the type's word and what the page holds, in the card's colour. This
// file holds the pure part: the type table, the tile's colours by fill, and where its parts lie in a box
// of a given size at a given zoom. The name follows the zoom down to a readable size and stays there,
// the rest giving way to it. The drawing is board-portals.ts's.
import { BRICK_COLORS, BRICK_FILLS, BRICK_TEXT_COLORS } from '@applied/contracts/brick';
import type { PageKind } from '../api/notebook.js';
import { isDark, mix } from './page-look.js';

/** The tile's space from its edges to its icon and texts, in board units. */
export const TILE_PAD = 18;

/** The icon's side, in board units. */
export const TILE_ICON = 18;

/** The name's size, in board units. */
export const TILE_NAME_SIZE = 25;

/** The size of the line at the bottom, in board units. */
export const TILE_TYPE_SIZE = 13;

/** The line height, a share of the font size. */
export const TILE_LINE = 1.2;

/** The tile's corners' radius, in board units: a rectangle's (board-bricks.ts, RADIUS). */
export const TILE_RADIUS = 8;

/** The tile's border, in board units. */
export const TILE_BORDER = 1.5;

/** The name's least size in pixels on the screen, and on a card too low for two parts. */
const NAME_MIN_PX = 11.5;
const NAME_SMALL_PX = 10;

// The least size of the line at the bottom, and of its icon once alone, in pixels
const TYPE_MIN_PX = 8;
const ICON_MIN_PX = 12;

// The least margins, in pixels, of a card and of one too low for two parts; its height under which it is
// one; the box under which a card is its colour alone
const PAD_MIN_PX = 6;
const PAD_SMALL_PX = 3;
const LOW_PX = 40;
const LEAST_PX = { width: 40, height: 14 };

// The box the parts were laid out for, at 1: under it, the whole tile shrinks
const ROOM = { width: 2 * TILE_PAD + 120, height: 2 * TILE_PAD + TILE_NAME_SIZE + 12 + TILE_ICON };

// The height a name on two lines was laid out for
const ROOM_TWO = 2 * TILE_PAD + 2 * TILE_NAME_SIZE * TILE_LINE + 12 + TILE_ICON;

// A zoom's step: eight to a doubling. A tile is laid out at the one under the zoom, and only drawn larger
// until the next
const STEPS = 8;

/**
 * tileStep
 *
 * Args:    scale: the screen pixels a board unit takes
 * Returns: the zoom a tile is laid out for: the last step at or under it
 */
export function tileStep(scale: number): number {
  // A hair over, for a zoom that is a step itself
  return 2 ** (Math.floor(Math.log2(scale) * STEPS + 1e-6) / STEPS);
}

// The grey a white tile's icon, word and border take
const GREY = 1;

/**
 * PageType
 *
 * Usage:  what a tile says of its page's type: its word, and what such a page holds, one and several.
 *         Its icon is drawn by board-portals.ts from the same key.
 */
export interface PageType {
  word: string;
  one: string;
  many: string;
}

/** The page types, by kind (docs/specs/variables-pages.md, docs/specs/database-diagram.md). */
export const PAGE_TYPES: Readonly<Record<PageKind, PageType>> = {
  whiteboard: { word: 'Whiteboard', one: 'object', many: 'objects' },
  variables: { word: 'Variables', one: 'value', many: 'values' },
  database: { word: 'Database', one: 'object', many: 'objects' },
};

/**
 * typeLine
 *
 * Args:    kind: a page's type; count: what it holds
 * Returns: the line at the bottom of its tile: "Whiteboard · 212 objects", the word alone for none
 */
export function typeLine(kind: PageKind, count: number): string {
  const { word, one, many } = PAGE_TYPES[kind];

  return count <= 0
    ? word
    : `${word} · ${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

/**
 * TileColours
 *
 * Usage:  a tile's colours, 0xRRGGBB: its fill, its border, its icon, its type word, its name.
 */
export interface TileColours {
  fill: number;
  border: number;
  icon: number;
  word: number;
  name: number;
}

/**
 * tileColours
 *
 * Args:    fill: the card's fill, an index in BRICK_FILLS; background: its page's own background
 *          (docs/specs/page-settings.md), undefined for none
 * Returns: its tile's colours: the page's background when it has one, what is drawn on it dark or
 *          light to be read; else the fill's light shade, a border between it and the colour, the
 *          icon in the colour and the word in its text shade; a white tile takes Grey's
 */
export function tileColours(fill: number, background?: number): TileColours {
  if (background !== undefined) {
    const over = isDark(background) ? 0xffffff : BRICK_TEXT_COLORS[0];

    return {
      fill: background,
      border: mix(background, over, 0.2),
      icon: mix(background, over, 0.6),
      word: mix(background, over, 0.7),
      name: over,
    };
  }

  const index = fill > 0 && fill < BRICK_COLORS.length ? fill : 0;
  const tone = index === 0 ? GREY : index;
  const light = BRICK_FILLS[index] ?? BRICK_FILLS[0];
  const strong = BRICK_COLORS[tone] ?? BRICK_COLORS[GREY];

  return {
    fill: light,
    border: mix(light, strong, index === 0 ? 0.35 : 0.3),
    icon: strong,
    word: BRICK_TEXT_COLORS[tone] ?? BRICK_TEXT_COLORS[GREY],
    name: BRICK_TEXT_COLORS[0],
  };
}

/**
 * TileLayout
 *
 * Usage:  where a tile's parts lie, in board units from its top-left corner; a part left out is
 *         undefined. The name has its lines, and whether it is at its least size on the screen.
 */
export interface TileLayout {
  name:
    | { x: number; y: number; size: number; width: number; lines: string[]; least: boolean }
    | undefined;
  icon: { x: number; y: number; size: number } | undefined;
  type: { x: number; y: number; size: number; width: number } | undefined;
}

// One line, for what needs the name's place and not its words
const ONE_LINE = (): string[] => [''];

/**
 * tileLayout
 *
 * Args:    width, height: the tile's box, in board units; scale: the screen pixels a board unit takes;
 *          wrap: the name's lines in a room, in shares of its size, on so many lines at most
 * Returns: where its name, icon and line at the bottom lie (docs/specs/page-cards-names.md, items 1 to 3):
 *          as on paper while the name is readable; then the name at its least size on the screen, the line
 *          left out first, then the icon once the name's lines take its place; on a low card the name
 *          alone, in its middle; nothing on a tiny one
 */
export function tileLayout(
  width: number,
  height: number,
  scale: number,
  wrap: (room: number, lines: number) => string[] = ONE_LINE,
): TileLayout {
  const across = width * scale;
  const down = height * scale;

  if (across < LEAST_PX.width || down < LEAST_PX.height) {
    return { name: undefined, icon: undefined, type: undefined };
  }

  const share = Math.min(1, width / ROOM.width, height / ROOM.height);
  const layout = laid(across, down, scale, share * scale, wrap);

  // Two lines over the icon want more height: all a little smaller in a card without it
  return share > height / ROOM_TWO && layout.name?.lines.length === 2 && !layout.name.least
    ? laid(across, down, scale, (height / ROOM_TWO) * scale, wrap)
    : layout;
}

// The parts laid out in a box of `across` by `down` pixels, at `k` pixels for a unit of their own: all in
// pixels, and given back in board units
function laid(
  across: number,
  down: number,
  scale: number,
  k: number,
  wrap: (room: number, lines: number) => string[],
): TileLayout {
  const low = down < LOW_PX;
  const natural = TILE_NAME_SIZE * k;
  const least = low || natural < NAME_MIN_PX;
  const size = low ? NAME_SMALL_PX : Math.max(natural, NAME_MIN_PX);
  const pad = low ? PAD_SMALL_PX : Math.max(TILE_PAD * k, PAD_MIN_PX);
  const line = size * TILE_LINE;
  const room = across - 2 * pad;
  const most = Math.max(1, Math.min(2, Math.floor((down - (low ? 2 : 2 * pad)) / line)));
  const lines = wrap(room / size, most);
  const top = low ? (down - lines.length * line) / 2 : pad;
  const name = {
    x: pad / scale,
    y: top / scale,
    size: size / scale,
    width: room / scale,
    lines,
    least,
  };

  const icon = Math.max(TILE_ICON * k, ICON_MIN_PX);
  const iconTop = down - pad - icon;

  if (low || top + lines.length * line > iconTop) {
    return { name, icon: undefined, type: undefined };
  }

  const typeSize = TILE_TYPE_SIZE * k;
  const gap = 8 * k;

  return {
    name,
    icon: { x: pad / scale, y: iconTop / scale, size: icon / scale },
    type:
      typeSize >= TYPE_MIN_PX
        ? {
            x: (pad + icon + gap) / scale,
            y: (iconTop + (icon - typeSize * TILE_LINE) / 2) / scale,
            size: typeSize / scale,
            width: Math.max(room - icon - gap, 0) / scale,
          }
        : undefined,
  };
}

/**
 * fitName
 *
 * Args:    name: a page's name; width: the room, in the units `measure` answers in; lines: the
 *          most lines; measure: a text's width
 * Returns: the name in at most `lines` lines, broken between words (within a word when one is
 *          wider than the room), the last cut with "…" when the name is longer; a line break read
 *          as a space
 */
export function fitName(
  name: string,
  width: number,
  lines: number,
  measure: (text: string) => number,
): string[] {
  const words = name.replace(/\s+/g, ' ').trim().split(' ');
  const out: string[] = [];
  let line = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const tried = line === '' ? word : `${line} ${word}`;

    if (measure(tried) <= width || line === '') {
      line = tried;
      continue;
    }

    out.push(line);
    line = word;

    if (out.length === lines) {
      out[lines - 1] = cut(`${out[lines - 1] ?? ''} ${words.slice(i).join(' ')}`, width, measure);
      return out;
    }
  }

  if (line !== '') {
    out.push(line);
  }

  const last = out.length - 1;
  const lastLine = out[last];

  if (lastLine !== undefined && measure(lastLine) > width) {
    out[last] = cut(lastLine, width, measure);
  }

  return out.filter((text) => text !== '');
}

// A text cut with "…" to the room; "…" alone when nothing else fits
function cut(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) {
    return text;
  }

  let end = text.length;

  while (end > 0 && measure(`${text.slice(0, end).trimEnd()}…`) > width) {
    end -= 1;
  }

  return `${text.slice(0, end).trimEnd()}…`;
}
