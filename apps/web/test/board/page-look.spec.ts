// A page's look (docs/specs/page-settings.md): a page of before keeps the board's dots of 20 on
// the plane's multiples; a page's background sets its grid's colour, darker on a light one, lighter
// on a dark one; a step chosen or the snap puts the grid on the page's own origin.
import { insideOrigin } from '@applied/contracts/brick';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import {
  DEFAULT_LOOK,
  GRID_DOT_COLOR,
  GRID_LINES,
  gridColour,
  isDark,
  mix,
  pageLook,
} from '../../src/board/page-look.js';
import { tileColours } from '../../src/board/card-tile.js';

describe('pageLook', () => {
  it('keeps the board’s own look for a page without settings, in any region', () => {
    expect(pageLook({ region: 0 })).toEqual(DEFAULT_LOOK);
    expect(pageLook({ region: 7, background: 0, grid: 0, gridStep: 0, snap: false })).toEqual(
      DEFAULT_LOOK,
    );
  });

  it('reads a background, lines and a step, the grid on the page’s origin', () => {
    const origin = insideOrigin(7);

    expect(
      pageLook({ region: 7, background: 0x0f172aff, grid: GRID_LINES, gridStep: 24, snap: true }),
    ).toEqual({
      background: 0x0f172a,
      kind: GRID_LINES,
      color: gridColour(0x0f172a),
      grid: { step: 24, ...origin },
      snap: true,
    });
    // The default step, on the page's origin once it snaps, so that its X and Y are multiples of it
    expect(pageLook({ region: 7, snap: true }).grid).toEqual({ step: 20, ...origin });
    expect(pageLook({ region: 0, gridStep: 8 }).grid).toEqual({ step: 8, x: 0, y: 0 });
    // A background alone moves no dot
    expect(pageLook({ region: 7, background: 0xffffffff }).grid).toEqual(DEFAULT_LOOK.grid);
  });
});

describe('gridColour', () => {
  it('is the design’s on the board’s own background, darker on light, lighter on dark', () => {
    const channels = (colour: number) => [colour >> 16, (colour >> 8) & 0xff, colour & 0xff];
    expect(gridColour(undefined)).toBe(GRID_DOT_COLOR);
    expect(gridColour(BOARD_BACKGROUND)).toBe(GRID_DOT_COLOR);

    for (const background of [0xffffff, 0xfef3c7, 0x0f172a, 0x000000]) {
      const under = channels(background);
      const dark = isDark(background);

      channels(gridColour(background)).forEach((value, i) => {
        expect(value > (under[i] ?? 0)).toBe(dark);
      });
    }

    expect(mix(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });
});

describe('tileColours', () => {
  it('takes the page’s background, its name light on a dark one, its fill’s otherwise', () => {
    expect(tileColours(2, 0x0f172a)).toMatchObject({ fill: 0x0f172a, name: 0xffffff });
    expect(isDark(tileColours(2, 0xfef3c7).name)).toBe(true);
    expect(tileColours(2, undefined)).toEqual(tileColours(2));
  });
});
