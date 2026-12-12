// The portals' thumbnails on the screen (docs/specs/portals.md): each portal of the level the view
// is in shows the picture of its inside the server baked, fitted in its box (insides.ts,
// thumbRect), with a badge counting what it holds; an empty one says how to open it, and one whose
// thumbnail is not there yet (still baked, or on its way) says so in its middle. The
// thumbnails are loaded for the portals large enough on the screen, the largest first, and at
// most THUMB_TEXTURES are held on the GPU, the least recently drawn released first. Inside a
// portal, its own thumbnail is drawn where its contents lie while their chunks are still on their
// way, so the swap from the level above never shows an empty board. A thumbnail grown on the
// screen past its pixels is drawn sharp, painted again by the server on demand
// (docs/specs/portal-zoom.md), a few held at once. A note's card has no picture: it shows the
// note's first lines (docs/specs/notes.md, item 4), laid out once at a fixed width and scaled.
import { CanvasTextMetrics, Container, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { sharpUrl, thumbUrl } from '../api/client.js';
import { textureOf } from './board-images.js';
import type { View, Viewport } from './camera.js';
import {
  contentsOf,
  thumbRect,
  THUMB_MIN_PX,
  type InsideEntry,
  type InsideTable,
} from './insides.js';
import type { Rect } from './rect.js';

/** The most thumbnails held on the GPU at once (384 px a side: about 38 MB). */
export const THUMB_TEXTURES = 64;

/**
 * The most sharp thumbnails held at once (1 536 px a side, about 9 MB each): the portal zoomed
 * into and the few around it (docs/specs/portal-zoom.md).
 */
export const SHARP_TEXTURES = 3;

// Past this many times its pixels on the screen, a thumbnail is asked for sharp
const SHARP_PAST = 1.25;

// The most thumbnails asked for at once
const MAX_LOADING = 4;

// The badge's and the hint's look
const BADGE_FONT = { fontFamily: 'Inter, system-ui, sans-serif', fontSize: 12, fill: 0x5c6370 };

// A note's first lines on its card: laid out at this width and scaled to the card's, so zooming
// never lays them out again; at most this many characters, so they keep within the card
const EXCERPT_FONT = new TextStyle({
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: 12,
  lineHeight: 17,
  fill: 0x3d434d,
  wordWrap: true,
  wordWrapWidth: 260,
});
const EXCERPT_WIDTH = 260;
const EXCERPT_CHARACTERS = 200;
// Its lines' height at most, laid out: past it the hint shows in its place
const EXCERPT_HEIGHT = 7 * 17;

/**
 * plainExcerpt
 *
 * Args:    markdown: a note's first characters
 * Returns: them as plain text for its card: the Markdown's marks (headings, lists, quotes,
 *          callouts' types, emphasis, code, links' addresses) taken away, blank lines, tables'
 *          rows and blocks' fences dropped, cut to EXCERPT_CHARACTERS
 */
export function plainExcerpt(markdown: string): string {
  const lines = markdown
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/, '')
        .replace(/^\[!\w+\][+-]?\s*/, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|==|~~|\*|_|`)/g, '')
        .trim(),
    )
    .filter((line) => line !== '' && !/^(-{3,}|```.*|\$\$|\|.*)$/.test(line));
  const text = lines.join('\n');

  return text.length > EXCERPT_CHARACTERS ? `${text.slice(0, EXCERPT_CHARACTERS - 1)}…` : text;
}

// A thumbnail held: its revision, its texture once loaded, and the frame it was last drawn at
interface Held {
  rev: number;
  texture: Texture | undefined;
  bytes: number;
  usedAt: number;
}

// What is drawn for one portal: its thumbnail, its badge, and a note's first lines
interface Drawn {
  sprite: Sprite;
  badge: Text;
  excerpt: Text;
  // The excerpt its text was fitted from, so it is laid out again only when it changes
  shown: string;
}

