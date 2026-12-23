// What the pointer brings out on the tables (docs/specs/database-diagram.md, item 4, the approved "Moments"):
// the row under it and the rows a tie goes through, tinted, and on the table pointed at, the two handles that
// start a relation, the grip that moves the row and the button that adds a column. A few shapes of PixiJS
// over the blocks, one drawing a block, made again only when what they show changes; a table that moves
// moves its own. The handles are where hover.ts finds them: both read the same layout.
import type { TableLayout, TypeLayout } from '@applied/contracts/database-layout';
import { Container, Graphics } from 'pixi.js';
import { columnOf, GRIP, type BlockPart } from './hover.js';

const ACCENT = 0x2563eb;
const WHITE = 0xffffff;
const GRIP_INK = 0x5b6270;
const GRIP_DARK = 0xa7afbc;
const LIT_ROW = 0.09;
const POINTED_ROW = 0.15;

interface Shown {
  shape: Graphics;
  marked: Marked | undefined;
  seen: boolean;
}

/** What to bring out on a block: the columns lit, the part pointed at, and whether its handles show. */
export interface Marked {
  /** Its parts' boxes, given once it is drawn. */
  layout: TableLayout | TypeLayout | undefined;
  columns: readonly number[];
  part: BlockPart | undefined;
  handles: boolean;
  dark: boolean;
}

/**
 * HoverLayer
 *
 * Usage:  `layer` over the blocks'; begin(), show() for each block with something to bring out, end().
 */
export class HoverLayer {
  readonly layer = new Container();
  private readonly shown = new Map<string, Shown>();

  begin(): void {
    for (const one of this.shown.values()) {
      one.seen = false;
    }
  }

  /** Args: key: the block's; x, y: its corner from the layer's origin; marked: what to show, the same
   * object as long as it is the same */
  show(key: string, x: number, y: number, marked: Marked): void {
    let one = this.shown.get(key);

    if (!one) {
      one = { shape: new Graphics(), marked: undefined, seen: true };
      this.shown.set(key, one);
      this.layer.addChild(one.shape);
    }

    if (one.marked !== marked) {
      one.marked = marked;
      draw(one.shape.clear(), marked);
    }

    one.seen = true;
    one.shape.position.set(x, y);
  }

  end(): void {
    for (const [key, { shape, seen }] of this.shown) {
      if (!seen) {
        shape.destroy();
        this.shown.delete(key);
      }
    }
  }

  destroy(): void {
    this.shown.clear();
    this.layer.destroy({ children: true });
  }
}

function draw(shape: Graphics, { layout, columns, part, handles, dark }: Marked): void {
  if (!layout) {
    return;
  }

  const more = dark ? 2 : 1;
  const tint = (box: { x: number; y: number; width: number; height: number }, share: number) => {
    // The last row follows the block's round corners
    const last = box.y + box.height >= layout.height - 0.5;
    const { x, y, width, height } = box;

    if (last) {
      const radius = 7;
      shape
        .moveTo(x, y)
        .lineTo(x + width, y)
        .lineTo(x + width, y + height - radius)
        .arcTo(x + width, y + height, x + width - radius, y + height, radius)
        .lineTo(x + radius, y + height)
        .arcTo(x, y + height, x, y + height - radius, radius)
        .closePath();
    } else {
      shape.rect(x, y, width, height);
    }

    shape.fill({ color: ACCENT, alpha: share * more });
  };

  if (!('handles' in layout)) {
    const row = part?.part === 'value' ? layout.rows[part.at] : undefined;

    if (row) {
      tint(row, POINTED_ROW);
    }

    return;
  }

  const pointed = part ? columnOf(part) : null;

  for (const row of layout.rows) {
    if (row.column === pointed) {
      tint(row.box, POINTED_ROW);
    } else if (columns.includes(row.column)) {
      tint(row.box, LIT_ROW);
    }
  }

  if (!handles || !part) {
    return;
  }

  const row = layout.rows.find(({ column }) => column === pointed);
  const { left, right } = (row ?? layout).handles;

  for (const { x, y, width } of [left, right]) {
    const on = part.part === 'handle' && part.side === (x === left.x ? 'left' : 'right');
    shape
      .circle(x + width / 2, y + width / 2, width / 2 - 1)
      .fill(on ? ACCENT : WHITE)
      .stroke({ width: 2, color: ACCENT });
  }

  if (row) {
    const middle = row.box.y + row.box.height / 2;
    const color = part.part === 'grip' ? ACCENT : dark ? GRIP_DARK : GRIP_INK;

    for (const across of [3.5, 7.5]) {
      for (const down of [-5, 0, 5]) {
        shape.circle(GRIP.x + across, middle + down, 1.3).fill(color);
      }
    }
  }

  const { x, y, width, height } = layout.add;
  const [cx, cy] = [x + width / 2, y + height / 2];
  const on = part.part === 'add';
  shape
    .circle(cx, cy, width / 2 - 0.5)
    .fill(on ? ACCENT : WHITE)
    .stroke({ width: 1, color: on ? ACCENT : 0xc3c8d0 })
    .moveTo(cx - 4.5, cy)
    .lineTo(cx + 4.5, cy)
    .moveTo(cx, cy - 4.5)
    .lineTo(cx, cy + 4.5)
    .stroke({ width: 1.75, color: on ? WHITE : ACCENT, cap: 'round' });
}
