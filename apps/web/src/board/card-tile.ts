// A page card drawn as a tile (docs/specs/page-cards-tile.md): its page type's icon at the top
// left, its name at the bottom left, the type's word under it, in the card's colour. This file
// holds the pure part: the type table, the tile's colours by fill, where the icon and the texts lie
// in a box of a given size, and what is left out once the tile is too small on the screen. The
// drawing is board-portals.ts's.
import { BRICK_COLORS, BRICK_FILLS, BRICK_TEXT_COLORS } from '@applied/contracts/brick';
import { isDark, mix } from './page-look.js';

/** The tile's space from its edges to its icon and texts, in board units. */
export const TILE_PAD = 18;

/** The icon's side, in board units (the page icon's 28-unit grid at 1). */
export const TILE_ICON = 28;

/** The name's size, in board units. */
export const TILE_NAME_SIZE = 18;

/** The type word's size, in board units. */
export const TILE_TYPE_SIZE = 12;

/** The line height, a share of the font size. */
export const TILE_LINE = 1.25;

/** The space between the name and the type word, in board units. */
export const TILE_GAP = 4;

/** The tile's corners' radius, in board units: a rectangle's (board-bricks.ts, RADIUS). */
export const TILE_RADIUS = 8;

/** The tile's border, in board units. */
export const TILE_BORDER = 1.5;

/** Below this many pixels on the screen, the name and the type word are left out. */
export const TILE_TEXT_MIN_PX = 6;

/** Below this many pixels on the screen, the icon is left out too. */
export const TILE_ICON_MIN_PX = 8;

// The box the icon and the texts were laid out for, at 1: under it, the whole tile shrinks
const ROOM = {
  width: 2 * TILE_PAD + 120,
  height: 2 * TILE_PAD + TILE_ICON + 12 + TILE_NAME_SIZE * TILE_LINE + TILE_GAP + TILE_TYPE_SIZE,
};

// The grey a white tile's icon, word and border take
const GREY = 1;

/**
 * PageType
 *
 * Usage:  what a tile shows of its page's type: the word under its name. Its icon is drawn by
 *         board-portals.ts from the same key.
 */
export interface PageType {
  key: 'whiteboard';
  word: string;
}

/** The page types, by key: every page is a whiteboard today (docs/specs/whiteboard-1-0.md). */
export const PAGE_TYPES: Readonly<Record<PageType['key'], PageType>> = {
  whiteboard: { key: 'whiteboard', word: 'Whiteboard' },
};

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
 *         undefined. `lines` is how many lines the name may take.
 */
export interface TileLayout {
  icon: { x: number; y: number; size: number } | undefined;
  name: { x: number; y: number; size: number; width: number; lines: number } | undefined;
  type: { x: number; y: number; size: number } | undefined;
}

/**
 * tileLayout
 *
 * Args:    width, height: the tile's box, in board units; scale: the screen pixels a board unit
 *          takes
 * Returns: where its icon, name and type word lie: the icon at the top left, the word at the
 *          bottom left and the name over it, on two lines when the tile has the room for them;
 *          all smaller in a box under the room they were laid out for, and the type word, the
 *          name, then the icon left out once too small on the screen
 */
export function tileLayout(width: number, height: number, scale: number): TileLayout {
  const k = Math.min(1, width / ROOM.width, height / ROOM.height);
  const pad = TILE_PAD * k;
  const icon = TILE_ICON * k;
  const nameSize = TILE_NAME_SIZE * k;
  const typeSize = TILE_TYPE_SIZE * k;
  const typeY = height - pad - typeSize * TILE_LINE;
  // Each text left out on its own once too small to read: the word first, then the name
  const shown = {
    icon: icon * scale >= TILE_ICON_MIN_PX,
    name: nameSize * scale >= TILE_TEXT_MIN_PX,
    type: typeSize * scale >= TILE_TEXT_MIN_PX,
  };

  if (!shown.icon) {
    return { icon: undefined, name: undefined, type: undefined };
  }

  // A second line when it fits between the icon and the word, with the room under the icon kept
  const free = typeY - TILE_GAP * k - (pad + icon + 12 * k);
  const lines = free >= 2 * nameSize * TILE_LINE ? 2 : 1;
  const nameY = typeY - TILE_GAP * k - lines * nameSize * TILE_LINE;

  return {
    icon: { x: pad, y: pad, size: icon },
    name: shown.name
      ? { x: pad, y: nameY, size: nameSize, width: Math.max(width - 2 * pad, 0), lines }
      : undefined,
    type: shown.type ? { x: pad, y: typeY, size: typeSize } : undefined,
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