// An excerpt cut to the lines that fit in EXCERPT_HEIGHT once wrapped, an ellipsis ending it when
// lines were dropped: measured when the note's text changes, never at a frame
function fitted(excerpt: string): string {
  const lines = excerpt.split('\n');
  let text = excerpt;

  while (
    lines.length > 1 &&
    CanvasTextMetrics.measureText(text, EXCERPT_FONT).height > EXCERPT_HEIGHT
  ) {
    lines.pop();
    text = `${lines.join('\n')}…`;
  }

  return text;
}

/**
 * BoardPortals
 *
 * Usage:  `layer` in the stage, over the bricks; `update` at each frame with the level shown;
 *         `destroy` with the renderer.
 */
export class BoardPortals {
  readonly layer = new Container();
  /** The GPU bytes the thumbnails hold. */
  textureBytes = 0;
  /** Called when a thumbnail arrives, to draw it. */
  onLoaded: () => void = () => undefined;
  /** The notes' first lines as their cards show them, by their region (docs/specs/notes.md). */
  excerpts: ReadonlyMap<number, string> = new Map();
  private readonly held = new Map<number, Held>();
  private readonly sharp = new Map<number, Held>();
  // Each card's sprite and badge, by its key: several cards of one page share its texture
  private readonly drawn = new Map<string, Drawn>();
  private readonly backdrop = new Sprite();
  private loading = 0;
  private frameCount = 0;
  private destroyed = false;

  // The canvas's resolution, read when a badge is first made: PixiJS knows it once started
  constructor(private readonly resolution: () => number) {
    this.backdrop.visible = false;
    this.layer.addChild(this.backdrop);
  }

