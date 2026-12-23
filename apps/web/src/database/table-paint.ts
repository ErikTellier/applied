// A table, an enum or a named type painted on a 2D canvas (docs/specs/database-diagram.md, look A of the
// approved drawings): what block-picture.ts puts on the board as a texture. The browser writes the texts,
// at the very pixels they show at, which is what keeps them readable at 56 % where a picture made once
// and reduced is not. Every part goes in its box of the layout (board.database-layout.ts) and is cut to
// it: a text too long ends with an ellipsis, never over its neighbour.
//
// Three details, by the zoom. Near: everything, the letters a little larger than their nominal size when
// the board is reduced and the row has the room. Further: the name large, the rows as bars. Far: the
// name alone, over the whole block in its colour.
import type { ColumnDef, TableDef, TypeDef } from '@applied/contracts/database';
import {
  PLANNED,
  RADIUS,
  SCHEMA_SIZE,
  schemaLabel,
  textWidth,
  typeLabel,
  typeRows,
  type Box,
  type RowLayout,
  type TableLayout,
  type TypeLayout,
} from '@applied/contracts/database-layout';
import { mix } from '../board/page-look.js';
import type { Slips } from './slips.js';

/** The part of a canvas's context used here, so that a test may give another. */
export type Brush = Pick<
  CanvasRenderingContext2D,
  | 'setTransform'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'roundRect'
  | 'fill'
  | 'stroke'
  | 'save'
  | 'restore'
  | 'translate'
  | 'scale'
  | 'setLineDash'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'globalAlpha'
>;

/** How much of a block is painted. */
export type Detail = 'full' | 'bars' | 'name';

/** The colours of a block that are not its own, on a light board and on a dark one. */
interface Tones {
  body: number;
  line: number;
  ink: number;
  pale: number;
  purpose: number;
  key: number;
  link: number;
  slip: number;
  tint: number;
}

const LIGHT: Tones = {
  body: 0xffffff,
  line: 0xd5d9df,
  ink: 0x1d2128,
  pale: 0x5b6270,
  purpose: 0x3b424e,
  key: 0xa16207,
  link: 0x2563eb,
  slip: 0xd97706,
  tint: 0.12,
};
const DARK: Tones = {
  body: 0x1c2027,
  line: 0x434b58,
  ink: 0xe8eaee,
  pale: 0xa7afbc,
  purpose: 0xc8cdd6,
  key: 0xe3ab3f,
  link: 0x7aa7ff,
  slip: 0xf0a63c,
  tint: 0.26,
};

const FONT = 'Inter, system-ui, sans-serif';
const WHITE = 0xffffff;
const NIGHT = 0x14171c;

// From these zooms down (CSS pixels a board unit), the rows are bars, then the name is alone
const BARS_UNDER = 0.45;
const NAME_UNDER = 0.2;
// The size a row's letters keep on the screen while the board is reduced, in CSS pixels, and the most
// they take of their row, in board units
const LEAST_PX = 9;
const MOST_LETTER = 17;
const NAME_SIZE = 13;
const TYPE_SIZE = 12;
const TITLE_SIZE = 14;
// The large name of a block seen from far, in CSS pixels, and under what it is not worth writing
const FAR_PX = 13;
const NO_TEXT_PX = 3.5;
// A letter's height over its baseline, as a share of its size, halved: what centres a line
const HALF_CAPITAL = 0.36;
// What the empty band of a table says while it is pointed at or selected
const PURPOSE_HINT = 'What it is for';
// How much wider semi-bold letters are than the regular ones
const SEMI_WIDER = 1.09;

/**
 * detailAt
 *
 * Args:    scale: the view's, CSS pixels a board unit
 * Returns: what of a block is worth painting there
 */
export function detailAt(scale: number): Detail {
  return scale < NAME_UNDER ? 'name' : scale < BARS_UNDER ? 'bars' : 'full';
}

// How many times its nominal size a text takes for its letters to keep LEAST_PX on the screen
const grown = (nominal: number, most: number, scale: number): number =>
  Math.max(1, Math.min(LEAST_PX / scale, most) / nominal);

