// The preview atlas (docs/specs/engine-optimisation.md, Front): every chunk's preview tile in one
// image, 512 × 512 px a chunk (PREVIEW_TILE_PX), as a game packs its sprites in one sheet: one request, one texture,
// cut into a sprite a chunk that all draw in one batch. Decoded off the main thread
// (createImageBitmap, by index.html's bootstrap as soon as it arrives) and given mipmaps, a
// game's texture filtering, so zooming out never shimmers. The atlas is seen through where nothing
// lies, so that the page's background shows under it (docs/specs/page-settings.md).
import { PREVIEW_TILE_PX } from '@applied/contracts/chunk';
import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { fetchPreview, type PreviewPlace } from '../api/client.js';

/** A preview tile's side, in pixels: a chunk's. */
export const TILE_PX = PREVIEW_TILE_PX;

/**
 * loadPreview
 *
 * Args:    version, rev: the board's and the preview's; signal: aborts it when the page goes
 * Returns: its texture, with mipmaps; throws when the API answers an error
 */
export async function loadPreview(
  version: number,
  rev: number,
  signal: AbortSignal,
): Promise<Texture> {
  const bitmap = await fetchPreview(version, rev, signal);

  return new Texture({
    source: new ImageSource({
      resource: bitmap,
      alphaMode: 'premultiplied-alpha',
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      mipmapFilter: 'linear',
    }),
  });
}

/**
 * cutPreview
 *
 * Args:    atlas: the preview's texture; place: where it lies
 * Returns: a texture a chunk of the atlas, by chunk (cx, cy), each a frame of the one atlas
 */
export function cutPreview(
  atlas: Texture,
  place: PreviewPlace,
): { cx: number; cy: number; texture: Texture }[] {
  return Array.from({ length: place.columns * place.rows }, (_, i) => {
    const column = i % place.columns;
    const row = Math.floor(i / place.columns);

    return {
      cx: place.cx + column,
      cy: place.cy + row,
      texture: new Texture({
        source: atlas.source,
        frame: new Rectangle(column * TILE_PX, row * TILE_PX, TILE_PX, TILE_PX),
      }),
    };
  });
}
