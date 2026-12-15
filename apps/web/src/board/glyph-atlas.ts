// The glyphs' pages (glyph-pages.ts) as one texture the shader reads (docs/specs/typography.md): a
// WebGL 2 texture array, a layer a page, one byte a texel, so a mesh of glyphs in several families is
// still one draw. PixiJS sends a texture's whole image at each update; the uploader registered here
// sends the rows that changed alone, and every page again when the texture is made anew.
import { extensions, ExtensionType, TextureSource } from 'pixi.js';
import { PAGE_PX, type GlyphPages } from './glyph-pages.js';

// The uploader's name, the atlas's `uploadMethodId`
const UPLOADER = 'glyph-pages';

/**
 * GlyphAtlas
 *
 * Usage:  `new GlyphAtlas(pages)`; changed() as glyphs are laid on the pages, flush() once a frame,
 *         before it is drawn.
 */
export class GlyphAtlas extends TextureSource<GlyphPages> {
  override uploadMethodId = UPLOADER;
  private waiting = false;

  constructor(pages: GlyphPages) {
    super({
      resource: pages,
      width: PAGE_PX,
      height: PAGE_PX,
      arrayLayerCount: pages.count,
      format: 'r8unorm',
      // No mipmaps: averaging the field erodes the thin strokes; the shader samples a small glyph
      // at several points instead (board-glyphs.ts)
      scaleMode: 'linear',
      autoGenerateMipmaps: false,
      alphaMode: 'no-premultiply-alpha',
    });
  }

  /** Glyphs were laid on the pages: sent by the next flush(), however many come meanwhile. */
  changed(): void {
    this.waiting = true;
  }

  /** The rows changed since the last one sent, when there are some: PixiJS sends at each update. */
  flush(): void {
    if (this.waiting) {
      this.waiting = false;
      this.update();
    }
  }

  // The pages never change size: an update is their rows sent
  override update(): void {
    this.emit('update', this);
  }
}

// What the uploader reads of PixiJS's own record of a texture
interface UploadedTexture {
  target: number;
  width: number;
  height: number;
  internalFormat: number;
  format: number;
  type: number;
}

extensions.add({
  extension: { type: ExtensionType.TextureUploaderWebGL, name: UPLOADER },
  id: UPLOADER,
  upload(source: GlyphAtlas, texture: UploadedTexture, gl: WebGL2RenderingContext): void {
    const pages = source.resource;
    const { target, format, type } = texture;
    const made = texture.width !== PAGE_PX;

    if (made) {
      const { internalFormat } = texture;
      gl.texImage3D(
        target,
        0,
        internalFormat,
        PAGE_PX,
        PAGE_PX,
        pages.count,
        0,
        format,
        type,
        null,
      );
      texture.width = PAGE_PX;
      texture.height = PAGE_PX;
    }

    for (let page = 0; page < pages.count; page += 1) {
      const bytes = pages.bytesOf(page);

      if (!bytes) {
        continue;
      }

      const send = (from: number, to: number): void => {
        const rows = bytes.subarray(from * PAGE_PX, to * PAGE_PX);
        gl.texSubImage3D(target, 0, 0, from, page, PAGE_PX, to - from, 1, format, type, rows);
      };

      pages.takeDirty(page, made ? () => undefined : send);

      if (made) {
        send(0, PAGE_PX);
      }
    }
  },
});