/** The same for the line of a purpose, and for a type's rows: what is written over them reads it too. */
export const lineGrown = (scale: number): number => grown(TYPE_SIZE, 15, scale);
export const valueGrown = (scale: number): number => grown(NAME_SIZE, MOST_LETTER, scale);

/**
 * headGrown
 *
 * Args:    def, layout: a block's; scale: the view's
 * Returns: how many times their nominal size its schema and its name are written, as their room lets them
 */
export function headGrown(
  def: TableDef | TypeDef,
  layout: TableLayout | TypeLayout,
  scale: number,
): number {
  const nominal = def.kind === 'table' ? TITLE_SIZE : NAME_SIZE;
  const room = layout.name.x + layout.name.width - (layout.schema?.x ?? layout.name.x);
  const schema = layout.schema
    ? Math.min(layout.schema.width, textWidth(schemaLabel(def), SCHEMA_SIZE, false)) + 2
    : 0;
  const wanted = textWidth(def.name, nominal, true) + schema;

  return Math.max(1, Math.min(grown(nominal, 20, scale), room / Math.max(wanted, 1)));
}

/**
 * rowsGrown
 *
 * Args:    def, layout: a table's; scale: the view's; own: whether a type is one of the page's
 * Returns: how many times their nominal size its columns are written: one size for the whole table, that
 *          of the row with the least room
 */
export function rowsGrown(
  def: TableDef,
  layout: TableLayout,
  scale: number,
  own: (type: string) => boolean,
): number {
  let grow = valueGrown(scale);

  if (grow <= 1) {
    return 1;
  }

  const columns = new Map(def.columns.map((column) => [column.id, column]));

  for (const row of layout.rows) {
    const column = columns.get(row.column);

    if (column) {
      const type = row.type.width * (own(column.type) ? SEMI_WIDER : 1);
      const words = textWidth(column.name, NAME_SIZE, column.key) + type;
      grow = Math.min(grow, (row.type.x + row.type.width - row.name.x - 12) / words);
    }
  }

  return Math.max(1, grow);
}

/** A block to paint: what it is, its layout, its colour (0xRRGGBB), whether the board is dark, the
 * columns a relation joins, and the colour a column's type is written in when it is one of the page's. */
export interface Painted {
  def: TableDef | TypeDef;
  layout: TableLayout | TypeLayout;
  color: number;
  dark: boolean;
  linked: ReadonlySet<number> | undefined;
  colorOf: (type: string) => number | undefined;
  /** Whether a table that does not say what it is for shows where to write it. */
  hinted?: boolean;
  /** The words underlined, as a slip. */
  slips?: Slips | undefined;
}

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/**
 * inkOn
 *
 * Args:    color: a header's
 * Returns: white, or a dark ink on a colour too light for it
 */
export function inkOn(color: number): number {
  const linear = (shift: number): number => {
    const share = ((color >> shift) & 0xff) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0);

  return 1.05 / (light + 0.05) >= 3 ? WHITE : NIGHT;
}

/**
 * nameLines
 *
 * Args:    name: a block's; width, height: the room, in board units; most: the largest size wanted
 * Returns: the name in one to three lines and their size: broken after a "_" (or a "." or a "-") where
 *          that lets it be read larger
 */
export function nameLines(
  name: string,
  width: number,
  height: number,
  most: number,
): { lines: string[]; size: number } {
  const parts = name.match(/[^_.-]*[_.-]+|[^_.-]+$/gu) ?? [name];
  let best = { lines: [name], size: 0 };

  for (let count = 1; count <= Math.min(3, parts.length); count += 1) {
    const lines = broken(parts, count);
    const widest = Math.max(...lines.map((line) => textWidth(line, 100, true)), 1);
    const size = Math.min(most, (width / widest) * 100, height / (count * 1.15));

    // A line more only when it is clearly read better
    if (size > best.size * 1.12) {
      best = { lines, size };
    }
  }

  return best;
}

