// The icons' atlas (docs/specs/icon-library.md, Tests: "the atlas's sizes and eviction"): the size
// an icon on screen is drawn from; a cell asked for once, written in when drawn, its place in the
// texture; another size of the icon standing in meanwhile; a full region making room with the cell
// seen least recently, never one wanted this frame nor one being drawn. And the cells' kinds
// (docs/specs/icon-sets.md): what the worker is asked for each kind, a logo's path filled in its
// colour and never blurred, a cloud icon's SVG sized and drawn in the cell's box, which cells the
// shader thresholds, and the tint flag written in an instance.
import { describe, expect, it, vi } from 'vitest';
import { writeCell } from '../../src/board/board-icons.js';
import {
  ATLAS_SIDE,
  CELL_ICON_SHARE,
  cellThresholded,
  drawIconCell,
  drawImageCell,
  IconAtlas,
  iconDrawRequest,
  iconLevel,
  ICON_LEVELS,
  sizedSvg,
  type AtlasCell,
} from '../../src/board/icon-atlas.js';
import type { IconEntry } from '../../src/board/icon-set.js';

// An atlas whose draws wait until the test lets them end
function atlasOf() {
  const asked: { name: string; level: number; done: () => void }[] = [];
  const disposed: string[] = [];
  let ready = 0;
  const atlas = new IconAtlas<string>(
    (name, level) =>
      new Promise<string>((resolve) => {
        asked.push({
          name,
          level,
          done: () => {
            resolve(`${name}@${String(level)}`);
          },
        });
      }),
    () => {
      ready += 1;
    },
    (picture) => {
      disposed.push(picture);
    },
  );

  return { atlas, asked, disposed, ready: () => ready };
}

// The draws let end, and their answers handled
async function finish(asked: { done: () => void }[]): Promise<void> {
  for (const draw of asked.splice(0)) {
    draw.done();
  }

  await Promise.resolve();
  await Promise.resolve();
}

describe('iconLevel', () => {
  it("takes the smallest size the icon's cell fits in, the largest past them", () => {
    expect(ICON_LEVELS).toEqual([32, 128, 512]);
    expect(iconLevel(10)).toBe(32);
    expect(iconLevel(32 * CELL_ICON_SHARE)).toBe(32);
    expect(iconLevel(32 * CELL_ICON_SHARE + 1)).toBe(128);
    expect(iconLevel(300)).toBe(512);
    expect(iconLevel(4000)).toBe(512);
  });
});

