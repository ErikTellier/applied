// The bricks' texts drawn by the browser while they can be read (docs/specs/html-texts.md): at a
// zoom where size S stands HTML_TEXT_MIN_PX high on the screen, with MAX_HTML_TEXTS texts on the
// screen at most, each text on the screen is an element with the lines the GPU would draw
// (layoutText), in Inter at the brick's size; further out the GPU draws them (board-texts.ts).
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
import { BRICK_COLORS, SHAPE_FRAME, SHAPE_ICON, TEXT_SIZES } from '@applied/contracts/brick';
import type { ArrowStore, ShownLabel } from './arrows.js';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { visibleRect, type View, type Viewport } from './camera.js';
import { hasText, textAt } from './chunk-load.js';
import { depthRank } from './depth.js';
import { colorAt, letteringAt, richAt } from './gpu-layout.js';
import { bricksMeeting, type HitSource, type Met } from './hit-test.js';
import type { Rect } from './rect.js';
import { corners, turnedBox, unturned } from './rotation.js';
import { faceFont } from './text-faces.js';
import { TEXT_TONES } from './palette-glsl.js';
import { isCardRole } from './table-blocks.js';
import {
  BULLET,
  DIVIDER_THICKNESS,
  layoutText,
  TITLE_REACH,
  titleBox,
  titleGrowth,
  type Measure,
  type TextRow,
} from './text-layout.js';

// A colour of a palette, as CSS
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

// The labels' colours: the lines', and the selection's; the texts' shades
const LINE_CSS = BRICK_COLORS.map(css);
// A faded block's texts, as faint as the GPU's veil leaves them (board-blocks.ts VEIL_ALPHA)
const FADED_TEXT_OPACITY = '0.3';

// The texts' tones: the colours' shades, then the blocks' own (palette-glsl.ts)
const TEXT_CSS = TEXT_TONES.map(css);
const LABEL_SELECTED = '#2563eb';

/** From this height of size S on the screen, in pixels, the texts are HTML (about zoom 67 %). */
export const HTML_TEXT_MIN_PX = 8;

/** Below this height of size S, HTML texts go back to the GPU. */
export const HTML_TEXT_OFF_PX = 7;

/** The most texts on the screen for HTML texts to start. */
export const MAX_HTML_TEXTS = 800;

/** Past this many texts on the screen, HTML texts go back to the GPU. */
export const HTML_TEXTS_OFF = 1_000;

/** Who draws the texts. */
export type TextsMode = 'html' | 'gpu';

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
 *   - measure:        the font's widths, once it is loaded
 *   - version:        changes whenever a brick, a chunk or a label of the page changes
 *   - labels:         the arrows' labels, when the arrows are drawn
 */
export interface TextsFrame {
  view: View;
  viewport: Viewport;
  source: HitSource;
  edited: string | undefined;
  measure: Measure | undefined;
  version: string;
  labels?: Pick<ArrowStore, 'labelsIn'> | undefined;
}

// A text shown: its element, and what it was last written from
interface Shown {
  element: HTMLDivElement;
  content: string;
  place: string;
  clip: string;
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
  // The Database blocks a focus or a path fades (docs/specs/database-detail-levels.md, item 9):
  // their texts drawn faint, as the GPU's veil fades them further out
  private faded: ReadonlySet<string> | undefined;

  /**
   * setFaded
   *
   * Args:    keys: the bricks whose texts to draw faint (every key each goes by), or undefined
   * Purpose: a focus's faded blocks shown so in HTML too, from the next update
   */
  setFaded(keys: ReadonlySet<string> | undefined): void {
    this.faded = keys !== undefined && keys.size > 0 ? keys : undefined;
    this.signature = '';
  }

  constructor(host: HTMLElement, before: Node | null) {
    this.layer = document.createElement('div');
    this.layer.className = 'brick-texts';
    this.layer.style.color = TEXT_CSS[0] ?? '';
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
    const { view, viewport, source, edited, measure, version, labels } = frame;
    const signature = [
      view.centerX,
      view.centerY,
      view.scale,
      viewport.width,
      viewport.height,
      edited ?? '',
      measure ? 1 : 0,
      version,
      labels ? 1 : 0,
    ].join('|');

    if (signature === this.signature) {
      return this.mode;
    }

    this.signature = signature;

    if (!measure || TEXT_SIZES[0] * view.scale < HTML_TEXT_OFF_PX) {
      return this.leave();
    }

    const visible = visibleRect(view, viewport);
    // The frames just below the view too: their titles reach up into it
    const met = bricksMeeting(source, { ...visible, maxY: visible.maxY + TITLE_REACH });
    const texts = met.flatMap((brick) => {
      const text = brick.key === edited ? '' : textOf(brick);
      return text === '' ? [] : [{ brick, text }];
    });
    this.mode = htmlMode(view.scale, texts.length, this.mode);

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
      const covers = coversOf(brick, buckets);
      // A turned text, or a turned brick over it: cut out by a mask (docs/specs/rotation.md)
      const masked = brick.angle !== 0 || covers.some((cover) => cover.angle !== 0);
      const parts = masked ? [] : visibleParts(textRectOf(brick), covers.map(rectOf));

      if (!masked && parts.length === 0) {
        continue;
      }

      this.write(
        brick,
        text,
        masked ? maskOf(brick, covers) : clipOf(brick, parts),
        originX,
        originY,
        measure,
      );
      this.count += 1;
    }

