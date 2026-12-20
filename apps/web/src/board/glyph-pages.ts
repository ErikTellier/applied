// The glyphs' atlas as several pages (docs/specs/typography.md): four families in their weights are
// more characters than one page holds. The pages are filled one after the other, shelf by shelf, as
// texts ask for characters; once all are full, the page least recently used is emptied for the
// next characters, never one the last two frames drew, so the texts on the screen keep their
// glyphs. Whoever keeps glyphs (a cell of texts, the live texts, the arrows' labels) keeps the
// pages they lie on, says each frame that it draws them (touch) and writes them again once one was
// emptied since (stale). Kept apart from PixiJS so it is tested without a GPU; the texture is
// glyph-atlas.ts. Nothing here allocates while nothing is placed.

/** A page's side, in pixels: some four hundred characters. */
export const PAGE_PX = 1024;

/** The pages of the atlas. */
export const PAGE_COUNT = 4;

/** The frames after a repacking during which none is tried again: what still finds no room then is
 * more than the pages hold, and the board rests. */
export const REPACK_FRAMES = 60;

/**
 * GlyphCell
 *
 * Usage:  where a glyph's field was laid: its page and its corner in it, in pixels.
 */
export interface GlyphCell {
  page: number;
  x: number;
  y: number;
}

// A page: its bytes (made when it is first filled), whether no glyph lies on it, its shelf being filled, the frame it was last
// used, how many pages had been emptied when it last was, and the rows not yet sent to the GPU
interface Page {
  bytes: Uint8Array<ArrayBuffer> | undefined;
  blank: boolean;
  shelfX: number;
  shelfY: number;
  shelfHeight: number;
  used: number;
  emptiedAt: number;
  dirtyFrom: number;
  dirtyTo: number;
}

/**
 * GlyphPages
 *
 * Usage:  `new GlyphPages(solid, onEmptied)`: solid, a field laid in the first corner of every page, where
 *         a divider's rule reads the inside; onEmptied, told a page whose glyphs are gone. place() a
 *         glyph's field; nextFrame() once a frame, touch() the pages drawn.
 */
export class GlyphPages {
  /** How many times a page was emptied: what a holder of glyphs compares (stale). */
  emptied = 0;
  /** How many glyphs found no room, every page on the screen. */
  missed = 0;
  /** The pages met since it was last set to 0, a bit a page: what a text's glyphs lie on. */
  met = 0;
  private frame = 2;
  // The misses already answered (makeRoom), and the frame the pages were last repacked
  private answered = 0;
  private repackedAt = -Infinity;
  private open = 0;
  private readonly pages: Page[];

  constructor(
    private readonly solid: { field: Uint8ClampedArray; side: number },
    private readonly onEmptied: (page: number) => void = () => undefined,
    private readonly side = PAGE_PX,
    count = PAGE_COUNT,
  ) {
    this.pages = Array.from({ length: count }, () => ({
      bytes: undefined,
      blank: true,
      shelfX: 0,
      shelfY: 0,
      shelfHeight: 0,
      used: 0,
      emptiedAt: 0,
      dirtyFrom: side,
      dirtyTo: 0,
    }));
  }

  /** The pages there are, filled or not. */
  get count(): number {
    return this.pages.length;
  }

  /** A frame begins: the pages drawn two frames ago may be emptied. */
  nextFrame(): void {
    this.frame += 1;
  }

  /** Whether a glyph found no room since makeRoom() was last called: another frame is needed. */
  get short(): boolean {
    return this.missed !== this.answered;
  }

  /**
   * makeRoom
   *
   * Purpose: called as a frame begins, after nextFrame(): when a glyph found no room and no page may
   *          be emptied, all are. A few letters the texts on the screen share keep every page in use,
   *          however full of glyphs nobody draws any more; written again, what is on the screen
   *          takes its own room alone. Not again for REPACK_FRAMES
   */
  makeRoom(): void {
    if (!this.short) {
      return;
    }

    this.answered = this.missed;

    if (this.roomy || this.frame - this.repackedAt < REPACK_FRAMES) {
      return;
    }

    this.repackedAt = this.frame;
    this.open = 0;

    for (let i = 0; i < this.pages.length; i += 1) {
      this.empty(i);
    }
  }

  /**
   * touch
   *
   * Args:    mask: the pages drawn this frame, a bit a page
   */
  touch(mask: number): void {
    for (let i = 0; i < this.pages.length; i += 1) {
      const page = this.pages[i];

      if (page && (mask & (1 << i)) !== 0) {
        page.used = this.frame;
      }
    }
  }

  /**
   * use
   *
   * Args:    page: the page of a glyph a text is being written with
   * Purpose: the page kept while the text is drawn, and added to those met
   */
  use(page: number): void {
    const one = this.pages[page];

    if (one) {
      one.used = this.frame;
      this.met |= 1 << page;
    }
  }

