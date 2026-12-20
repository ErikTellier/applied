// The styles as the shaders read them (docs/specs/inspector-looks.md, Drawing): the table of the styles
// (style-table.ts) in a float texture shared by every program that draws a brick with its style, the
// styled layer's and the pictures'. An instance holds its style's place; a style drawn first or
// changed is one small upload, and nothing is sent when none is.
import { BufferImageSource } from 'pixi.js';
import {
  FILL_COLOUR,
  FILL_LINEAR,
  FILL_RADIAL,
  FILL_TEXELS,
  STYLE_HEAD,
  STYLE_TEXELS,
  STYLES_A_ROW,
  StyleTable,
} from './style-table.js';

const ROW_TEXELS = STYLES_A_ROW * STYLE_TEXELS;

/** The GLSL of the styles: their sampler, `styleTexel(place, texel)`, and what a fill's first texel
 * holds. */
export const STYLES_GLSL = `uniform highp sampler2D uStyles;
const int STYLE_HEAD = ${String(STYLE_HEAD)};
const int FILL_TEXELS = ${String(FILL_TEXELS)};
const int FILL_COLOUR = ${String(FILL_COLOUR)};
const int FILL_LINEAR = ${String(FILL_LINEAR)};
const int FILL_RADIAL = ${String(FILL_RADIAL)};
highp vec4 styleTexel(int place, int texel) {
  return texelFetch(uStyles, ivec2((place % ${String(STYLES_A_ROW)}) * ${String(STYLE_TEXELS)} + texel, place / ${String(STYLES_A_ROW)}), 0);
}`;

/**
 * BoardStyles
 *
 * Usage:  `table` written as bricks come and go; `source` in the resources of the programs that read
 *         it; send() before a frame is drawn.
 */
class BoardStyles {
  readonly table = new StyleTable();
  private texture: BufferImageSource | undefined;

  /** The table's texture, made the first time a program asks for it. */
  get source(): BufferImageSource {
    this.texture ??= new BufferImageSource({
      resource: this.table.data,
      width: ROW_TEXELS,
      height: this.table.data.length / (ROW_TEXELS * 4),
      format: 'rgba32float',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
    });

    return this.texture;
  }

  /**
   * send
   *
   * Purpose: the texture sent what changed since the last frame, whole when the table grew; nothing
   *          for a board without a style, whose texture is never made
   */
  send(): void {
    const { table, texture } = this;

    if (!texture || table.dirtyTo <= table.dirtyFrom) {
      return;
    }

    if (texture.resource !== table.data) {
      texture.resource = table.data;

      if (!texture.resize(ROW_TEXELS, table.data.length / (ROW_TEXELS * 4))) {
        texture.update();
      }
    } else {
      texture.update(table.dirtyFrom * STYLE_TEXELS, table.dirtyTo * STYLE_TEXELS);
    }

    table.clean();
  }
}

/** The styles the board is drawn with. */
export const boardStyles = new BoardStyles();
