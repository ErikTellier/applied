// A table, an enum or a named type painted on a 2D canvas (docs/specs/database-diagram.md, step DB6): what
// block-picture.ts puts on the board as a texture. Its name stands over a white card of a pixel's line, as
// a frame's title does, and the card has a row a column: an icon that says what it holds, its name, its
// type. The browser writes the texts, at the very pixels they show at, which is what keeps them readable
// at 56 % where a picture made once and reduced is not. Every part goes in its box of the layout
// (board.database-layout.ts) and is cut to it: a text too long ends with an ellipsis, never over its
// neighbour. What is around the card is left clear, for the board to show there.
//
// Two details, by the zoom. Near: everything, the letters a little larger than their nominal size when the
// board is reduced and there is room. From afar: the card over the whole block, its name in it at a size
// that does not change on the screen, and no row.
import type { BlockDef, ColumnDef, TableDef, TypeDef, ViewDef } from '@applied/contracts/database';
import {
  EMPTY,
  ICON,
  keyRank,
  MARK_GAP,
  NAME_SIZE,
  NOTE_SIZE,
  RADIUS,
  schemaLabel,
  STATE_WORDS,
  textWidth,
  typeLabel,
  typeRows,
  type Box,
  type RowLayout,
  type TableLayout,
  type TypeLayout,
} from '@applied/contracts/database-layout';
import type { May } from './focus.js';
import { columnIcon, ICONS, kindIcon, type IconName } from './icons.js';
import type { Slips } from './slips.js';

/** The part of a canvas's context used here, so that a test may give another. */
export type Brush = Pick<
  CanvasRenderingContext2D,
  | 'setTransform'
  | 'clearRect'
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

/** How much of a block is painted: all of it, or its card and its name. */
export type Detail = 'full' | 'far';

// The colours, those of the app (ui/tokens.css)
const CARD = '#ffffff';
const EDGE = '#d5d9df';
const INK = '#1d2128';
const PALE = '#6b7280';
// A name's, and what is pale beside it, when it stands on a page given a dark background
const OVER_DARK = { ink: '#f3f4f6', pale: '#a8afbb' } as const;
const ACCENT = '#2563eb';
const SLIP = '#c2570c';
// The colour of what is of a type of the page
const OWN = '#6d4aff';

const FONT = 'Inter, system-ui, sans-serif';
type Weight = 400 | 500 | 600;

/** From this zoom down (CSS pixels a board unit), a block is its card and its name. */
export const FAR_UNDER = 0.45;
// The size the letters keep on the screen while the board is reduced, in CSS pixels, and the most they
// take of their line, in board units: a name over its card, a row
const LEAST_PX = 9;
const MOST_NAME = 17;
const MOST_LETTER = 15.5;
// The name of a card seen from afar, in CSS pixels: its largest size and its least, a line's height for a
// size, and the room left around it
const FAR_PX = 11;
const FAR_LEAST_PX = 7;
const FAR_LINE = 1.27;
const FAR_PAD = { x: 7, y: 5 } as const;
// A card's corner is round by this much on the screen at least
const LEAST_CORNER_PX = 4;
// A letter's height over its baseline, as a share of its size, halved: what centres a line
const HALF_CAPITAL = 0.36;
// The room after a name's icon and after its schema (board.database-layout.ts)
const NAME_GAP = 5;
const ONCE = 12;
// From one sign at the right of a name to the next, and between the first and the name
const SIGN_STEP = ICON + 3;
const SIGN_GAP = 8;
// A key column's place in the key, after its name: its size and the room before it
const RANK_SIZE = 10;
const RANK_GAP = 5;
const DOES = {
  read: 'view',
  add: 'plus',
  change: 'pen',
  delete: 'trash',
  reference: 'link',
  'add triggers': 'bolt',
} as const;
// The rows of a view just made say what goes there
const TO_SAY = 'Reads';
// The least width of a view's card, in CSS pixels, for its icon to stand before its name from afar
const FAR_ICON_FROM = 64;

/**
 * cornerAt
 *
 * Args:    scale: the view's, in CSS pixels a board unit
 * Returns: the round corner of a card, in board units: never less than what is seen as round
 */