// The parts of a name in so many lines, the longest as short as can be
function broken(parts: readonly string[], count: number): string[] {
  if (count === 1) {
    return [parts.join('')];
  }

  let best: string[] | undefined;
  let least = Infinity;

  for (let first = 1; first <= parts.length - count + 1; first += 1) {
    const lines = [parts.slice(0, first).join(''), ...broken(parts.slice(first), count - 1)];
    const longest = Math.max(...lines.map((line) => line.length));

    if (longest < least) {
      least = longest;
      best = lines;
    }
  }

  return best ?? [parts.join('')];
}

/**
 * paintBlock
 *
 * Args:    brush: a canvas's context, its canvas as large as the part painted; block: what to paint;
 *          pixels: the canvas's pixels a board unit; scale: the view's, CSS pixels a board unit;
 *          from, to: the part of its height painted, in board units
 * Purpose: the block's rectangle filled whole: its corners are cut by what draws it on the board
 */
export function paintBlock(
  brush: Brush,
  block: Painted,
  pixels: number,
  scale: number,
  from = 0,
  to = block.layout.height,
): void {
  const pen = new Pen(brush, block, pixels, scale, from);
  const detail = detailAt(scale);
  brush.setTransform(pixels, 0, 0, pixels, 0, -from * pixels);
  brush.textBaseline = 'alphabetic';
  brush.lineCap = 'round';
  brush.lineJoin = 'round';

  if (detail === 'full') {
    pen.full(from, to);
  } else {
    pen.far(detail);
  }

  pen.outline();
}

// One painting: the block, the colours it takes, and the words of its parts
class Pen {
  private readonly tones: Tones;
  private readonly head: number;
  private readonly headInk: number;
  private readonly gone: boolean;
  private readonly isTable: boolean;
  // How far down the header goes: further when the name is written large
  private headTo: number;

  constructor(
    private readonly brush: Brush,
    private readonly block: Painted,
    private readonly pixels: number,
    private readonly scale: number,
    private readonly from: number,
  ) {
    const { def, color, dark, layout } = block;
    this.headTo = layout.header.height;
    this.tones = dark ? DARK : LIGHT;
    this.isTable = def.kind === 'table';
    this.gone = def.state === 'remove';
    // What is to go is faded: mixed with the body, so that nothing under it shows through
    const shown = this.gone ? mix(color, this.tones.body, 0.5) : color;
    // An enum's header is its colour's tint and its name in it, for it not to pass for a table
    this.head = this.isTable ? shown : mix(this.tones.body, shown, dark ? 0.3 : 0.12);
    this.headInk = this.isTable ? inkOn(color) : this.typeInk(shown);
  }

  // The colour of a type's name on the body: darker on a light board, lighter on a dark one
  private typeInk(color: number): number {
    return this.block.dark ? mix(color, WHITE, 0.45) : mix(color, NIGHT, 0.12);
  }

  private faded(color: number, gone: boolean): number {
    return gone ? mix(color, this.tones.body, 0.5) : color;
  }

  full(from: number, to: number): void {
    const { brush, block, tones } = this;
    const { def, layout } = block;
    brush.fillStyle = css(tones.body);
    brush.fillRect(0, 0, layout.width, layout.height);
    brush.fillStyle = css(this.head);
    brush.fillRect(0, 0, layout.width, layout.header.height);
    this.header();

    if (def.kind === 'table' && 'purpose' in layout) {
      this.tableRows(def, layout, from, to);
    } else if (def.kind !== 'table') {
      this.typeRows(def, layout as TypeLayout, from, to);
    }
  }

