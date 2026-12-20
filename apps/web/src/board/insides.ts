// Portals (docs/specs/portals.md): a frame made into a diagram keeps its contents in a region of
// their own, far out on the same plane (board.brick.ts, insideOrigin), shown on its board as a
// thumbnail, and opened as a board of its own. This file holds the pure part: the table of the
// portals the page knows, where a portal's thumbnail lies in its box, the camera on each side of
// the swap between a level and the portal opened in it (so that nothing moves at the swap), the
// view kept within its level, and the path of a level. Keeping the regions on the plane is what
// lets every tool, the chunks and the hit test work inside a portal unchanged: only the camera
// and the drawing know of them.
import {
  insideAt,
  insideOrigin,
  INSIDE_PAD,
  INSIDE_SIDE,
  MAX_USUAL_SIDE,
} from '@applied/contracts/brick';
import { BOARD_EXTENT } from '@applied/contracts/change';
import type { PortalPlace } from '../api/client.js';
import type { View, Viewport } from './camera.js';
import type { Rect } from './rect.js';

/**
 * The share of a portal's smaller side kept free around its thumbnail. The server fits the
 * thumbnails of the portals inside a thumbnail by the same rule (thumbs.rs, thumb_rect).
 */
export const THUMB_MARGIN = 0.08;

/** Below this width on the screen, in CSS pixels, a portal shows its fill alone. */
export const THUMB_MIN_PX = 24;

/**
 * InsideEntry
 *
 * Usage:  a page card (docs/specs/notebook.md, item 4), once a portal, as the page holds it now:
 *         a frame showing the page whose region is its inside. A page may have several cards.
 * Fields:
 *   - id:                   its inside's id: its page's region (insideOrigin)
 *   - card:                 the card's own key, its frame's ('#<id>' once stored)
 *   - key:                  the frame's key in the live layer, '' when only the description has it
 *   - x, y, width, height:  the frame's box, in the units of the level holding it
 *   - title:                the frame's title
 *   - fill:                 the frame's fill, an index in BRICK_FILLS
 *   - parent:               the inside holding the frame, 0 for the board
 *   - count:                the objects it holds, all levels below counted (0 until baked)
 *   - own:                  the objects of the page alone, 0 until baked
 *   - bounds:               its contents' bounds in its region, undefined when empty or not baked
 *   - thumb:                its thumbnail's revision and size, undefined until baked
 */
export interface InsideEntry {
  id: number;
  card: string;
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  fill: number;
  parent: number;
  count: number;
  own: number;
  bounds: Rect | undefined;
  thumb: { rev: number; width: number; height: number } | undefined;
}

/**
 * InsideFrame
 *
 * Usage:  a portal's frame as the live layer holds it: its box, title and fill as they are now,
 *         which win over the description's (a frame moved or renamed since the last bake).
 */
export interface InsideFrame {
  key: string;
  inside: number;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  fill: number;
}

/**
 * InsideTable
 *
 * Usage:  the cards the page knows, by the level holding them and by the page (inside) they
 *         show; built again when the description or the frames the page holds change.
 */
export class InsideTable {
  private readonly byId = new Map<number, InsideEntry>();
  private readonly byParent = new Map<number, InsideEntry[]>();
  // Every card's keys: its frame's ('#<id>' once stored) and its live key
  private readonly cards = new Set<string>();

