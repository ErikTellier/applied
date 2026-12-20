// The board's colours as the shaders read them (docs/specs/diamond-and-colours.md,
// docs/specs/free-values.md): a brick's instance and a glyph carry indices, not colours, so every
// program looks its colours up in one texture of 256 × 3 texels shared by all of them: a row of
// fills, a row of lines' colours and a row of texts' colours. Entries 0 to 7 are the theme's,
// written once from the contracts' lists; 8 to 254 the board's own colours, written when the board
// says it holds a new one; 255 the colour being picked, drawn before the board numbers it. A
// colour added costs one small upload, never one per frame.
//
// A colour variable is one of the board's colours (docs/specs/variables-and-prefabs.md): its id
// is written with its dark value on a page set to Dark, and a colour being changed (a variable, or
// a colour of the whole page, dragged in a picker) is shown in its place before the server keeps
// it: one texel written, seen at the next frame, whatever the number of bricks that paint with it.
import {
  BRICK_COLORS,
  BRICK_FILLS,
  BRICK_TEXT_COLORS,
  paintRgba,
  PREVIEW_PAINT,
} from '@applied/contracts/brick';
import { BufferImageSource } from 'pixi.js';

/** The texels of a row: one a paint. */
const ROW = 256;

/** The rows: fills, lines' colours, texts' colours. */
const ROWS = 3;

/** The rows of the palette, as the shaders name them. */
export const FILL_ROW = 0;
export const COLOR_ROW = 1;
export const TEXT_ROW = 2;

/**
 * The GLSL of the palette: its sampler and `paintAt(row, index)`, the colour (RGBA, from 0 to 1,
 * not premultiplied) of a fill, a line's colour or a text's colour by its index.
 */
export const PALETTES_GLSL = `uniform sampler2D uPalette;
const int FILL_ROW = ${String(FILL_ROW)};
const int COLOR_ROW = ${String(COLOR_ROW)};
const int TEXT_ROW = ${String(TEXT_ROW)};
vec4 paintAt(int row, int index) {
  return texelFetch(uPalette, ivec2(index & 255, row), 0);
}`;

// The theme's lists by row
const THEMES = [BRICK_FILLS, BRICK_COLORS, BRICK_TEXT_COLORS] as const;

/**
 * BoardPaints
 *
 * Usage:  the board's colours: the theme's, the board's own by id (0xRRGGBBAA) and the one being
 *         picked, kept for the page's components (css) and the shaders (source).
 */
export class BoardPaints {
  private readonly own = new Map<number, number>();
  // Those this page had numbered and no description has held yet
  private readonly awaited = new Map<number, number>();
  private preview: number | undefined;
  // The colour variables' ids, with their dark values (undefined for the same in both)
  private readonly named = new Map<number, number | undefined>();
  private dark = false;
  // The colours shown in place of the board's while one is changed: by `row * ROW + index` for
  // one row, by `-1 - index` for every row
  private readonly shown = new Map<number, number>();
  private readonly texels = new Uint8Array(ROW * ROWS * 4);
  private texture: BufferImageSource | undefined;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor() {
    for (let index = 0; index < ROW; index++) {
      this.write(index);
    }
  }

  /**
   * source
   *
   * Returns: the palette's texture, made the first time a program asks for it
   */
  get source(): BufferImageSource {
    this.texture ??= new BufferImageSource({
      resource: this.texels,
      width: ROW,
      height: ROWS,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
    });

    return this.texture;
  }

  /**
   * revision
   *
   * Returns: a number that changes whenever a colour does, for the components that list them
   */
  get revision(): number {
    return this.version;
  }

  /**
   * setOwn
   *
   * Args:    described: the board's own colours as its description gives them, (id, 0xRRGGBBAA)
   * Returns: nothing; the palette holds them, every other id painting black. A colour this page
   *          just had numbered is kept until a description holds it: one read before would take
   *          it away, and what is painted with it would turn black
   */
  setOwn(described: readonly (readonly [number, number])[]): void {
    for (const [id] of described) {
      this.awaited.delete(id);
    }

    const colours = this.awaited.size === 0 ? described : [...described, ...this.awaited];
    const same =
      colours.length === this.own.size && colours.every(([id, rgba]) => this.own.get(id) === rgba);

    if (same) {
      return;
    }

    const touched = new Set([...this.own.keys(), ...colours.map(([id]) => id)]);
    this.own.clear();

    for (const [id, rgba] of colours) {
      this.own.set(id, rgba);
    }

    for (const id of touched) {
      this.write(id);
    }

    this.changed();
  }

  /**
   * add
   *
   * Args:    id: a colour the board just numbered; rgba: it, 0xRRGGBBAA
   */
  add(id: number, rgba: number): void {
    if (this.own.get(id) === rgba) {
      return;
    }

    this.own.set(id, rgba);
    this.awaited.set(id, rgba);
    this.write(id);
    this.changed();
  }

  /**
   * setNamed
   *
   * Args:    named: the colour variables, (their colour's id, their dark value or undefined)
   * Returns: nothing; their ids are the variables' (never given for a colour picked by its
   *          value), and a Dark page draws them in their dark values
   */
  setNamed(named: readonly (readonly [number, number | undefined])[]): void {
    const same =
      named.length === this.named.size &&
      named.every(([id, dark]) => this.named.has(id) && this.named.get(id) === dark);

    if (same) {
      return;
    }

    const touched = new Set([...this.named.keys(), ...named.map(([id]) => id)]);
    this.named.clear();

    for (const [id, dark] of named) {
      this.named.set(id, dark);
    }

    for (const id of touched) {
      this.write(id);
    }

    this.changed();
  }