  private header(): void {
    const { brush, block, headInk } = this;
    const { def, layout } = block;
    const planned = 'planned' in layout ? layout.planned : null;
    this.icon(def.kind === 'table' ? 'table' : def.kind, layout.icon, headInk);
    const nominal = this.isTable ? TITLE_SIZE : NAME_SIZE;
    const schema = layout.schema ? schemaLabel(def) : '';
    const grow = headGrown(def, layout, this.scale);
    let at = layout.schema?.x ?? layout.name.x;

    if (layout.schema) {
      brush.globalAlpha = 0.82;
      const width = layout.schema.width * grow;
      this.text(schema, { ...layout.schema, x: at, width }, SCHEMA_SIZE * grow, headInk, 400);
      brush.globalAlpha = 1;
      at += width + 2 * grow;
    }

    const right = layout.name.x + layout.name.width;
    const name = { x: at, y: 0, width: right - at, height: layout.header.height };
    const written = this.text(def.name, name, nominal * grow, headInk, 600);

    if (this.gone) {
      this.strike(at, name.height / 2, written, headInk);
    }

    if (block.slips?.has('name')) {
      // On the header's colour, its own ink: an amber would be lost on half of them
      this.wave(at, name.height / 2 + nominal * grow * 0.62, written, headInk);
    }

    if (planned) {
      brush.fillStyle = css(headInk);
      brush.beginPath();
      brush.roundRect(planned.x, planned.y, planned.width, planned.height, planned.height / 2);
      brush.fill();
      this.text(PLANNED, planned, 11, headInk === WHITE ? NIGHT : WHITE, 600, 'center');
    }
  }

  private tableRows(def: TableDef, layout: TableLayout, from: number, to: number): void {
    const { brush, block, tones } = this;

    if (layout.purpose) {
      const { y, height } = layout.purpose;
      brush.fillStyle = css(mix(tones.body, this.faded(block.color, this.gone), tones.tint));
      brush.fillRect(0, y, layout.width, height);
      const size = TYPE_SIZE * lineGrown(this.scale);
      const line = def.purpose.split('\n')[0] ?? '';

      if (def.purpose !== '') {
        this.text(line, layout.purpose, size, this.faded(tones.purpose, this.gone), 400);
      } else if (block.hinted === true) {
        this.text(PURPOSE_HINT, layout.purpose, size, mix(tones.body, tones.pale, 0.75), 400);
      }
    }

    const columns = new Map(def.columns.map((column) => [column.id, column]));
    const grow = rowsGrown(def, layout, this.scale, (type) => block.colorOf(type) !== undefined);

    for (const row of layout.rows) {
      const column = columns.get(row.column);

      if (column && row.box.y + row.box.height >= from && row.box.y <= to) {
        this.row(column, row, grow);
      }
    }

    if (layout.more) {
      const size = TYPE_SIZE * lineGrown(this.scale);
      const word = layout.hidden === 1 ? 'column' : 'columns';
      this.text(`+${String(layout.hidden)} ${word}`, layout.more, size, tones.pale, 400);
    }
  }

  private row(column: ColumnDef, row: RowLayout, grow: number): void {
    const { brush, block, tones } = this;
    const gone = this.gone || column.state === 'remove';
    const ink = this.faded(tones.ink, gone);
    const pale = this.faded(tones.pale, gone);

    if (column.key) {
      this.icon('key', row.icon, this.faded(tones.key, gone));
    } else if (block.linked?.has(column.id)) {
      this.icon('link', row.icon, this.faded(tones.link, gone));
    }

    const own = block.colorOf(column.type);
    const right = row.type.x + row.type.width;
    // Semi-bold is a little wider than what the layout counted: the room before it is there for that
    const wide = row.type.width * grow * (own === undefined ? 1 : SEMI_WIDER) + 1;
    const width = Math.min(wide, right - row.name.x - 24);
    const type = { ...row.type, x: right - width, width };
    const typed = this.text(
      typeLabel(column),
      type,
      TYPE_SIZE * grow,
      own === undefined ? pale : this.faded(this.typeInk(own), gone),
      own === undefined ? 400 : 600,
      'right',
    );
    const name = { ...row.name, width: type.x - row.name.x - 8 };
    const written = this.text(column.name, name, NAME_SIZE * grow, ink, column.key ? 600 : 400);

    const under = row.box.y + row.box.height / 2 + NAME_SIZE * grow * 0.62;

    if (block.slips?.has(`c${String(column.id)}`)) {
      this.wave(row.name.x, under, written, tones.slip);
    }

    if (block.slips?.has(`t${String(column.id)}`)) {
      this.wave(right - typed, under, typed, tones.slip);
    }

    if (column.state === 'remove') {
      this.strike(row.name.x, row.box.y + row.box.height / 2, written, ink);
    } else if (column.state === 'planned') {
      brush.save();
      brush.setLineDash([4, 3]);
      brush.strokeStyle = css(mix(tones.body, block.color, 0.7));
      brush.lineWidth = Math.max(1, 1 / this.scale);
      brush.beginPath();
      brush.roundRect(4, row.box.y + 2.5, row.box.width - 8, row.box.height - 5, 5);
      brush.stroke();
      brush.restore();
    }

    this.pill('?', row.empty, pale);
    this.pill('U', row.unique, pale);
  }