describe('IconAtlas', () => {
  it('asks for a cell once, and gives its place once drawn and written', async () => {
    const { atlas, asked, ready } = atlasOf();
    atlas.begin();
    expect(atlas.want('database', 32)).toBeUndefined();
    expect(atlas.want('database', 32)).toBeUndefined();
    expect(asked.map((draw) => draw.name)).toEqual(['database']);

    await finish(asked);
    expect(ready()).toBe(1);
    const writes = atlas.takeWrites();
    expect(writes).toEqual([{ picture: 'database@32', x: 0, y: 1536 }]);
    expect(atlas.takeWrites()).toEqual([]);

    atlas.begin();
    expect(atlas.want('database', 32)).toEqual({
      u0: 0,
      v0: 1536 / ATLAS_SIDE,
      u1: 32 / ATLAS_SIDE,
      v1: 1568 / ATLAS_SIDE,
      sdf: false,
    });
  });

  it('draws a size apart, another size of the icon standing in meanwhile', async () => {
    const { atlas, asked } = atlasOf();
    atlas.begin();
    atlas.want('user', 32);
    await finish(asked);
    atlas.takeWrites();

    atlas.begin();
    const standIn = atlas.want('user', 512);
    expect(standIn?.sdf).toBe(false);
    expect(asked.map((draw) => draw.level)).toEqual([512]);

    await finish(asked);
    expect(atlas.takeWrites()[0]).toMatchObject({ picture: 'user@512', x: 0, y: 0 });
    atlas.begin();
    expect(atlas.want('user', 512)?.sdf).toBe(true);
  });

  it('makes room with the cell seen least recently, never one wanted this frame', async () => {
    const { atlas, asked } = atlasOf();

    // The 512's region holds 8 cells: all filled, one frame each
    for (let i = 0; i < 8; i++) {
      atlas.begin();
      atlas.want(`icon-${String(i)}`, 512);
      await finish(asked);
    }

    atlas.takeWrites();
    // icon-0 seen again: icon-1 is now the oldest
    atlas.begin();
    atlas.want('icon-0', 512);
    atlas.begin();
    atlas.want('new', 512);
    await finish(asked);
    expect(atlas.takeWrites()[0]).toMatchObject({ picture: 'new@512', x: 512, y: 0 });
    atlas.begin();
    expect(atlas.want('icon-1', 512)).toBeUndefined();

    // Every cell wanted this frame: no room, nothing asked
    atlas.begin();

    for (const name of [
      'icon-0',
      'new',
      'icon-2',
      'icon-3',
      'icon-4',
      'icon-5',
      'icon-6',
      'icon-7',
    ]) {
      atlas.want(name, 512);
    }

    asked.splice(0);
    expect(atlas.want('another', 512)).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it('never gives a cell being drawn to another icon', async () => {
    const { atlas, asked } = atlasOf();

    for (let i = 0; i < 7; i++) {
      atlas.begin();
      atlas.want(`icon-${String(i)}`, 512);
      await finish(asked);
    }

    atlas.takeWrites();
    // The last cell taken by a draw that has not come back
    atlas.begin();
    atlas.want('slow', 512);
    const [slow] = asked.splice(0);
    atlas.begin();
    atlas.begin();
    atlas.want('other', 512);
    expect(asked.map((draw) => draw.name)).toEqual(['other']);

    slow?.done();
    await finish(asked);
    expect(
      atlas
        .takeWrites()
        .map((write) => write.picture)
        .sort(),
    ).toEqual(['other@512', 'slow@512']);
    expect(atlas.cells).toBe(8);
  });
});

describe('the cells by kind', () => {
  const lucide: IconEntry = { n: 'database', t: [], c: [], d: ['M1 1', 'M2 2'], kind: 'stroke' };
  const logo: IconEntry = {
    n: 'logo-postgresql',
    t: [],
    c: [],
    d: ['M0 0h24v24H0z'],
    hex: '4169E1',
    kind: 'fill',
  };
  const cloud: IconEntry = { n: 'aws-lambda', t: [], c: [], d: [], svg: '<svg/>', kind: 'image' };

  it('asks the worker for strokes, a filled path in its colour, or "?" for an unknown name', () => {
    expect(iconDrawRequest(1, lucide, 32)).toEqual({ id: 1, paths: ['M1 1', 'M2 2'], level: 32 });
    expect(iconDrawRequest(2, logo, 128)).toEqual({
      id: 2,
      paths: ['M0 0h24v24H0z'],
      level: 128,
      fill: '#4169E1',
    });
    expect(iconDrawRequest(3, undefined, 32)).toEqual({ id: 3, paths: null, level: 32 });
    expect(iconDrawRequest(4, cloud, 32).paths).toBeNull();
  });

  it("thresholds only Lucide's cells of 512", () => {
    const big: AtlasCell = { u0: 0, v0: 0, u1: 1, v1: 1, sdf: true };
    const small: AtlasCell = { ...big, sdf: false };
    expect(cellThresholded(big, 'stroke')).toBe(true);
    expect(cellThresholded(small, 'stroke')).toBe(false);
    expect(cellThresholded(big, 'fill')).toBe(false);
    expect(cellThresholded(big, 'image')).toBe(false);
  });

  it("fills a logo's path in its colour, in the 24 box, unblurred even at 512", () => {
    vi.stubGlobal(
      'Path2D',
      class {
        constructor(readonly d: string) {}
      },
    );
    const calls: unknown[][] = [];
    const context = {
      setTransform: (...args: unknown[]) => calls.push(['setTransform', ...args]),
      fill: (path: { d: string }) => calls.push(['fill', path.d, context.fillStyle]),
      stroke: () => calls.push(['stroke']),
      fillStyle: '',
      filter: 'none',
    };
    const makeCanvas = vi.fn();
    drawIconCell(
      context as unknown as OffscreenCanvasRenderingContext2D,
      logo.d,
      512,
      makeCanvas,
      '#4169E1',
    );
    vi.unstubAllGlobals();

    const scale = 512 / 28;
    expect(calls).toEqual([
      ['setTransform', scale, 0, 0, scale, 2 * scale, 2 * scale],
      ['fill', 'M0 0h24v24H0z', '#4169E1'],
    ]);
    expect(makeCanvas).not.toHaveBeenCalled();
    expect(context.filter).toBe('none');
  });

  it("sizes a cloud icon's SVG and draws it in the cell's box", () => {
    expect(sizedSvg('<svg viewBox="0 0 18 18"><rect/></svg>', 110)).toBe(
      '<svg width="110" height="110" viewBox="0 0 18 18"><rect/></svg>',
    );
    const drawImage = vi.fn();
    const image = {} as CanvasImageSource;
    drawImageCell({ drawImage } as unknown as OffscreenCanvasRenderingContext2D, image, 28);
    expect(drawImage).toHaveBeenCalledWith(image, 2, 2, 24, 24);
  });

  it('writes the colour, the threshold and the tint flags in the style bytes', () => {
    const floats = new Float32Array(12);
    const bytes = new Uint8Array(floats.buffer);
    const cell: AtlasCell = { u0: 0.25, v0: 0.5, u1: 0.375, v1: 0.625, sdf: true };
    writeCell(floats, bytes, 0, cell, 3, true, false);
    expect([...floats.subarray(6, 10)]).toEqual([0.25, 0.5, 0.375, 0.625]);
    expect([...bytes.subarray(40, 44)]).toEqual([3, 255, 0, 0]);
    writeCell(floats, bytes, 0, cell, 0, false, true);
    expect([...bytes.subarray(40, 44)]).toEqual([0, 0, 255, 0]);
  });
});
