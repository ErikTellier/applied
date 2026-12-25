// The shared fixtures of the formats (fixtures/, scripts/write-fixtures.mjs): the TypeScript
// contracts still give what they recorded, as the Rust ones must (crates/applied-contracts/tests).
// A failure here is a format changed: on purpose, write the fixtures again; else, a regression.
import { readFileSync } from 'node:fs';
import { decodeArrows, encodeArrows, type ArrowFields } from '../src/board.arrow.js';
import { allocateBricks, type Bricks, NO_STROKE_COLOR } from '../src/board.brick.js';
import { parseChanges } from '../src/board.change.js';
import { chunkBricks, decodeChunk, encodeChunk } from '../src/board.chunk.js';
import {
  type TypeLayout,
  partAt,
  type PlacedColumn,
  relationEnds,
  type TableLayout,
  tableLayout,
  type TablePart,
  textWidth,
  typeLayout,
} from '../src/board.database-layout.js';
import {
  type Definition,
  type Named,
  type PageDef,
  type RelationDef,
  type TypeDef,
  type Level,
  drawnPair,
  functionAt,
  type FunctionDef,
  holdsOnce,
  linkingColumn,
  namedAt,
  nextTint,
  renamedFunction,
  renamedWord,
  readDefinition,
  sameType,
  readPageDef,
  type TableDef,
  type ViewDef,
  writeDefinition,
  writePageDef,
} from '../src/board.database.js';
import { arrangeGraph, type GraphLink, type GraphPlaced } from '../src/board.graph.js';
import {
  formatMore,
  isLayoutMore,
  parseMore,
  type Pin,
  pinSide,
} from '../src/board.layout-more.js';
import {
  type Flow,
  type LayoutBox,
  type LayoutChild,
  packLayout,
  type Placed,
  placeChildren,
  readingOrder,
  sizesOf,
  slotAt,
  hiddenPlaces,
  hiddenSlots,
  unpackLayout,
  withSpacing,
} from '../src/board.layout.js';
import {
  anchorOn,
  lookDistance,
  type LookBox,
  type LookPoint,
  outline,
  type Outline,
} from '../src/board.look.js';
import { foldText } from '../src/board.fold.js';
import {
  cellText,
  columnAlign,
  type Grid,
  gridPlain,
  isNumberCell,
  readGrid,
  writeGrid,
} from '../src/board.grid.js';
import {
  linkWords,
  parseLines,
  type RichLine,
  richPlain,
  splitRuns,
  type TextLink,
  withoutRuns,
  writeLines,
  writeLink,
} from '../src/board.rich-text.js';
import { formatStyle, isStyleMore, parseStyle } from '../src/board.style-more.js';
import { parseTitle } from '../src/board.title.js';

type Row = Record<
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'fill'
  | 'color'
  | 'border'
  | 'dashed'
  | 'textSize'
  | 'align'
  | 'shape'
  | 'handSized'
  | 'order'
  | 'angle'
  | 'locked'
  | 'imageAverage'
  | 'inside'
  | 'insideScale'
  | 'layout'
  | 'look',
  number
> & {
  text: string;
  image: string;
  points: string;
  groups: number[];
  // Only in the case of rich texts (docs/specs/rich-text.md)
  rich?: number;
  // Only in the case of looks (docs/specs/free-values.md)
  borderWidth?: number;
  textPx?: number;
  // Only in the case of extras (docs/specs/figma-like-pocs.md)
  font?: number;
  lineHeight?: number;
  shadow?: number;
  sizing?: number;
  imageFit?: number;
  // Only in the case of borders' colours (docs/specs/stroke-colour.md)
  strokeColor?: number;
  // Only in the case of children (docs/specs/layouts-without-limits.md)
  parent?: number;
  absolute?: number;
  clip?: number;
  layoutMore?: string;
  // Only in the case of layers (docs/specs/layers-and-modes.md)
  hidden?: number;
  name?: string;
  // Only in the case of looks past the columns (docs/specs/inspector-looks.md)
  styleMore?: string;
  // Only in the case of a database page (docs/specs/database-diagram.md)
  definition?: string;
};

// A table's block and the column a relation holds there, as the fixture says them
interface PlacedCase {
  definition: string;
  level: Level;
  x: number;
  y: number;
  column: number;
}

const tableOf = (definition: string): TableDef => readDefinition(definition) as TableDef;