  /**
   * rebuild
   *
   * Args:    portals: those the description lists; frames: the portals' frames the live layer
   *          holds, as they are now
   * Purpose: the table made again: each card the description lists, its box, title and fill
   *          taken from the live layer when it holds its frame (a frame no longer a card left
   *          out); a card made since the last bake from the live layer alone. The thumbnail,
   *          its count and bounds are its page's, shared by all its cards
   */
  rebuild(portals: readonly PortalPlace[], frames: Iterable<InsideFrame>): void {
    this.byId.clear();
    this.byParent.clear();
    this.cards.clear();
    const live = new Map<string, InsideFrame>();
    const pictures = new Map<number, PortalPlace>();

    for (const frame of frames) {
      live.set(frame.key, frame);
    }

    for (const portal of portals) {
      if (!pictures.has(portal.inside)) {
        pictures.set(portal.inside, portal);
      }
    }

    for (const portal of portals) {
      // The frame's key in the live layer (live-layer.ts keyOf)
      const card = `#${String(portal.frame)}`;
      const frame = live.get(card);
      live.delete(card);

      if (frame && frame.inside !== portal.inside) {
        continue;
      }

      this.add({
        id: portal.inside,
        card,
        key: frame?.key ?? '',
        x: frame?.x ?? portal.x,
        y: frame?.y ?? portal.y,
        width: frame?.width ?? portal.width,
        height: frame?.height ?? portal.height,
        title: frame?.title ?? portal.title,
        fill: frame?.fill ?? portal.fill,
        parent: frame ? insideAt(frame.x, frame.y) : portal.parent,
        count: portal.count,
        own: portal.own ?? 0,
        bounds: portal.bounds ?? undefined,
        thumb: portal.thumb ?? undefined,
      });
    }

    for (const frame of live.values()) {
      if (frame.inside <= 0) {
        continue;
      }

      const picture = pictures.get(frame.inside);
      this.add({
        id: frame.inside,
        card: frame.key,
        key: frame.key,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
        title: frame.title,
        fill: frame.fill,
        parent: insideAt(frame.x, frame.y),
        count: picture?.count ?? 0,
        own: picture?.own ?? 0,
        bounds: picture?.bounds ?? undefined,
        thumb: picture?.thumb ?? undefined,
      });
    }
  }

  private add(entry: InsideEntry): void {
    this.cards.add(entry.card);

    if (entry.key !== '') {
      this.cards.add(entry.key);
    }

    if (!this.byId.has(entry.id)) {
      this.byId.set(entry.id, entry);
    }

    const siblings = this.byParent.get(entry.parent);

    if (siblings) {
      siblings.push(entry);
    } else {
      this.byParent.set(entry.parent, [entry]);
    }
  }

  /** A card of a page (its region), undefined when the page knows none. */
  get(id: number): InsideEntry | undefined {
    return this.byId.get(id);
  }

  /** The cards lying on a page (its region, 0 for the first page). */
  within(level: number): readonly InsideEntry[] {
    return this.byParent.get(level) ?? [];
  }

  /**
   * isCard
   *
   * Args:    key: a brick's key in the live layer ('#<id>' for a baked one)
   * Returns: whether that brick is a page card, which draws its name in its tile rather than
   *          above it (docs/specs/page-cards-tile.md)
   */
  isCard(key: string): boolean {
    return this.cards.has(key);
  }

  /** How many portals the page knows. */
  get size(): number {
    return this.byId.size;
  }

  /** Every portal. */
  all(): IterableIterator<InsideEntry> {
    return this.byId.values();
  }
}

/**
 * contentsOf
 *
 * Args:    entry: a portal
 * Returns: the rectangle of its region its thumbnail shows: its contents' bounds, or, while it is
 *          empty or not baked, a rectangle of its box's size at its region's origin (where Ctrl+Alt+F
 *          puts what it holds)
 */
export function contentsOf(entry: InsideEntry): Rect {
  if (
    entry.bounds &&
    entry.bounds.maxX > entry.bounds.minX &&
    entry.bounds.maxY > entry.bounds.minY
  ) {
    return entry.bounds;
  }

  const origin = insideOrigin(entry.id);

  return {
    minX: origin.x,
    minY: origin.y,
    maxX: origin.x + Math.max(entry.width, 1),
    maxY: origin.y + Math.max(entry.height, 1),
  };
}

/**
 * thumbRect
 *
 * Args:    box: a portal's box, in its level's units; contents: the rectangle of its region shown
 * Returns: where the thumbnail lies in the box: the contents' ratio kept, as large as fits once
 *          THUMB_MARGIN of the box's smaller side is kept free all around, centred
 */
