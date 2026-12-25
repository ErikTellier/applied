// The bricks' texts drawn by the browser while they can be read (docs/specs/html-texts.md): at a
// zoom where size S stands HTML_TEXT_MIN_PX high on the screen, with MAX_HTML_TEXTS texts on the
// screen at most, each text on the screen is an element with the lines the GPU would draw
// (layoutText), in its font (docs/specs/typography.md) at the brick's size; further out the GPU draws them (board-texts.ts).
// The elements lie in one layer placed in board units, from an origin near the view's centre:
// a pan or a zoom writes the layer's transform alone, and the browser draws the texts again at
// the new scale. A text a later brick covers is clipped to what the bricks over it leave. The
// arrows' labels (docs/specs/arrow-text.md) lie in the same layer after the bricks' texts, never
// clipped (arrows are over every brick), in the line's colour or the selection's. A brick's text
// takes its colour's text shade (docs/specs/diamond-and-colours.md). A frame's title
// (docs/specs/frames.md) lies in its line above the frame, clipped by every brick drawn over it:
// those that are not frames, and the frames after it. A turned brick's text
// (docs/specs/rotation.md) is turned about its box's centre; when it or a brick over it is turned,
// what covers it is cut out by a mask drawn in the text's own frame, the covers' turned outlines
// in black over its box in white, so overlapping covers cut as their union. A rich text
// (docs/specs/rich-text.md) is its rows, each an element in its face and size, a divider a rule.
import {
  borderHalves,
  NO_IMAGE,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_GRID,
  SHAPE_ICON,
  SHAPE_STROKE,
  SHAPE_TEXT,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import { opacityOf } from '@applied/contracts/look';
import { toneOf, untoned } from '@applied/contracts/rich-text';
import type { ArrowStore, ShownLabel } from './arrows.js';
import { CHUNK_SIZE, NO_IMAGE_INDEX } from '@applied/contracts/chunk';
import { visibleRect, type View, type Viewport } from './camera.js';
import { extraIndexAt, hasText, parentAtIndex, textAt, textColorAt } from './chunk-load.js';
import type { FaceLoads } from './face-loads.js';
import {
  FILL_OFFSET,
  INSTANCE_BYTES,
  letteringAt,
  borderHalvesAt,
  lineColorAt,
  lineColorOf,
  lookAt,
  richAt,
} from './gpu-layout.js';
import type { GridRect } from './grid-layout.js';
import { LINES_FADE } from './text-glyphs.js';
import { clipPolygon, cutBy, seenRect, type ClipBox } from './clips.js';
import { bricksMeeting, type HitSource, type Met } from './hit-test.js';
import type { Rect } from './rect.js';
import { corners, turnedBox, unturned, type Box } from './rotation.js';
import { parseStyle } from '@applied/contracts/style-more';
import { opacityOf as fillOpacity } from './fill-list.js';
import { faceFamily, faceFont, faceOf, faceWeight } from './text-faces.js';
import { formulaDrawing } from './math-font.js';
import { boardPaints, COLOR_ROW, FILL_ROW, TEXT_ROW } from './palette-glsl.js';
import {
  BULLET,
  CHECK_SIDE,
  DIVIDER_THICKNESS,
  layoutText,
  RULE_SHARE,
  type TextLayout,
  TITLE_REACH,
  titleBox,
  titleGrowth,
  type Measure,
  type RowPart,
  type TextRow,
  UNDERLINE_DROP,
} from './text-layout.js';
import { checkSquare, linkPiece, MARK_BLUE, MARK_GREY } from './text-marks.js';

// The labels' colours: their lines' (the board's paints, palette-glsl.ts), and the selection's
// The texts' shades (palette-glsl.ts)
const LABEL_SELECTED = '#2563eb';

/** From this height of size S on the screen, in pixels, the texts are HTML (about zoom 67 %). */
const HTML_TEXT_MIN_PX = 8;

/** Below this height of size S, HTML texts go back to the GPU. */
const HTML_TEXT_OFF_PX = 7;

/** The most texts on the screen for HTML texts to start. */
export const MAX_HTML_TEXTS = 800;

/** Past this many texts on the screen, HTML texts go back to the GPU. */
export const HTML_TEXTS_OFF = 1_000;

/** Who draws the texts. */
export type TextsMode = 'html' | 'gpu';

// The letters of a small table counted as a text
const GRID_WEIGHT = 12;

// The side of the buckets the bricks on the screen are sorted in, to find those over a text
const BUCKET = 512;

/**
 * htmlMode
 *
 * Args:    scale: screen pixels per board unit; onScreen: the texts on the screen; was: the mode
 *          until now
 * Returns: HTML from HTML_TEXT_MIN_PX and up to MAX_HTML_TEXTS texts, the GPU below
 * HTML_TEXT_OFF_PX or above HTML_TEXTS_OFF, the mode kept in between
 */
export function htmlMode(scale: number, onScreen: number, was: TextsMode): TextsMode {
  const pixels = TEXT_SIZES[0] * scale;

  if (was === 'html') {
    return pixels >= HTML_TEXT_OFF_PX && onScreen <= HTML_TEXTS_OFF ? 'html' : 'gpu';
  }

  return pixels >= HTML_TEXT_MIN_PX && onScreen <= MAX_HTML_TEXTS ? 'html' : 'gpu';
}

/**
 * visibleParts
 *
 * Args:    box: a rectangle; covers: rectangles over it
 * Returns: the box minus the covers, as disjoint rectangles (none when it is wholly covered); a
 * cover that only touches the box takes nothing
 */
export function visibleParts(box: Rect, covers: readonly Rect[]): Rect[] {
  let parts = [box];

  for (const cover of covers) {
    const next: Rect[] = [];

    for (const part of parts) {
      if (
        cover.minX >= part.maxX ||
        cover.maxX <= part.minX ||
        cover.minY >= part.maxY ||
        cover.maxY <= part.minY
      ) {
        next.push(part);
        continue;
      }

      // Above, below, then left and right of the cover within its rows
      const top = Math.max(part.minY, cover.minY);
      const bottom = Math.min(part.maxY, cover.maxY);

      if (cover.minY > part.minY) {
        next.push({ ...part, maxY: cover.minY });
      }

      if (cover.maxY < part.maxY) {
        next.push({ ...part, minY: cover.maxY });
      }

      if (cover.minX > part.minX) {
        next.push({ minX: part.minX, minY: top, maxX: cover.minX, maxY: bottom });
      }

      if (cover.maxX < part.maxX) {
        next.push({ minX: cover.maxX, minY: top, maxX: part.maxX, maxY: bottom });
      }
    }

    parts = next;
  }

  return parts;
}

/**
 * TextsFrame
 *
 * Usage:  what HtmlTexts.update needs of a frame.
 * Fields:
 *   - view, viewport: the view now
 *   - source:         the bricks the page holds (the live layer)
 *   - edited:         the brick whose text is open, the field showing it
 *   - font:           the font's widths, once its first face is loaded, and its faces' loading
 *                     (face-loads.ts): a text whose face is not loaded yet is not shown
 *   - version:        changes whenever a brick, a chunk or a label of the page changes
 *   - labels:         the arrows' labels, when the arrows are drawn
 */
export interface TextsFrame {
  view: View;
  viewport: Viewport;
  source: HitSource;
  edited: string | undefined;
  font: { measure: Measure; faces: Pick<FaceLoads, 'loaded' | 'missing'> } | undefined;
  version: string;
  labels?: Pick<ArrowStore, 'labelsIn'> | undefined;
}

// A text shown: its element, and what it was last written from
interface Shown {
  element: HTMLDivElement;
  content: string;
  place: string;
  clip: string;
  fade: number;
  mask: string;
  seen: number;
}

/**
 * HtmlTexts
 *
 * Usage:  `new HtmlTexts(host, before)` puts the layer in `host` before `before`; update() once a
 *         frame, giving the mode; destroy() when the board goes.
 */
export class HtmlTexts {
  /** The layer of the texts. */
  readonly layer: HTMLDivElement;
  /** Who draws the texts now. */
  mode: TextsMode = 'gpu';
  /** The HTML texts shown. */
  count = 0;
  private readonly shown = new Map<string, Shown>();
  // The labels met this frame, kept from one to the next
  private readonly labels: ShownLabel[] = [];
  private signature = '';
  private frame = 0;
  // The view's zoom at the last update: a frame's title grows by it (titleGrowth)
  private scale = 1;
  constructor(host: HTMLElement, before: Node | null) {
    this.layer = document.createElement('div');
    this.layer.className = 'brick-texts';
    this.layer.style.color = boardPaints.css(TEXT_ROW, 0);
    host.insertBefore(this.layer, before);
  }

  /**
   * update
   *
   * Args:    frame: the view, the bricks and the font now
   * Returns: the mode; in HTML mode, an element for each text on the screen but the one open,
   * written again only where it changed. Nothing done when nothing changed since the last frame.
   */
  update(frame: TextsFrame): TextsMode {
    const { view, viewport, source, edited, font, version, labels } = frame;
    const signature = [
      view.centerX,
      view.centerY,
      view.scale,
      viewport.width,
      viewport.height,
      edited ?? '',
      // A face loaded: the texts that waited for it are shown
      font?.faces.loaded ?? 0,
      version,
      // A frame scrolled in Play edits no brick and moves no view, yet its texts move
      source.clips?.version ?? 0,
      labels ? 1 : 0,
    ].join('|');

    if (signature === this.signature) {
      return this.mode;
    }

    this.signature = signature;

    if (!font || TEXT_SIZES[0] * view.scale < HTML_TEXT_OFF_PX) {
      return this.leave();
    }

    const visible = visibleRect(view, viewport);
    // The frames just below the view too: their titles reach up into it
    const met = bricksMeeting(source, { ...visible, maxY: visible.maxY + TITLE_REACH });
    const texts = met.flatMap((brick) => {
      const text = brick.key === edited ? '' : textOf(brick);
      return text === '' ? [] : [{ brick, text }];
    });
    // A small table weighs as its cells do
    const weight = texts.reduce(
      (sum, { brick, text }) =>
        sum + (brick.shape === SHAPE_GRID ? Math.ceil(text.length / GRID_WEIGHT) : 1),
      0,
    );
    this.mode = htmlMode(view.scale, weight, this.mode);

    if (this.mode === 'gpu') {
      return this.leave();
    }

    // The layer: board units from the origin, the corner of the view's centre's chunk
    const originX = Math.floor(view.centerX / CHUNK_SIZE) * CHUNK_SIZE;
    const originY = Math.floor(view.centerY / CHUNK_SIZE) * CHUNK_SIZE;
    const s = view.scale;
    this.scale = s;
    this.layer.style.transform = `matrix(${String(s)}, 0, 0, ${String(s)}, ${String(
      (originX - view.centerX) * s + viewport.width / 2,
    )}, ${String((originY - view.centerY) * s + viewport.height / 2)})`;
    this.layer.hidden = false;

    const buckets = bucketsOf(met);
    this.frame += 1;
    this.count = 0;

    for (const { brick, text } of texts) {
      const textBox = { ...textBoxOf(brick), angle: brick.angle };

      // Nothing of it seen through the frames that clip it (docs/specs/layouts-without-limits.md)
      if (brick.clips.length > 0 && !seenRect(brick.clips, textBox)) {
        continue;
      }

      const cut = cutBy(brick.clips, textBox);
      const covers = coversOf(brick, buckets);
      // A turned text, or a turned brick over it: cut out by a mask (docs/specs/rotation.md); so is
      // a text its frames clip, whose clip-path is their outline, and one under a brick their
      // corners round
      const masked =
        brick.angle !== 0 ||
        (cut && covers.length > 0) ||
        covers.some(
          (cover) =>
            cover.angle !== 0 ||
            (cover.clips.some((clip) => clip.radius > 0) && cutBy(cover.clips, cover)),
        );
      const parts = masked ? [] : visibleParts(textRectOf(brick), covers.map(rectOf));

      if (!masked && parts.length === 0) {
        continue;
      }

      const written = this.write(
        brick,
        text,
        cut ? outlineFrom(brick.clips, textBox) : masked ? '' : clipOf(brick, parts),
        masked && (covers.length > 0 || !cut) ? maskOf(brick, covers) : '',
        originX,
        originY,
        source.fadeAt?.(brick) ?? 1,
        font,
      );
      this.count += written ? 1 : 0;
    }

    this.labels.length = 0;
    labels?.labelsIn(visible, this.labels);

    for (const shownLabel of this.labels) {
      if (shownLabel.key !== edited) {
        this.writeLabel(shownLabel, originX, originY, source.clips?.fadeOf?.(shownLabel.clip) ?? 1);
        this.count += 1;
      }
    }

    for (const [key, shown] of this.shown) {
      if (shown.seen !== this.frame) {
        shown.element.remove();
        this.shown.delete(key);
      }
    }

    return this.mode;
  }

  /** The layer removed. */
  destroy(): void {
    this.layer.remove();
    this.shown.clear();
  }

  // GPU mode: every element removed, the layer hidden
  private leave(): TextsMode {
    this.mode = 'gpu';
    this.count = 0;
    this.layer.hidden = true;

    for (const shown of this.shown.values()) {
      shown.element.remove();
    }

    this.shown.clear();

    return this.mode;
  }

  // An element drawn at its brick's opacity (docs/specs/inspector-looks.md, item 8)
  private fade(shown: Shown, fade: number): void {
    if (shown.fade !== fade) {
      shown.fade = fade;
      shown.element.style.opacity = fade === 1 ? '' : String(fade);
    }
  }

  // A label's element made or kept, its lines, place and colour written where they changed
  private writeLabel(
    { key, label, selected, clips }: ShownLabel,
    originX: number,
    originY: number,
    fade: number,
  ): void {
    const { layout } = label;
    const content = `${String(label.textSize)}|${String(label.lineHeight)}|${label.text}|${selected ? '1' : '0'}|${String(label.color)}`;
    const place = `translate(${String(label.x - layout.width / 2 - originX)}px, ${String(
      label.y - layout.height / 2 - originY,
    )}px)`;
    const id = `label:${key}`;
    let shown = this.shown.get(id);

    if (!shown) {
      const element = document.createElement('div');
      element.className = 'brick-text arrow-label';
      // Its arrow, for the tests
      element.dataset['arrow'] = key;
      this.layer.appendChild(element);
      shown = { element, content: '', place: '', clip: '', mask: '', fade: 1, seen: 0 };
      this.shown.set(id, shown);
    }

    shown.seen = this.frame;
    this.fade(shown, fade);
    const { element } = shown;

    if (shown.content !== content) {
      shown.content = content;
      // A pixel wider than measured, so the browser's own widths never wrap a line
      element.style.width = `${String(layout.width + 1)}px`;
      element.style.height = `${String(layout.height)}px`;
      element.style.marginLeft = '-0.5px';
      element.style.fontSize = `${String(layout.fontSize)}px`;
      element.style.lineHeight = `${String(layout.lineHeight)}px`;
      element.style.color = selected ? LABEL_SELECTED : boardPaints.css(COLOR_ROW, label.color);
      element.replaceChildren(
        ...layout.lines.map((line) => {
          const row = document.createElement('div');
          row.textContent = line === '' ? ' ' : line;
          return row;
        }),
      );
    }

    if (shown.place !== place) {
      shown.place = place;
      element.style.transform = place;
    }

    const x = label.x - layout.width / 2;
    const y = label.y - layout.height / 2;
    const box = { x, y, width: layout.width, height: layout.height, angle: 0 };
    const clip = cutBy(clips, box) ? outlineFrom(clips, box) : '';

    if (shown.clip !== clip) {
      shown.clip = clip;
      element.style.clipPath = clip;
    }
  }

  // A text's element made or kept, its lines, place and cut-outs (a clip-path and a mask, '' for
  // none) written where they changed; whether it is shown: not while a face of its is not
  // loaded, its element then removed with those out of view
  private write(
    brick: Met,
    text: string,
    clip: string,
    mask: string,
    originX: number,
    originY: number,
    fade: number,
    { measure, faces }: NonNullable<TextsFrame['font']>,
  ): boolean {
    const { textSize, align } = letteringOfBrick(brick);
    const rich = richOfBrick(brick);
    const color = colorOfBrick(brick);
    const lines = brick.shape === SHAPE_GRID ? linesOfBrick(brick) : 0;
    const border = brick.shape === SHAPE_GRID ? borderOfBrick(brick) : 0;
    const look = lookOfBrick(brick);
    const { font, lineHeight } = fontOfBrick(brick);
    const style = styleOfBrick(brick);
    const content = `${rich ? 'r' : ''}${String(textSize)}|${String(align)}|${String(brick.shape)}|${String(look)}|${String(color)}|${String(lines)}|${String(border)}|${String(brick.width)}|${String(brick.height)}|${String(font)}|${String(lineHeight)}|${style}|${text}`;
    // The box the text lies in: its brick's, or a frame's title line above it
    const box = textRectOf(brick);
    // Turned about the box's centre, the element's transform origin (docs/specs/rotation.md)
    // A frame's title grown about its bottom-left corner, as the GPU grows it
    // (docs/specs/text-sharpness.md); a frame is never turned
    const titled = isTitled(brick);
    const growth = titled ? titleGrowth(textSize, this.scale) : 1;
    const place = `translate(${String(box.minX - originX)}px, ${String(box.minY - originY)}px)${
      brick.angle === 0 ? '' : ` rotate(${String(brick.angle)}turn)`
    }${growth === 1 ? '' : ` scale(${String(growth)})`}`;
    let shown = this.shown.get(brick.key);
    let layout: TextLayout | undefined;

    if (shown?.content !== content) {
      faces.missing = 0;
      layout = layoutText(
        text,
        textSize,
        brick.width,
        brick.height,
        measure,
        brick.shape,
        align,
        rich,
        look,
        font,
        lineHeight,
        parseStyle(style),
      );

      if (faces.missing !== 0) {
        return false;
      }
    }

    if (!shown) {
      const element = document.createElement('div');
      element.className = titled ? 'brick-text brick-title' : 'brick-text';
      // Its brick, for the tests
      element.dataset['key'] = brick.key;
      this.layer.appendChild(element);
      shown = { element, content: '', place: '', clip: '', mask: '', fade: 1, seen: 0 };
      this.shown.set(brick.key, shown);
    }

    shown.seen = this.frame;
    this.fade(shown, fade);
    const { element } = shown;

    if (layout) {
      shown.content = content;
      // Its font, the layer's own for Inter 400; a rich text's rows each set theirs
      const face = layout.face ?? faceOf(false, false, false, font);
      element.style.fontFamily = face === 0 ? '' : faceFamily(face);
      element.style.fontWeight = face === 0 ? '' : String(faceWeight(face));
      element.style.width = `${String(box.maxX - box.minX)}px`;
      element.style.height = `${String(box.maxY - box.minY)}px`;
      // Its lines aligned in the room the layout gave, as the board aligns them
      element.style.paddingInline = `${String((box.maxX - box.minX - layout.room) / 2)}px`;
      // A figure's text moved down to its own box (docs/specs/more-shapes.md): its centre
      // offsetY below the box's, the element centring its lines in what the padding leaves; a text
      // set at its box's top, above it (docs/specs/inspector-looks.md, item 15). A title's element is
      // its line
      const { offsetY, spacing } = layout;
      element.style.paddingTop = offsetY > 0 ? `${String(2 * offsetY)}px` : '';
      element.style.paddingBottom = offsetY < 0 && !titled ? `${String(-2 * offsetY)}px` : '';
      element.style.textAlign = CSS_ALIGN[layout.align] ?? 'center';
      element.style.fontSize = `${String(layout.fontSize)}px`;
      element.style.lineHeight = `${String(layout.lineHeight)}px`;
      element.style.color = boardPaints.css(TEXT_ROW, color);
      const rows = layout.rows;
      element.replaceChildren(
        ...(layout.rects ? [rectsLayer(layout.rects(border), box, lines)] : []),
        ...(rows
          ? rows.map((row) => richRow(row, layout.align))
          : layout.lines.map((line) => {
              const row = document.createElement('div');
              // An empty line keeps its height through a non-breaking space, written as an escape
              // so no editor's encoding can turn it into other characters
              row.textContent = line === '' ? '\u00a0' : line;
              return row;
            })),
      );

      if (spacing !== undefined) {
        for (const row of element.children) {
          // A formula's letters are placed, not spaced
          if (
            row.firstElementChild?.localName !== 'svg' ||
            row.firstElementChild.matches('.text-check')
          ) {
            spaceRow(row as HTMLElement, spacing);
          }
        }
      }
    }

    if (shown.place !== place) {
      shown.place = place;
      element.style.transform = place;
    }

    if (shown.clip !== clip) {
      shown.clip = clip;
      element.style.clipPath = clip;
    }

    if (shown.mask !== mask) {
      shown.mask = mask;
      element.style.maskImage = mask;
      // Its black hides: an image's mask is read by its opacity otherwise
      element.style.maskMode = mask === '' ? '' : 'luminance';
      element.style.maskSize = mask === '' ? '' : '100% 100%';
      element.style.maskRepeat = mask === '' ? '' : 'no-repeat';
    }

    return true;
  }
}

// Inter 400 at the default line height: every brick the extras do not list
const NO_FONT = { font: 0, lineHeight: 0 };

// The CSS text-align of each alignment, ALIGN_CENTER to ALIGN_RIGHT
const CSS_ALIGN = ['center', 'left', 'right'];

// The same for a row narrower than its text's room
const FLEX_ALIGN = ['center', 'flex-start', 'flex-end'];

// A brick's text: from its chunk, or its live fields. A page card's name is drawn in its tile
// (docs/specs/page-cards-tile.md), not here
function textOf(brick: Met): string {
  if (brick.shape === SHAPE_CARD) {
    return '';
  }

  if (brick.fields) {
    // An icon's text is its name, never drawn (docs/specs/icon-library.md)
    return brick.fields.text.trim() === '' || brick.fields.shape === SHAPE_ICON
      ? ''
      : brick.fields.text;
  }

  if (!brick.chunk || !hasText(brick.chunk.texts, brick.index)) {
    return '';
  }

  const text = textAt(brick.chunk.texts, brick.index);
  return text.trim() === '' ? '' : text;
}

// A brick's text size and alignment: from its chunk's lettering byte, or its live fields
function letteringOfBrick(brick: Met): { textSize: number; align: number } {
  if (brick.fields) {
    return brick.fields;
  }

  return letteringAt(new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)), brick.index);
}