export const cornerAt = (scale: number): number => Math.max(RADIUS, LEAST_CORNER_PX / scale);

/**
 * detailAt
 *
 * Args:    scale: the view's, CSS pixels a board unit
 * Returns: what of a block is worth painting there
 */
export const detailAt = (scale: number): Detail => (scale < FAR_UNDER ? 'far' : 'full');

// How many times its nominal size a text takes for its letters to keep LEAST_PX on the screen
const grown = (most: number, scale: number): number =>
  Math.max(1, Math.min(LEAST_PX / scale, most) / NAME_SIZE);

/** The same for a type's rows: what is written over them reads it too. */
export const valueGrown = (scale: number): number => grown(MOST_LETTER, scale);

/**
 * nameLine
 *
 * Args:    def, layout: a block's; scale: the view's
 * Returns: how many times their nominal size the line of its name is written, as its room lets it, and
 *          where its schema and its name begin
 */
export function nameLine(
  def: BlockDef,
  layout: TableLayout | TypeLayout,
  scale: number,
): { grow: number; schemaAt: number; nameAt: number } {
  const from = layout.icon.x;
  const schema = layout.schema?.width ?? 0;
  const room = layout.name.x + layout.name.width - from;
  const wanted = ICON + NAME_GAP + schema + textWidth(def.name, NAME_SIZE, true);
  const grow = Math.max(1, Math.min(grown(MOST_NAME, scale), room / wanted));
  const schemaAt = from + (ICON + NAME_GAP) * grow;

  return { grow, schemaAt, nameAt: schemaAt + schema * grow };
}

/**
 * rowsGrown
 *
 * Args:    def, layout: a table's; scale: the view's
 * Returns: how many times their nominal size its columns are written: one size for the whole table, that
 *          of the row with the least room
 */
export function rowsGrown(def: TableDef, layout: TableLayout, scale: number): number {
  let grow = valueGrown(scale);

  if (grow <= 1) {
    return 1;
  }

  const columns = new Map(def.columns.map((column) => [column.id, column]));

  for (const row of layout.rows) {
    const column = columns.get(row.column);

    if (column) {
      const words =
        textWidth(column.name, NAME_SIZE, column.key) +
        (row.rank ? row.rank.width + RANK_GAP : 0) +
        row.type.width +
        (row.unique ? MARK_GAP + ONCE : 0);
      grow = Math.min(grow, (row.type.x + row.type.width - row.name.x - 10) / words);
    }
  }

  return Math.max(1, grow);
}

/** A block to paint: what it is, its layout, its colour (0xRRGGBB), the columns a relation joins, and
 * what a column's type is when it is one of the page's. */
export interface Painted {
  def: BlockDef;
  layout: TableLayout | TypeLayout;
  color: number;
  linked: ReadonlySet<number> | undefined;
  ownOf: (type: string) => 'enum' | 'type' | undefined;
  /** Whether its name, which stands over its card, is on a dark ground. */
  onDark?: boolean;
  /** The words underlined, as a slip. */
  slips?: Slips | undefined;
  /** What the role lit may do there, in the place of its signs. */
  may?: readonly May[] | undefined;
}

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/**
 * farName
 *
 * Args:    name: a block's; width, height: its card, in CSS pixels
 * Returns: the name in lines and their size, in CSS pixels, the same for all the cards of about a width so
 *          that a page is read evenly: 11, less in a narrow or a low card. It is broken after a "_" (or a
 *          "." or a "-"), and what is still longer than the card, or past its height, is cut by the
 *          painting. No line in a card too small to read one in
 */
export function farName(
  name: string,
  width: number,
  height: number,
): { lines: string[]; size: number } {
  const [wide, high] = [width - farPad(width) * 2, height - 2];
  const size = Math.min(FAR_PX, Math.floor(high), Math.max(FAR_LEAST_PX, Math.round(width / 5.4)));

  if (wide < 14 || size < FAR_LEAST_PX) {
    return { lines: [], size: 0 };
  }

  const parts = name.match(/[^_.-]*[_.-]+|[^_.-]+$/gu) ?? [name];
  const lines = brokenTo(parts, (wide / size) * 100);
  const most = Math.max(1, Math.floor((height - FAR_PAD.y) / (size * FAR_LINE)));

  return {
    lines:
      lines.length <= most ? lines : [...lines.slice(0, most - 1), lines.slice(most - 1).join('')],
    size,
  };
}