export function thumbRect(
  box: { x: number; y: number; width: number; height: number },
  contents: Rect,
): Rect {
  const margin = Math.min(box.width, box.height) * THUMB_MARGIN;
  const roomX = Math.max(box.width - 2 * margin, 1e-6);
  const roomY = Math.max(box.height - 2 * margin, 1e-6);
  const width = Math.max(contents.maxX - contents.minX, 1e-6);
  const height = Math.max(contents.maxY - contents.minY, 1e-6);
  const scale = Math.min(roomX / width, roomY / height);
  const minX = box.x + margin + (roomX - width * scale) / 2;
  const minY = box.y + margin + (roomY - height * scale) / 2;

  return { minX, minY, maxX: minX + width * scale, maxY: minY + height * scale };
}

/**
 * openView, closeView
 *
 * Args:    view: in the level holding the portal, or in its inside; entry: the portal
 * Returns: the same picture in the other level: the portal's contents laid exactly where its
 *          thumbnail lies, so that nothing moves when the view swaps from one to the other
 */
export function openView(view: View, entry: InsideEntry): View {
  const contents = contentsOf(entry);
  const thumb = thumbRect(entry, contents);
  const k = (contents.maxX - contents.minX) / (thumb.maxX - thumb.minX);

  return {
    centerX: contents.minX + (view.centerX - thumb.minX) * k,
    centerY: contents.minY + (view.centerY - thumb.minY) * k,
    scale: view.scale / k,
  };
}

export function closeView(view: View, entry: InsideEntry): View {
  const contents = contentsOf(entry);
  const thumb = thumbRect(entry, contents);
  const k = (contents.maxX - contents.minX) / (thumb.maxX - thumb.minX);

  return {
    centerX: thumb.minX + (view.centerX - contents.minX) / k,
    centerY: thumb.minY + (view.centerY - contents.minY) / k,
    scale: view.scale * k,
  };
}

/**
 * cardInInside
 *
 * Args:    entry: a card
 * Returns: its box as its page sees it after a swap in by the zoom: the rectangle of the page
 *          that the card's box covers once its contents lie where openView puts them
 */
export function cardInInside(entry: InsideEntry): Rect {
  const contents = contentsOf(entry);
  const thumb = thumbRect(entry, contents);
  const k = (contents.maxX - contents.minX) / (thumb.maxX - thumb.minX);
  const minX = contents.minX - (thumb.minX - entry.x) * k;
  const minY = contents.minY - (thumb.minY - entry.y) * k;

  return { minX, minY, maxX: minX + entry.width * k, maxY: minY + entry.height * k };
}

/**
 * spaceOf
 *
 * Args:    view: a view
 * Returns: the level it looks at: the inside holding its centre, 0 for the board
 */
export function spaceOf(view: View): number {
  return insideAt(view.centerX, view.centerY);
}

/**
 * levelRect
 *
 * Args:    level: an inside's id, 0 for the board
 * Returns: where the view's centre may go in it: the board within BOARD_EXTENT, or the inside's
 *          region
 */
export function levelRect(level: number): Rect {
  if (level === 0) {
    return { minX: -BOARD_EXTENT, minY: -BOARD_EXTENT, maxX: BOARD_EXTENT, maxY: BOARD_EXTENT };
  }

  const origin = insideOrigin(level);
  const minX = origin.x - INSIDE_PAD;
  const minY = origin.y - INSIDE_PAD;
  return { minX, minY, maxX: minX + INSIDE_SIDE, maxY: minY + INSIDE_SIDE };
}

/**
 * keepInLevel
 *
 * Args:    view: a view asked for; level: the level the view is in
 * Returns: the view, its centre kept within the level (levelRect): a pan never slides into
 *          another inside's region, nor out of one onto the board
 */
export function keepInLevel(view: View, level: number): View {
  const rect = levelRect(level);
  const centerX = Math.min(Math.max(view.centerX, rect.minX), rect.maxX - 1);
  const centerY = Math.min(Math.max(view.centerY, rect.minY), rect.maxY - 1);

  return centerX === view.centerX && centerY === view.centerY
    ? view
    : { centerX, centerY, scale: view.scale };
}

/**
 * pathTo
 *
 * Args:    space: an inside (0, the board); table: the portals
 * Returns: the portals from the outermost to it, the board left out; empty for the board, and
 *          cut where the page does not know a portal
 */