    this.labels.length = 0;
    labels?.labelsIn(visible, this.labels);

    for (const shownLabel of this.labels) {
      if (shownLabel.key !== edited) {
        this.writeLabel(shownLabel, originX, originY);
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

  // A label's element made or kept, its lines, place and colour written where they changed
  private writeLabel({ key, label, selected }: ShownLabel, originX: number, originY: number): void {
    const { layout } = label;
    const content = `${String(label.textSize)}|${label.text}|${selected ? '1' : '0'}|${String(label.color)}`;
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
      shown = { element, content: '', place: '', clip: '', seen: 0 };
      this.shown.set(id, shown);
    }

    shown.seen = this.frame;
    const { element } = shown;

    if (shown.content !== content) {
      shown.content = content;
      // A pixel wider than measured, so the browser's own widths never wrap a line
      element.style.width = `${String(layout.width + 1)}px`;
      element.style.height = `${String(layout.height)}px`;
      element.style.marginLeft = '-0.5px';
      element.style.fontSize = `${String(layout.fontSize)}px`;
      element.style.lineHeight = `${String(layout.lineHeight)}px`;
      element.style.color = selected ? LABEL_SELECTED : (LINE_CSS[label.color] ?? '');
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
  }

  // A text's element made or kept, its lines, place and cut-outs (a clip-path, or a mask after
  // "mask:") written where they changed
  private write(
    brick: Met,
    text: string,
    clip: string,
    originX: number,
    originY: number,
    measure: Measure,
  ): void {
    const { textSize, align } = letteringOfBrick(brick);
    const rich = richOfBrick(brick);
    const color = colorOfBrick(brick);
    const role = roleOfBrick(brick);
    const content = `${String(role)}|${rich ? 'r' : ''}${String(textSize)}|${String(align)}|${String(brick.shape)}|${String(color)}|${String(brick.width)}|${String(brick.height)}|${text}`;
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

    if (!shown) {
      const element = document.createElement('div');
      element.className = titled ? 'brick-text brick-title' : 'brick-text';
      // Its brick, for the tests
      element.dataset['key'] = brick.key;
      this.layer.appendChild(element);
      shown = { element, content: '', place: '', clip: '', seen: 0 };
      this.shown.set(brick.key, shown);
    }

    shown.seen = this.frame;
    const opacity = this.faded?.has(brick.key) === true ? FADED_TEXT_OPACITY : '';

    if (shown.element.style.opacity !== opacity) {
      shown.element.style.opacity = opacity;
    }
    const { element } = shown;

    if (shown.content !== content) {
      shown.content = content;
      const layout = layoutText(
        text,
        textSize,
        brick.width,
        brick.height,
        measure,
        brick.shape,
        align,
        rich,
        role,
      );
      element.style.width = `${String(box.maxX - box.minX)}px`;
      element.style.height = `${String(box.maxY - box.minY)}px`;
      // Its lines aligned in the room the layout gave, as the board aligns them
      element.style.paddingInline = `${String((box.maxX - box.minX - layout.room) / 2)}px`;
      element.style.textAlign = CSS_ALIGN[layout.align] ?? 'center';
      element.style.fontSize = `${String(layout.fontSize)}px`;
      element.style.lineHeight = `${String(layout.lineHeight)}px`;
      element.style.color = TEXT_CSS[color] ?? '';
      const rows = layout.rows;
      element.replaceChildren(
        ...(rows && layout.columns === true
          ? [columnRow(rows, layout.blockHeight ?? layout.lineHeight, titled ? 0 : layout.offsetY)]
          : rows
            ? rows.map(richRow)
            : layout.lines.map((line) => {
                const row = document.createElement('div');
                // An empty line keeps its height through a non-breaking space, written as an escape
                // so no editor's encoding can turn it into other characters
                row.textContent = line === '' ? '\u00a0' : line;
                return row;
              })),
      );
    }

    if (shown.place !== place) {
      shown.place = place;
      element.style.transform = place;
    }

    if (shown.clip !== clip) {
      shown.clip = clip;
      const mask = clip.startsWith('mask:') ? clip.slice(5) : '';
      element.style.clipPath = mask === '' ? clip : '';
      element.style.maskImage = mask;
      element.style.maskSize = mask === '' ? '' : '100% 100%';
      element.style.maskRepeat = mask === '' ? '' : 'no-repeat';
    }
  }
}

// The CSS text-align of each alignment, ALIGN_CENTER to ALIGN_RIGHT
const CSS_ALIGN = ['center', 'left', 'right'];

// A brick's text: from its chunk, or its live fields
function textOf(brick: Met): string {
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

// Whether a brick's text is rich: from its chunk's style byte, or its live fields
function richOfBrick(brick: Met): boolean {
  if (brick.fields) {
    return brick.fields.rich === true;
  }

  return richAt(new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)), brick.index);
}

// A rich text's row as an element (docs/specs/rich-text.md): its face, size and height; a bullet
// its mark and a space before its text (their width is its indent), a wrapped row of a bullet its
// indent as padding, a title centred, a divider a rule across the room in the text's colour
function richRow(row: TextRow): HTMLElement {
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

  element.style.font = faceFont(row.face, row.fontSize);
  element.style.lineHeight = `${String(row.height)}px`;

  if (row.centred) {
    element.style.textAlign = 'center';
  }

  if (row.indent > 0 && !row.bullet) {
    element.style.paddingLeft = `${String(row.indent)}px`;
  }

  const text = row.bullet ? `${BULLET} ${row.text}` : row.text;
  element.textContent = text === '' ? '\u00a0' : text;
  return element;
}

// A block's texts (docs/specs/database-editor.md): its parts, each at its own place from the
// room's left edge and the block's top (a header's name, a column's badge letter, name, flags and
// type), in its own face, size and tone, as the board's glyphs draw them; the block `height`
// high, centred in the brick and moved down by `offsetY`
function columnRow(rows: readonly TextRow[], height: number, offsetY: number): HTMLElement {
  const element = document.createElement('div');
  element.style.position = 'relative';
  element.style.top = `${String(offsetY)}px`;
  element.style.whiteSpace = 'nowrap';
  element.style.height = `${String(height)}px`;
  element.style.flexShrink = '0';

  for (const row of rows) {
    const part = document.createElement('span');
    part.style.font = faceFont(row.face, row.fontSize);
    part.style.lineHeight = `${String(row.height)}px`;
    part.style.position = 'absolute';
    part.style.top = `${String(row.top)}px`;

    if (row.x !== undefined) {
      part.style.left = `${String(row.x)}px`;
    } else if (row.right === true) {
      part.style.right = '0';
    } else {
      part.style.left = '0';
    }

    if (row.tone !== undefined) {
      part.style.color = TEXT_CSS[row.tone] ?? '';
    }

    part.textContent = row.text;
    element.appendChild(part);
  }

  return element;
}

// A brick's role on a diagram page: from its live fields, or its chunk's roles
function roleOfBrick(brick: Met): number {
  return brick.fields ? brick.fields.role : (brick.chunk?.roles?.[brick.index] ?? 0);
}

// A brick's colour: from its chunk's instance, or its live fields
function colorOfBrick(brick: Met): number {
  if (brick.fields) {
    return brick.fields.color;
  }

  return colorAt(new Uint8Array(brick.chunk?.instances ?? new ArrayBuffer(0)), brick.index);
}

// The rectangle that holds a brick, turned (docs/specs/rotation.md)
const rectOf = (brick: Met): Rect => turnedBox(brick);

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
// text box's centre, from its corner); after "mask:", so write() tells it from a clip-path
function maskOf(brick: Met, covers: readonly Met[]): string {
  const box = textRectOf(brick);
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  // The text's box as a turned brick: its own for a brick, the title's line for a frame
  const frame = { x: box.minX, y: box.minY, width, height, angle: brick.angle };
  const paths = covers.map(
    (cover) =>
      `M${corners(cover)
        .map((corner) => {
          const local = unturned(corner.x, corner.y, frame);
          return `${(local.x - box.minX).toFixed(2)} ${(local.y - box.minY).toFixed(2)}`;
        })
        .join(' L')} Z`,
  );
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${String(width)}' height='${String(height)}' viewBox='0 0 ${String(width)} ${String(height)}'><rect width='100%' height='100%' fill='white'/>${
    paths.length > 0 ? `<path fill='black' d='${paths.join(' ')}'/>` : ''
  }</svg>`;

  return `mask:url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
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

// Whether a brick's text is a frame's title, above it: a frame's, but a Database block's (a
// table's or an enum's text is its definition, drawn in its box)
function isTitled(brick: Met): boolean {
  return brick.shape === SHAPE_FRAME && !isCardRole(roleOfBrick(brick));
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

// The order a brick is seen in: a frame behind every other brick (depth.ts)
const seenRank = (brick: Met): number => depthRank(brick.rank, brick.shape === SHAPE_FRAME);

// The bricks seen over a brick's text and overlapping it (by their turned boxes)
function coversOf(brick: Met, buckets: Map<string, Met[]>): Met[] {
  const box = turnedBox({ ...textBoxOf(brick), angle: brick.angle });
  const seen = seenRank(brick);
  const covers = new Map<string, Met>();

  forBuckets(box, (key) => {
    for (const other of buckets.get(key) ?? []) {
      if (seenRank(other) > seen && !covers.has(other.key)) {
        const rect = rectOf(other);

        if (
          rect.minX < box.maxX &&
          rect.maxX > box.minX &&
          rect.minY < box.maxY &&
          rect.maxY > box.minY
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
