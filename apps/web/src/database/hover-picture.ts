// What the pointer brings out on the tables (docs/specs/database-diagram.md, item 4, the approved "Moments"):
// the row under it and the rows a tie goes through, tinted, their link in blue, and on the table pointed at or
// selected alone, the two handles that start a relation, the button that adds a column and, beside a row
// pointed at, the grip that moves it. Over the blocks, one drawing a block, made again only when what it
// shows changes; a table that moves moves its own. The renderer smooths no edge, so what is round or thin is
// painted by the browser, all of it on one small picture at the very pixels it shows at, painted again only
// once a zoom has come to rest at another scale. The handles are where hover.ts finds them: both read the same layout.
import { ICON, type TableLayout, type TypeLayout } from '@applied/contracts/database-layout';
import { CanvasSource, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { columnOf, GRIP, type BlockPart } from './hover.js';
import { ICONS } from './icons.js';

const ACCENT = 0x2563eb;
const BLUE = '#2563eb';
const WHITE = '#ffffff';
const GRIP_INK = '#9ca3af';
const LIT_ROW = 0.105;
const POINTED_ROW = 0.05;
// How thick a card's line is
const EDGE = 1;

// The marks, and the side of the square each has on the picture, in board units
const MARKS = ['handle', 'handleOn', 'add', 'addOn', 'link', 'grip', 'gripOn'] as const;
type Mark = (typeof MARKS)[number];
const SIDE = 26;
// The + button's, half the box the layout gives it
const ADD_RADIUS = 10;

// The picture: a texture a mark, and the pixels a board unit it was painted at
interface Picture {
  source: CanvasSource;
  of: ReadonlyMap<Mark, Texture>;
  pixels: number;
}

interface Shown {
  // The rows' grounds, and the marks over them
  shape: Container;
  marked: Marked | undefined;
  seen: boolean;
}

/** What to bring out on a block: the columns lit, those of them whose icon is a link, the part pointed at, and
 * the handles shown, a column's or the whole table's (null), undefined for none. */
export interface Marked {
  /** Its parts' boxes, given once it is drawn. */
  layout: TableLayout | TypeLayout | undefined;
  columns: readonly number[];
  links: ReadonlySet<number> | undefined;
  part: BlockPart | undefined;
  /** Whether the row of what a view reads is lit: its lines leave it. */
  reads: boolean;
  handles: { column: number | null } | undefined;
}

/**
 * HoverLayer
 *
 * Usage:  `layer` over the blocks'; begin(), show() for each block with something to bring out, end().
 */
export class HoverLayer {
  readonly layer = new Container();
  private readonly shown = new Map<string, Shown>();
  private picture: Picture | undefined;
  private pixels = 0;

  /** Args: pixels: the device's pixels a board unit */
  begin(pixels: number): void {
    // Not while a zoom goes on: the picture of before is stretched meanwhile
    if (pixels === this.pixels && this.picture && this.picture.pixels !== pixels) {
      this.forget();
    }

    this.pixels = pixels;

    for (const one of this.shown.values()) {
      one.seen = false;
    }
  }

  /** Args: key: the block's; x, y: its corner from the layer's origin; marked: what to show, the same
   * object as long as it is the same */
  show(key: string, x: number, y: number, marked: Marked): void {
    let one = this.shown.get(key);

    if (!one) {
      one = { shape: new Container(), marked: undefined, seen: true };
      this.shown.set(key, one);
      this.layer.addChild(one.shape);
    }

    if (one.marked !== marked) {
      one.marked = marked;

      for (const child of one.shape.removeChildren()) {
        child.destroy();
      }

      this.picture ??= painted(this.pixels);
      draw(one.shape, marked, this.picture);
    }

    one.seen = true;
    one.shape.position.set(x, y);
  }

  end(): void {
    for (const [key, { shape, seen }] of this.shown) {
      if (!seen) {
        shape.destroy({ children: true });
        this.shown.delete(key);
      }
    }
  }

  destroy(): void {
    this.forget();
    this.shown.clear();
    this.layer.destroy({ children: true });
  }

  // The picture left, and what was drawn with it, to be made again
  private forget(): void {
    for (const one of this.shown.values()) {
      one.marked = undefined;

      for (const child of one.shape.removeChildren()) {
        child.destroy();
      }
    }

    if (this.picture) {
      for (const texture of this.picture.of.values()) {
        texture.destroy();
      }

      this.picture.source.destroy();
      this.picture = undefined;
    }
  }
}

// Every mark painted, side by side, each in the middle of its square
function painted(pixels: number): Picture {
  const side = Math.ceil(SIDE * pixels);
  const canvas = document.createElement('canvas');
  canvas.width = side * MARKS.length;
  canvas.height = side;
  const brush = canvas.getContext('2d');

  if (brush) {
    brush.lineCap = 'round';
    brush.lineJoin = 'round';

    for (const [at, mark] of MARKS.entries()) {
      brush.setTransform(pixels, 0, 0, pixels, (at + 0.5) * side, side / 2);
      paint(brush, mark);
    }
  }

  const source = new CanvasSource({ resource: canvas, alphaMode: 'premultiply-alpha-on-upload' });
  const of = new Map(
    MARKS.map(
      (mark, at) =>
        [mark, new Texture({ source, frame: new Rectangle(at * side, 0, side, side) })] as const,
    ),
  );

  return { source, of, pixels };
}

// One mark, its middle at the origin
function paint(brush: CanvasRenderingContext2D, mark: Mark): void {
  const dot = (x: number, y: number, radius: number): void => {
    brush.beginPath();
    brush.arc(x, y, radius, 0, Math.PI * 2);
  };
  const on = mark.endsWith('On');
  brush.fillStyle = BLUE;
  brush.strokeStyle = BLUE;

  if (mark === 'handle' || mark === 'handleOn') {
    dot(0, 0, on ? 5 : 3.75);
    brush.fillStyle = on ? BLUE : WHITE;
    brush.fill();
    brush.lineWidth = 1.5;
    brush.stroke();
  } else if (mark === 'add' || mark === 'addOn') {
    dot(0, 0, ADD_RADIUS + (on ? 1 : 0));
    brush.fill();
    brush.beginPath();
    brush.moveTo(-3.8, 0);
    brush.lineTo(3.8, 0);
    brush.moveTo(0, -3.8);
    brush.lineTo(0, 3.8);
    brush.strokeStyle = WHITE;
    brush.lineWidth = 1.4;
    brush.stroke();
  } else if (mark === 'link') {
    brush.scale(ICON / 24, ICON / 24);
    brush.translate(-12, -12);
    brush.lineWidth = 1.8;
    brush.stroke(new Path2D(ICONS.link));
  } else {
    brush.fillStyle = on ? BLUE : GRIP_INK;

    for (const across of [-2, 2]) {
      for (const down of [-4, 0, 4]) {
        dot(across, down, 1.1);
        brush.fill();
      }
    }
  }
}

function draw(
  shape: Container,
  { layout, columns, links, part, reads, handles }: Marked,
  { of, pixels }: Picture,
): void {
  if (!layout) {
    return;
  }

  const grounds = new Graphics();
  shape.addChild(grounds);
  // A row's ground, within the card's line; there is always a little of the card over the first and under the last
  const tint = ({ y, height }: { y: number; height: number }, share: number): void => {
    grounds.rect(EDGE, y, layout.width - EDGE * 2, height).fill({ color: ACCENT, alpha: share });
  };

  // A mark, its middle at a place of the block
  const mark = (which: Mark, x: number, y: number): void => {
    const sprite = new Sprite({
      texture: of.get(which) ?? Texture.EMPTY,
      anchor: 0.5,
      roundPixels: true,
    });
    sprite.scale.set(1 / pixels);
    sprite.position.set(x, y);
    shape.addChild(sprite);
  };

  if (!('handles' in layout)) {
    const row = part?.part === 'value' ? layout.rows[part.at] : undefined;
    const [first] = layout.rows;

    if (reads && first) {
      tint(first, LIT_ROW);
    }

    if (row && !(reads && row === first)) {
      tint(row, POINTED_ROW);
    }

    return;
  }

  const pointed = part ? columnOf(part) : null;

  for (const { column, box, icon } of layout.rows) {
    if (columns.includes(column)) {
      tint(box, LIT_ROW);

      if (links?.has(column)) {
        mark('link', icon.x + icon.width / 2, icon.y + icon.width / 2);
      }
    } else if (column === pointed) {
      tint(box, POINTED_ROW);
    }
  }

  if (!handles) {
    return;
  }

  const row = layout.rows.find(({ column }) => column === handles.column);
  const { left, right } = (row ?? layout).handles;

  for (const { x, y, width } of [left, right]) {
    const on = part?.part === 'handle' && part.side === (x === left.x ? 'left' : 'right');
    mark(on ? 'handleOn' : 'handle', x + width / 2, y + width / 2);
  }

  if (row?.column === pointed) {
    const middle = row.box.y + row.box.height / 2;
    mark(part?.part === 'grip' ? 'gripOn' : 'grip', GRIP.x + 5.5, middle);
  }

  const { x, y, width, height } = layout.add;
  mark(part?.part === 'add' ? 'addOn' : 'add', x + width / 2, y + height / 2);
}