const farPad = (width: number): number => Math.min(FAR_PAD.x, width * 0.07);

// The parts of a name in lines no wider than the room, in hundredths of a size, one part a line at least
function brokenTo(parts: readonly string[], room: number): string[] {
  const lines: string[] = [];

  for (const part of parts) {
    const last = lines.length - 1;
    const longer = (lines[last] ?? '') + part;

    if (last >= 0 && textWidth(longer, 100, true) <= room) {
      lines[last] = longer;
    } else {
      lines.push(part);
    }
  }

  return lines;
}

/**
 * paintBlock
 *
 * Args:    brush: a canvas's context, its canvas as large as the part painted; block: what to paint;
 *          pixels: the canvas's pixels a board unit; scale: the view's, CSS pixels a board unit;
 *          from, to: the part of its height painted, in board units, `from` on a whole pixel
 * Purpose: the block's name and card, what is around them left clear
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
  brush.setTransform(pixels, 0, 0, pixels, 0, -from * pixels);
  brush.clearRect(0, from, block.layout.width + 1, to - from + 1);
  brush.textBaseline = 'alphabetic';
  brush.lineCap = 'round';
  brush.lineJoin = 'round';

  if (detailAt(scale) === 'full') {
    pen.full(from, to);
  } else {
    pen.far();
  }
}

// One painting: the block, the pixels it is at, and the words of its parts
class Pen {
  private readonly own: 'enum' | 'type' | undefined;

  constructor(
    private readonly brush: Brush,
    private readonly block: Painted,
    private readonly pixels: number,
    private readonly scale: number,
    private readonly from: number,
  ) {
    const { kind } = block.def;
    this.own = kind === 'enum' || kind === 'type' ? kind : undefined;
  }

  full(from: number, to: number): void {
    const { def, layout } = this.block;
    this.card(layout.card);
    this.name();

    if (def.kind === 'table' && 'handles' in layout) {
      const columns = new Map(def.columns.map((column) => [column.id, column]));
      const grow = rowsGrown(def, layout, this.scale);

      for (const row of layout.rows) {
        const column = columns.get(row.column);

        if (column && row.box.y + row.box.height >= from && row.box.y <= to) {
          this.row(column, row, grow);
        }
      }
    } else if (def.kind !== 'table' && !('handles' in layout)) {
      this.typeRows(def, layout, from, to);
    }
  }

  // The white card and its line, on whole pixels: dashed for what is to come
  private card(at: Box): void {
    const { brush, pixels, scale } = this;
    const whole = (value: number): number => Math.round(value * pixels) / pixels;
    const line = Math.max(1, Math.round(Math.max(1 / scale, 1) * pixels)) / pixels;
    const [left, top] = [whole(at.x), whole(at.y)];
    const [right, bottom] = [whole(at.x + at.width), whole(at.y + at.height)];
    const radius = Math.min(cornerAt(scale), (bottom - top) / 2);
    brush.beginPath();
    brush.roundRect(
      left + line / 2,
      top + line / 2,
      right - left - line,
      bottom - top - line,
      Math.max(0, radius - line / 2),
    );
    brush.fillStyle = CARD;
    brush.fill();
    brush.lineWidth = line;

    if (this.block.def.state === 'planned') {
      const dash = 4 / Math.min(1, scale);
      brush.save();
      brush.lineCap = 'butt';
      brush.setLineDash([dash, dash * 0.75]);
      brush.strokeStyle = PALE;
      brush.stroke();
      brush.restore();
    } else {
      brush.strokeStyle = EDGE;
      brush.stroke();
    }
  }

  // The line of the name: its icon in the block's colour, its schema, its name, its state's word
  private name(): void {
    const { block } = this;
    const { def, layout } = block;
    const { grow, schemaAt, nameAt } = nameLine(def, layout, this.scale);
    // A table without a row shown has its name in its card, always white
    const { ink, pale } = block.onDark && layout.card.y > 0 ? OVER_DARK : { ink: INK, pale: PALE };
    const line = layout.name;
    const side = ICON * grow;
    this.icon(
      this.own ?? (def.kind === 'view' ? 'view' : 'table'),
      { x: layout.icon.x, y: line.y + (line.height - side) / 2, width: side, height: side },
      this.own ? OWN : css(block.color),
      1.9,
    );

    const right = this.signs(pale) ?? line.x + line.width;
    // What a role may do is worth more than the schema when there is no room for both and the name
    const fits = !block.may || nameAt + textWidth(def.name, NAME_SIZE, true) * grow <= right;
    const from = fits ? nameAt : schemaAt;

    if (layout.schema && fits) {
      const room = { ...line, x: schemaAt, width: layout.schema.width * grow + 0.5 };
      this.text(schemaLabel(def), room, NAME_SIZE * grow, pale, 400);
    }

    const room = { ...line, x: from, width: right - from };
    const written = this.text(def.name, room, NAME_SIZE * grow, ink, 500);

    if (block.slips?.has('name')) {
      this.wave(from, line.y + line.height / 2 + NAME_SIZE * grow * 0.62, written);
    }

    if (layout.state) {
      this.text(STATE_WORDS[def.state], layout.state, NOTE_SIZE, pale, 400, 'right');
    }
  }

  // What stands between a block's name and its state: the signs that it has triggers and that its rows are
  // filtered, whose room is the layout's; or, while a role is lit, what it may do there, which may take some of
  // the name's room: where that then ends. The four things done to rows alone, the card saying the rest, but
  // for a role that may do none of them
  private signs(pale: string): number | undefined {
    const { layout, may: all } = this.block;

    if (!all) {
      for (const [name, at] of [
        ['bolt', layout.triggers],
        ['shield', 'handles' in layout ? layout.filtered : null],
      ] as const) {
        if (at) {
          this.icon(name, at, pale);
        }
      }

      return undefined;
    }

    const rows = all.filter(({ does }) => does !== 'reference' && does !== 'add triggers');
    const may = rows.length > 0 ? rows : all;

    const { card, name, state } = layout;
    const end = state ? state.x - SIGN_GAP : layout.width - (card.y > 0 ? 0 : layout.icon.x);
    const from = end - may.length * SIGN_STEP + (SIGN_STEP - ICON);
    const y = name.y + (name.height - ICON) / 2;

    may.forEach(({ does, partly }, at) => {
      const x = from + at * SIGN_STEP;
      this.icon(DOES[does], { x, y, width: ICON, height: ICON }, ACCENT, 2);

      if (partly) {
        this.dot(x + ICON - 1.5, y + ICON - 2, 1.8, ACCENT);
      }
    });

    return from - SIGN_GAP;
  }

  private dot(x: number, y: number, radius: number, color: string): void {
    const { brush } = this;
    brush.fillStyle = color;
    brush.beginPath();
    brush.arc(x, y, radius, 0, Math.PI * 2);
    brush.fill();
  }

  private row(column: ColumnDef, row: RowLayout, grow: number): void {
    const { brush, block } = this;
    const own = block.ownOf(column.type);
    const linked = block.linked?.has(column.id) === true;
    const middle = row.box.y + row.box.height / 2;
    const right = row.type.x + row.type.width;
    const gone = column.state === 'remove';

    if (gone) {
      brush.globalAlpha = 0.45;
    }

    this.icon(
      columnIcon(column, linked, own),
      row.icon,
      column.key ? INK : own && !linked ? OWN : PALE,
    );
    const wide = Math.min(row.type.width * grow + 1, right - row.name.x - 24);
    const type = { ...row.type, x: right - wide, width: wide };
    const typed = this.text(
      typeLabel(column),
      type,
      NOTE_SIZE * grow,
      own ? OWN : PALE,
      400,
      'right',
    );
    let end = right - typed;

    if (row.unique) {
      const side = ONCE * grow;
      end -= MARK_GAP + side;
      this.icon('once', { x: end, y: middle - side / 2, width: side, height: side }, PALE);
    }

    if (row.empty) {
      this.text('?', { ...row.empty, width: 9 }, NOTE_SIZE * grow, PALE, 400);
    }

    const ranked = row.rank ? RANK_GAP + row.rank.width * grow : 0;
    const name = { ...row.name, width: end - row.name.x - 8 - ranked };
    const written = this.text(column.name, name, NAME_SIZE * grow, INK, column.key ? 600 : 400);
    const under = middle + NAME_SIZE * grow * 0.62;

    if (row.rank && block.def.kind === 'table') {
      const at = {
        ...row.rank,
        x: row.name.x + written + RANK_GAP,
        width: row.rank.width * grow + 1,
      };
      this.text(String(keyRank(block.def, column.id)), at, RANK_SIZE * grow, PALE, 500);
    }

    if (block.slips?.has(`c${String(column.id)}`)) {
      this.wave(row.name.x, under, written);
    }

    if (block.slips?.has(`t${String(column.id)}`)) {
      this.wave(right - typed, under, typed);
    }

    this.stateOf(column, row.box, row.name.x, written);
  }

  // A column's state over its row: struck through and what paled it ended, or a dashed line around it
  private stateOf({ state }: ColumnDef, box: Box, from: number, written: number): void {
    const { brush } = this;
    const middle = box.y + box.height / 2;

    if (state === 'remove') {
      brush.strokeStyle = INK;
      brush.lineWidth = Math.max(1, 1 / this.scale);
      brush.beginPath();
      brush.moveTo(from, middle);
      brush.lineTo(from + written, middle);
      brush.stroke();
      brush.globalAlpha = 1;
    } else if (state === 'planned') {
      brush.save();
      brush.setLineDash([3, 3]);
      brush.lineCap = 'butt';
      brush.strokeStyle = ACCENT;
      brush.lineWidth = Math.max(1, 1 / this.scale);
      brush.beginPath();
      brush.roundRect(4.5, box.y + 3.5, box.width - 9, box.height - 7, 5.5);
      brush.stroke();
      brush.restore();
    }
  }

  // An enum's values, each after a dot; what a named type is made of, with the check it keeps; what a
  // view reads, its condition, then its own columns
  private typeRows(def: TypeDef | ViewDef, layout: TypeLayout, from: number, to: number): void {
    const { brush } = this;
    const grow = valueGrown(this.scale);
    const words = typeRows(def);
    // A view's own columns are its last rows
    const columns = def.kind === 'view' ? def.columns : [];

    layout.rows.forEach((row, at) => {
      const { text = '', note = '', empty = false, of } = words[at] ?? {};
      const middle = row.y + row.height / 2;
      const icon = { x: 11, y: middle - ICON / 2, width: ICON, height: ICON };

      if (row.y + row.height < from || row.y > to) {
        return;
      }

      const column = of === 'column' ? columns[at - (words.length - columns.length)] : undefined;
      const own = column && this.block.ownOf(column.type);

      if (column?.state === 'remove') {
        brush.globalAlpha = 0.45;
      }

      if (def.kind === 'enum') {
        this.dot(icon.x + ICON / 2, middle, 2, OWN);
      } else if (column) {
        this.icon(kindIcon(column.type, own), icon, own ? OWN : PALE);
      } else if (def.kind === 'type') {
        this.icon(kindIcon(def.type, this.block.ownOf(def.type)), icon, PALE);
      } else {
        this.icon(of === 'reads' ? 'table' : 'filter', icon, PALE);
      }

      const box = { ...row, x: 33, width: row.width - 44 };
      const said = of === 'reads' && text === '' ? TO_SAY : text;
      const ink = of === 'condition' || said !== text ? PALE : INK;
      // The mark of what may be empty has its place at the end, where a table's column has it
      const mark = empty ? MARK_GAP + EMPTY : 0;
      const written = this.text(
        said,
        { ...box, width: box.width - mark },
        NAME_SIZE * grow,
        ink,
        400,
      );

      if (empty) {
        const last = { ...box, x: box.x + box.width - EMPTY, width: EMPTY + 2 };
        this.text('?', last, NOTE_SIZE * grow, PALE, 400);
      }

      if (note !== '') {
        const rest = { ...box, x: box.x + written + 12, width: box.width - written - 12 - mark };
        this.text(note, rest, NOTE_SIZE * grow, own ? OWN : PALE, 400, 'right');
      }

      if (column) {
        this.stateOf(column, row, box.x, written);
      }
    });
  }

  // From afar: the card over the whole block, its name at its top
  far(): void {
    const { block, scale } = this;
    const { width, height } = block.layout;
    this.card({ x: 0, y: 0, width, height });
    // A view keeps its eye, which tells it from a table at any size where a name is read
    const eye = block.def.kind === 'view' && width * scale >= FAR_ICON_FROM ? FAR_PX * 1.4 : 0;
    const { lines, size } = farName(block.def.name, width * scale - eye, height * scale);
    const line = (size * FAR_LINE) / scale;
    const x = (farPad(width * scale - eye) + eye) / scale;
    // One line alone in a card not much higher is in its middle
    const top = Math.min(FAR_PAD.y / scale, (height - lines.length * line) / 2);

    if (eye > 0 && lines.length > 0) {
      const side = (size * 1.15) / scale;
      const at = { x: x - eye / scale, y: top + (line - side) / 2, width: side, height: side };
      this.icon('view', at, css(block.color), 2);
    }

    lines.forEach((words, at) => {
      const room = width - x * 2 + (eye + 2) / scale;
      const box = { x, y: top + at * line, width: room, height: line };
      const written = this.text(words, box, size / scale, this.own ? OWN : INK, 500);

      // One line for all there is wrong in it
      if (block.slips && block.slips.size > 0 && at === lines.length - 1) {
        this.wave(x, box.y + line * 0.98, written);
      }
    });
  }

  // A line of text in its box, cut with an ellipsis when it is longer; its width
  private text(
    words: string,
    at: Box,
    size: number,
    color: string,
    weight: Weight,
    align: 'left' | 'right' = 'left',
  ): number {
    const { brush, pixels } = this;

    if (words === '' || at.width <= 0) {
      return 0;
    }

    brush.font = `${String(weight)} ${size.toFixed(2)}px ${FONT}`;
    brush.fillStyle = color;
    brush.textAlign = align;
    const [shown, width] = fitted(brush, words, at.width);
    // On a whole pixel: a line between two is blurred
    const base = at.y + at.height / 2 + size * HALF_CAPITAL - this.from;
    brush.fillText(
      shown,
      align === 'left' ? at.x : at.x + at.width,
      Math.round(base * pixels) / pixels + this.from,
    );

    return width;
  }

  // The line under a word that may be a slip
  private wave(x: number, y: number, width: number): void {
    const { brush, scale } = this;
    const step = Math.max(2.5, 2.2 / scale);
    const high = step * 0.45;
    brush.strokeStyle = SLIP;
    brush.lineWidth = Math.max(1.2, 1.1 / scale);
    brush.beginPath();
    brush.moveTo(x, y);

    for (let i = 1; i * step <= width; i += 1) {
      brush.lineTo(x + i * step, y + (i % 2 === 1 ? high : -high));
    }

    brush.stroke();
  }

  // An icon of the drawings, whose lines are drawn in a square of 24
  private icon(name: IconName, at: Box, color: string, width = 1.8): void {
    const { brush } = this;
    brush.save();
    brush.translate(at.x, at.y);
    brush.scale(at.width / 24, at.height / 24);
    brush.strokeStyle = color;
    brush.lineWidth = width;
    brush.stroke(pathOf(name));
    brush.restore();
  }
}

// The icons as the canvas takes them, each made once
const paths = new Map<IconName, Path2D>();

function pathOf(name: IconName): Path2D {
  let path = paths.get(name);

  if (!path) {
    path = new Path2D(ICONS[name]);
    paths.set(name, path);
  }

  return path;
}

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