export function pathTo(space: number, table: InsideTable): InsideEntry[] {
  const path: InsideEntry[] = [];

  for (let id = space, guard = 0; id !== 0 && guard < 256; guard += 1) {
    const entry = table.get(id);

    if (!entry) {
      break;
    }

    path.unshift(entry);
    id = entry.parent;
  }

  return path;
}

/**
 * fitInside
 *
 * Args:    entry: a portal; viewport: the screen; margin: pixels kept around
 * Returns: the view, in its inside's units, showing its contents whole, centred
 */
export function fitInside(entry: InsideEntry, viewport: Viewport, margin: number): View {
  const rect = contentsOf(entry);
  const width = rect.maxX - rect.minX;
  const height = rect.maxY - rect.minY;

  return {
    centerX: (rect.minX + rect.maxX) / 2,
    centerY: (rect.minY + rect.maxY) / 2,
    scale: Math.min(
      Math.max(viewport.width - 2 * margin, 1) / width,
      Math.max(viewport.height - 2 * margin, 1) / height,
    ),
  };
}

/**
 * fitBox
 *
 * Args:    entry: a portal; viewport: the screen
 * Returns: the view, in the level holding it, where its thumbnail fills the screen as its contents
 *          do in fitInside with no margin: the view a flight into it ends on before the swap
 */
export function fitBox(entry: InsideEntry, viewport: Viewport): View {
  return closeView(fitInside(entry, viewport, 0), entry);
}

/**
 * Extent
 *
 * Usage:  where a brick's corner may lie: from (minX, minY) to (maxX, maxY), board units.
 */
export interface Extent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * extentAt
 *
 * Args:    x, y: a point, a brick's corner
 * Returns: where a brick's corner may lie in the level holding the point: the board within
 *          BOARD_EXTENT, or the region of the inside holding it, a brick's side kept clear of the
 *          far side; a move or a paste stays in its level
 */
export function extentAt(x: number, y: number): Extent {
  const rect = levelRect(insideAt(x, y));

  return {
    minX: rect.minX,
    minY: rect.minY,
    maxX: rect.maxX - MAX_USUAL_SIDE,
    maxY: rect.maxY - MAX_USUAL_SIDE,
  };
}

/**
 * A portal is entered by the zoom once its thumbnail fills this share of the screen
 * (docs/specs/portal-zoom.md): its contents fill as much right after the swap, well above
 * LEAVE_FILL.
 */
export const ENTER_FILL = 0.6;

/** An inside is left by the zoom once its contents fill less than this share of the screen. */
export const LEAVE_FILL = 0.35;

/** Past this share of the screen, the inside of the portal under the zoom is asked for. */
export const PREFETCH_FILL = 0.4;

/**
 * fillOf
 *
 * Args:    rect: a rectangle of the level the view is in; view, viewport: the view
 * Returns: the larger of its shares of the screen's width and of its height
 */
export function fillOf(rect: Rect, view: View, viewport: Viewport): number {
  return Math.max(
    ((rect.maxX - rect.minX) * view.scale) / Math.max(viewport.width, 1),
    ((rect.maxY - rect.minY) * view.scale) / Math.max(viewport.height, 1),
  );
}

/**
 * portalUnder
 *
 * Args:    table: the portals; level: the level the view is in; view, viewport: the view;
 *          point: a screen point
 * Returns: the portal of the level whose box holds the point, the last drawn first; undefined
 *          for none
 */
export function portalUnder(
  table: InsideTable,
  level: number,
  view: View,
  viewport: Viewport,
  point: { x: number; y: number },
): InsideEntry | undefined {
  const x = view.centerX + (point.x - viewport.width / 2) / view.scale;
  const y = view.centerY + (point.y - viewport.height / 2) / view.scale;
  const within = table.within(level);

  for (let i = within.length - 1; i >= 0; i -= 1) {
    const entry = within[i];

    if (
      entry &&
      x >= entry.x &&
      x <= entry.x + entry.width &&
      y >= entry.y &&
      y <= entry.y + entry.height
    ) {
      return entry;
    }
  }

  return undefined;
}