// A brick's look (docs/specs/more-shapes.md: a figure's text lies in its own box): from its
// chunk's instance, or its live fields
function lookOfBrick(brick: Met): number {
  if (brick.fields) {
    return brick.fields.look ?? 0;
  }

  return brick.chunk ? lookAt(new Uint16Array(brick.chunk.instances), brick.index) : 0;
}

// Whether a brick's text is rich: from its chunk's style byte, or its live fields
function richOfBrick(brick: Met): boolean {
  if (brick.fields) {
    return brick.fields.rich === true;
  }

  return richAt(new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)), brick.index);
}

// A brick's font and line height (docs/specs/typography.md): from its chunk's extras, or its live
// fields
function fontOfBrick(brick: Met): { font: number; lineHeight: number } {
  if (brick.fields) {
    return { font: brick.fields.font ?? 0, lineHeight: brick.fields.lineHeight ?? 0 };
  }

  const extras = brick.chunk?.extras;
  const at = extraIndexAt(extras, brick.index);

  return at < 0
    ? NO_FONT
    : { font: extras?.font[at] ?? 0, lineHeight: extras?.lineHeight[at] ?? 0 };
}

// A brick's look past its columns (docs/specs/inspector-looks.md): from its chunk's list, or its live
// fields
function styleOfBrick(brick: Met): string {
  if (brick.fields) {
    return brick.fields.styleMore ?? '';
  }

  const parents = brick.chunk?.parents;
  return parents?.style[parentAtIndex(parents, brick.index)] ?? '';
}