  private pill(letter: string, at: Box | null, ink: number): void {
    if (!at) {
      return;
    }

    const { brush, tones } = this;
    brush.strokeStyle = css(mix(tones.line, tones.pale, 0.25));
    brush.lineWidth = Math.max(1, 0.8 / this.scale);
    brush.beginPath();
    brush.roundRect(at.x + 0.5, at.y + 0.5, at.width - 1, at.height - 1, 4);
    brush.stroke();
    this.text(letter, at, 11 * grown(11, 13.5, this.scale), ink, 600, 'center');
  }

  private typeRows(def: TypeDef, layout: TypeLayout, from: number, to: number): void {
    const { tones } = this;
    const size = NAME_SIZE * valueGrown(this.scale);
    const words = typeRows(def);

    layout.rows.forEach((row, at) => {
      if (row.y + row.height >= from && row.y <= to) {
        const box = { ...row, x: row.x + 10, width: row.width - 20 };
        // A named type's check is said lower than what it is made of
        const ink = def.kind === 'type' && at > 0 ? tones.pale : tones.ink;
        this.text(words[at] ?? '', box, size, this.faded(ink, this.gone), 400);
      }
    });
  }

  // From far: the name as large as the block lets it be, over bars for the rows, or alone
  far(detail: Detail): void {
    const { brush, block, tones, scale } = this;
    const { def, layout } = block;
    const { width, height } = layout;
    const pad = Math.min(10, width * 0.04);
    const alone = detail === 'name';
    const gap = Math.min(8, 3 / scale);
    const { lines, size } = nameLines(def.name, width - pad * 2, height - 4, FAR_PX / scale);
    const line = size * 1.15;
    const band = alone
      ? height
      : Math.min(height, Math.max(layout.header.height, lines.length * line + gap));
    brush.fillStyle = css(tones.body);
    brush.fillRect(0, 0, width, height);
    brush.fillStyle = css(this.head);
    brush.fillRect(0, 0, width, band);
    this.headTo = Math.min(band, height - RADIUS);

    if (size * scale >= NO_TEXT_PX) {
      const top = (band - lines.length * line) / 2;
      lines.forEach((words, at) => {
        const box = { x: pad, y: top + at * line, width: width - pad * 2 + 2, height: line };
        const written = this.text(words, box, size, this.headInk, 600);

        if (this.gone) {
          this.strike(pad, box.y + line / 2, written, this.headInk);
        }

        // From far, one line for all there is wrong in it
        if (block.slips && block.slips.size > 0 && at === lines.length - 1) {
          this.wave(pad, box.y + line * 0.98, written, this.headInk);
        }
      });
    }

    if (!alone) {
      this.bars(band);
    }
  }