  /**
   * update
   *
   * Args:
   *   - table:     the portals the page knows
   *   - level:     the level the view is in (0, the board)
   *   - view, viewport: the view
   *   - version:   the board's, which names the thumbnails
   *   - waiting:   whether chunks of the view are still on their way
   *   - fade:      the alpha of the level's own thumbnail over its contents after a swap in by
   *                the zoom, 0 for none (docs/specs/portal-zoom.md, item 5)
   * Returns: the draw calls made
   * Purpose: places a thumbnail and a badge over each portal of the level on the screen, asks
   *          for the thumbnails missing, and draws the level's own thumbnail under its contents
   *          while they load
   */
  update(
    table: InsideTable,
    level: number,
    view: View,
    viewport: Viewport,
    version: number,
    waiting: boolean,
    fade = 0,
  ): number {
    this.frameCount += 1;
    let calls = 0;
    const seen = new Set<string>();
    const wanted: { entry: InsideEntry; width: number }[] = [];

    for (const entry of table.within(level)) {
      const box = screenOf(
        { minX: entry.x, minY: entry.y, maxX: entry.x + entry.width, maxY: entry.y + entry.height },
        view,
        viewport,
      );

      if (
        box.width < THUMB_MIN_PX ||
        box.x > viewport.width ||
        box.y > viewport.height ||
        box.x + box.width < 0 ||
        box.y + box.height < 0
      ) {
        continue;
      }

      seen.add(entry.card);
      const drawn = this.drawnOf(entry.card);
      const texture = this.textureOf(entry);

      if (this.stale(entry)) {
        wanted.push({ entry, width: box.width });
      }

      if (texture && entry.bounds) {
        const rect = screenOf(thumbRect(entry, contentsOf(entry)), view, viewport);
        drawn.sprite.texture = this.sharpened(entry, rect.width, version) ?? texture;
        drawn.sprite.position.set(rect.x, rect.y);
        drawn.sprite.width = rect.width;
        drawn.sprite.height = rect.height;
        drawn.sprite.visible = true;
        calls += 1;
      } else {
        drawn.sprite.visible = false;
      }

      // A note's card: its first lines, scaled to the card, when they fit in it
      const excerpt = this.excerpts.get(entry.id);
      const excerptScale = (box.width * 0.88) / EXCERPT_WIDTH;
      const excerptShown =
        excerpt !== undefined &&
        excerpt !== '' &&
        box.width >= 80 &&
        EXCERPT_HEIGHT * excerptScale <= box.height * 0.8;

      if (excerptShown) {
        if (drawn.shown !== excerpt) {
          drawn.shown = excerpt;
          drawn.excerpt.text = fitted(excerpt);
        }

        drawn.excerpt.scale.set(excerptScale);
        drawn.excerpt.position.set(box.x + box.width * 0.06, box.y + box.height * 0.14);
        drawn.excerpt.visible = true;
        calls += 1;
      } else {
        drawn.excerpt.visible = false;
      }

      // The badge in the box's bottom-right corner; a hint in the middle of an empty portal, and
      // of one whose thumbnail has not come yet, so that a card never shows a blank box
      const empty = entry.count === 0 && !entry.bounds && !excerptShown;
      const note = excerptShown || excerpt !== undefined;
      const coming = !empty && !drawn.sprite.visible;
      const label = empty
        ? 'Double-click to open'
        : coming
          ? 'Preparing the preview…'
          : `⊕ ${String(entry.count)}`;
      const size = Math.min(12, box.height * 0.12, box.width * 0.08);

      // A note's card counts no bricks and waits for no picture: its lines, or its hint alone
      if (note && !empty) {
        drawn.badge.visible = false;
      } else if (size >= 7) {
        if (drawn.badge.text !== label) {
          drawn.badge.text = label;
        }

        drawn.badge.scale.set(size / 12);

        if (empty || coming) {
          drawn.badge.anchor.set(0.5);
          drawn.badge.position.set(box.x + box.width / 2, box.y + box.height / 2);
        } else {
          drawn.badge.anchor.set(1, 1);
          drawn.badge.position.set(box.x + box.width - size * 0.6, box.y + box.height - size * 0.4);
        }

        drawn.badge.visible = true;
        calls += 1;
      } else {
        drawn.badge.visible = false;
      }
    }

    for (const [card, drawn] of this.drawn) {
      if (!seen.has(card)) {
        drawn.sprite.visible = false;
        drawn.badge.visible = false;
        drawn.excerpt.visible = false;
      }
    }

    // Inside a portal, its thumbnail under its contents while they load
    const own = level === 0 ? undefined : table.get(level);
    const ownTexture = own ? this.textureOf(own) : undefined;

    if (own && this.stale(own)) {
      wanted.push({ entry: own, width: Number.MAX_SAFE_INTEGER });
    }

    if (own?.bounds && ownTexture && (waiting || fade > 0)) {
      this.backdrop.alpha = waiting ? 1 : fade;
      const rect = screenOf(contentsOf(own), view, viewport);
      this.backdrop.texture = this.sharpened(own, rect.width, version) ?? ownTexture;
      this.backdrop.position.set(rect.x, rect.y);
      this.backdrop.width = rect.width;
      this.backdrop.height = rect.height;
      this.backdrop.visible = true;
      calls += 1;
    } else {
      this.backdrop.visible = false;
    }

    wanted.sort((a, b) => b.width - a.width);

    for (const { entry } of wanted) {
      if (this.loading >= MAX_LOADING) {
        break;
      }

      this.load(entry, version);
    }

    this.layer.visible = calls > 0;
    return calls;
  }

  /**
   * prefetch
   *
   * Args:    entry: a portal about to be opened; version: the board's
   * Purpose: its thumbnail asked for at once, so the swap into it can show it
   */
  prefetch(entry: InsideEntry, version: number): void {
    if (this.stale(entry)) {
      this.load(entry, version);
    }
  }

  /** Frees every texture and display object. */
  destroy(): void {
    this.destroyed = true;

    for (const held of [...this.held.values(), ...this.sharp.values()]) {
      held.texture?.destroy(true);
    }

    this.held.clear();
    this.sharp.clear();
    this.layer.destroy({ children: true });
  }

  // Whether a portal's thumbnail is not held at its current revision
  private stale(entry: InsideEntry): boolean {
    return entry.thumb !== undefined && this.held.get(entry.id)?.rev !== entry.thumb.rev;
  }

  // The thumbnail of a portal's current revision, undefined until loaded; marks it used
  private textureOf(entry: InsideEntry): Texture | undefined {
    const held = this.held.get(entry.id);

    if (!held || !entry.thumb) {
      return undefined;
    }

    held.usedAt = this.frameCount;
    // An older revision is drawn until the new one arrives
    return held.texture;
  }

