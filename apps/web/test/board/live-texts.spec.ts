// @vitest-environment jsdom
// What a page just written shows before the server bakes it, its bricks all live and no chunk of it
// on the screen (docs/specs/live-layer.md): its texts ask for the font, those of the other pages take
// no glyph, and its boxes that blur what lies behind them are found.
import { insideOrigin, SHAPE_FRAME, SHAPE_ICON } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { formatStyle } from '@applied/contracts/style-more';
import { freeLookOf, NO_LOOK, packFreeLook } from '@applied/contracts/look';
import { Container, TextureSource } from 'pixi.js';
import { createBricksKit } from '../../src/board/board-bricks.js';
import { BoardEffects } from '../../src/board/board-effects.js';
import { BoardTexts } from '../../src/board/board-texts.js';
import type { BrickFont } from '../../src/board/brick-font.js';
import { GlyphPages } from '../../src/board/glyph-pages.js';
import { LiveLayer } from '../../src/board/live-layer.js';

const fields = (x: number, y: number, text: string, more: Partial<BrickFields> = {}) => ({
  ...{ x, y, width: 400, height: 200, fill: 0, border: 1, dashed: false, text, textSize: 1 },
  ...{ align: 0, shape: 0, handSized: false, color: 0, points: '', order: 1, groups: [] },
  ...{ angle: 0, locked: false, image: '' },
  ...more,
});

// A font of square letters, which notes those asked of it
function fontOf(): { font: BrickFont; asked: Set<string> } {
  const asked = new Set<string>();
  const solid = { field: new Uint8ClampedArray(4), side: 2 };
  const glyph = { advance: 0.5, x: 0, y: 0, width: 0.5, height: 0.5, u0: 0, v0: 0, u1: 1, v1: 1 };
  const font = {
    capHeight: 0.7,
    measure: (text: string) => Array.from(text).length * 0.5,
    glyphOf: (character: string) => {
      asked.add(character);
      return glyph;
    },
    solid: { u0: 0, v0: 0, u1: 1, v1: 1 },
    faces: { loaded: 1, missing: 0 },
    pages: new GlyphPages(solid),
    atlas: new TextureSource({ width: 1, height: 1 }),
  };

  return { font: font as unknown as BrickFont, asked };
}

describe('the live texts', () => {
  it('want the font once one may be read, with no chunk loaded', () => {
    const live = new LiveLayer();
    const texts = new BoardTexts();
    expect(texts.wanted(1, live)).toBe(false);

    // An icon's name is never drawn
    live.put('n-1', undefined, fields(0, 0, 'server', { shape: SHAPE_ICON }), 0);
    live.put('n-2', undefined, fields(0, 0, ''), 0);
    expect(texts.wanted(1, live)).toBe(false);

    live.put('n-3', undefined, fields(0, 0, 'Where to next?'), 0);
    expect(texts.wanted(0.01, live)).toBe(false);
    expect(texts.wanted(1, live)).toBe(true);
  });

  it('lay out the page shown alone, and the other once it is', () => {
    const live = new LiveLayer();
    const texts = new BoardTexts();
    const { font, asked } = fontOf();
    const [one, two] = [insideOrigin(1), insideOrigin(2)];
    live.put('n-1', undefined, fields(one.x, one.y, 'abc'), 0);
    live.put('n-2', undefined, fields(two.x, two.y, 'xyz'), 0);
    texts.setFont(font);

    live.setOrigin(one.x, one.y);
    expect(texts.updateLive(live, 1, () => undefined)).toBe(1);
    expect([...asked].sort().join('')).toBe('abc');

    asked.clear();
    live.setOrigin(two.x, two.y);
    expect(texts.updateLive(live, 1, () => undefined)).toBe(1);
    expect([...asked].sort().join('')).toBe('xyz');
  });
});

describe('the live boxes that blur their background', () => {
  it('are found with no chunk drawn, and none is below the squares’ zoom', () => {
    const live = new LiveLayer();
    const layers = {
      shadows: new Container(),
      bodies: new Container(),
    };
    const effects = new BoardEffects(layers, createBricksKit(), () => undefined);
    const look = packFreeLook({ ...freeLookOf(NO_LOOK), opacity: 40 });
    const styleMore = formatStyle({ effects: [{ kind: 'background', blur: 16 }] });
    live.put('n-1', undefined, fields(0, 0, '', { look, styleMore, shape: SHAPE_FRAME }), 0);
    effects.gatherLive(live);
    const view = { centerX: 200, centerY: 100, scale: 1 };
    const viewport = { width: 800, height: 600 };

    expect(effects.pickGlass([], live, view, viewport)).toBe(1);
    expect(effects.pickGlass(undefined, live, view, viewport)).toBe(0);
  });
});