  /**
   * stale
   *
   * Args:    mask: the pages some glyphs lie on; since: `emptied` when they were written
   * Returns: whether one of those pages was emptied since: the glyphs are written again
   */
  stale(mask: number, since: number): boolean {
    if (since === this.emptied) {
      return false;
    }

    for (let i = 0; i < this.pages.length; i += 1) {
      if ((mask & (1 << i)) !== 0 && (this.pages[i]?.emptiedAt ?? 0) > since) {
        return true;
      }
    }

    return false;
  }

  /** Whether a page is empty or may be emptied: a text that missed glyphs may find room. */
  get roomy(): boolean {
    for (const page of this.pages) {
      if (page.blank || page.used < this.frame - 1) {
        return true;
      }
    }

    return false;
  }

  /**
   * place
   *
   * Args:    field: a glyph's distance field; width, height: its size, in pixels
   * Returns: where it was laid, its page marked used; undefined when no page has room and none may be
   *          emptied
   */
  place(field: Uint8ClampedArray, width: number, height: number): GlyphCell | undefined {
    let at = this.lay(this.open, field, width, height);

    if (!at) {
      const next = this.nextPage();

      if (next === undefined) {
        this.missed += 1;
        return undefined;
      }

      this.open = next;
      at = this.lay(next, field, width, height);
    }

    return at;
  }

  /**
   * bytesOf
   *
   * Args:    page: a page's index
   * Returns: its pixels, a byte each, undefined while nothing was laid on it
   */
  bytesOf(page: number): Uint8Array<ArrayBuffer> | undefined {
    return this.pages[page]?.bytes;
  }

  /**
   * takeDirty
   *
   * Args:    page: a page's index; send: called with the first row not yet sent and the one after the
   *          last, when there are some
   * Purpose: the rows changed since the last call sent to the GPU, once
   */
  takeDirty(page: number, send: (from: number, to: number) => void): void {
    const one = this.pages[page];

    if (one && one.dirtyTo > one.dirtyFrom) {
      const { dirtyFrom, dirtyTo } = one;
      one.dirtyFrom = this.side;
      one.dirtyTo = 0;
      send(dirtyFrom, dirtyTo);
    }
  }

  // The page filled next: one with no glyph, else the least recently used but by the last two
  // frames, emptied
  private nextPage(): number | undefined {
    let found: number | undefined;
    let oldest = this.frame - 1;

    for (let i = 0; i < this.pages.length; i += 1) {
      const page = this.pages[i];

      if (page?.blank === true) {
        return i;
      }

      if (page && page.used < oldest) {
        oldest = page.used;
        found = i;
      }
    }

    if (found !== undefined) {
      this.empty(found);
    }

    return found;
  }

  // A page's glyphs gone, its solid patch laid again, whoever kept some told (stale, onEmptied)
  private empty(index: number): void {
    const page = this.pages[index];

    if (!page) {
      return;
    }

    this.emptied += 1;
    page.emptiedAt = this.emptied;
    page.bytes?.fill(0);
    page.shelfX = 0;
    page.shelfY = 0;
    page.shelfHeight = 0;
    page.used = 0;
    page.blank = true;
    // All of it is sent again
    page.dirtyFrom = 0;
    page.dirtyTo = this.side;
    this.laySolid(page);
    this.onEmptied(index);
  }

  // A field laid on a page at its shelf's free x, or on a new shelf; undefined when it does not fit
  private lay(
    index: number,
    field: Uint8ClampedArray,
    width: number,
    height: number,
  ): GlyphCell | undefined {
    const page = this.pages[index];

    if (!page) {
      return undefined;
    }

    if (page.bytes === undefined) {
      page.bytes = new Uint8Array(this.side * this.side);
      this.laySolid(page);
    }

    const wraps = page.shelfX + width > this.side;
    const x = wraps ? 0 : page.shelfX;
    const y = wraps ? page.shelfY + page.shelfHeight : page.shelfY;

    if (x + width > this.side || y + height > this.side) {
      return undefined;
    }

    if (wraps) {
      page.shelfHeight = 0;
    }

    page.shelfY = y;
    this.write(page, field, width, height, x, y);
    page.used = this.frame;
    page.blank = false;
    this.met |= 1 << index;

    return { page: index, x, y };
  }

  // The solid patch, first on every page, at the same place
  private laySolid(page: Page): void {
    this.write(page, this.solid.field, this.solid.side, this.solid.side, 0, 0);
  }

  // A field's rows copied on the page, the shelf moved past it
  private write(
    page: Page,
    field: Uint8ClampedArray,
    width: number,
    height: number,
    x: number,
    y: number,
  ): void {
    for (let row = 0; row < height; row += 1) {
      page.bytes?.set(field.subarray(row * width, (row + 1) * width), (y + row) * this.side + x);
    }

    page.shelfX = x + width;
    page.shelfHeight = Math.max(page.shelfHeight, height);
    page.dirtyFrom = Math.min(page.dirtyFrom, y);
    page.dirtyTo = Math.max(page.dirtyTo, y + height);
  }
}