// A small table's fills and lines (docs/specs/one-simple-app.md, item 21), under its words
function rectsLayer(rects: readonly GridRect[], box: Rect, lines: number): HTMLElement {
  const layer = document.createElement('div');
  layer.className = 'grid-rects';
  layer.append(
    ...rects.map(({ x, y, width, height, paint, line }) => {
      const rect = document.createElement('div');
      rect.style.left = `${String(x + (box.maxX - box.minX) / 2)}px`;
      rect.style.top = `${String(y + (box.maxY - box.minY) / 2)}px`;
      rect.style.width = `${String(width)}px`;
      rect.style.height = `${String(height)}px`;
      rect.style.background = boardPaints.css(line ? COLOR_ROW : FILL_ROW, line ? lines : paint);
      rect.style.opacity = line ? String(LINES_FADE) : '';
      return rect;
    }),
  );
  return layer;
}

// The space between a row's letters, a share of its size: the browser adds it after the last one too,
// which the margin takes back, so the row is centred or set at the right by its letters alone
function spaceRow(row: HTMLElement, spacing: number): void {
  row.style.letterSpacing = `${String(spacing)}em`;
  if (row.style.alignSelf === '') {
    row.style.marginRight = `${String(-spacing)}em`;
  }
}

// A rich text's row as an element (docs/specs/rich-text.md): its face, size and height; a bullet
// its mark and a space before its text (their width is its indent), a wrapped row of a bullet its
// indent as padding, a title centred, a divider a rule across the room in the text's colour
function richRow(row: TextRow, align: number): HTMLElement {
  const element = document.createElement('div');
  element.style.height = `${String(row.height)}px`;

  if (row.divider) {
    const rule = document.createElement('div');
    element.style.display = 'flex';
    element.style.alignItems = 'center';
    rule.style.flex = '1';
    rule.style.height = `${String(DIVIDER_THICKNESS)}px`;
    rule.style.background = 'currentColor';
    element.appendChild(rule);
    return element;
  }

  if (row.marks) {
    element.style.position = 'relative';
    element.style.font = faceFont(row.face, row.fontSize);
    element.style.textAlign = 'left';
    element.append(
      ...row.marks.map(({ text, x, y }) => {
        const mark = document.createElement('span');
        mark.className = 'plot-number';
        mark.style.lineHeight = `${String(row.fontSize)}px`;
        mark.style.left = `${String(x)}px`;
        mark.style.top = `${String(y - row.fontSize / 2)}px`;
        mark.textContent = text;
        return mark;
      }),
    );
    return element;
  }

  if (row.set) {
    // Its letters' middle on its row's, whichever is taller (docs/specs/formulas-for-people.md, item 31)
    const drawing = formulaDrawing()?.(row.set, row.fontSize, row.text);

    // Its font not there yet: the text is drawn again once it is
    if (!drawing) {
      return element;
    }

    element.style.lineHeight = '0';
    drawing.style.verticalAlign = 'top';
    const height = (row.set.ascent + row.set.descent) * row.fontSize;
    drawing.style.marginTop = `${String((row.height - height) / 2)}px`;
    element.appendChild(drawing);
    return element;
  }

  element.style.font = faceFont(row.face, row.fontSize);
  element.style.lineHeight = `${String(row.band ?? row.height)}px`;

  if (row.lead !== undefined && row.lead > 0) {
    element.style.boxSizing = 'border-box';
    element.style.paddingTop = `${String(row.lead)}px`;
  }

  if (row.color !== undefined) {
    element.style.color = boardPaints.css(TEXT_ROW, row.color);
  }

  if (row.centred) {
    element.style.textAlign = 'center';
  }

  if (row.indent > 0 && !row.bullet) {
    element.style.paddingLeft = `${String(row.indent)}px`;
  }

  if (row.across !== undefined) {
    // As wide as its neighbours, so that their squares line up
    element.style.boxSizing = 'border-box';
    element.style.width = `${String(row.across)}px`;
    element.style.alignSelf = FLEX_ALIGN[align] ?? 'center';
    element.style.textAlign = 'left';
  }

  if (row.check !== undefined) {
    // In the room its text leaves it, on the middle of the line
    const square = checkSquare(row.check, row.fontSize);
    square.style.color = boardPaints.css(TEXT_ROW, row.check ? MARK_BLUE : MARK_GREY);
    square.style.marginLeft = `${String(-row.indent)}px`;
    square.style.marginRight = `${String(row.indent - CHECK_SIDE * row.fontSize)}px`;
    square.style.marginTop = `${String(((row.band ?? row.height) - CHECK_SIDE * row.fontSize) / 2)}px`;
    element.append(square);
  }

  if ((row.underline || row.strike) && row.text !== '') {
    // The rules under the line's text alone, not its bullet's mark (docs/specs/inspector-looks.md,
    // item 16)
    const ruled = document.createElement('span');
    ruled.append(...(row.parts ? runWords(row.parts) : [row.text]));
    ruled.style.textDecorationLine = [
      ...(row.underline ? ['underline'] : []),
      ...(row.strike ? ['line-through'] : []),
    ].join(' ');
    ruled.style.textDecorationThickness = `${String(RULE_SHARE)}em`;
    ruled.style.textUnderlineOffset = `${String(UNDERLINE_DROP)}em`;
    ruled.style.textDecorationSkipInk = 'none';
    element.append(...(row.bullet ? [`${BULLET} `] : []), ruled);
    return element;
  }

  if (row.parts) {
    element.append(...(row.bullet ? [`${BULLET} `] : []), ...runWords(row.parts));
    return element;
  }

  const text = row.bullet ? `${BULLET} ${row.text}` : row.text;

  if (untoned(text) !== text) {
    element.append(...tonedWords(text));
    return element;
  }

  element.append(text === '' ? '\u00a0' : text);
  return element;
}