const read = <T>(name: string): T[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8')) as T[];
const bytesOf = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, 'base64'));

// What a parser gives for a body, or its error's message
function checked(
  parse: (body: unknown) => unknown,
  body: unknown,
): { result?: unknown; error?: string } {
  try {
    return { result: parse(body) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

describe('the shared fixtures', () => {
  it('encodes each chunk to the bytes recorded, and decodes them back', () => {
    for (const fixture of read<{
      name: string;
      cx: number;
      cy: number;
      ids: number[];
      bricks: Row[];
      bytes: string;
    }>('chunks')) {
      const bricks: Bricks = allocateBricks(fixture.bricks.length);
      fixture.bricks.forEach((row, i) => {
        for (const key of [
          'x',
          'y',
          'width',
          'height',
          'fill',
          'border',
          'dashed',
          'textSize',
          'align',
          'shape',
          'handSized',
          'color',
          'order',
          'angle',
          'locked',
          'imageAverage',
          'inside',
          'insideScale',
          'layout',
          'look',
        ] as const) {
          bricks[key][i] = row[key];
        }

        bricks.image[i] = row.image;
        bricks.rich[i] = row.rich ?? 0;
        bricks.borderWidth[i] = row.borderWidth ?? 0;
        bricks.textPx[i] = row.textPx ?? 0;
        bricks.font[i] = row.font ?? 0;
        bricks.lineHeight[i] = row.lineHeight ?? 0;
        bricks.shadow[i] = row.shadow ?? 0;
        bricks.sizing[i] = row.sizing ?? 0;
        bricks.imageFit[i] = row.imageFit ?? 0;
        bricks.strokeColor[i] = row.strokeColor ?? NO_STROKE_COLOR;
        bricks.parent[i] = row.parent ?? 0;
        bricks.absolute[i] = row.absolute ?? 0;
        bricks.clip[i] = row.clip ?? 0;
        bricks.layoutMore[i] = row.layoutMore ?? '';
        bricks.hidden[i] = row.hidden ?? 0;
        bricks.name[i] = row.name ?? '';
        bricks.styleMore[i] = row.styleMore ?? '';

        if (row.definition !== undefined) {
          bricks.definitions.set(i, row.definition);
        }

        bricks.text[i] = row.text;
        bricks.points[i] = bytesOf(row.points);
        bricks.groups[i] = row.groups;
      });
      const bytes = new Uint8Array(encodeChunk(fixture.cx, fixture.cy, bricks, fixture.ids));

      expect(bytes, fixture.name).toEqual(bytesOf(fixture.bytes));
      expect(Array.from(decodeChunk(bytes.buffer).id), fixture.name).toEqual(fixture.ids);
      expect(Array.from(decodeChunk(bytes.buffer).order), fixture.name).toEqual(
        fixture.bricks.map((row) => row.order),
      );

      // The values of the bricks read back as written, the POCs' too (docs/specs/figma-like-pocs.md)
      const back = chunkBricks(decodeChunk(bytes.buffer));

      for (const key of [
        'dashed',
        'font',
        'lineHeight',
        'shadow',
        'sizing',
        'imageFit',
        'imageAverage',
        'color',
        'strokeColor',
        'parent',
        'absolute',
        'clip',
        'hidden',
      ] as const) {
        expect(Array.from(back[key]), `${fixture.name}: ${key}`).toEqual(Array.from(bricks[key]));
      }

      expect(back.image, fixture.name).toEqual(bricks.image);
      expect(back.layoutMore, fixture.name).toEqual(bricks.layoutMore);
      expect(back.name, fixture.name).toEqual(bricks.name);
      expect(back.styleMore, fixture.name).toEqual(bricks.styleMore);
      expect(back.definitions, fixture.name).toEqual(bricks.definitions);
      expect(Array.from(back.shape), fixture.name).toEqual(Array.from(bricks.shape));
    }
  });

  it('encodes each arrows snapshot to the bytes recorded', () => {
    for (const fixture of read<{
      name: string;
      ids: number[];
      arrows: ArrowFields[];
      bytes: string;
    }>('arrows')) {
      expect(encodeArrows(fixture.ids, fixture.arrows), fixture.name).toEqual(
        bytesOf(fixture.bytes),
      );
      // The places among the bricks read back (docs/specs/layouts-without-limits.md)
      expect(decodeArrows(bytesOf(fixture.bytes)).arrows.map((arrow) => arrow.order)).toEqual(
        fixture.arrows.map((arrow) => arrow.order),
      );
      expect(
        decodeArrows(bytesOf(fixture.bytes)).arrows.map(({ hidden, name, definition }) => ({
          hidden,
          name,
          definition,
        })),
      ).toEqual(
        fixture.arrows.map(({ hidden, name, definition }) => ({ hidden, name, definition })),
      );
    }
  });

  it('reads each definition of a database page, and lays its blocks out, as recorded', () => {
    interface Cases {
      definitions: { text: string; read: Definition | null; valid: boolean }[];
      pages: { text: string; read: PageDef | null; valid: boolean }[];
      layouts: {
        definition: string;
        level: Level;
        linked: number[];
        layout: TableLayout;
        parts: {
          x: number;
          y: number;
          whole: TablePart | null;
          first: TablePart | null;
          none: TablePart | null;
        }[];
      }[];
      names: { word: string; at: number }[];
      renames: { word: string; at: number; before: Named[]; after: Named[]; now: string | null }[];
      called: { word: string; functions: FunctionDef[]; at: number }[];
      recalled: {
        word: string;
        at: number;
        before: FunctionDef[];
        after: FunctionDef[];
        now: string | null;
      }[];
      tints: { used: number[]; next: number }[];
      types: { definition: string; level: Level; layout: TypeLayout }[];
      ends: { name: string; from: PlacedCase; to: PlacedCase; ends: unknown }[];
      drawn: { definition: string; pair: number[] }[];
      once: { definition: string; columns: number[]; once: boolean }[];
      widths: { text: string; regular: number; bold: number }[];
      links: {
        table: string;
        type: string;
        size: string;
        taken: string[];
        column: { name: string; type: string };
        same: boolean;
      }[];
    }
    const [
      {
        definitions,
        pages,
        layouts,
        types,
        names,
        renames,
        called,
        recalled,
        tints,
        ends,
        drawn,
        once,
        widths,
        links,
      },
    ] = read('database') as [Cases];

    for (const { text, read: recorded, valid } of definitions) {
      const got = readDefinition(text);
      expect(got, text).toEqual(recorded);
      expect(got !== null && writeDefinition(got) === text, text).toBe(valid);
    }

    for (const { text, read: recorded, valid } of pages) {
      const got = readPageDef(text);
      expect(got, text).toEqual(recorded);
      expect(got !== null && writePageDef(got) === text, text).toBe(valid);
    }

    for (const { definition, level, linked, layout, parts } of layouts) {
      const got = tableLayout(tableOf(definition), level, new Set(linked));
      expect(got, definition).toEqual(layout);

      for (const { x, y, whole, first, none } of parts) {
        expect(partAt(got, x, y, { column: null })).toEqual(whole);
        expect(partAt(got, x, y, { column: got.rows[0]?.column ?? null })).toEqual(first);
        expect(partAt(got, x, y)).toEqual(none);
      }
    }

    for (const { definition, level, layout } of types) {
      expect(typeLayout(readDefinition(definition) as TypeDef | ViewDef, level)).toEqual(layout);
    }

    for (const { word, at } of names) {
      expect(namedAt(word, renames[0]?.before ?? []), word).toBe(at);
    }

    for (const { word, at, before, after, now } of renames) {
      expect(renamedWord(word, at, before, after), word).toBe(now);
    }

    for (const { word, functions, at } of called) {
      expect(functionAt(word, functions), word).toBe(at);
    }

    for (const { word, at, before, after, now } of recalled) {
      expect(renamedFunction(word, at, before, after), word).toBe(now);
    }

    for (const { used, next } of tints) {
      expect(nextTint(used), String(used)).toBe(next);
    }

    for (const { name, from, to, ends: recorded } of ends) {
      const placed = ({ definition, level, x, y, column }: PlacedCase): PlacedColumn => ({
        x,
        y,
        layout: tableLayout(tableOf(definition), level, new Set([column])),
        column,
      });
      expect(relationEnds(placed(from), placed(to)), name).toEqual(recorded);
    }

    for (const { definition, pair } of drawn) {
      expect(drawnPair(readDefinition(definition) as RelationDef), definition).toEqual(pair);
    }

    for (const { definition, columns, once: recorded } of once) {
      expect(holdsOnce(tableOf(definition), columns), definition).toBe(recorded);
    }

    for (const { text, regular, bold } of widths) {
      expect([textWidth(text, 13, false), textWidth(text, 14, true)]).toEqual([regular, bold]);
    }

    for (const { table, type, size, taken, column, same } of links) {
      const got = linkingColumn({ name: table }, { type, size }, taken);
      expect(got, table).toMatchObject({ ...column, size });
      expect(sameType(type, got.type), table).toBe(same);
    }
  });

  it('reads each look past the columns as recorded', () => {
    for (const { text, valid, written } of read<{ text: string; valid: boolean; written: string }>(
      'styles',
    )) {
      expect(isStyleMore(text), text).toBe(valid);
      expect(formatStyle(parseStyle(text)), text).toBe(written);
    }
  });

  it('places each layout, reads each order and finds each slot as recorded', () => {
    const layouts = JSON.parse(
      readFileSync(new URL('../fixtures/layouts.json', import.meta.url), 'utf8'),
    ) as {
      places: {
        name: string;
        frame: LayoutBox;
        layout: number;
        sizing?: number;
        handSized?: boolean;
        more?: string;
        children: (Omit<LayoutChild, 'more'> & {
          sizing?: number;
          handSized?: boolean;
          more?: string;
        })[];
        placed: Placed;
      }[];
      orders: {
        mode: number;
        flow?: Flow;
        boxes: (LayoutBox & { id: number })[];
        order: number[];
      }[];
      slots: { mode: number; x: number; y: number; children: LayoutBox[]; slot: number }[];
      hiddens: {
        mode: number;
        shown: LayoutBox[];
        hidden: { x: number; y: number }[];
        frame: LayoutBox;
        slots: [number, number][];
        places?: number[];
      }[];
      mores: { text: string; valid: boolean }[];
      pins: {
        pin: Pin;
        at: number;
        side: number;
        was: number;
        now: number;
        own?: number;
        least: number;
        most: number;
        gives: [number, number];
      }[];
      spacings: {
        layout: number;
        more: string;
        spacing: { gap?: number; padding?: [number, number, number, number]; columns?: number };
        spaced: { layout: number; more: string };
      }[];
    };

    // A brick's sizes as it stores them, none for a case without (docs/specs/frame-sizing.md)
    const sizesIn = (of: { sizing?: number; handSized?: boolean }) =>
      sizesOf(of.sizing, of.handSized === true);

    for (const one of layouts.places) {
      const children = one.children.map((child) => ({
        ...child,
        sizes: sizesIn(child),
        more: parseMore(child.more),
      }));
      expect(
        placeChildren(
          one.frame,
          unpackLayout(one.layout),
          children,
          sizesIn(one),
          parseMore(one.more),
        ),
        one.name,
      ).toEqual(one.placed);
    }

    for (const { mode, flow, boxes, order } of layouts.orders) {
      expect(readingOrder(mode, boxes, flow)).toEqual(order);
    }

    for (const { layout, more, spacing, spaced } of layouts.spacings) {
      const [top, right, bottom, left] = spacing.padding ?? [0, 0, 0, 0];
      const set = withSpacing(unpackLayout(layout), parseMore(more), {
        ...spacing,
        padding: spacing.padding && { top, right, bottom, left },
      });
      expect({ layout: packLayout(set.layout), more: formatMore(set.more) }).toEqual(spaced);
      expect(isLayoutMore(spaced.more)).toBe(true);
    }

    for (const { pin, at, side, was, now, own, least, most, gives } of layouts.pins) {
      const placed = pinSide(pin, at, side, was, now, { own, least, most });
      expect([placed.at, placed.side]).toEqual(gives);
    }

    for (const { text, valid } of layouts.mores) {
      expect(isLayoutMore(text), text).toBe(valid);
    }

    for (const { mode, shown, hidden, frame, slots, places } of layouts.hiddens) {
      expect(hiddenSlots(mode, shown, hidden).map(({ index, slot }) => [index, slot])).toEqual(
        slots,
      );

      if (places) {
        expect(hiddenPlaces(mode, places, shown, frame)).toEqual(hidden);
        // Each read back where it was kept
        expect(slots).toEqual(places.map((slot, index) => [index, slot]));
      }
    }

    for (const { mode, x, y, children, slot } of layouts.slots) {
      expect(slotAt(mode, children, x, y)).toEqual(slot);
    }
  });

  it('arranges each graph as recorded', () => {
    const graphs = read<{
      name: string;
      frame: LayoutBox;
      layout: number;
      children: LayoutBox[];
      links: GraphLink[];
      more?: string;
      placed: GraphPlaced;
    }>('graph-layouts');

    expect(graphs.length).toBeGreaterThan(5);

    for (const { name, frame, layout, children, links, more, placed } of graphs) {
      expect(
        arrangeGraph(frame, unpackLayout(layout), children, links, parseMore(more)),
        name,
      ).toEqual(placed);
    }
  });

  it("gives each look's outline, distances and anchors as recorded", () => {
    const looks = read<{
      name: string;
      box: LookBox;
      look: number;
      outline: Outline;
      distances: { point: LookPoint; distance: number }[];
      anchors: { side: number; at: number; point: LookPoint }[];
    }>('looks');

    expect(looks.length).toBeGreaterThan(10);

    for (const { name, box, look, outline: recorded, distances, anchors } of looks) {
      expect(outline(box, look), name).toEqual(recorded);

      for (const { point, distance } of distances) {
        expect(lookDistance(box, look, point), name).toBe(distance);
      }

      for (const { side, at, point } of anchors) {
        expect(anchorOn(box, look, side, at), name).toEqual(point);
      }
    }
  });

  it('reads each link of a text as recorded, and writes it back', () => {
    const cases = read<{
      name: string;
      link: TextLink & { id: number };
      text: string;
      written: string;
      shown: string;
    }>('text-links');

    for (const { name, link, text, written, shown } of cases) {
      const { id, ...to } = link;
      expect(writeLink(to, id, text), name).toBe(written);
      const [before, run, after] = splitRuns(`a ${written} b`);
      expect([before, after], name).toEqual(['a ', ' b']);
      expect(run, name).toMatchObject({ id, text, link: to });
      expect(typeof run === 'object' && linkWords(run), name).toBe(shown);
      expect(withoutRuns(written), name).toBe(text);
    }
  });

  it('reads each rich text as recorded, and writes its lines back', () => {
    const cases = read<{
      name: string;
      text?: string;
      lines: RichLine[];
      written: string;
      plain?: string;
      reads?: RichLine[];
    }>('rich-text');
    expect(cases.length).toBeGreaterThan(20);

    for (const { name, text, lines, written, plain, reads } of cases) {
      expect(writeLines(lines), name).toBe(written);

      if (text === undefined) {
        // Lines that do not read back as themselves: what their text reads as
        expect(parseLines(written), name).toEqual(reads);
        continue;
      }

      expect(parseLines(text), name).toEqual(lines);
      expect(written, name).toBe(text);
      expect(richPlain(text), name).toBe(plain);
    }
  });

  it('reads and writes each grid as recorded', () => {
    const cases = read<{
      text: string;
      typed?: string;
      number?: boolean;
      plain?: string;
      grid?: Grid;
      written?: string;
      aligns?: number[];
    }>('grids');
    expect(cases.length).toBeGreaterThanOrEqual(40);

    for (const { text, typed, number, plain, grid, written, aligns } of cases) {
      if (typed !== undefined) {
        expect(cellText(typed)).toBe(text);
        expect(isNumberCell(text), text).toBe(number);
        continue;
      }

      expect(readGrid(text), text).toEqual(grid);
      expect(gridPlain(text)).toBe(plain);

      if (grid) {
        expect(writeGrid(grid)).toBe(written);
        expect(grid.columns.map((_, column) => columnAlign(grid, column))).toEqual(aligns);
      }
    }
  });

  it('folds each text as recorded', () => {
    const cases = read<{ text: string; folded: string }>('fold');
    expect(cases.length).toBeGreaterThanOrEqual(10);

    for (const { text, folded } of cases) {
      expect(foldText(text), text).toBe(folded);
    }
  });

  it('checks each batch of changes and each title as recorded', () => {
    for (const { body, ...expected } of read<{ body: unknown; result?: unknown; error?: string }>(
      'changes',
    )) {
      expect(checked(parseChanges, body)).toEqual(expected);
    }

    for (const { body, ...expected } of read<{ body: unknown; result?: unknown; error?: string }>(
      'titles',
    )) {
      expect(checked(parseTitle, body)).toEqual(expected);
    }
  });
});