  /**
   * setDark
   *
   * Args:    dark: whether the page shown is set to Dark
   * Returns: nothing; the colour variables drawn in their dark values, or their light ones
   */
  setDark(dark: boolean): void {
    if (this.dark === dark) {
      return;
    }

    this.dark = dark;

    for (const id of this.named.keys()) {
      this.write(id);
    }

    this.changed();
  }

  /**
   * isDark
   *
   * Returns: whether the page shown draws its colour variables in their dark values
   */
  get isDark(): boolean {
    return this.dark;
  }

  /**
   * isNamed
   *
   * Args:    id: a paint
   * Returns: whether it is a colour variable's
   */
  isNamed(id: number): boolean {
    return this.named.has(id);
  }

  /**
   * show
   *
   * Args:    row: FILL_ROW, COLOR_ROW or TEXT_ROW for that row alone, undefined for every row;
   *          index: a paint; rgba: the colour shown in its place, undefined to show its own again
   * Returns: nothing; one texel written and sent, nothing told to the components: called at each
   *          move of a picker dragged
   */
  show(row: number | undefined, index: number, rgba: number | undefined): void {
    const key = row === undefined ? -1 - index : row * ROW + index;

    if (this.shown.get(key) === rgba) {
      return;
    }

    if (rgba === undefined) {
      this.shown.delete(key);
    } else {
      this.shown.set(key, rgba);
    }

    this.write(index);
    this.texture?.update();
  }

  /**
   * shownAny
   *
   * Returns: whether a colour is shown in place of the board's
   */
  get shownAny(): boolean {
    return this.shown.size > 0;
  }

  /**
   * setPreview
   *
   * Args:    rgba: the colour being picked, 0xRRGGBBAA, or undefined once it is not
   * Returns: nothing; PREVIEW_PAINT paints it in every row
   */
  setPreview(rgba: number | undefined): void {
    if (this.preview === rgba) {
      return;
    }

    this.preview = rgba;
    this.write(PREVIEW_PAINT);
    this.texture?.update();
  }

  /**
   * colours
   *
   * Returns: the board's own colours, (id, 0xRRGGBBAA), by id
   */
  colours(): [number, number][] {
    return [...this.own.entries()]
      .filter(([id]) => !this.named.has(id))
      .sort((a, b) => a[0] - b[0]);
  }

  /**
   * idOf
   *
   * Args:    rgba: a colour, 0xRRGGBBAA
   * Returns: the board's id for it, undefined when it holds none
   */
  idOf(rgba: number): number | undefined {
    for (const [id, own] of this.own) {
      if (own === rgba && !this.named.has(id)) {
        return id;
      }
    }

    return undefined;
  }

  /**
   * lightRgba
   *
   * Args:    row; index: a paint
   * Returns: its colour as the board holds it, neither shown in place nor in its dark value: what
   *          a colour of the page is named and counted by
   */
  lightRgba(row: number, index: number): number {
    return paintRgba(index, THEMES[row] ?? BRICK_FILLS, this.own);
  }

  /**
   * rgba
   *
   * Args:    row: FILL_ROW, COLOR_ROW or TEXT_ROW; index: a paint
   * Returns: its colour, 0xRRGGBBAA
   */
  rgba(row: number, index: number): number {
    if (index === PREVIEW_PAINT && this.preview !== undefined) {
      return this.preview;
    }

    const shown = this.shown.get(row * ROW + index) ?? this.shown.get(-1 - index);

    if (shown !== undefined) {
      return shown;
    }

    const dark = this.dark ? this.named.get(index) : undefined;

    return dark ?? paintRgba(index, THEMES[row] ?? BRICK_FILLS, this.own);
  }

  /**
   * css
   *
   * Args:    row: FILL_ROW, COLOR_ROW or TEXT_ROW; index: a paint
   * Returns: its colour as CSS writes it
   */
  css(row: number, index: number): string {
    const rgba = this.rgba(row, index);
    const alpha = (rgba & 0xff) / 255;

    return `rgba(${String(rgba >>> 24)}, ${String((rgba >>> 16) & 0xff)}, ${String((rgba >>> 8) & 0xff)}, ${alpha.toFixed(3)})`;
  }

  /**
   * subscribe
   *
   * Args:    listener: called when a colour of the board changes
   * Returns: the function that stops it
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  // One paint written in every row
  private write(index: number): void {
    for (let row = 0; row < ROWS; row++) {
      const rgba = this.rgba(row, index);
      const at = (row * ROW + index) * 4;
      this.texels[at] = rgba >>> 24;
      this.texels[at + 1] = (rgba >>> 16) & 0xff;
      this.texels[at + 2] = (rgba >>> 8) & 0xff;
      this.texels[at + 3] = rgba & 0xff;
    }
  }

  // The texture sent again and the components told
  private changed(): void {
    this.version++;
    this.texture?.update();

    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** The page's board colours: one board is open at a time. */
export const boardPaints = new BoardPaints();
