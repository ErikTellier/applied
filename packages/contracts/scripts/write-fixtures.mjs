// Writes the shared fixtures of the formats (docs/specs/tauri-rust-sqlite.md, Layout): for each
// case, the input and what the TypeScript contracts give for it (a chunk's or an arrows
// snapshot's bytes, a batch of changes or a title checked, or the error's message). The
// TypeScript tests (test/fixtures.spec.ts) and the Rust ones (crates/applied-contracts/tests)
// check both sides against them, so neither drifts. Run when a format changes on purpose:
// `pnpm --filter @applied/contracts fixtures`, which builds the package first, as this reads its
// dist. A case is added here, never in the files: test/write-fixtures.spec.ts fails when they hold
// one this script would drop.
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import * as fc from 'fast-check';
import * as prettier from 'prettier';
import { chunkArbitrary } from './chunk-arbitrary.mjs';
import { encodeArrows } from '../dist/board.arrow.js';
import {
  allocateBricks,
  borderOfWidth,
  fontOf,
  hasStrokeColor,
  NO_STROKE_COLOR,
  packShadow,
  sizingOf,
  textOfSize,
} from '../dist/board.brick.js';
import { parseChanges } from '../dist/board.change.js';
import { encodeChunk } from '../dist/board.chunk.js';
import { foldText } from '../dist/board.fold.js';
import { arrangeGraph } from '../dist/board.graph.js';
import {
  cellText,
  columnAlign,
  gridPlain,
  GRID_MARK,
  readGrid,
  writeGrid,
} from '../dist/board.grid.js';
import { formatMore, isLayoutMore, parseMore, PINS, pinSide } from '../dist/board.layout-more.js';
import {
  flowOf,
  packLayout,
  placeChildren,
  readingOrder,
  hiddenPlaces,
  hiddenSlots,
  sizesOf,
  slotAt,
  storedSizes,
  unpackLayout,
  withSpacing,
} from '../dist/board.layout.js';
import {
  anchorOn,
  FIGURE_ARROW,
  FIGURE_CALLOUT,
  FIGURE_CLOUD,
  FIGURE_CROSS,
  FIGURE_CYLINDER,
  FIGURE_DOCUMENT,
  FIGURE_STAR,
  FIGURE_TRIANGLE,
  lookDistance,
  outline,
  packFreeLook,
  packLook,
} from '../dist/board.look.js';
import {
  linkWords,
  parseLines,
  richPlain,
  splitRuns,
  writeLines,
  writeLink,
  writeRun,
} from '../dist/board.rich-text.js';
import { encodeStroke } from '../dist/board.stroke.js';
import { formatStyle, isStyleMore, parseStyle } from '../dist/board.style-more.js';
import { parseTitle } from '../dist/board.title.js';
import {
  CUSTOMERS,
  DATABASE_CASES,
  GROUP,
  ORDERS,
  RELATION,
  AMOUNT,
  STATUS,
} from './database-fixtures.mjs';
import { FACES } from './faces.mjs';

// A small table of what a drone costs (docs/specs/one-simple-app.md, its drawing), a cell filled
const COSTS = `${GRID_MARK}191 130 110;4.0=4\nPart\tSupplier\tPrice\n4 motors\tTurnigy\t96 €\nCamera\tSony\t410 €\nBattery\tTattu\t148 €\nTotal\t\t654 €`;

const FIXTURES = new URL('../fixtures/', import.meta.url);
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

// A small seeded generator, so the fixtures are the same at every run
function random(seed) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A look with every setting (docs/specs/inspector-looks.md)
const LONGEST_STYLE =
  'fills:l,90,0,12,100,40,254,60,100,13,0;-r,0,1,100,100,2,100;p,80;c,3,50 corners:24,0,2000,8 ' +
  'sides:tb flip:hv crop:0,1000,800 opacity:0 effects:d,-64,63,64,-32,12,35;-i,0,1,0,64,1,45;l,8;b,64 ' +
  'spacing:-10 case:title valign:bottom lines:20';

const TEXTS = ['', 'Requête', 'Clé 🔑 à part', 'a'.repeat(500), 'é'.repeat(500), 'Deux\nlignes'];

// A stroke of `count` points drawn at random, its width and kind from the generator
function strokeOf(next, count) {
  const points = (scale) => Float32Array.from({ length: count }, () => next() * scale);

  return encodeStroke({
    width: Math.floor(next() * 3),
    kind: next() < 0.3 ? 1 : 0,
    x: points(1),
    y: points(1),
    pressure: points(1),
  });
}

// A chunk of `count` bricks at (cx, cy), drawn at random inside it; every `strokes`-th brick a
// stroke (docs/specs/pencil.md), none when 0; with `insides`, every frame has one
// (docs/specs/insides.md); with `layouts`, every other frame has a layout
// (docs/specs/container-layout.md); with `looks`, the rectangles have corners, slants and points
// and the other filled shapes an opacity, one in two (docs/specs/shape-settings.md); with `rich`,
// one brick in two with a text is rich (docs/specs/rich-text.md)
function chunkCase(
  name,
  cx,
  cy,
  count,
  seed,
  strokes = 0,
  insides = false,
  layouts = false,
  looks = false,
  rich = false,
  paints = false,
  extras = false,
  outlined = false,
  large = false,
  held = false,
  more = false,
  layered = false,
  styled = false,
) {
  const next = random(seed);
  const size = 32768;
  const rows = Array.from({ length: count }, (_, i) => ({
    x: cx * size + Math.floor(next() * (size - 1) * 32) / 32 + (i % 3 === 0 ? 0.013 : 0),
    y: cy * size + Math.floor(next() * (size - 1) * 32) / 32,
    width: 40 + Math.floor(next() * 2007),
    height: 40 + next() * 2007,
    fill: Math.floor(next() * 6),
    border: Math.floor(next() * 3),
    dashed: next() < 0.3 ? 1 : 0,
    textSize: Math.floor(next() * 8),
    align: i % 3,
    shape: Math.floor(next() * 6),
    handSized: next() < 0.3 ? 1 : 0,
    color: i % 8,
    text: TEXTS[i % TEXTS.length],
    points: '',
    // Orders out of the ids' order, some shared (docs/specs/stacking-order.md)
    order: Math.floor(next() * count) * 2,
    // One brick in four in groups, nested up to three deep (docs/specs/groups.md)
    groups:
      i % 4 === 1
        ? Array.from({ length: 1 + (i % 3) }, (_, k) => 1 + ((i * 13 + k * 101) % 5000))
        : [],
    id: 1 + i * 7,
  }));

  // One brick in three in a board's colour, as its fill, its colour or both
  // (docs/specs/free-values.md)
  rows.forEach((row, i) => {
    if (paints && i % 3 === 0) {
      row.fill = 8 + ((i * 37) % 247);
    }

    if (paints && i % 6 === 3) {
      row.color = 254 - (i % 5);
    }
  });
  rows.forEach((row, i) => {
    if (strokes > 0 && i % strokes === 0) {
      Object.assign(row, {
        width: 1 + Math.floor(next() * 600),
        height: 1 + Math.floor(next() * 600),
        fill: 0,
        border: 0,
        shape: 6,
        text: '',
        points: base64(strokeOf(next, 1 + Math.floor(next() * 40))),
      });
    }
  });
  // One brick in six that is not a stroke an image, of three pictures (docs/specs/images.md)
  rows.forEach((row, i) => {
    const picture = i % 3;
    row.image = '';
    row.imageAverage = 0;

    if (i % 6 === 5 && row.shape !== 6) {
      Object.assign(row, {
        shape: 7,
        fill: 0,
        text: '',
        image:
          String(picture + 1)
            .repeat(64)
            .slice(0, 62) + ['ab', 'cd', 'ef'][picture],
        imageAverage: [0x336699, 0xc0ffee, 0x102030][picture],
      });
    }
  });
  // With `insides`, every frame a page card (docs/specs/page-cards-tile.md)
  rows.forEach((row) => {
    if (insides && row.shape === 5) {
      row.shape = 9;
    }
  });
  // One brick in three turned, never a frame nor a card (docs/specs/rotation.md)
  rows.forEach((row, i) => {
    row.angle = row.shape !== 5 && row.shape !== 9 && i % 3 === 2 ? (i * 977) % 65_536 : 0;
    // One brick in five locked (docs/specs/lock.md)
    row.locked = i % 5 === 4 ? 1 : 0;
    // A card's inside, a float32's scale (docs/specs/insides.md)
    row.inside = row.shape === 9 ? 1 + ((i * 7919) % 2_000_000_000) : 0;
    row.insideScale = row.inside === 0 ? 1 : Math.fround(1 / (1 + (i % 9)));
    row.layout =
      layouts && row.shape === 5 && i % 2 === 0
        ? packLayout({
            mode: 1 + (i % 3),
            gap: i % 5,
            padding: i % 4,
            columns: 2 + (i % 11),
            children: i % 4,
          })
        : 0;
    // Its look, drawn from its place rather than the generator, so the other cases keep theirs
    row.look = !looks || i % 2 === 1 ? 0 : lookOf(row.shape, i);

    // A border of its own width on a brick in four of those that have one (docs/specs/free-values.md),
    // in the case of looks alone so the other cases keep their rows
    if (looks && row.border !== 0 && i % 4 === 1) {
      Object.assign(row, borderOfWidth(1 + ((i * 7) % 24)));
    }

    // A text of its own size on a brick in three, likewise (docs/specs/free-values.md)
    if (looks && i % 3 === 2) {
      Object.assign(row, textOfSize(8 + ((i * 13) % 121)));
    }

    // The rich flag, written only in the case of rich texts so the other cases keep their rows
    if (rich) {
      row.rich = row.shape <= 5 && i % 2 === 0 ? 1 : 0;
    }

    // The POCs' values (docs/specs/figma-like-pocs.md), in their case alone: a font, a line
    // height, a shadow and a sizing on some bricks, a dotted border, a picture filling a
    // rectangle or an ellipse, contained in one of two
    if (extras) {
      row.font = i % 3 === 0 ? fontOf(i % 4, (i >> 2) % 4) : 0;
      row.lineHeight = i % 4 === 1 ? 100 + ((i * 7) % 101) : 0;
      row.shadow =
        i % 5 === 2
          ? packShadow({
              x: (i % 128) - 64,
              y: 63 - (i % 128),
              blur: i % 65,
              color: (i * 11) % 255,
            })
          : 0;
      row.sizing = i % 6 === 3 ? sizingOf(i % 3, (i >> 1) % 3) : 0;
      row.dashed = i % 7 === 4 ? 2 : row.dashed;

      if ((row.shape === 0 || row.shape === 1) && i % 4 === 3) {
        row.image = 'f'.repeat(62) + ['01', '02'][i % 2];
        row.imageAverage = 0x445566;
        row.imageFit = (i >> 2) % 2;
      }
    }

    // A border's colour of its own (docs/specs/stroke-colour.md), in its case alone: Ink, a
    // theme's or a board's colour, on two in three of the bricks that may have one
    if (outlined && i % 3 !== 1 && hasStrokeColor(row.shape)) {
      row.strokeColor = [0, 5, 8, 254][i % 4];
    }

    // Sides past the uint16's 2 047 units, to the largest, some thin the other way, and texts of
    // sizes past 128 (docs/specs/layouts-without-limits.md), in their case alone
    if (large && i % 2 === 0) {
      row.width = [32_000, 2047.5, 1, 9000.03125][(i / 2) % 4];
      row.height = [1, 12_345.678, 32_000, 2048][(i / 2) % 4];
      row.textSize = 7;
      row.textPx = [129, 224, 160, 0][(i / 2) % 4];
    }

    // Children of a frame, in their case alone, one in three absolute
    // (docs/specs/layouts-without-limits.md, step 2)
    if (held && i % 2 === 1) {
      row.parent = [8, 4_000_000_000][(i >> 1) % 2];
      row.absolute = i % 3 === 0 ? 1 : 0;
    }

    // Frames that clip, held by another or not (step 3)
    if (held && i % 5 === 0) {
      row.clip = 1;
    }

    // Layouts' settings past the packed ones (step 4), in their case alone
    if (more && i % 3 !== 0) {
      row.layoutMore = ['wrap:1 gap:600', 'align:2', 'pad:1,2,3,4 tracks:240,s,h'][(i >> 1) % 3];
    }

    // Bricks hidden and bricks named (docs/specs/layers-and-modes.md), in their case alone, some in
    // a frame and some not
    if (layered && i % 3 === 0) {
      row.hidden = 1;
    }

    if (layered && i % 4 !== 1) {
      row.name = ['Buy button', 'Écran d’accueil', '🚀 Launch', 'x'.repeat(200)][(i >> 2) % 4];
    }

    // Looks that say more than their columns (docs/specs/inspector-looks.md), in their case alone
    if (styled && i % 3 !== 2) {
      row.styleMore = [LONGEST_STYLE, 'opacity:40', 'sides:b spacing:6 case:upper'][(i >> 1) % 3];
    }
  });
  return chunkOf(name, cx, cy, rows);
}

