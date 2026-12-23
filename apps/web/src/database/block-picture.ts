// A plain picture of the tables and the enums (docs/specs/database-diagram.md, step DB1), so that what a
// page holds can be seen: a box, its coloured header with its name, a line a row with the name and the
// type. TEMPORARY: step DB2 replaces this file, and it alone, with the drawing the user approved; what it
// must keep is BlockLayer's own face, which board-database.ts holds.
import { BRICK_COLORS } from '@applied/contracts/brick';
import type { TypeDef, Level, TableDef } from '@applied/contracts/database';
import {
  typeLayout,
  typeLabel,
  type Box,
  SCHEMA_SIZE,
  schemaLabel,
  typeRows,
} from '@applied/contracts/database-layout';
import { Container, Graphics, Text } from 'pixi.js';
import type { SeenBlock } from './blocks.js';
import { layoutOf } from './model.js';

const INK = 0x1d2128;
const PALE = 0x5b6270;
const LINE = 0xd5d9df;
const FONT = 'Inter, system-ui, sans-serif';
// The texts are painted this many times their size, enough for a look near 100 %
const RESOLUTION = 3;

// A block's picture, what it was made from, and the last frame that showed it
interface Drawn {
  root: Container;
  def: TableDef | TypeDef;
  made: string;
  seen: number;
}

/**
 * BlockLayer
 *
 * Usage:  `layer` in the stage, over the bricks, its origin the live layer's; each frame, begin(), show()
 *         for each block in view, then end(), which gives how many were drawn; destroy() at the end.
 */
export class BlockLayer {
  readonly layer = new Container();
  private readonly drawn = new Map<string, Drawn>();
  private frame = 0;
  private count = 0;

  begin(): void {
    this.frame += 1;
    this.count = 0;
  }

  /**
   * show
   *
   * Args:    block: one in view; origin: the live layer's; level: the page's level of detail; linked:
   *          the columns of the table a relation joins
   */
  show(
    block: SeenBlock,
    origin: { x: number; y: number },
    level: Level,
    linked: ReadonlySet<number> | undefined,
  ): void {
    const { key, def, width, height, color } = block;
    const made = `${String(width)},${String(height)},${String(color)},${level},${[...(linked ?? [])].join()}`;
    let drawn = this.drawn.get(key);

    if (drawn?.def !== def || drawn.made !== made) {
      drawn?.root.destroy({ children: true });
      drawn = { root: pictureOf(block, level, linked), def, made, seen: 0 };
      this.drawn.set(key, drawn);
      this.layer.addChild(drawn.root);
    }

    drawn.seen = this.frame;
    drawn.root.position.set(block.x - origin.x, block.y - origin.y);
    this.count += 1;
  }

  end(): number {
    for (const [key, { root, seen }] of this.drawn) {
      if (seen !== this.frame) {
        root.destroy({ children: true });
        this.drawn.delete(key);
      }
    }

    return this.count;
  }

  destroy(): void {
    this.drawn.clear();
    this.layer.destroy({ children: true });
  }
}

function pictureOf(
  { def, width, height, color }: SeenBlock,
  level: Level,
  linked: ReadonlySet<number> | undefined,
): Container {
  const root = new Container();
  const box = new Graphics();
  root.addChild(box);
  const write = (text: string, at: Box, size: number, fill: number, bold = false): void => {
    const words = new Text({
      text,
      style: { fontFamily: FONT, fontSize: size, fill, fontWeight: bold ? '600' : '400' },
      resolution: RESOLUTION,
    });
    words.position.set(at.x, at.y + (at.height - words.height) / 2);
    root.addChild(words);
  };
  const header = (parts: { header: Box; schema: Box | null; name: Box }): void => {
    box
      .roundRect(0, 0, width, height, 8)
      .fill(0xffffff)
      .roundRect(0, 0, width, parts.header.height, 8)
      .fill(BRICK_COLORS[color] ?? BRICK_COLORS[2])
      .roundRect(0, 0, width, height, 8)
      .stroke({ width: 1, color: LINE });

    if (parts.schema) {
      write(schemaLabel(def), parts.schema, SCHEMA_SIZE, 0xffffff);
    }

    write(def.name, parts.name, 14, 0xffffff, true);
  };

  if (def.kind !== 'table') {
    const layout = typeLayout(def, level);
    header(layout);
    const rows = typeRows(def);
    layout.rows.forEach((at, i) => {
      write(rows[i] ?? '', { ...at, x: at.x + 10 }, 12, INK);
    });
    return root;
  }

  const layout = layoutOf(def, level, linked);
  header(layout);

  if (layout.purpose) {
    write(def.purpose.split('\n')[0] ?? '', layout.purpose, 12, PALE);
  }

  for (const row of layout.rows) {
    const column = def.columns.find(({ id }) => id === row.column);

    if (column) {
      write(column.name, row.name, 13, INK, column.key);
      write(typeLabel(column), row.type, 12, PALE);
    }
  }

  if (layout.more) {
    write(`+${String(layout.hidden)} columns`, layout.more, 12, PALE);
  }

  return root;
}