  // The rows as bars, each as long as its words: a table keeps its face at the cost of a few rectangles
  private bars(band: number): void {
    const { brush, block, tones } = this;
    const { def, layout } = block;
    const bar = (x: number, middle: number, width: number, color: number, share: number): void => {
      brush.fillStyle = css(mix(tones.body, color, share));
      brush.fillRect(x, middle - 3, width, 6);
    };

    if (def.kind !== 'table' || !('handles' in layout)) {
      (layout as TypeLayout).rows.forEach((row, at) => {
        const middle = row.y + row.height / 2;

        if (middle - 5 > band) {
          const words = def.kind === 'table' ? '' : (typeRows(def)[at] ?? '');
          bar(10, middle, Math.min(row.width - 20, textWidth(words, 13, false)), tones.pale, 0.45);
        }
      });
      return;
    }

    const columns = new Map(def.columns.map((column) => [column.id, column]));

    for (const row of layout.rows) {
      const column = columns.get(row.column);
      const middle = row.box.y + row.box.height / 2;

      if (!column || middle - 5 <= band) {
        continue;
      }

      const share = this.gone || column.state === 'remove' ? 0.25 : 0.55;

      if (column.key || block.linked?.has(column.id)) {
        bar(row.icon.x + 2, middle, 9, column.key ? tones.key : tones.link, 0.9);
      }

      const words = Math.min(row.name.width, textWidth(column.name, NAME_SIZE, column.key));
      bar(row.name.x, middle, words, tones.ink, share);
      const own = block.colorOf(column.type);
      bar(row.type.x, middle, row.type.width, own ?? tones.pale, own === undefined ? 0.35 : 0.6);
    }
  }

  // The block's edge, dashed in its colour for one to come
  outline(): void {
    const { brush, block, tones, scale } = this;
    const { def, layout, color } = block;
    const planned = def.state === 'planned';
    const line = Math.max(planned ? 1.75 : 1, (planned ? 1.5 : 1) / scale);
    const edge = planned
      ? mix(tones.body, color, 0.95)
      : this.isTable
        ? tones.line
        : mix(tones.body, this.faded(color, this.gone), 0.45);
    const box = (): void => {
      brush.beginPath();
      brush.roundRect(
        line / 2,
        line / 2,
        layout.width - line,
        layout.height - line,
        Math.max(0, RADIUS - line / 2),
      );
    };
    brush.lineWidth = line;

    if (planned) {
      // The gaps show the body all around, the header's too
      brush.strokeStyle = css(tones.body);
      box();
      brush.stroke();
      const dash = Math.max(6, 5 / scale);
      brush.save();
      brush.lineCap = 'butt';
      brush.setLineDash([dash, dash * 0.7]);
      brush.strokeStyle = css(edge);
      box();
      brush.stroke();
      brush.restore();
    } else if (!this.isTable) {
      brush.strokeStyle = css(edge);
      box();
      brush.stroke();
    } else if (layout.height > layout.header.height) {
      // Under the header alone, which goes to the edge in its own colour
      const half = line / 2;
      const [right, bottom] = [layout.width - half, layout.height - half];
      // From afar a pixel is wider than the corner is round
      const radius = Math.max(0, RADIUS - half);
      brush.strokeStyle = css(edge);
      brush.lineCap = 'butt';
      brush.beginPath();
      brush.moveTo(half, this.headTo);
      brush.lineTo(half, bottom - radius);
      brush.arc(half + radius, bottom - radius, radius, Math.PI, Math.PI / 2, true);
      brush.lineTo(right - radius, bottom);
      brush.arc(right - radius, bottom - radius, radius, Math.PI / 2, 0, true);
      brush.lineTo(right, this.headTo);
      brush.stroke();
    }
  }

  // A line of text in its box, cut with an ellipsis when it is longer; its width
  private text(
    words: string,
    at: Box,
    size: number,
    color: number,
    weight: 400 | 600,
    align: 'left' | 'right' | 'center' = 'left',
  ): number {
    const { brush, pixels } = this;

    if (words === '' || at.width <= 0) {
      return 0;
    }

    brush.font = `${String(weight)} ${size.toFixed(2)}px ${FONT}`;
    brush.fillStyle = css(color);
    brush.textAlign = align;
    const [shown, width] = fitted(brush, words, at.width);
    const x = align === 'left' ? at.x : align === 'right' ? at.x + at.width : at.x + at.width / 2;
    // On a whole pixel: a line between two is blurred
    const base = at.y + at.height / 2 + size * HALF_CAPITAL - this.from;
    brush.fillText(shown, x, Math.round(base * pixels) / pixels + this.from);

    return width;
  }