// The words and the formulas of a row (docs/specs/formulas-for-people.md, item 35): a formula hangs from a box of no
// height that stands on the words' line, so that the line stays where the layout put it
function runWords(parts: readonly RowPart[]): (Node | string)[] {
  return parts.map(({ text, width, size, set, link }) => {
    if (link) {
      return linkPiece(text, link, (index) => boardPaints.css(TEXT_ROW, index));
    }

    const drawing = set && formulaDrawing()?.(set, size, text);

    // Its font not there yet: the text is drawn again once it is
    if (!set || !drawing) {
      return set ? '' : text;
    }

    const place = document.createElement('span');
    place.className = 'text-formula';
    place.style.width = `${String(width)}px`;
    drawing.style.top = `${String(-set.ascent * size)}px`;
    place.appendChild(drawing);
    return place;
  });
}

// A row's words, those in a tone in its colour (docs/specs/formulas.md)
function tonedWords(text: string): Node[] {
  const parts: Node[] = [];
  let tone = 0;
  let words = '';

  const write = (): void => {
    if (words === '') {
      return;
    }

    if (tone === 0) {
      parts.push(document.createTextNode(words));
    } else {
      const span = document.createElement('span');
      span.style.color = boardPaints.css(TEXT_ROW, tone);
      span.textContent = words;
      parts.push(span);
    }

    words = '';
  };

  for (const character of text) {
    const next = toneOf(character);

    if (next === undefined) {
      words += character;
    } else {
      write();
      tone = next;
    }
  }

  write();
  return parts;
}

