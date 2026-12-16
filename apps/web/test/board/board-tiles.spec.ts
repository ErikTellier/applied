// The preview atlas cut into a tile a chunk (docs/specs/wide-preview.md): the tiles' side is the
// image's width over its columns, so 512 px on a usual board and 256 px on one past 8 chunks.
import { Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { cutPreview } from '../../src/board/board-tiles.js';

// An atlas of this size, with no image behind it
const atlas = (width: number, height: number): Texture =>
  new Texture({ source: new TextureSource({ width, height }) });

describe('cutPreview', () => {
  it.each([
    { name: 'a usual board', columns: 3, rows: 2, side: 512 },
    { name: 'a board of 8 chunks', columns: 8, rows: 1, side: 512 },
    { name: 'a board past 8 chunks', columns: 11, rows: 2, side: 256 },
    { name: 'the widest board', columns: 16, rows: 16, side: 256 },
  ])('cuts $name in tiles of $side px, each at its chunk', ({ columns, rows, side }) => {
    const image = atlas(columns * side, rows * side);
    const tiles = cutPreview(image, { cx: -7, cy: 2, columns, rows });

    expect(tiles).toHaveLength(columns * rows);

    tiles.forEach(({ cx, cy, texture }, i) => {
      const column = i % columns;
      const row = Math.floor(i / columns);

      expect([cx, cy]).toEqual([-7 + column, 2 + row]);
      expect(texture.source).toBe(image.source);
      expect(texture.frame).toMatchObject({
        x: column * side,
        y: row * side,
        width: side,
        height: side,
      });
    });
  });
});
