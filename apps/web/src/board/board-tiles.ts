// The preview atlas (docs/specs/engine-optimisation.md, Front): every chunk's preview tile in one
// image, as a game packs its sprites in one sheet: one request, one texture, cut into a sprite a
// chunk that all draw in one batch. A chunk takes 512 × 512 px, or 256 × 256 on a board past 8
// chunks on an axis (docs/specs/wide-preview.md): the image's width over its columns says which.
// Decoded off the main thread (createImageBitmap, by index.html's bootstrap as soon as it arrives)
// and given mipmaps, a game's texture filtering, so zooming out never shimmers. The atlas is seen
// through where nothing lies, so that the page's background shows under it
// (docs/specs/page-settings.md).
import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { fetchPreview, type PreviewPlace } from '../api/client.js';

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
 * Returns: a texture a chunk of the atlas, by chunk (cx, cy), each a square frame of the one atlas,
 *          its side the atlas's width over its columns
 */
export function cutPreview(
  atlas: Texture,
  place: PreviewPlace,
): { cx: number; cy: number; texture: Texture }[] {
  const side = atlas.source.pixelWidth / place.columns;

  return Array.from({ length: place.columns * place.rows }, (_, i) => {
    const column = i % place.columns;
    const row = Math.floor(i / place.columns);

    return {
      cx: place.cx + column,
      cy: place.cy + row,
      texture: new Texture({
        source: atlas.source,
        frame: new Rectangle(column * side, row * side, side, side),
      }),
    };
  });
}