// A chunk's case from its rows: the bricks in drawing order, the ids, the bytes the contracts give
// (typed in write-fixtures.d.mts)
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- typed in the .d.mts
export function chunkOf(name, cx, cy, rows) {
  const count = rows.length;
  // In drawing order: by order, then by id
  rows.sort((a, b) => a.order - b.order || a.id - b.id);
  const bricks = allocateBricks(count);

  rows.forEach((row, i) => {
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
      'borderWidth',
      'textPx',
    ]) {
      bricks[key][i] = row[key];
    }

    for (const key of [
      'font',
      'lineHeight',
      'shadow',
      'sizing',
      'imageFit',
      'parent',
      'absolute',
      'clip',
      'hidden',
    ]) {
      bricks[key][i] = row[key] ?? 0;
    }

    bricks.strokeColor[i] = row.strokeColor ?? NO_STROKE_COLOR;
    bricks.image[i] = row.image;
    bricks.rich[i] = row.rich ?? 0;
    bricks.layoutMore[i] = row.layoutMore ?? '';
    bricks.name[i] = row.name ?? '';
    bricks.styleMore[i] = row.styleMore ?? '';

    if (row.definition !== undefined) {
      bricks.definitions.set(i, row.definition);
    }

    bricks.text[i] = row.text;
    bricks.points[i] = Buffer.from(row.points, 'base64');
    bricks.groups[i] = row.groups;
  });
  const ids = rows.map((row) => row.id);

  return {
    name,
    cx,
    cy,
    ids,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the id goes in ids
    bricks: rows.map(({ id: _id, ...row }) => row),
    bytes: base64(encodeChunk(cx, cy, bricks, ids)),
  };
}

// A look the shape may have, from a brick's place (docs/specs/shape-settings.md): a rectangle's
// corners, slant, points and opacity; another filled shape's opacity; none for the others
function lookOf(shape, i) {
  if (shape === 0 && i % 3 === 2) {
    // Free values (docs/specs/free-values.md)
    return packFreeLook({
      radius: (i * 7) % 65,
      slant: ((i * 11) % 81) - 40,
      points: (i * 13) % 51,
      opacity: 20 + ((i * 17) % 81),
    });
  }

  if (shape === 0) {
    return packLook({ corners: i % 4, slant: (i >> 2) % 5, points: (i >> 1) % 4, opacity: i % 3 });
  }

  return [1, 2, 3, 5].includes(shape)
    ? packLook({ corners: 0, slant: 0, points: 0, opacity: 1 + (i % 3) })
    : 0;
}

const chunks = [
  chunkCase('one brick at the origin', 0, 0, 1, 1),
  chunkCase('a negative chunk', -3, -1, 12, 2),
  chunkCase('many bricks far away', 7, 5, 200, 3),
  chunkCase('strokes among bricks', 2, -2, 30, 4, 3),
  // In an inside's region, past 2^30, where a float32 no longer holds the step
  chunkCase('cards with insides in a region', 32_800, 65_600, 40, 5, 0, true),
  // Frames with layouts among bricks (docs/specs/container-layout.md)
  chunkCase('frames with layouts', 1, 3, 60, 6, 0, false, true),
  // Rectangles with corners, slants and points, filled shapes seen through
  // (docs/specs/shape-settings.md)
  chunkCase('bricks with looks', -2, 4, 50, 7, 0, false, false, true),
  // Rich texts among strokes and images: the style's bit 3 (docs/specs/rich-text.md)
  chunkCase('rich texts', 3, -4, 40, 8, 5, false, false, false, true),
  // Bricks painted in a board's own colours among the theme's (docs/specs/free-values.md)
  chunkCase('board colours', 1, 1, 30, 9, 0, false, false, false, false, true),
  // Fonts, line heights, shadows, sizings, dotted borders and pictures filling boxes
  // (docs/specs/figma-like-pocs.md)
  chunkCase('bricks with extras', -1, 2, 60, 10, 0, false, false, false, false, false, true),
  // Borders of a colour of their own (docs/specs/stroke-colour.md)
  chunkCase(
    'borders of their own colour',
    2,
    1,
    40,
    11,
    0,
    false,
    false,
    false,
    false,
    true,
    false,
    true,
  ),
  // Large bricks among usual ones (docs/specs/layouts-without-limits.md)
  chunkCase(
    'large bricks',
    -1,
    -2,
    20,
    12,
    0,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ),
  // Children of frames (docs/specs/layouts-without-limits.md, step 2)
  chunkCase(
    'children of frames',
    2,
    2,
    25,
    13,
    0,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ),
  chunkCase(
    "layouts' settings past the packed ones",
    2,
    2,
    25,
    13,
    0,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
  ),
  // Bricks hidden and named, among children and layouts' settings (docs/specs/layers-and-modes.md)
  chunkCase(
    'layers',
    2,
    3,
    25,
    14,
    0,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
  ),
  // Looks that say more than their columns, among the rest (docs/specs/inspector-looks.md)
  chunkCase(
    'looks past the columns',
    3,
    3,
    25,
    15,
    0,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
  ),
  // The tables, the enums and the groups of a database page, among a note
  // (docs/specs/database-diagram.md)
  chunkOf(
    'a database page',
    0,
    0,
    [
      { shape: 5, x: 40, y: 40, width: 900, height: 500, text: 'Sales', definition: GROUP },
      { shape: 10, x: 80, y: 80, width: 236, height: 172, parent: 3, definition: CUSTOMERS },
      { shape: 10, x: 480, y: 80, width: 260, height: 172, color: 4, definition: ORDERS },
      { shape: 11, x: 480, y: 400, width: 190, height: 84, name: '', definition: STATUS },
      { shape: 2, x: 1000, y: 80, width: 160, height: 160, text: 'To check', name: 'Note' },
    ].map((row, i) => ({
      id: 3 + i,
      fill: 0,
      color: 1,
      border: 0,
      dashed: 0,
      textSize: 1,
      align: 0,
      handSized: 1,
      order: (i + 1) * 1024,
      angle: 0,
      locked: 0,
      image: '',
      imageAverage: 0,
      inside: 0,
      insideScale: 1,
      layout: 0,
      look: 0,
      borderWidth: 0,
      textPx: 0,
      text: '',
      points: '',
      groups: [],
      ...row,
    })),
  ),
  // A grid (docs/specs/one-simple-app.md, item 21), its lines' colour its own, over a box
  chunkOf(
    'a grid',
    0,
    0,
    [
      { shape: 0, x: 40, y: 40, width: 900, height: 500, text: 'Costs', align: 2 },
      { shape: 12, x: 80, y: 80, width: 431, height: 175, strokeColor: 1, text: COSTS },
    ].map((row, i) => ({
      id: 3 + i,
      fill: 0,
      color: 0,
      border: 1,
      dashed: 0,
      textSize: 1,
      align: 0,
      handSized: 0,
      order: (i + 1) * 1024,
      angle: 0,
      locked: 0,
      image: '',
      imageAverage: 0,
      inside: 0,
      insideScale: 1,
      layout: 0,
      look: 0,
      borderWidth: 0,
      textPx: 0,
      points: '',
      groups: [],
      ...row,
    })),
  ),
  // Chunks drawn at random, from a fixed seed so the file stays the same: Rust writes the same
  // bytes for each (docs/specs/faster-safer-development.md, item 7)
  ...(await fc.sample(chunkArbitrary(), { seed: 20_261_220, numRuns: 80 })).map(
    ({ cx, cy, rows }, i) => chunkOf(`generated ${String(i)}`, cx, cy, rows),
  ),
];

// The labels the arrows' cases draw from: none, short, accented, wrapped, beyond the BMP
const LABELS = ['', 'HTTPS', 'oui', `Requête${String.fromCharCode(10)}refusée`, '1..n 🙂'];

// Arrows between free points and bricks, with and without bends, with and without a label
function arrowsCase(name, count, seed, origin = 0, definition = '') {
  const next = random(seed);
  const point = () => origin + Math.round((next() - 0.5) * 200000 * 32) / 32;
  const end = () => ({
    brick: next() < 0.3 ? null : 1 + Math.floor(next() * 100000),
    side: Math.floor(next() * 4),
    at: Math.round(next() * 1000) / 1000,
    x: point(),
    y: point(),
  });
  const arrows = Array.from({ length: count }, (_, i) => ({
    start: end(),
    end: end(),
    width: 1 + Math.floor(next() * 2),
    dashed: next() < 0.2,
    startHead: Math.floor(next() * 14),
    endHead: Math.floor(next() * 14),
    route: Math.floor(next() * 3),
    bends: Array.from({ length: (i % 5) * 2 }, point),
    text: LABELS[i % LABELS.length],
    textSize: i % 4,
    labelAt: Math.round(next() * 1000) / 1000,
    // The theme's colours, and every sixth arrow one of the board's own (docs/specs/free-values.md)
    color: i % 6 === 5 ? 8 + ((i * 37) % 247) : (i * 3) % 8,
    groups: i % 3 === 1 ? [7 + i, 2_147_483_647 - i].slice(0, 1 + (i % 2)) : [],
    locked: i % 4 === 3,
  }));
  const ids = arrows.map((_, i) => 3 + i * 2);

  // The POCs' values (docs/specs/figma-like-pocs.md): a line of its own width, a label of its
  // own size and line height, dots, on some arrows
  arrows.forEach((arrow, i) => {
    if (i % 4 === 2) {
      arrow.lineWidth = 1 + ((i * 5) % 24);
      arrow.textPx = 8 + ((i * 9) % 121);
    }

    if (i % 6 === 1) {
      arrow.lineHeight = 100 + ((i * 3) % 101);
    }

    if (i % 5 === 3) {
      arrow.dashed = true;
      arrow.dotted = true;
    }

    // A place among the bricks (docs/specs/layouts-without-limits.md, step 2)
    if (i % 4 === 0) {
      arrow.order = (i * 104_729) % 4_194_304;
    }

    // Hidden and named arrows (docs/specs/layers-and-modes.md)
    if (i % 8 === 3) {
      arrow.hidden = true;
    }

    if (i % 8 === 3 || i % 8 === 6) {
      arrow.name = ['To the server', 'Réponse ✓'][(i >> 3) % 2];
    }

    if (definition !== '' && i % 3 === 0) {
      arrow.definition = definition;
    }
  });

  // Free anchors (docs/specs/free-anchors.md): some starts on the arrow before, some free ends
  // carried by an anchored start
  arrows.forEach((arrow, i) => {
    if (i % 7 === 2) {
      arrow.start = { ...arrow.start, brick: null, side: 0, arrow: ids[i - 1] };
    }

    if (i % 5 === 4 && arrow.start.brick !== null) {
      arrow.end = { ...arrow.end, brick: null, carried: true, x: 0, y: 120 };
    }
  });

  return { name, ids, arrows, bytes: base64(encodeArrows(ids, arrows)) };
}

const arrows = [
  arrowsCase('no arrow', 0, 1),
  arrowsCase('arrows of every kind', 40, 2),
  // In an inside's region (docs/specs/insides.md): the places exact past 2^30
  arrowsCase('arrows in an inside', 12, 3, 2 ** 30 + 2 ** 21),
  // Relations of a database page among arrows (docs/specs/database-diagram.md)
  arrowsCase('relations', 12, 4, 0, RELATION),
];

