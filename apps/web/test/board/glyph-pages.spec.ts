// The glyphs' atlas pages (docs/specs/typography.md): filled one after the other; once all are full, the
// least recently used emptied, never one the last two frames drew; the rows changed sent once.
import { GlyphPages, REPACK_FRAMES } from '../../src/board/glyph-pages.js';

// Pages 8 pixels a side with a solid patch of 2 in their corner: after it, a glyph of 4 × 4 fits beside,
// then one on the next shelf
const solid = { field: new Uint8ClampedArray(4).fill(9), side: 2 };
const glyph = (value: number): Uint8ClampedArray => new Uint8ClampedArray(16).fill(value);

function made(count = 2) {
  const gone: number[] = [];
  const pages = new GlyphPages(solid, (page) => gone.push(page), 8, count);
  const place = (value: number) => pages.place(glyph(value), 4, 4);
  return { pages, gone, place };
}

const dirty = (pages: GlyphPages, page: number): [number, number][] => {
  const rows: [number, number][] = [];
  pages.takeDirty(page, (from, to) => rows.push([from, to]));
  return rows;
};

describe('GlyphPages', () => {
  it('lays the solid patch, then the glyphs shelf by shelf, then the next page', () => {
    const { pages, place } = made();

    expect(pages.bytesOf(0)).toBeUndefined();
    expect(place(1)).toEqual({ page: 0, x: 2, y: 0 });
    expect(place(2)).toEqual({ page: 0, x: 0, y: 4 });
    expect(place(3)).toEqual({ page: 0, x: 4, y: 4 });
    expect(pages.met).toBe(1);
    expect(place(4)).toEqual({ page: 1, x: 2, y: 0 });
    expect(pages.met).toBe(3);

    const bytes = pages.bytesOf(0);
    expect([...(bytes?.subarray(0, 8) ?? [])]).toEqual([9, 9, 1, 1, 1, 1, 0, 0]);
    expect([...(bytes?.subarray(32, 40) ?? [])]).toEqual([2, 2, 2, 2, 3, 3, 3, 3]);
  });

  it('sends the rows that changed, once', () => {
    const { pages, place } = made();
    place(1);
    expect(dirty(pages, 0)).toEqual([[0, 4]]);
    expect(dirty(pages, 0)).toEqual([]);
    place(2);
    expect(dirty(pages, 0)).toEqual([[4, 8]]);
    expect(dirty(pages, 1)).toEqual([]);
  });

  it('empties the page least recently used, never one the last two frames drew', () => {
    const { pages, gone, place } = made();

    for (let i = 0; i < 6; i += 1) {
      place(i + 1);
    }

    // Both pages drawn this frame, then the last: no room
    expect(pages.roomy).toBe(false);
    expect(place(7)).toBeUndefined();
    pages.nextFrame();
    pages.touch(0b10);
    expect(place(7)).toBeUndefined();
    expect(pages.missed).toBe(2);
    expect(gone).toEqual([]);

    // Page 0 drawn no more, page 1 still: page 0 goes
    const since = pages.emptied;
    pages.nextFrame();
    pages.touch(0b10);
    expect(pages.roomy).toBe(true);
    dirty(pages, 0);
    expect(place(7)).toEqual({ page: 0, x: 2, y: 0 });
    expect(gone).toEqual([0]);
    expect(dirty(pages, 0)).toEqual([[0, 8]]);
    expect([...(pages.bytesOf(0)?.subarray(0, 8) ?? [])]).toEqual([9, 9, 7, 7, 7, 7, 0, 0]);

    // Glyphs written before on page 0 are stale, those on page 1 are not, nor those written since
    expect(pages.stale(0b01, since)).toBe(true);
    expect(pages.stale(0b10, since)).toBe(false);
    expect(pages.stale(0b11, pages.emptied)).toBe(false);
  });

  it('empties every page when texts all in view leave no room, then rests a while', () => {
    const { pages, gone, place } = made();

    for (let i = 0; i < 6; i += 1) {
      place(i + 1);
    }

    // Nothing missed: nothing done
    pages.nextFrame();
    pages.makeRoom();
    expect(gone).toEqual([]);

    // A text drawn at every frame has a letter on each page: none is ever free
    pages.touch(0b11);
    expect(place(7)).toBeUndefined();
    expect(pages.short).toBe(true);
    const since = pages.emptied;
    pages.nextFrame();
    pages.makeRoom();
    expect(pages.short).toBe(false);
    expect(gone).toEqual([0, 1]);
    expect(pages.roomy).toBe(true);
    expect(pages.stale(0b01, since) && pages.stale(0b10, since)).toBe(true);

    for (let i = 0; i < 6; i += 1) {
      expect(place(i + 1)).toBeDefined();
    }

    // The screen alone is more than the pages hold: not emptied again at each frame
    expect(place(7)).toBeUndefined();
    pages.nextFrame();
    pages.makeRoom();
    expect(gone).toEqual([0, 1]);
    expect(pages.short).toBe(false);

    for (let i = 0; i < REPACK_FRAMES; i += 1) {
      pages.nextFrame();
      pages.touch(0b11);
    }

    expect(place(7)).toBeUndefined();
    pages.nextFrame();
    pages.makeRoom();
    expect(gone).toEqual([0, 1, 0, 1]);
  });
});
