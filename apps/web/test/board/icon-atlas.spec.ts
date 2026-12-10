// The icons' atlas (docs/specs/icon-library.md, Tests: "the atlas's sizes and eviction"): the size
// an icon on screen is drawn from; a cell asked for once, written in when drawn, its place in the
// texture; another size of the icon standing in meanwhile; a full region making room with the cell
// seen least recently, never one wanted this frame nor one being drawn.
import { describe, expect, it } from 'vitest';
import {
  ATLAS_SIDE,
  CELL_ICON_SHARE,
  IconAtlas,
  iconLevel,
  ICON_LEVELS,
} from '../../src/board/icon-atlas.js';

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