// A brick's text's colour: from its chunk, or its live fields
function colorOfBrick(brick: Met): number {
  if (brick.fields) {
    return brick.fields.color;
  }

  return textColorAt(
    new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)),
    brick.index,
    brick.chunk?.textColors,
  );
}

// The colour of a small table's lines, its border's
function linesOfBrick(brick: Met): number {
  return brick.fields
    ? lineColorOf(brick.fields)
    : lineColorAt(new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)), brick.index);
}

// The width of a brick's border, in board units
function borderOfBrick({ fields, chunk, index }: Met): number {
  return (
    (fields
      ? borderHalves(fields.border, fields.borderWidth)
      : borderHalvesAt(new Uint8Array(chunk?.instances ?? new ArrayBuffer(0)), index)) / 2
  );
}

// The rectangle that holds what is seen of a brick, turned (docs/specs/rotation.md); an empty one,
// far from all, when its frames hide it whole
const rectOf = (brick: Met): Rect => seenRect(brick.clips, brick) ?? NOWHERE;
const NOWHERE: Rect = { minX: 0, minY: 0, maxX: -1, maxY: -1 };

// A text's clip-path when the frames holding it cut it: their outline, in the text's own frame
function outlineFrom(clips: readonly ClipBox[], box: Box): string {
  return `polygon(${clipPolygon(clips)
    .map(({ x, y }) => {
      const local = unturned(x, y, box);
      return `${(local.x - box.x).toFixed(2)}px ${(local.y - box.y).toFixed(2)}px`;
    })
    .join(', ')})`;
}