  private strike(x: number, y: number, width: number, color: number): void {
    const { brush } = this;
    brush.strokeStyle = css(color);
    brush.lineWidth = Math.max(1.25, 1 / this.scale);
    brush.beginPath();
    brush.moveTo(x, y);
    brush.lineTo(x + width, y);
    brush.stroke();
  }

  // The line under a word that may be a slip
  private wave(x: number, y: number, width: number, color: number): void {
    const { brush, scale } = this;
    const step = Math.max(2.5, 2.2 / scale);
    const high = step * 0.45;
    brush.strokeStyle = css(color);
    brush.lineWidth = Math.max(1.2, 1.1 / scale);
    brush.beginPath();
    brush.moveTo(x, y);

    for (let i = 1; i * step <= width; i += 1) {
      brush.lineTo(x + i * step, y + (i % 2 === 1 ? high : -high));
    }

    brush.stroke();
  }

  // An icon of the drawings, whose lines are drawn in a square of 16
  private icon(name: IconName, at: Box, color: number): void {
    const { brush } = this;
    brush.save();
    brush.translate(at.x, at.y);
    brush.scale(at.width / 16, at.height / 16);
    brush.strokeStyle = css(color);
    brush.lineWidth = 1.6;
    brush.beginPath();
    ICONS[name](brush);
    brush.stroke();
    brush.restore();
  }
}

type IconName = 'table' | 'enum' | 'type' | 'key' | 'link';

const line = (brush: Brush, ...points: number[]): void => {
  brush.moveTo(points[0] ?? 0, points[1] ?? 0);

  for (let i = 2; i < points.length; i += 2) {
    brush.lineTo(points[i] ?? 0, points[i + 1] ?? 0);
  }
};

const ICONS: Record<IconName, (brush: Brush) => void> = {
  table: (brush) => {
    brush.roundRect(2, 2.5, 12, 11, 1.5);
    line(brush, 2, 6, 14, 6);
    line(brush, 6.5, 6, 6.5, 13.5);
  },
  enum: (brush) => {
    for (const y of [4, 8, 12]) {
      line(brush, 6, y, 14, y);
      line(brush, 2.5, y, 2.51, y);
    }
  },
  type: (brush) => {
    line(brush, 3, 5, 3, 3, 13, 3, 13, 5);
    line(brush, 8, 3, 8, 13);
    line(brush, 6, 13, 10, 13);
  },
  key: (brush) => {
    brush.moveTo(7.8, 8);
    brush.arc(5, 8, 2.8, 0, Math.PI * 2);
    line(brush, 7.8, 8, 14, 8);
    line(brush, 11.8, 8, 11.8, 10.4);
  },
  link: (brush) => {
    line(brush, 6.8, 9.2, 9.2, 6.8);
    // The two halves of a chain, each an open ring
    line(brush, 7.4, 4.8, 8.6, 3.6);
    brush.arc(10.45, 5.5, 2.6, (-3 * Math.PI) / 4, Math.PI / 4);
    line(brush, 12.29, 7.34, 11.2, 8.5);
    line(brush, 8.6, 11.2, 7.4, 12.4);
    brush.arc(5.55, 10.5, 2.6, Math.PI / 4, (5 * Math.PI) / 4);
    line(brush, 3.71, 8.66, 4.8, 7.5);
  },
};

/**
 * fitted
 *
 * Args:    brush: its font set; words: a line; room: its width
 * Returns: the line, cut before an ellipsis when it is longer, and its width
 */
export function fitted(
  brush: Pick<Brush, 'measureText'>,
  words: string,
  room: number,
): [string, number] {
  // What cannot fit is not measured whole: a purpose may be thousands of letters
  const line = words.length > 600 ? words.slice(0, 600) : words;
  const width = brush.measureText(line).width;

  if (width <= room + 0.5) {
    return [line, width];
  }

  let low = 0;
  let high = line.length;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (brush.measureText(`${line.slice(0, middle).trimEnd()}…`).width <= room) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  const cut = low === 0 ? '…' : `${line.slice(0, low).trimEnd()}…`;

  return [cut, Math.min(room, brush.measureText(cut).width)];
}