/**
 * Crossing
 *
 * Usage:  what a zoom does to the level (zoomCrossing): enter a portal, leave the inside the view
 *         is in, or nothing.
 */
export type Crossing =
  { kind: 'enter'; entry: InsideEntry } | { kind: 'leave'; entry: InsideEntry } | undefined;

/**
 * zoomCrossing
 *
 * Args:
 *   - table, level:   the portals, and the level the view is in
 *   - view, viewport: the view after the zoom
 *   - point:          the screen point the zoom went toward
 *   - factor:         the zoom's factor, above 1 zooming in
 *   - stopped:        whether the level's zoom limits stopped it
 * Returns: the crossing the zoom makes (docs/specs/portal-zoom.md, items 1 to 3)
 * Purpose: zooming in on a portal until its thumbnail fills ENTER_FILL of the screen (or the largest
 *          zoom) enters it; zooming out of an inside until its contents fill less than LEAVE_FILL
 *          (or the smallest zoom) leaves it. Only a zoom in enters and only a zoom out leaves, so
 *          the thresholds' gap keeps the view from crossing back and forth
 */
export function zoomCrossing(
  table: InsideTable,
  level: number,
  view: View,
  viewport: Viewport,
  point: { x: number; y: number },
  factor: number,
  stopped: boolean,
): Crossing {
  if (factor > 1) {
    const entry = portalUnder(table, level, view, viewport, point);

    if (
      entry &&
      (stopped || fillOf(thumbRect(entry, contentsOf(entry)), view, viewport) >= ENTER_FILL)
    ) {
      return { kind: 'enter', entry };
    }

    return undefined;
  }

  if (factor < 1 && level !== 0) {
    const entry = table.get(level);

    if (entry && (stopped || fillOf(contentsOf(entry), view, viewport) < LEAVE_FILL)) {
      return { kind: 'leave', entry };
    }
  }

  return undefined;
}

/** How long the thumbnail fades out over the contents after a swap in by the zoom. */
export const ENTER_FADE_MS = 150;

/**
 * CardPlace
 *
 * Usage:  a card a page was opened through, kept in the window's history entry of that page
 *         (docs/specs/notebook.md, item 5): the page holding it, the page it shows (its inside),
 *         its box and the bounds its thumbnail showed, enough to go Back through it by a zoom out.
 */
export interface CardPlace {
  page: number;
  inside: number;
  x: number;
  y: number;
  width: number;
  height: number;
  bounds: Rect | null;
}

/**
 * placeOfCard
 *
 * Args:    entry: a card; page: the id of the page holding it
 * Returns: what the window's history keeps of it
 */
export function placeOfCard(entry: InsideEntry, page: number): CardPlace {
  return {
    page,
    inside: entry.id,
    x: entry.x,
    y: entry.y,
    width: entry.width,
    height: entry.height,
    bounds: entry.bounds ?? null,
  };
}

/**
 * cardOf
 *
 * Args:    state: a window's history entry's state
 * Returns: the card its page was opened through, undefined for none
 */
export function cardOf(state: unknown): CardPlace | undefined {
  const via =
    typeof state === 'object' && state !== null ? (state as { via?: unknown }).via : undefined;

  if (typeof via !== 'object' || via === null) {
    return undefined;
  }

  const place = via as Partial<CardPlace>;
  const numbers = [place.page, place.inside, place.x, place.y, place.width, place.height];

  return numbers.every((value) => typeof value === 'number' && Number.isFinite(value))
    ? (place as CardPlace)
    : undefined;
}

/**
 * entryOfCard
 *
 * Args:    place: a card kept in the history; bounds: its page's contents now, when known
 * Returns: the card as the views' mappings take it, showing those contents
 */
export function entryOfCard(place: CardPlace, bounds: Rect | undefined): InsideEntry {
  return {
    id: place.inside,
    card: '',
    key: '',
    x: place.x,
    y: place.y,
    width: place.width,
    height: place.height,
    title: '',
    fill: 0,
    parent: 0,
    count: 0,
    own: 0,
    bounds: bounds ?? place.bounds ?? undefined,
    thumb: undefined,
  };
}