// A text's clip-path: the parts of its box left visible, from the box's corner; none when the box
// is wholly visible
function clipOf(brick: Met, parts: readonly Rect[]): string {
  const box = textRectOf(brick);
  const whole =
    parts.length === 1 &&
    parts[0]?.minX === box.minX &&
    parts[0].minY === box.minY &&
    parts[0].maxX === box.maxX &&
    parts[0].maxY === box.maxY;

  return whole
    ? ''
    : `path('${parts
        .map(
          (part) =>
            `M ${String(part.minX - box.minX)} ${String(part.minY - box.minY)} H ${String(
              part.maxX - box.minX,
            )} V ${String(part.maxY - box.minY)} H ${String(part.minX - box.minX)} Z`,
        )
        .join(' ')}')`;
}

// A turned text's mask, or one under a turned brick (docs/specs/rotation.md): an SVG of its box,
// white, each cover's outline over it in black, in the text's own frame (turned back about the
// text box's centre, from its corner)
function maskOf(brick: Met, covers: readonly Met[]): string {
  const box = textRectOf(brick);
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  // The text's box as a turned brick: its own for a brick, the title's line for a frame
  const frame = { x: box.minX, y: box.minY, width, height, angle: brick.angle };
  const paths = covers.map(
    (cover) =>
      `M${clipPolygon(cover.clips, corners(cover))
        .map((corner) => {
          const local = unturned(corner.x, corner.y, frame);
          return `${(local.x - box.minX).toFixed(2)} ${(local.y - box.minY).toFixed(2)}`;
        })
        .join(' L')} Z`,
  );
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${String(width)}' height='${String(height)}' viewBox='0 0 ${String(width)} ${String(height)}'><rect width='100%' height='100%' fill='white'/>${
    paths.length > 0 ? `<path fill='black' d='${paths.join(' ')}'/>` : ''
  }</svg>`;

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// The bricks sorted into square buckets by the board's grid, a brick in each bucket it meets
function bucketsOf(bricks: readonly Met[]): Map<string, Met[]> {
  const buckets = new Map<string, Met[]>();

  for (const brick of bricks) {
    forBuckets(rectOf(brick), (key) => {
      const list = buckets.get(key);

      if (list) {
        list.push(brick);
      } else {
        buckets.set(key, [brick]);
      }
    });
  }

  return buckets;
}

// A rectangle as a box: its corner and size
function textBoxOf(brick: Met): { x: number; y: number; width: number; height: number } {
  const box = textRectOf(brick);

  return { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY };
}

// Whether a brick's text is a frame's title, above it
function isTitled(brick: Met): boolean {
  return brick.shape === SHAPE_FRAME;
}

// The box a brick's text lies in, unturned: the brick's, or for a frame its title's line above it
function textRectOf(brick: Met): Rect {
  if (!isTitled(brick)) {
    return {
      minX: brick.x,
      minY: brick.y,
      maxX: brick.x + brick.width,
      maxY: brick.y + brick.height,
    };
  }

  const title = titleBox(brick.x, brick.y, brick.width, letteringOfBrick(brick).textSize);

  return {
    minX: title.x,
    minY: title.y,
    maxX: title.x + title.width,
    maxY: title.y + title.height,
  };
}

// A brick's fill's paint: from its chunk's instance, or its live fields
function fillOfBrick(brick: Met): number {
  return (
    brick.fields?.fill ??
    new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0))[
      brick.index * INSTANCE_BYTES + FILL_OFFSET
    ] ??
    0
  );
}

// Whether a brick is a picture, or filled with one
function hasPicture(brick: Met): boolean {
  if (brick.fields) {
    return brick.fields.image !== NO_IMAGE;
  }

  return (brick.chunk?.images?.index[brick.index] ?? NO_IMAGE_INDEX) !== NO_IMAGE_INDEX;
}

// Whether a brick hides nothing of what its box lies over, as it writes no depth there for the GPU's
// texts: a free text and a pencil's line have no body, and neither has a brick none of whose fills
// shows (a frame that only arranges its bricks, the ring drawn over a phone's screen)
function isClear(brick: Met): boolean {
  if (brick.shape === SHAPE_TEXT || brick.shape === SHAPE_STROKE) {
    return true;
  }

  const filled =
    opacityOf(lookOfBrick(brick)) > 0 &&
    (hasPicture(brick) || (boardPaints.rgba(FILL_ROW, fillOfBrick(brick)) & 0xff) > 0);

  return (
    !filled &&
    parseStyle(styleOfBrick(brick)).fills?.some(
      (fill) => fill.hidden !== true && fillOpacity(fill) > 0,
    ) !== true
  );
}

// The bricks seen over a brick's text and overlapping it (by their turned boxes)
function coversOf(brick: Met, buckets: Map<string, Met[]>): Met[] {
  const box = turnedBox({ ...textBoxOf(brick), angle: brick.angle });
  const covers = new Map<string, Met>();

  forBuckets(box, (key) => {
    for (const other of buckets.get(key) ?? []) {
      if (other.rank > brick.rank && !covers.has(other.key)) {
        const rect = rectOf(other);

        if (
          rect.minX < box.maxX &&
          rect.maxX > box.minX &&
          rect.minY < box.maxY &&
          rect.maxY > box.minY &&
          !isClear(other)
        ) {
          covers.set(other.key, other);
        }
      }
    }
  });

  return [...covers.values()];
}

function forBuckets(rect: Rect, visit: (key: string) => void): void {
  for (let by = Math.floor(rect.minY / BUCKET); by <= Math.floor(rect.maxY / BUCKET); by += 1) {
    for (let bx = Math.floor(rect.minX / BUCKET); bx <= Math.floor(rect.maxX / BUCKET); bx += 1) {
      visit(`${String(bx)},${String(by)}`);
    }
  }
}