  // Asks for a portal's thumbnail; an older revision stays drawn until it arrives
  private load(entry: InsideEntry, version: number, sharp = false): void {
    const thumb = entry.thumb;
    const store = sharp ? this.sharp : this.held;
    const held = store.get(entry.id);

    if (!thumb || held?.rev === thumb.rev) {
      return;
    }

    const id = entry.id;
    const rev = thumb.rev;

    if (held) {
      held.rev = rev;
    } else {
      store.set(id, { rev, texture: undefined, bytes: 0, usedAt: this.frameCount });
    }

    const url = (sharp ? sharpUrl : thumbUrl)(version, id, rev);

    this.loading += 1;
    void fetch(url)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`GET ${url} answered ${String(response.status)}`);
        }

        return textureOf(
          await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' }),
        );
      })
      .then(
        (loaded) => {
          this.loading -= 1;
          const now = store.get(id);

          if (this.destroyed || now?.rev !== rev) {
            loaded.texture.destroy(true);
            return;
          }

          now.texture?.destroy(true);
          this.textureBytes += loaded.bytes - now.bytes;
          now.texture = loaded.texture;
          now.bytes = loaded.bytes;
          this.evict(store, sharp ? SHARP_TEXTURES : THUMB_TEXTURES);
          this.onLoaded();
        },
        () => {
          this.loading -= 1;
          // Asked again at a later revision; this one is left without a picture
        },
      );
  }

  // The least recently drawn thumbnails released past THUMB_TEXTURES
  private evict(store: Map<number, Held>, most: number): void {
    const loaded = [...store.entries()].filter(([, held]) => held.texture);

    if (loaded.length <= most) {
      return;
    }

    loaded.sort((a, b) => a[1].usedAt - b[1].usedAt);

    for (const [id, held] of loaded.slice(0, loaded.length - most)) {
      // Its cards hidden until the next frame draws them again, with what is left
      for (const drawn of this.drawn.values()) {
        if (drawn.sprite.texture === held.texture) {
          drawn.sprite.visible = false;
        }
      }

      if (this.backdrop.texture === held.texture) {
        this.backdrop.visible = false;
      }

      held.texture?.destroy(true);
      this.textureBytes -= held.bytes;
      store.delete(id);
    }
  }

  // The sharp thumbnail of a portal drawn `width` pixels wide, past SHARP_PAST times its
  // thumbnail's own width (docs/specs/portal-zoom.md): asked for when missing, undefined until it
  // arrives (the thumbnail drawn meanwhile); marks it used
  private sharpened(entry: InsideEntry, width: number, version: number): Texture | undefined {
    if (!entry.thumb || width <= entry.thumb.width * SHARP_PAST) {
      return undefined;
    }

    const held = this.sharp.get(entry.id);

    if (held?.rev !== entry.thumb.rev) {
      if (this.loading < MAX_LOADING) {
        this.load(entry, version, true);
      }

      return held?.texture;
    }

    held.usedAt = this.frameCount;
    return held.texture;
  }

  // A portal's sprite and badge, made at its first drawing
  private drawnOf(card: string): Drawn {
    let drawn = this.drawn.get(card);

    if (!drawn) {
      const sprite = new Sprite();
      sprite.visible = false;
      const badge = new Text({ text: '', style: BADGE_FONT, resolution: this.resolution() * 2 });
      badge.visible = false;
      const excerpt = new Text({
        text: '',
        style: EXCERPT_FONT,
        resolution: this.resolution() * 2,
      });
      excerpt.visible = false;
      this.layer.addChild(sprite, badge, excerpt);
      drawn = { sprite, badge, excerpt, shown: '' };
      this.drawn.set(card, drawn);
    }

    return drawn;
  }
}

// A rectangle of the level, on the screen
function screenOf(
  rect: Rect,
  view: View,
  viewport: Viewport,
): { x: number; y: number; width: number; height: number } {
  return {
    x: (rect.minX - view.centerX) * view.scale + viewport.width / 2,
    y: (rect.minY - view.centerY) * view.scale + viewport.height / 2,
    width: (rect.maxX - rect.minX) * view.scale,
    height: (rect.maxY - rect.minY) * view.scale,
  };
}