const brick = {
  x: 100.01,
  y: -50,
  width: 120,
  height: 60,
  fill: 2,
  border: 1,
  dashed: false,
  text: 'Requête',
  textSize: 0,
};
const arrow = {
  start: { brick: 'a', side: 1, at: 0.5, x: 220, y: -20 },
  end: { brick: 12, side: 3, at: 0.25, x: 400.004, y: 15 },
  width: 1,
  dashed: false,
  heads: 2,
  bends: [300, -20, 300, 15],
};
const update = (fields) => ({ changes: [{ op: 'update', id: 1, fields }] });
const points = base64(
  encodeStroke({
    width: 2,
    kind: 0,
    x: Float32Array.from([0, 0.5, 1]),
    y: Float32Array.from([1, 0, 0.25]),
    pressure: Float32Array.from([0.2, 1, 0.6]),
  }),
);
const stroke = { ...brick, shape: 6, fill: 0, border: 0, text: '', width: 1, points };
const frame = { ...brick, shape: 5, width: 800, height: 600 };
const block = { ...brick, shape: 10, fill: 0, border: 0, text: '', width: 236, height: 172 };
const costs = { ...brick, shape: 12, fill: 0, text: COSTS, width: 431, height: 175 };
const bodies = [
  {
    changes: [
      { op: 'create', ref: 'a', brick },
      { op: 'create', ref: 'e', brick: { ...brick, shape: 1 } },
      { op: 'update', id: 7, fields: { width: 32_000, text: '' } },
      { op: 'update', id: 9, fields: { shape: 1 } },
      { op: 'create', ref: 'n', brick: { ...brick, shape: 2, handSized: true } },
      { op: 'update', id: 10, fields: { handSized: true, width: 300 } },
      { op: 'create', ref: 'd', brick: { ...brick, shape: 3, color: 6 } },
      { op: 'update', id: 11, fields: { color: 7 } },
      {
        op: 'create',
        ref: 't',
        brick: { ...brick, shape: 4, fill: 0, border: 0, width: 160, height: 25, align: 1 },
      },
      { op: 'update', id: 12, fields: { textSize: 7, align: 2, height: 16 } },
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, fill: 1, width: 800, height: 600, textSize: 6 },
      },
      { op: 'update', id: 13, fields: { text: 'Services', fill: 3 } },
      { op: 'delete', id: 8 },
      { op: 'create', ref: 'p', brick: stroke },
      { op: 'update', id: 14, fields: { points, width: 300, color: 4 } },
      { op: 'create', kind: 'arrow', ref: 'r', arrow },
      { op: 'update', kind: 'arrow', id: 3, fields: { bends: [], heads: 3 } },
      {
        op: 'create',
        kind: 'arrow',
        ref: 's',
        arrow: { ...arrow, text: 'Oui', textSize: 2, labelAt: 0.3 },
      },
      { op: 'update', kind: 'arrow', id: 6, fields: { text: 'Non', labelAt: 1 } },
      { op: 'create', kind: 'arrow', ref: 'c', arrow: { ...arrow, color: 3 } },
      { op: 'update', kind: 'arrow', id: 7, fields: { color: 6 } },
      { op: 'update', kind: 'arrow', id: 7, fields: { locked: true } },
      { op: 'update', kind: 'arrow', id: 4, fields: { end: { ...arrow.end, brick: null } } },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'h',
        arrow: { ...arrow, heads: undefined, startHead: 10, endHead: 13, route: 2 },
      },
      { op: 'create', kind: 'arrow', ref: 'k', arrow: { ...arrow, heads: 3, startHead: 4 } },
      { op: 'update', kind: 'arrow', id: 8, fields: { route: 1, endHead: 12 } },
      { op: 'delete', kind: 'arrow', id: 5 },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'm',
        arrow: {
          ...arrow,
          start: { brick: null, side: 0, at: 0.25, x: 0, y: 0, arrow: 'r' },
          end: { brick: null, side: 0, at: 0.75, x: 0, y: 0, arrow: 9 },
        },
      },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'l',
        arrow: { ...arrow, end: { brick: null, side: 0, at: 0, x: 0, y: 300, carried: true } },
      },
      { op: 'update', kind: 'arrow', id: 9, fields: { start: { ...arrow.end, carried: false } } },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, start: { ...arrow.start, arrow: 9 } },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, end: { ...arrow.end, carried: true } },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: {
          ...arrow,
          start: { brick: null, side: 0, at: 0, x: 0, y: 0 },
          end: { brick: null, side: 0, at: 0, x: 0, y: 30, carried: true },
        },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, start: { brick: null, side: 2, at: 0.5, x: 0, y: 0, arrow: 9 } },
      },
    ],
  },
  update({ width: 15 }),
  update({ width: 0.5 }),
  update({ points: 'AQ' }),
  update({ points: 'AQAA' }),
  update({ points: 'AQMAAAAAAAAA' }),
  update({ points: 'AgAAAAAAAAAA' }),
  update({ points: 7 }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...stroke, points: '' } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...stroke, text: 'Hi' } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...stroke, fill: 1 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, points } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, width: 7 } }] },
  update({ align: 3 }),
  update({ align: 1.5 }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, width: 39 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 4 } }] },
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, shape: 4, fill: 0, border: 0, height: 17 } },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, shape: 5, text: `Two${String.fromCharCode(10)}lines` },
      },
    ],
  },
  update({ height: 2048 }),
  update({ height: 32_001 }),
  update({ height: 0.5 }),
  update({ fill: 8 }),
  update({ border: 1.5 }),
  update({ x: 2 ** 18 }),
  update({ x: -(2 ** 18) }),
  update({ x: '12' }),
  update({ text: 'a'.repeat(5001) }),
  update({ text: 'é'.repeat(5000) }),
  update({ text: '🔑'.repeat(2501) }),
  update({ colour: 1 }),
  update({}),
  update({ dashed: 1 }),
  update({ textSize: 8 }),
  update({ shape: 7 }),
  update({ color: 8 }),
  update({ color: -1 }),
  update({ handSized: 1 }),
  update({ shape: true }),
  update({ order: 4096 }),
  update({ order: -1 }),
  update({ order: 2 ** 22 }),
  update({ order: 2.5 }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, order: 8 } }] },
  update({ groups: [3, 70] }),
  update({ groups: [] }),
  update({ groups: [3, 3] }),
  update({ groups: [0] }),
  update({ groups: [2 ** 31] }),
  update({ groups: Array.from({ length: 17 }, (_, i) => i + 1) }),
  update({ groups: '3' }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, groups: [9] } }] },
  update({ angle: 0.25 }),
  update({ angle: 0.999999 }),
  update({ angle: 1 }),
  update({ angle: -0.125 }),
  update({ angle: '0.5' }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, angle: 0.125 } }] },
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, shape: 5, fill: 0, border: 0, angle: 0.25 } },
    ],
  },
  update({ locked: true }),
  update({ locked: 1 }),
  update({ image: 'ab'.repeat(32) }),
  update({ image: 'AB'.repeat(32) }),
  update({ image: 'ab' }),
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, shape: 7, fill: 0, text: '', image: 'cd'.repeat(32) },
      },
    ],
  },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 7, fill: 0, text: '' } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, image: 'cd'.repeat(32) } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, locked: true } }] },
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, shape: 9, fill: 0, inside: 3, insideScale: 0.1 },
      },
    ],
  },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, inside: 3 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 5, fill: 0, inside: 3 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 9, fill: 0 } }] },
  update({ inside: 2 ** 31 - 1, insideScale: 1 / 256 }),
  update({ inside: 2 ** 31 }),
  update({ inside: 1.5 }),
  update({ insideScale: 1 / 512 }),
  update({ insideScale: 17 }),
  update({ insideScale: '1' }),
  // Layouts (docs/specs/container-layout.md): only a frame has one, packed within its ranges
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, shape: 5, fill: 0, layout: 1 | (2 << 5) } },
    ],
  },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, layout: 1 } }] },
  update({ layout: 3 | (4 << 2) | (3 << 5) | (10 << 7) | (3 << 11) }),
  update({ layout: 0 }),
  update({ layout: 4 }),
  update({ layout: 1 | (5 << 2) }),
  update({ layout: 3 | (11 << 7) }),
  update({ layout: 1 << 13 }),
  // The graph modes (docs/specs/auto-layout.md): Radial growing right; no seventh mode, no bit 15
  update({ layout: 2 | (1 << 13) | (1 << 14) | (4 << 2) }),
  update({ layout: 3 | (1 << 13) }),
  update({ layout: 1 << 15 }),
  update({ layout: 1.5 }),
  update({ layout: '1' }),
  // Looks (docs/specs/shape-settings.md): corners, a slant and points on a rectangle, an opacity
  // on a filled shape, every field in its range; a rectangle or an ellipse from 8 a side
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, look: packLook({ corners: 3, slant: 1, points: 2, opacity: 1 }) },
      },
    ],
  },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 1, look: 2 << 7 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 3, look: 3 << 7 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 1, look: 3 } }] },
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, shape: 4, fill: 0, border: 0, width: 160, height: 25, look: 1 << 7 },
      },
    ],
  },
  update({ look: 1 << 9 }),
  update({ look: packFreeLook({ radius: 20, slant: -25, points: 10, opacity: 70 }) }),
  update({ look: (0x8000_0000 | 65) >>> 0 }),
  update({ look: (0x8000_0000 | (81 << 7)) >>> 0 }),
  update({ look: (0x8000_0000 | (51 << 14)) >>> 0 }),
  update({ look: (0x8000_0000 | (1 << 27)) >>> 0 }),
  update({ look: 5 << 2 }),
  update({ look: 4 << 2 }),
  update({ look: -1 }),
  update({ look: 1.5 }),
  // Free border widths (docs/specs/free-values.md): half units up to 24, a stroke still has none
  update({ borderWidth: 4 }),
  update({ borderWidth: 3 }),
  update({ border: 2, borderWidth: 0 }),
  update({ borderWidth: 25 }),
  update({ borderWidth: 1.5 }),
  update({ textPx: 20 }),
  update({ textPx: 24 }),
  update({ textSize: 3, textPx: 0 }),
  update({ textSize: 2 }),
  update({ textPx: 7 }),
  update({ textPx: 129 }),
  update({ textPx: 224 }),
  update({ textPx: 225 }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...stroke, borderWidth: 4 } }] },
  // The POCs' values (docs/specs/figma-like-pocs.md): stored as given, checked to their ranges
  update({ font: 0b1110, lineHeight: 140, sizing: 0b1001, imageFit: 1 }),
  update({ font: 16 }),
  update({ lineHeight: 99 }),
  update({ lineHeight: 201 }),
  update({ lineHeight: 0 }),
  update({ shadow: packShadow({ x: -64, y: 63, blur: 64, color: 254 }) }),
  update({ shadow: packShadow({ x: 0, y: 0, blur: 65, color: 0 }) }),
  update({ shadow: packShadow({ x: 0, y: 4, blur: 8, color: 255 }) }),
  update({ shadow: -1 }),
  update({ shadow: 2 ** 32 }),
  update({ sizing: 3 }),
  update({ sizing: 2 << 2 }),
  update({ sizing: 16 }),
  update({ imageFit: 2 }),
  // A border's own colour (docs/specs/stroke-colour.md): Ink is one, null gives the border back to
  // the brick's colour, the page's preview is none; a brick with one colour has none
  update({ strokeColor: 0 }),
  update({ strokeColor: 254 }),
  update({ strokeColor: null }),
  update({ strokeColor: 255 }),
  update({ strokeColor: 1.5 }),
  update({ strokeColor: '3' }),
  update({ color: 3, strokeColor: null }),
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, color: 2, strokeColor: 0 } },
      { op: 'create', ref: 'b', brick: { ...brick, strokeColor: null } },
      { op: 'create', ref: 'n', brick: { ...brick, shape: 2, strokeColor: 9 } },
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, width: 800, height: 600, strokeColor: 7 },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        ref: 't',
        brick: {
          ...brick,
          shape: 4,
          fill: 0,
          border: 0,
          width: 160,
          height: 25,
          strokeColor: 1,
        },
      },
    ],
  },
  { changes: [{ op: 'create', ref: 's', brick: { ...stroke, strokeColor: 1 } }] },
  // A frame's children (docs/specs/layouts-without-limits.md, step 2): the frame by its id or by its
  // reference in the batch, null for none, a flag for one its layout leaves where it is; an arrow's
  // place among the bricks, null for over them all
  update({ parent: 12 }),
  update({ parent: 'f', absolute: true }),
  update({ parent: null, absolute: false }),
  update({ parent: 0 }),
  update({ parent: '' }),
  update({ absolute: 1 }),
  update({ clip: true }),
  update({ clip: 1 }),
  // A layout's settings past its number (step 4)
  update({ layoutMore: 'pad:8,0,8,0 wrap:1 tracks:240,s,h gap:600' }),
  update({ layoutMore: '' }),
  update({ layoutMore: 'gap:8 wrap:1' }),
  update({ layoutMore: 8 }),
  // An object hidden and one named (docs/specs/layers-and-modes.md)
  update({ hidden: true, name: 'Buy button' }),
  update({ hidden: false, name: '' }),
  update({ hidden: 1 }),
  // A look past the other fields (docs/specs/inspector-looks.md)
  update({ styleMore: LONGEST_STYLE }),
  update({ styleMore: '' }),
  update({ styleMore: 'sides:b corners:8,8,0,0' }),
  update({ styleMore: null }),
  update({ name: 8 }),
  update({ name: 'Two\nlines' }),
  update({ name: 'é'.repeat(200) }),
  update({ name: 'é'.repeat(201) }),
  {
    changes: [
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, width: 800, height: 600, name: 'Screen' },
      },
    ],
  },
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, hidden: true, name: 'Button' } },
      { op: 'create', ref: 'b', brick: { ...brick, hidden: false, name: '' } },
      { op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, hidden: true, name: 'Reply' } },
      { op: 'create', kind: 'arrow', ref: 's', arrow: { ...arrow, hidden: false, name: '' } },
      { op: 'update', kind: 'arrow', id: 3, fields: { hidden: true, name: 'Reply' } },
    ],
  },
  { changes: [{ op: 'update', kind: 'arrow', id: 3, fields: { name: null } }] },
  // The tables, the enums, the groups and the relations of a database page
  // (docs/specs/database-diagram.md)
  {
    changes: [
      { op: 'create', ref: 'g', brick: { ...frame, text: 'Sales', definition: GROUP } },
      { op: 'create', ref: 'f', brick: { ...frame, text: 'Sales', definition: '' } },
      { op: 'create', ref: 't', brick: { ...block, parent: 'g', definition: CUSTOMERS } },
      { op: 'create', ref: 'e', brick: { ...block, shape: 11, definition: STATUS } },
      { op: 'create', ref: 'n', brick: { ...block, shape: 11, definition: AMOUNT } },
      { op: 'update', id: 9, fields: { definition: ORDERS, width: 300 } },
      { op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, definition: RELATION } },
      { op: 'create', kind: 'arrow', ref: 's', arrow: { ...arrow, definition: '' } },
      { op: 'update', kind: 'arrow', id: 3, fields: { definition: RELATION } },
      { op: 'update', kind: 'arrow', id: 3, fields: { definition: '' } },
    ],
  },
  ...[
    { ...block },
    { ...block, definition: STATUS },
    { ...block, definition: AMOUNT },
    { ...block, shape: 11, definition: CUSTOMERS },
    { ...block, definition: CUSTOMERS, text: 'customers' },
    { ...block, definition: CUSTOMERS, fill: 2 },
    { ...block, definition: CUSTOMERS, name: 'customers' },
    { ...block, definition: CUSTOMERS, angle: 0.25 },
    { ...block, definition: RELATION },
    { ...brick, definition: CUSTOMERS },
    { ...brick, definition: GROUP },
    { ...frame, definition: CUSTOMERS },
    { ...block, shape: 13, definition: CUSTOMERS },
    { ...costs, text: 'Part' },
    { ...costs, text: `${GRID_MARK}191\nPart\tPrice` },
    { ...costs, angle: 0.25 },
    { ...brick, text: COSTS },
  ].map((refused) => ({ changes: [{ op: 'create', ref: 't', brick: refused }] })),
  // A grid (docs/specs/one-simple-app.md, item 21)
  {
    changes: [
      { op: 'create', ref: 'g', brick: { ...costs, strokeColor: 1, name: 'Costs' } },
      { op: 'update', id: 9, fields: { text: `${GRID_MARK}191\n` } },
    ],
  },
  update({ definition: 8 }),
  update({ definition: 'customers' }),
  { changes: [{ op: 'update', kind: 'arrow', id: 3, fields: { definition: CUSTOMERS } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 3, fields: { hidden: 'no' } }] },
  {
    changes: [
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, width: 800, height: 600, clip: true, layoutMore: 'wrap:1' },
      },
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, clip: false, layoutMore: '', parent: 'f', absolute: true },
      },
      { op: 'create', ref: 'b', brick: { ...brick, parent: null, absolute: false } },
      { op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, order: 7 } },
      { op: 'create', kind: 'arrow', ref: 's', arrow: { ...arrow, order: null } },
      { op: 'update', kind: 'arrow', id: 3, fields: { order: null } },
      { op: 'update', kind: 'arrow', id: 3, fields: { order: 4_194_303 } },
    ],
  },
  { changes: [{ op: 'update', kind: 'arrow', id: 3, fields: { order: 4_194_304 } }] },
  update({ dotted: true }),
  update({ dashed: false }),
  update({ dotted: 1 }),
  update({ layout: (0x8000_0000 | 1 | (12 << 15) | (20 << 23)) >>> 0 }),
  update({ layout: (0x8000_0000 | 3 | (255 << 15) | (255 << 23) | (10 << 7)) >>> 0 }),
  update({ layout: (0x8000_0000 | 1 | (1 << 2)) >>> 0 }),
  update({ layout: (0x8000_0000 | 0) >>> 0 }),
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: { ...brick, image: 'ab'.repeat(32), imageFit: 1, dashed: true, dotted: true },
      },
      { op: 'create', ref: 'e', brick: { ...brick, shape: 1, image: 'cd'.repeat(32) } },
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, width: 800, height: 600, sizing: 0b0101, font: 7 },
      },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, lineWidth: 5, textPx: 14, lineHeight: 150, dotted: true },
      },
      { op: 'update', kind: 'arrow', id: 3, fields: { lineWidth: 0, dashed: true } },
      { op: 'update', kind: 'arrow', id: 3, fields: { textPx: 128, dotted: false } },
    ],
  },
  { changes: [{ op: 'create', ref: 'd', brick: { ...brick, shape: 3, image: 'ab'.repeat(32) } }] },
  { changes: [{ op: 'create', ref: 'd', brick: { ...brick, shape: 5, imageFit: 1 } }] },
  // A picture fills a box's shapes alone (docs/specs/shadow-and-image-fill.md): not a note
  {
    changes: [
      {
        op: 'create',
        ref: 'd',
        brick: { ...brick, shape: 3, image: 'ab'.repeat(32), imageFit: 1 },
      },
    ],
  },
  { changes: [{ op: 'create', ref: 'n', brick: { ...brick, shape: 2, image: 'ab'.repeat(32) } }] },
  { changes: [{ op: 'create', ref: 'n', brick: { ...brick, shape: 2, imageFit: 1 } }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, lineWidth: 25 } }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, textPx: 7 } }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, lineHeight: 50 } }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, dotted: 'yes' } }] },
  // Rich texts (docs/specs/rich-text.md): any brick with a text may be rich, a stroke may not;
  // the flag is a boolean
  {
    changes: [
      {
        op: 'create',
        ref: 'a',
        brick: {
          ...brick,
          rich: true,
          text: ['# Order', '---', '- `id`'].join(String.fromCharCode(10)),
        },
      },
      {
        op: 'create',
        ref: 't',
        brick: { ...brick, shape: 4, fill: 0, border: 0, width: 160, height: 25, rich: true },
      },
      {
        op: 'create',
        ref: 'f',
        brick: { ...brick, shape: 5, width: 800, height: 600, rich: true },
      },
      { op: 'create', ref: 'p', brick: { ...brick, rich: false } },
    ],
  },
  { changes: [{ op: 'create', ref: 'p', brick: { ...stroke, rich: true } }] },
  { changes: [{ op: 'create', ref: 'p', brick: { ...stroke, rich: false } }] },
  update({ rich: true }),
  update({ rich: 1 }),
  update({ rich: 'true' }),
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, width: 8, height: 8, text: '' } }] },
  {
    changes: [
      { op: 'create', ref: 'a', brick: { ...brick, shape: 1, width: 8, height: 8, text: '' } },
    ],
  },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, width: 7, height: 8 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 1, width: 8, height: 7.5 } }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, shape: 3, width: 8, height: 40 } }] },
  update({ x: 2 ** 30 + 0.01, y: 2 ** 30 + 2 ** 20 }),
  update({ x: 2 ** 30 - 1 }),
  update({ x: 2 ** 31 }),
  update({ y: 2 ** 31 }),
  { changes: [{ op: 'move', id: 1 }] },
  { changes: [{ op: 'create', ref: 'a', brick: { ...brick, text: undefined } }] },
  { changes: [{ op: 'create', ref: '', brick }] },
  { changes: [{ op: 'create', ref: 7, brick }] },
  { changes: [{ op: 'delete', id: 0 }] },
  { changes: [{ op: 'delete', id: 1.5 }] },
  { changes: [{ op: 'delete', id: 1, extra: true }] },
  { changes: [] },
  { changes: Array.from({ length: 501 }, () => ({ op: 'delete', id: 1 })) },
  { changes: 'none' },
  null,
  [],
  { changes: [null] },
  { changes: [{ op: 'create', kind: 'brick', ref: 'a', brick }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, width: 3 } }] },
  { changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, heads: 4 } }] },
  {
    changes: [{ op: 'create', kind: 'arrow', ref: 'r', arrow: { ...arrow, bends: [1, 2, 3] } }],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, bends: Array.from({ length: 34 }, () => 1) },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, start: { ...arrow.start, side: 4 } },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, start: { ...arrow.start, at: 1.5 } },
      },
    ],
  },
  {
    changes: [
      {
        op: 'create',
        kind: 'arrow',
        ref: 'r',
        arrow: { ...arrow, end: { ...arrow.end, brick: 0 } },
      },
    ],
  },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: {} }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { textSize: 4 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { textSize: 3 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { labelAt: 1.5 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { color: 8 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { startHead: 14 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { endHead: -1 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { route: 3 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { text: 7 } }] },
  { changes: [{ op: 'update', kind: 'arrow', id: 1, fields: { dashed: 'no' } }] },
];

// What a parser gives for a body as the JSON carries it, or its error's message
function checked(parse, sent) {
  const body = JSON.parse(JSON.stringify(sent));

  try {
    return { result: parse(body) };
  } catch (error) {
    return { error: error.message };
  }
}

const changes = bodies.map((body) => ({
  body: JSON.parse(JSON.stringify(body)),
  ...checked(parseChanges, body),
}));
// Texts folded for the search (board.fold.ts): accents, cases, letters written out, marks
const folds = [
  'Réunion',
  'RÉUNION du Comité',
  'Ça marche, à côté',
  'Straße',
  'Œuvre et Æsir',
  'Ørsted, Łódź, Ångström',
  'Señor Muñoz',
  'İstanbul',
  'e\u0301te\u0301',
  'naïve façade',
  'Þór',
  'Ελληνικά',
  '日本語 and ASCII',
  '😀 smile',
  '',
].map((text) => ({ text, folded: foldText(text) }));

// The grids' texts (docs/specs/one-simple-app.md, item 21): those read, and those refused
const grids = [
  COSTS,
  ...[
    '191\n',
    '24c 2000l 100r\n\t\t',
    '100 100;0.1=3 1.0=254\nPart\tPrice\n4 motors\t96 €',
    '100 100;1.0=3 0.1=3\nPart\tPrice\n4 motors\t96 €',
    '100;0.0=255\nPart',
    '100;0.0=08\nPart',
    '100;2.0=1\nPart',
    '100;\nPart',
    '100;0.0=1;0.0=2\nPart',
    '23\nPart',
    '2001\nPart',
    '100x\nPart',
    '0100\nPart',
    '100  100\nPart\tPrice',
    '100 100\nPart',
    '100\nPart\tPrice',
    '100',
    '',
    '100\r\nPart',
    `100\nPart${GRID_MARK}`,
    '100\nPart \u{E006}',
    `${Array.from({ length: 50 }, () => '100').join(' ')}\n${'\t'.repeat(49)}`,
    `${Array.from({ length: 51 }, () => '100').join(' ')}\n${'\t'.repeat(50)}`,
    `100${'\n'.repeat(500)}`,
    `100${'\n'.repeat(501)}`,
    `100\n${'é'.repeat(1000)}`,
    `100\n${'🔑'.repeat(1001)}`,
    `100${`\n${'x'.repeat(1000)}`.repeat(100)}`,
  ].map((text) => GRID_MARK + text),
  'Part\tPrice',
  '',
].map((text) => {
  const grid = readGrid(text);
  return {
    text,
    plain: gridPlain(text),
    ...(grid && {
      grid,
      written: writeGrid(grid),
      aligns: grid.columns.map((_, column) => columnAlign(grid, column)),
    }),
  };
});
// What is typed in a cell, as it is kept, and whether it is a number
const cells = [
  '96 €',
  '€96',
  '-3.5',
  '\u2212 3',
  '+1 200,50',
  '1\u202f200\u00a0€',
  "1'000",
  '12 %',
  '12%',
  '3.',
  '.5',
  '4 motors',
  '85 g',
  '2026-12-25',
  '€',
  '',
  '  two\tcells\r\non a line ',
  `mark${GRID_MARK}ed`,
  'a \u{E006}\u{E009}link\u{E007} pasted',
  '🔑'.repeat(1001),
].map((typed) => {
  const text = cellText(typed);
  const one = { columns: [{ width: 100 }], rows: [[{ text: '' }], [{ text }]] };
  return { typed, text, number: columnAlign(one, 0) === 2 };
});

const titles = [
  { title: 'Plan' },
  { title: '  Espaces autour  ' },
  { title: '' },
  { title: '   ' },
  { title: 'a'.repeat(100) },
  { title: 'a'.repeat(101) },
  { title: '🔑'.repeat(50) },
  { title: 12 },
  { name: 'Plan' },
  null,
].map((body) => ({ body, ...checked(parseTitle, body) }));

// The layouts' cases (docs/specs/container-layout.md): a frame, its layout and its children, and
// the boxes the layout gives them; then reading orders and slots
const child = (x, y, width, height, border = 1.5) => ({ x, y, width, height, border });
const rows = [child(50, 400, 120, 34), child(10, 100, 200, 34), child(30, 250, 90, 60, 3)];
const layoutCases = [
  ['a table: a column, gap 0, fill', { mode: 1, gap: 0, padding: 2, columns: 2, children: 0 }],
  ['a column, gap 8, start', { mode: 1, gap: 1, padding: 0, columns: 2, children: 1 }],
  ['a column, gap 32, middle', { mode: 1, gap: 4, padding: 3, columns: 2, children: 2 }],
  ['a row, gap 16, end', { mode: 2, gap: 2, padding: 1, columns: 2, children: 3 }],
  ['a row, gap 0, fill', { mode: 2, gap: 0, padding: 0, columns: 2, children: 0 }],
  ['a grid of 2, gap 0, fill', { mode: 3, gap: 0, padding: 2, columns: 2, children: 0 }],
  ['a grid of 3, gap 24, middle', { mode: 3, gap: 3, padding: 1, columns: 3, children: 2 }],
].map(([name, layout]) => {
  const frame = { x: -12.3, y: 7.7, width: 260.5, height: 180 };
  return {
    name,
    frame,
    layout: packLayout(layout),
    children: rows,
    placed: placeChildren(frame, layout, rows),
  };
});
const tiny = { x: 0, y: 0, width: 300, height: 10 };
layoutCases.push(
  {
    name: 'an empty frame keeps its box',
    frame: tiny,
    layout: packLayout({ mode: 1, gap: 1, padding: 1, columns: 2, children: 0 }),
    children: [],
    placed: placeChildren(tiny, { mode: 1, gap: 1, padding: 1, columns: 2, children: 0 }, []),
  },
  {
    name: 'a frame never under a brick side',
    frame: tiny,
    layout: packLayout({ mode: 1, gap: 0, padding: 0, columns: 2, children: 1 }),
    children: [child(0, 0, 16, 16, 0)],
    placed: placeChildren(tiny, { mode: 1, gap: 0, padding: 0, columns: 2, children: 1 }, [
      child(0, 0, 16, 16, 0),
    ]),
  },
);

// Free gaps and paddings, in board units (docs/specs/figma-like-pocs.md)
for (const [name, layout] of [
  [
    'a free column, gap 12, padding 20',
    { mode: 1, gap: 12, padding: 20, columns: 2, children: 0, free: true },
  ],
  [
    'a free row, gap 5, padding 0, start',
    { mode: 2, gap: 5, padding: 0, columns: 2, children: 1, free: true },
  ],
  [
    'a free grid of 2, gap 255, padding 255',
    { mode: 3, gap: 255, padding: 255, columns: 2, children: 2, free: true },
  ],
]) {
  const frame = { x: -12.3, y: 7.7, width: 260.5, height: 180 };
  layoutCases.push({
    name,
    frame,
    layout: packLayout(layout),
    children: rows,
    placed: placeChildren(frame, layout, rows),
  });
}

// Frames and children sized per axis (docs/specs/frame-sizing.md): each case's frame and children
// hold the sizing and the handSized a brick stores for their sizes, none for one never set
const [FIXED, HUG, FILL] = [0, 1, 2];
const sizedAs = (box, width, height, least) => ({
  ...box,
  ...storedSizes({ width, height }),
  ...(least === undefined ? {} : { least: { width: least, height: least } }),
});
const column = (gap, padding, children) => ({
  mode: 1,
  gap,
  padding,
  columns: 2,
  children,
  free: true,
});
const row = (gap, padding, children) => ({ ...column(gap, padding, children), mode: 2 });
const grid = (gap, padding, children) => ({ ...column(gap, padding, children), mode: 3 });
const card = [child(0, 0, 120, 28, 0), child(0, 40, 200, 60, 0), child(0, 110, 90, 40, 1)];
const buttons = [
  sizedAs(child(10, 10, 84, 40, 1), HUG, HUG),
  sizedAs(child(100, 10, 60, 40, 1), FILL, HUG),
];
for (const [name, frame, layout, children] of [
  [
    'use case 1: a card, Column, gap 12, padding 20, width Fixed, height Hug',
    sizedAs({ x: 40, y: 60, width: 320, height: 100 }, FIXED, HUG),
    column(12, 20, 0),
    card.map((one) => sizedAs(one, FILL, HUG)),
  ],
  [
    'use case 2: a button row, width Fixed, Cancel hugs and Pay fills',
    sizedAs({ x: 0, y: 0, width: 320, height: 60 }, FIXED, HUG),
    row(8, 10, 2),
    buttons,
  ],
  [
    'use case 3: a column, a divider fills the width, the texts hug theirs at the start',
    sizedAs({ x: 0, y: 0, width: 300, height: 90 }, FIXED, HUG),
    column(8, 16, 1),
    [
      sizedAs(child(0, 0, 70, 20, 0), HUG, HUG),
      sizedAs(child(0, 30, 40, 8, 0), FILL, FIXED),
      sizedAs(child(0, 60, 130, 20, 0), HUG, HUG),
    ],
  ],
  [
    'use case 3 in a frame never sized, the divider alone set',
    { x: 0, y: 0, width: 300, height: 90 },
    column(8, 16, 1),
    [
      child(0, 0, 70, 20, 0),
      sizedAs(child(0, 30, 40, 8, 0), FILL, FIXED),
      child(0, 60, 130, 20, 0),
    ],
  ],
  [
    'a row shared between three that fill, gap 0 and borders',
    sizedAs({ x: 0.5, y: 0, width: 333.3, height: 80 }, FIXED, FIXED),
    row(0, 0, 0),
    [
      sizedAs(child(0, 0, 50, 40), FILL, FILL),
      sizedAs(child(50, 0, 60, 40), FILL, FIXED),
      sizedAs(child(110, 0, 70, 40, 3), FILL, FILL),
    ],
  ],
  [
    'a column of a fixed height shared between two that fill and one fixed',
    sizedAs({ x: 0, y: 0, width: 200, height: 400 }, FIXED, FIXED),
    column(10, 12, 3),
    [
      sizedAs(child(0, 0, 90, 50), HUG, FILL),
      sizedAs(child(0, 60, 80, 70), FIXED, FIXED),
      sizedAs(child(0, 140, 60, 50), FILL, FILL),
    ],
  ],
  [
    'least sides: the one under its own takes it, the others share the rest',
    sizedAs({ x: 0, y: 0, width: 260, height: 60 }, FIXED, FIXED),
    row(10, 10, 0),
    [
      sizedAs(child(0, 0, 50, 40), FILL, FILL, 120),
      sizedAs(child(60, 0, 50, 40), FILL, FILL, 8),
      sizedAs(child(120, 0, 50, 40), FILL, FILL, 40),
    ],
  ],
  [
    'a fixed frame shorter than its children grows to hold them',
    sizedAs({ x: 0, y: 0, width: 200, height: 60 }, FIXED, FIXED),
    column(8, 8, 1),
    card,
  ],
  [
    'a fixed frame longer than its children keeps its length',
    sizedAs({ x: 0, y: 0, width: 200, height: 500 }, FIXED, FIXED),
    column(8, 8, 0),
    card,
  ],
  [
    'hug across: as wide as the widest, one that fills as wide as it',
    sizedAs({ x: 0, y: 0, width: 700, height: 60 }, HUG, HUG),
    column(8, 20, 2),
    [card[0], sizedAs(card[1], FIXED, FIXED), sizedAs(child(0, 110, 600, 40, 1), FILL, FIXED)],
  ],
  [
    'hug across, every child filling: the widest of them',
    sizedAs({ x: 0, y: 0, width: 90, height: 60 }, HUG, HUG),
    row(8, 20, 0),
    card.map((one) => sizedAs(one, FIXED, FILL)),
  ],
  [
    'a child that fills along a frame that hugs keeps its length',
    { x: 0, y: 0, width: 300, height: 60 },
    row(8, 8, 0),
    [card[0], sizedAs(card[1], FILL, FILL)],
  ],
  [
    'a padding larger than the frame, a child that fills at its least side',
    sizedAs({ x: 0, y: 0, width: 100, height: 60 }, FIXED, HUG),
    column(0, 255, 0),
    [sizedAs(card[0], FILL, FIXED, 8)],
  ],
  [
    'a grid: its width Fixed whatever is set, one child across its cell and one down its row',
    sizedAs({ x: 0, y: 0, width: 320, height: 60 }, HUG, HUG),
    grid(12, 16, 1),
    [sizedAs(card[0], FILL, FILL), card[1], sizedAs(card[2], FIXED, FILL)],
  ],
  [
    'a grid of a fixed height',
    sizedAs({ x: 0, y: 0, width: 320, height: 400 }, FIXED, FIXED),
    grid(12, 16, 0),
    card,
  ],
]) {
  const placed = children.map((one) => ({ ...one, sizes: sizesOf(one.sizing, one.handSized) }));
  const { x, y, width, height, ...sizing } = frame;
  layoutCases.push({
    name,
    frame: { x, y, width, height },
    layout: packLayout(layout),
    ...sizing,
    children,
    placed: placeChildren(frame, layout, placed, sizesOf(frame.sizing, frame.handSized)),
  });
}
// What a layout says past its number (docs/specs/layouts-without-limits.md, step 4): `more` is the
// text a brick holds, '' for none
const chips = Array.from({ length: 14 }, (_, i) => child(0, 0, 60 + ((i * 37) % 50), 28, 1));
const withMore = (one, more) => ({ ...one, more });
for (const [name, frame, layout, more, children] of [
  [
    'paddings by side and a gap past the packed ones',
    { x: 10, y: 20, width: 400, height: 100 },
    column(0, 0, 1),
    { gap: 600, padding: [1200, 24, 0, 48] },
    card,
  ],
  [
    'use case 7: fourteen chips in a row that wraps, 320 wide',
    sizedAs({ x: 0, y: 0, width: 320, height: 60 }, FIXED, HUG),
    row(8, 16, 0),
    { wrap: true },
    chips,
  ],
  [
    'a row that wraps, never sized, lines 24 apart, the lines packed in the middle',
    { x: 0, y: 0, width: 320, height: 60 },
    row(8, 16, 1),
    { wrap: true, lineGap: 24, justify: 1 },
    chips,
  ],
  [
    'a row that wraps at gap 0: the borders overlap both ways',
    sizedAs({ x: 0, y: 0, width: 320, height: 60 }, FIXED, HUG),
    row(0, 16, 0),
    { wrap: true },
    chips,
  ],
  [
    'a row that wraps in a frame taller than its lines, at the end, one filling its line',
    sizedAs({ x: 0, y: 0, width: 320, height: 400 }, FIXED, FIXED),
    row(8, 16, 2),
    { wrap: true },
    chips.map((one, i) => (i === 5 ? sizedAs(one, FILL, FILL, 40) : one)),
  ],
  [
    'a row that wraps and hugs up to its largest width',
    sizedAs({ x: 0, y: 0, width: 900, height: 60 }, HUG, HUG),
    row(8, 16, 0),
    { wrap: true, maxWidth: 400 },
    chips,
  ],
  [
    'a column that wraps: the next column',
    sizedAs({ x: 0, y: 0, width: 60, height: 130 }, HUG, FIXED),
    column(8, 16, 0),
    { wrap: true, justify: 2 },
    chips,
  ],
  [
    'space between, a row wider than its children',
    sizedAs({ x: 0, y: 0, width: 500.3, height: 60 }, FIXED, HUG),
    row(8, 12, 1),
    { justify: 3 },
    card,
  ],
  [
    'space between a child alone stays at the start',
    sizedAs({ x: 0, y: 0, width: 500, height: 60 }, FIXED, HUG),
    row(8, 12, 1),
    { justify: 3 },
    card.slice(0, 1),
  ],
  [
    'packed at the end of a column held by its least height',
    sizedAs({ x: 0, y: 0, width: 300, height: 60 }, FIXED, HUG),
    column(8, 12, 1),
    { justify: 2, minHeight: 600 },
    card,
  ],
  [
    'a frame narrower than its children at its largest width: they go past its edge',
    sizedAs({ x: 0, y: 0, width: 300, height: 60 }, HUG, HUG),
    row(8, 12, 0),
    { maxWidth: 150, maxHeight: 40 },
    card,
  ],
  [
    'each child aligned apart',
    sizedAs({ x: 0, y: 0, width: 300, height: 60 }, FIXED, HUG),
    column(8, 12, 0),
    {},
    [
      withMore(sizedAs(card[0], FIXED, FIXED), 'align:2'),
      withMore(sizedAs(card[1], FIXED, FIXED), 'align:3'),
      withMore(sizedAs(card[2], FILL, FIXED), 'align:4'),
      withMore(card[0], 'align:3'),
    ],
  ],
  [
    'a child aligned apart in a frame that stretches its children',
    { x: 0, y: 0, width: 300, height: 60 },
    column(8, 12, 3),
    {},
    [card[0], withMore(card[1], 'align:2')],
  ],
  [
    'shares held by their largest and their least, the others taking the rest',
    sizedAs({ x: 0, y: 0, width: 600, height: 60 }, FIXED, FIXED),
    row(10, 10, 0),
    {},
    [
      withMore(sizedAs(card[0], FILL, FILL), 'maxw:50'),
      withMore(sizedAs(card[1], FILL, FILL), 'minw:300'),
      sizedAs(card[2], FILL, FILL),
      withMore(sizedAs(card[0], FILL, FILL), 'maxw:400 maxh:20'),
    ],
  ],
  [
    'every share held by its largest',
    sizedAs({ x: 0, y: 0, width: 600, height: 60 }, FIXED, FIXED),
    row(10, 10, 0),
    { justify: 2 },
    card.map((one) => withMore(sizedAs(one, FILL, HUG), 'maxw:50')),
  ],
  [
    'a least larger than the largest wins',
    { x: 0, y: 0, width: 300, height: 60 },
    column(8, 12, 0),
    {},
    [withMore(card[0], 'minw:200 maxw:100')],
  ],
  [
    'a grid of twenty columns',
    { x: 0, y: 0, width: 2000, height: 60 },
    grid(4, 8, 3),
    { columns: 20, lineGap: 30 },
    Array.from({ length: 45 }, (_, i) => card[i % 3]),
  ],
  [
    'a grid with a fixed column, a shared one and one that hugs',
    { x: 0, y: 0, width: 600, height: 60 },
    { ...grid(12, 16, 3), columns: 3 },
    { tracks: [240, 0, -1] },
    [...card, ...card],
  ],
  [
    'a grid whose columns need more than its width',
    { x: 0, y: 0, width: 300, height: 60 },
    { ...grid(12, 16, 0), columns: 3 },
    { tracks: [240, 0, 240] },
    [...card, ...card],
  ],
  [
    'a grid with children over several columns and rows',
    { x: 0, y: 0, width: 600, height: 60 },
    { ...grid(12, 16, 3), columns: 3 },
    {},
    [
      withMore(card[0], 'spanc:2 spanr:2'),
      card[1],
      card[2],
      withMore(card[1], 'spanc:3'),
      withMore(sizedAs(card[2], FILL, FILL), 'spanr:3'),
      withMore(card[0], 'spanc:2'),
      withMore(card[0], 'spanc:9'),
    ],
  ],
  [
    'a grid with a lone tall child over two rows, gap 0',
    { x: 0, y: 0, width: 600, height: 60 },
    grid(0, 16, 0),
    {},
    [withMore(child(0, 0, 80, 300, 2), 'spanr:2'), child(0, 0, 80, 40, 2), child(0, 0, 80, 40, 2)],
  ],
]) {
  const placed = children.map((one) => ({
    ...one,
    sizes: sizesOf(one.sizing, one.handSized),
    more: parseMore(one.more),
  }));
  const { x, y, width, height, ...sizing } = frame;
  layoutCases.push({
    name,
    frame: { x, y, width, height },
    layout: packLayout(layout),
    ...sizing,
    more: formatMore(more),
    children,
    placed: placeChildren(
      frame,
      layout,
      placed,
      sizesOf(frame.sizing, frame.handSized),
      parseMore(formatMore(more)),
    ),
  });
}

// Texts of settings, each with whether it is one
const layoutMores = [
  'spanr:2 pins:end,start',
  'pins:start,scaled',
  'pins:both,centre',
  'pins:start,start',
  'pins:end',
  'pins:end,center',
  'pins:end,end gap:600',
  '',
  'pad:24,24,12,24 wrap:1 tracks:240,s,h gap:600 lines:0 justify:3 cols:100',
  'align:4 minw:1 maxw:32000 minh:20 maxh:40 spanc:2 spanr:100',
  'tracks:s,h',
  'tracks:h,s',
  'tracks:s',
  'wrap:0',
  'gap:8 wrap:1',
  'wrap:1 wrap:1',
  'gap:08',
  'gap:2001',
  'gap:-1',
  'gap:1.5',
  'gap:',
  'gap',
  'pad:1,2,3',
  'pad:1,2,3,2001',
  'justify:0',
  'justify:4',
  'cols:101',
  'align:5',
  'minw:0',
  'maxw:32001',
  'spanc:1',
  'color:3',
  ' gap:8',
  'gap:8 ',
  'gap:8  lines:8',
  // How a frame scrolls in Play, from where, and what stays (docs/specs/variables-and-prefabs.md)
  'scroll:y',
  'scroll:xy sx:40 sy:1200',
  'pins:end,start scroll:x stay:fixed',
  'stay:sticky',
  'stay:sticky scroll:y',
  'sy:0',
  'sy:32001',
  'scroll:z',
  'stay:pinned',
  'sy:20 sx:10',
].map((text) => ({ text, valid: isLayoutMore(text) }));

const boxes = [
  { id: 4, x: 200, y: 10, width: 80, height: 40 },
  { id: 2, x: 10, y: 12, width: 80, height: 40 },
  { id: 9, x: 100, y: 80, width: 80, height: 40 },
  { id: 1, x: 10, y: 80, width: 80, height: 40 },
  { id: 3, x: 10, y: 80, width: 80, height: 40 },
];
const orders = [1, 2, 3].map((mode) => ({ mode, boxes, order: readingOrder(mode, boxes) }));
const slots = [1, 2, 3].flatMap((mode) =>
  [
    [0, 0],
    [95, 60],
    [150, 100],
    [400, 400],
  ].map(([x, y]) => ({ mode, x, y, children: boxes, slot: slotAt(mode, boxes, x, y) })),
);
// The same on several lines: the orders read from where each case above placed its children, and the
// slots in a row and a column that wrap
for (const one of layoutCases.filter(({ more }) => more !== undefined)) {
  const layout = unpackLayout(one.layout);
  const flow = flowOf(
    layout,
    parseMore(one.more),
    one.children.map(({ border, more }) => ({ border, more: parseMore(more) })),
  );
  const placed = one.placed.children.map((box, i) => ({ id: i + 1, ...box })).reverse();
  orders.push({
    mode: layout.mode,
    flow,
    boxes: placed,
    order: readingOrder(layout.mode, placed, flow),
  });
}
// Hidden children (docs/specs/layers-and-modes.md): where the layout keeps them among those shown,
// and the slots read back from there; then one read where it lay before it was hidden
const hiddenFrame = { x: 0, y: 0, width: 400, height: 400 };
const inColumn = [0, 48, 96].map((y) => ({ x: 8, y, width: 100, height: 40 }));
const inRow = [0, 110, 220].map((x, i) => ({ x, y: i * 4, width: 100, height: 40 - i * 8 }));
const hiddens = [
  ...[
    [1, inColumn, [0, 0, 2, 3, 3]],
    [2, inRow, [1, 1, 1, 2, 3]],
    [3, [...inRow, ...inRow.map((box) => ({ ...box, y: box.y + 60 }))], [0, 3, 3, 4, 6]],
    [1, [], [0, 0]],
  ].map(([mode, shown, slots]) => ({
    mode,
    shown,
    hidden: hiddenPlaces(mode, slots, shown, hiddenFrame),
    places: slots,
  })),
  {
    mode: 1,
    shown: inColumn,
    hidden: [
      { x: 8, y: 300 },
      { x: 8, y: 47 },
      { x: 60, y: 90 },
    ],
  },
  { mode: 2, shown: inRow, hidden: [{ x: 109, y: 0 }] },
].map((one) => ({
  ...one,
  frame: hiddenFrame,
  slots: hiddenSlots(one.mode, one.shown, one.hidden).map(({ index, slot }) => [index, slot]),
}));
// A layout's gap, padding and columns set, one after the other on the same layout
let spaced = { layout: unpackLayout(packLayout(column(0, 0, 2))), more: parseMore('align:2') };
const spacings = [
  { gap: 8 },
  { gap: 24, padding: 16 },
  { padding: { top: 8, right: 16, bottom: 8, left: 16 } },
  { gap: 600 },
  { padding: { top: 300, right: 300, bottom: 300, left: 300 } },
  { gap: 12.4, padding: 9_000 },
  { padding: 24 },
  { gap: 32 },
  { columns: 40 },
  { columns: 1 },
  { columns: 7 },
].map((spacing) => {
  const from = { layout: packLayout(spaced.layout), more: formatMore(spaced.more) };
  spaced = withSpacing(spaced.layout, spaced.more, spacing);
  const { padding } = spacing;
  const sides =
    typeof padding === 'number'
      ? [padding, padding, padding, padding]
      : padding && [padding.top, padding.right, padding.bottom, padding.left];
  return {
    ...from,
    spacing: { ...spacing, ...(sides ? { padding: sides } : {}) },
    spaced: { layout: packLayout(spaced.layout), more: formatMore(spaced.more) },
  };
});

// A child's place along one axis of its frame, made another size, for each pin
// (docs/specs/inspector-looks.md, item 18)
const pins = PINS.flatMap((pin) =>
  [
    { at: 40, side: 100, was: 400, now: 600 },
    { at: 40, side: 100, was: 400, now: 100 },
    { at: 40, side: 100, was: 400, now: 600, own: 80 },
    { at: -20.5, side: 33, was: 321, now: 1024, most: 120 },
    { at: 250, side: 150, was: 400, now: 300, least: 60 },
  ].map((one) => {
    const { at, side, was, now, own, least = 1, most = 32_000 } = one;
    const placed = pinSide(pin, at, side, was, now, { own, least, most });
    return { pin, at, side, was, now, own, least, most, gives: [placed.at, placed.side] };
  }),
);
const layouts = { places: layoutCases, orders, slots, hiddens, mores: layoutMores, spacings, pins };

// The graph layouts' cases (docs/specs/auto-layout.md): a frame, its layout, its children's boxes
// in their reading order and the links between them, and what arrangeGraph gives
const sized = (width, height) => ({ x: 0, y: 0, width, height });
const nodes = [
  sized(120, 40),
  sized(96.5, 64),
  sized(160, 40),
  sized(80, 80),
  sized(140.25, 52),
  sized(100, 40),
  sized(72, 72),
  sized(200, 48),
];
const graphLink = (from, to) => ({ from, to });
const tree = [
  graphLink(0, 1),
  graphLink(0, 2),
  graphLink(0, 3),
  graphLink(1, 4),
  graphLink(1, 5),
  graphLink(3, 6),
];
const graph = (mode, gap, padding, direction) => ({
  mode,
  gap,
  padding,
  columns: 2,
  children: 0,
  direction,
});
// The MCP trial's graph: a browser, DNS, a CDN, a load balancer, two apps, a cache, a database, a
// job queue and its workers, the apps reaching the database past the queue and the workers
const system = [
  sized(108, 44),
  sized(88, 44),
  sized(88, 44),
  sized(142.5, 44),
  sized(88, 44),
  sized(88, 44),
  sized(88, 52),
  sized(100, 44),
  sized(108.5, 44),
  sized(91.5, 60),
];
const systemLinks = [
  graphLink(0, 1),
  graphLink(0, 2),
  graphLink(2, 3),
  graphLink(3, 4),
  graphLink(3, 5),
  graphLink(4, 6),
  graphLink(5, 6),
  graphLink(4, 7),
  graphLink(5, 7),
  graphLink(4, 8),
  graphLink(5, 8),
  graphLink(8, 9),
  graphLink(9, 7),
];
const graphCases = [
  ['a tree going down, gap 16', graph(4, 0, 2, 0), nodes, tree],
  [
    'a tree going right, gap 48, two roots and a lone child',
    graph(4, 3, 1, 1),
    nodes,
    [graphLink(0, 1), graphLink(0, 2), graphLink(3, 4), graphLink(3, 5), graphLink(4, 6)],
  ],
  [
    'a tree on a loop with no root',
    graph(4, 1, 0, 0),
    nodes.slice(0, 4),
    [graphLink(0, 1), graphLink(1, 2), graphLink(2, 3), graphLink(3, 0)],
  ],
  [
    'layers going right, a link back',
    graph(5, 2, 2, 1),
    nodes,
    [
      graphLink(0, 1),
      graphLink(0, 2),
      graphLink(1, 3),
      graphLink(2, 3),
      graphLink(3, 4),
      graphLink(4, 1),
      graphLink(2, 5),
      graphLink(5, 6),
    ],
  ],
  [
    'layers going down, crossings reduced',
    graph(5, 1, 0, 0),
    nodes.slice(0, 6),
    [graphLink(0, 5), graphLink(1, 3), graphLink(2, 4), graphLink(0, 4), graphLink(1, 5)],
  ],
  ['a radial graph, gap 32', graph(6, 2, 2, 0), nodes, tree],
  [
    'a radial graph, a second root and a lone child',
    graph(6, 4, 0, 0),
    nodes,
    [graphLink(0, 1), graphLink(0, 2), graphLink(0, 3), graphLink(4, 5)],
  ],
  ['no link: a row', graph(4, 0, 1, 0), nodes.slice(0, 3), []],
  [
    'a link to itself and one out of range',
    graph(4, 0, 0, 0),
    nodes.slice(0, 2),
    [graphLink(0, 0), graphLink(0, 1), graphLink(1, 7)],
  ],
  ['an empty frame keeps its box', graph(5, 0, 0, 0), [], []],
  // Links that skip layers (docs/specs/layers-long-edges.md): the MCP trial's graph, two lanes
  // side by side, one shifting between two layers, going down then right
  ['layers going down, two links skipping two layers', graph(5, 2, 2, 0), system, systemLinks],
  ['layers going right, two links skipping two layers', graph(5, 1, 1, 1), system, systemLinks],
  [
    'layers going down, a loop back up two layers',
    graph(5, 0, 2, 0),
    nodes.slice(0, 5),
    [graphLink(0, 1), graphLink(1, 2), graphLink(2, 3), graphLink(3, 4), graphLink(2, 0)],
  ],
  [
    'a tree with its own gap, its paddings by side and a least width',
    graph(4, 0, 2, 0),
    nodes,
    tree,
    'pad:300,40,0,20 gap:400 minw:3000',
  ],
].map(([name, layout, children, links, more]) => {
  const frame = { x: -40.4, y: 120.6, width: 300, height: 200 };
  return {
    name,
    frame,
    layout: packLayout(layout),
    children,
    links,
    ...(more === undefined ? {} : { more }),
    placed: arrangeGraph(frame, layout, children, links, parseMore(more)),
  };
});

// The looks' cases (docs/specs/shape-settings.md): a rectangle's box and look, its outline, the
// signed distance to it from a handful of points, and each side's anchor moved onto it
const look = (fields) => packLook({ corners: 0, slant: 0, points: 0, opacity: 0, ...fields });
const unit = { x: 100, y: 200, width: 200, height: 100 };

// A figure's look (docs/specs/more-shapes.md), and the points its distance is taken from: the
// centre, then places each kind of outline turns at, from the box's corner
const figure = (kind, radius) =>
  packFreeLook({ radius, slant: 0, points: 0, opacity: 100, figure: kind });
const triangleProbes = (w, h) => [
  [w / 2, h / 2],
  [w / 2, -5],
  [2, 2],
  [w / 2, h - 1],
  [w * 0.9, h * 0.3],
  [w + 3, h + 3],
];
const starProbes = (w, h) => [
  [w / 2, h / 2],
  [w / 2, 3],
  [3, 3],
  [w * 0.2, h * 0.3],
  [w / 2, h - 2],
  [w * 0.9, h * 0.35],
  [w + 3, h + 3],
];
const crossProbes = (w, h) => [
  [w / 2, h / 2],
  [w / 2, 2],
  [3, 3],
  [w / 4, h / 4],
  [2, h / 2],
  [w / 3 + 1, h / 3 + 1],
  [w + 3, h + 3],
];
const figureProbes = (w, h) => [
  [w / 2, h / 2],
  [w / 2, 2],
  [2, 2],
  [w - 2, h - 2],
  [w * 0.15, h - 1],
  [w / 2, h - 1],
  [w + 3, h / 2],
];

const lookCases = [
  ['a plain rectangle', unit, look({})],
  ['square corners', unit, look({ corners: 1 })],
  ['large corners', unit, look({ corners: 2 })],
  ['a pill', unit, look({ corners: 3 })],
  ['a parallelogram leaning right, 15 %', unit, look({ slant: 1 })],
  ['a parallelogram leaning right, 30 %', unit, look({ slant: 2, corners: 1 })],
  ['a parallelogram leaning left, 15 %', unit, look({ slant: 3 })],
  ['a parallelogram leaning left, 30 %', unit, look({ slant: 4, corners: 2 })],
  ['a hexagon, 15 %', unit, look({ points: 1 })],
  ['a hexagon, 25 %', unit, look({ points: 2, corners: 1 })],
  ['a hexagon, 50 %', unit, look({ points: 3 })],
  ['a slant with points', unit, look({ slant: 2, points: 2, corners: 2, opacity: 2 })],
  ['a slant left with points, a pill', unit, look({ slant: 4, points: 1, corners: 3 })],
  ['an 8 × 8 dot as a pill', { x: -4, y: 12.5, width: 8, height: 8 }, look({ corners: 3 })],
  [
    'a narrow hexagon whose top is all point',
    { x: 0, y: 0, width: 60, height: 100 },
    look({ points: 3 }),
  ],
  [
    'a wide box, slanted, a pill',
    { x: -500.5, y: 30.25, width: 1800, height: 48 },
    look({ slant: 1, corners: 3 }),
  ],
  [
    'a tall box, slanted and pointed',
    { x: 7.75, y: -300, width: 40, height: 1200 },
    look({ slant: 2, points: 1 }),
  ],
  // Free values (docs/specs/free-values.md)
  ['free: corners of 12', unit, packFreeLook({ radius: 12, slant: 0, points: 0, opacity: 100 })],
  [
    'free: square, a slant of −10 %',
    unit,
    packFreeLook({ radius: 0, slant: -10, points: 0, opacity: 100 }),
  ],
  [
    'free: points of 20 %, corners of 3',
    unit,
    packFreeLook({ radius: 3, slant: 0, points: 20, opacity: 100 }),
  ],
  [
    'free: a slant of 40 % and points of 50 %, a pill',
    unit,
    packFreeLook({ radius: 64, slant: 40, points: 50, opacity: 35 }),
  ],
  [
    'free: a wide box, corners of 63, a slant of −37 %',
    { x: -12.5, y: 4.25, width: 900, height: 60 },
    packFreeLook({ radius: 63, slant: -37, points: 7, opacity: 100 }),
  ],
  // A radius at the inradius shrinks the polygon to a segment, whose ends rounding once dropped:
  // the pill the page drew too narrow (200 × 56), its neighbours that were right, one the shader's
  // float32 lost whole (220 × 56), and a narrow parallelogram the float64 outline lost
  ['a pill, 120 × 56', { x: -150, y: -150, width: 120, height: 56 }, look({ corners: 3 })],
  ['a pill, 200 × 56', { x: -150, y: -60, width: 200, height: 56 }, look({ corners: 3 })],
  ['a pill, 220 × 56', { x: 1234.3, y: 77.7, width: 220, height: 56 }, look({ corners: 3 })],
  ['a pill, 260 × 72', { x: -150, y: 30, width: 260, height: 72 }, look({ corners: 3 })],
  [
    'a narrow parallelogram shrunk to a segment',
    { x: 100000.1, y: 7.7, width: 4, height: 56 },
    look({ slant: 1 }),
  ],
  // The figures (docs/specs/more-shapes.md)
  [
    'a triangle, corners of 8',
    { x: 100, y: 200, width: 200, height: 100 },
    figure(FIGURE_TRIANGLE, 8),
    triangleProbes,
  ],
  [
    'a triangle, square corners',
    { x: 0, y: 0, width: 120, height: 120 },
    figure(FIGURE_TRIANGLE, 0),
    triangleProbes,
  ],
  [
    'a triangle, corners of 40, held to its inradius',
    { x: -50, y: 10, width: 80, height: 160 },
    figure(FIGURE_TRIANGLE, 40),
    triangleProbes,
  ],
  [
    'a star, corners of 8',
    { x: 100, y: 200, width: 200, height: 190 },
    figure(FIGURE_STAR, 8),
    starProbes,
  ],
  [
    'a star, square corners',
    { x: 0, y: 0, width: 120, height: 120 },
    figure(FIGURE_STAR, 0),
    starProbes,
  ],
  [
    'a wide star, a pill held to a quarter of its height',
    { x: -50, y: 10, width: 300, height: 100 },
    figure(FIGURE_STAR, 64),
    starProbes,
  ],
  [
    'a cross, corners of 8',
    { x: 100, y: 200, width: 180, height: 180 },
    figure(FIGURE_CROSS, 8),
    crossProbes,
  ],
  [
    'a cross, square corners',
    { x: 0, y: 0, width: 240, height: 120 },
    figure(FIGURE_CROSS, 0),
    crossProbes,
  ],
  [
    'a tall cross, a pill held to a sixth of its width',
    { x: -50, y: 10, width: 90, height: 300 },
    figure(FIGURE_CROSS, 64),
    crossProbes,
  ],
  [
    'an arrow, corners of 8',
    { x: 100, y: 200, width: 240, height: 120 },
    figure(FIGURE_ARROW, 8),
    figureProbes,
  ],
  [
    'a short arrow, its head held to 45 % of its width',
    { x: 0, y: 0, width: 80, height: 160 },
    figure(FIGURE_ARROW, 0),
    figureProbes,
  ],
  [
    'a callout, corners of 8',
    { x: 100, y: 200, width: 200, height: 120 },
    figure(FIGURE_CALLOUT, 8),
    figureProbes,
  ],
  [
    'a callout, a pill held to a sixth of its height',
    { x: -40, y: 20, width: 300, height: 90 },
    figure(FIGURE_CALLOUT, 64),
    figureProbes,
  ],
  [
    'a document, its corners never rounded',
    { x: 100, y: 200, width: 200, height: 120 },
    figure(FIGURE_DOCUMENT, 8),
    figureProbes,
  ],
  [
    'a tall document',
    { x: 0, y: 0, width: 120, height: 240 },
    figure(FIGURE_DOCUMENT, 0),
    figureProbes,
  ],
  [
    'a cylinder',
    { x: 100, y: 200, width: 160, height: 200 },
    figure(FIGURE_CYLINDER, 8),
    figureProbes,
  ],
  [
    'a wide cylinder, its ends a quarter of its width',
    { x: 0, y: 0, width: 80, height: 400 },
    figure(FIGURE_CYLINDER, 0),
    figureProbes,
  ],
  ['a cloud', { x: 100, y: 200, width: 240, height: 160 }, figure(FIGURE_CLOUD, 8), figureProbes],
  [
    'a narrow cloud',
    { x: -60, y: 30, width: 100, height: 200 },
    figure(FIGURE_CLOUD, 0),
    figureProbes,
  ],
].map(([name, box, packed, probesOf]) => {
  const { x, y, width: w, height: h } = box;
  const probes = probesOf?.(w, h).map(([px, py]) => ({ x: x + px, y: y + py })) ?? [
    { x: x + w / 2, y: y + h / 2 },
    { x: x - 10, y: y + h / 2 },
    { x: x + w + 3, y: y - 3 },
    { x: x + Math.min(4, w / 4), y: y + h * 0.1 },
    { x: x + w - Math.min(4, w / 4), y: y + h * 0.9 },
    { x: x + Math.min(2, w / 8), y: y + Math.min(2, h / 8) },
    { x: x + w * 0.25, y: y + h * 0.75 },
  ];
  const anchors = [];

  for (let side = 0; side < 4; side += 1) {
    for (const at of [0.1, 0.5, 0.9]) {
      anchors.push({ side, at, point: anchorOn(box, packed, side, at) });
    }
  }

  return {
    name,
    box,
    look: packed,
    outline: outline(box, packed),
    distances: probes.map((point) => ({ point, distance: lookDistance(box, packed, point) })),
    anchors,
  };
});

// The rich texts' cases (docs/specs/rich-text.md): a text, its lines, the text they are written
// back as (the text itself: every text reads and writes back alike) and its plain words; then lines
// that do not read back as themselves (a marker typed in a plain line's text, a style on an empty
// text, a divider's text), with the text they write and the lines that text reads as
const NL = String.fromCharCode(10);
const plain = (text) => ({
  kind: 0,
  bold: false,
  underline: false,
  strike: false,
  italic: false,
  mono: false,
  text,
});
const aRun = { id: 4096 * 4096 * 3 + 5, set: '\u{E100}\u{E150}\u{E120}Q\u{E101}', text: 'a_b = 2' };
const richTexts = [
  ['an empty text', ''],
  ['a plain line', 'Order service'],
  ['a title', '# Order'],
  ['a title written bold', '# **Order**'],
  ['a bullet', '- item'],
  ['a bullet in mono', '- `id: int`'],
  ['a divider', '---'],
  ['a divider with a space after is not one', '--- '],
  ['a dash before a word is no bullet', '-x'],
  ['a hash before a word is no title', '#Order'],
  ['bold', '**Total**'],
  ['italic', '_pay()_'],
  ['mono', '`total: Money`'],
  ['underlined', '__Total__'],
  ['struck through', '~~12 €~~'],
  ['underlined and italic', '___x___'],
  ['every style', '- **__~~_`all`_~~__**'],
  ['underlined inside struck through is not read as underlined', '~~__x__~~'],
  ['an italic line that starts with an underscore', '__x_'],
  ['four and five underscores', `____${NL}_____`],
  ['four tildes', '~~~~'],
  ['bold italic', '**_note_**'],
  ['italic mono', '_`pay()`_'],
  ['bold italic mono', '**_`all`_**'],
  ['a title in bold italic mono', '# **_`Order`_**'],
  ['bold inside italic is italic, its stars kept', '_**x**_'],
  ['mono around italic markers', '`_x_`'],
  ['a lone asterisk', 'a * b'],
  ['four asterisks', '****'],
  ['two of each marker', `**${NL}__${NL}\`\``],
  ['an unclosed wrapper', '**bold'],
  ['a wrapper inside a line', 'a **bold** word'],
  ['a title with nothing after it', '# '],
  ['a bullet with nothing after it', '- '],
  ['trailing spaces', 'Order  '],
  ['a bullet with trailing spaces', '- item '],
  ['bold with trailing spaces outside', '**x** '],
  ['an empty line between two', `one${NL}${NL}two`],
  [
    'a UML class',
    ['# Order', '---', '`id: UUID`', '`total: Money`', '---', '`pay(): void`', '_cancel()_'].join(
      NL,
    ),
  ],
  ['a note with bullets', ['**Next steps**', '- `deploy`', '- ask _Ana_', '- 🔑 keys'].join(NL)],
  // A block that calculates (docs/specs/formulas.md): its name, its formula, its result, and tones
  [
    'a block that calculates',
    [
      '\u{E001}Cable machines',
      '\u{E002}= ceil(\u{E012}Cables\u{E010} / 180 per min)',
      '\u{E003}3 \u{E011}machines\u{E010}',
    ].join(NL),
  ],
  // A formula set as on paper (docs/specs/formulas-for-people.md): its places, then its text
  [
    'a formula set',
    ['\u{E004}\u{E100}\u{E150}\u{E120}Q\u{E101}\u{E005}Q = 2', '\u{E003}2'].join(NL),
  ],
  ['a formula without its places', '\u{E004}Q = 2'],
  // Formulas among the words (the same spec, item 35)
  ['a formula among the words', `so ${writeRun(aRun)}, then ${writeRun({ ...aRun, id: 0 })}`],
  ['a formula in a bold bullet', `- **${writeRun(aRun)}**`],
  ['a formula that is not whole', `so ${writeRun(aRun).slice(0, -1)}`],
  ['a block named as a wrapper is', ['\u{E001}_x_', '\u{E003}'].join(NL)],
  ["a block's marker inside a line", 'a\u{E001}b'],
  // Checkboxes and numbered lines (docs/specs/one-simple-app.md, item 23)
  ['checkboxes, one ticked', '- [ ] Ask\n- [x] **Weigh**\n- [ ] '],
  ['no checkbox: two spaces, no space after, a capital', '-  [ ] a\n- [ ]\n- [X] b'],
  ['a numbered line is a plain one', '1. a\n2. b'],
].map(([name, text]) => ({
  name,
  text,
  lines: parseLines(text),
  written: writeLines(parseLines(text)),
  plain: richPlain(text),
}));
const unstable = [
  ['a marker typed in a plain line', [plain('# not a title')]],
  ['a dash and a space in a plain line', [plain('- not a bullet')]],
  ['a plain line of three dashes', [plain('---')]],
  ['bold on an empty text', [{ ...plain(''), bold: true }]],
  ['a divider with a text and a face', [{ ...plain('x'), kind: 3, bold: true }]],
  ['bold on a text wrapped in underscores', [{ ...plain('_x_'), bold: true }]],
].map(([name, lines]) => {
  const written = writeLines(lines);
  return { name, lines, written, reads: parseLines(written) };
});

// Texts of looks past the columns (docs/specs/inspector-looks.md), each with whether it is one, and
// as it is written again once read ('' for one refused)
const styleCases = [
  '',
  LONGEST_STYLE,
  'fills:c,0,100',
  'fills:r,50,0,0,50,254,100',
  'fills:l,359,0,1,100,10,1,100,20,1,100,30,1,100,40,1,100,100,1,100',
  'effects:l,0',
  'corners:0,0,0,0',
  'sides:trb',
  'crop:500,500,101',
  'lines:1',
  // Refused: out of its range, out of order, twice, of no meaning, or not as it is written
  'fills:',
  'fills:c,255,100',
  'fills:c,1,101',
  'fills:c,1',
  'fills:x,1,100',
  'fills:l,360,0,1,100,100,2,100',
  'fills:l,90,0,1,100',
  'fills:l,90,60,1,100,40,2,100',
  'fills:l,90,0,1,100,10,1,100,20,1,100,30,1,100,40,1,100,50,1,100,60,1,100',
  'fills:l,90,0,1,100,100,2',
  'fills:p,100;p,50',
  'fills:c,1,1;c,1,1;c,1,1;c,1,1;c,1,1',
  'fills:--c,1,100',
  'corners:8',
  'corners:8,8,8,2001',
  'corners:8,8,8,-1',
  'corners:8,8,8,-0',
  'sides:trbl',
  'sides:rt',
  'sides:tt',
  'sides:x',
  'sides:',
  'flip:vh',
  'crop:500,500,100',
  'crop:0,0,99',
  'crop:0,1001,100',
  'opacity:100',
  'opacity:040',
  'effects:d,-65,0,0,0,1,100',
  'effects:d,0,0,0,65,1,100',
  'effects:i,0,0,65,0,1,100',
  'effects:l,4;l,5',
  'effects:b,4;-b,5',
  'spacing:0',
  'spacing:-11',
  'spacing:51',
  'spacing:1.5',
  'case:UPPER',
  'valign:center',
  'lines:0',
  'lines:21',
  'opacity:40 opacity:40',
  'opacity:40 corners:8,8,0,0',
  'opacity:40  lines:2',
  ' opacity:40',
  'toString:1',
  'opacity',
].map((text) => ({ text, valid: isStyleMore(text), written: formatStyle(parseStyle(text)) }));

// The links among the words (docs/specs/one-simple-app.md, items 24 and 25): what each leads to, its words, how a
// text holds it, the words drawn
const LONG_ADDRESS = 'https://example.com/a/very/long/path/that/goes/on/and/on/until/it/is/cut';
const textLinks = [
  { name: 'a page', link: { kind: 'page', id: 12 }, text: 'The plan' },
  {
    name: 'an object whose id takes two digits',
    link: { kind: 'object', id: 5000 },
    text: 'Judge',
  },
  { name: 'a value deleted', link: { kind: 'value', id: 7, gone: true }, text: 'Mass = 3.31 kg' },
  {
    name: 'an address over words',
    link: { kind: 'web', id: 0, url: 'https://example.com/a' },
    text: 'the shop',
  },
  {
    name: 'an address alone, its scheme not shown',
    link: { kind: 'web', id: 0, url: 'https://www.example.com/' },
    text: 'https://www.example.com/',
  },
  {
    name: 'a long address, cut',
    link: { kind: 'web', id: 0, url: LONG_ADDRESS },
    text: LONG_ADDRESS,
  },
].map((one) => {
  const { id, ...to } = one.link;
  const written = writeLink(to, id, one.text);
  return { ...one, written, shown: linkWords(splitRuns(written)[0]) };
});

/**
 * FIXTURE_CASES
 *
 * Usage:  the cases of each fixture, by its file's name, as the contracts give them now.
 */
export const FIXTURE_CASES = {
  chunks,
  arrows,
  changes,
  titles,
  fold: folds,
  grids: [...grids, ...cells],
  layouts,
  'graph-layouts': graphCases,
  looks: lookCases,
  'rich-text': [...richTexts, ...unstable],
  'text-links': textLinks,
  faces: FACES,
  styles: styleCases,
  database: DATABASE_CASES,
};

// Written when run as a script, not when the test reads the cases; formatted as the repository is,
// so a run that changes no case changes no file
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const [name, cases] of Object.entries(FIXTURE_CASES)) {
    const file = fileURLToPath(new URL(`${name}.json`, FIXTURES));
    const options = (await prettier.resolveConfig(file)) ?? {};
    writeFileSync(
      file,
      await prettier.format(JSON.stringify(cases, null, 2), { ...options, filepath: file }),
    );
  }
}
