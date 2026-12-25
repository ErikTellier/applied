// The table of a selection's settings and of a page's (docs/specs/one-simple-app.md, "One table of
// settings"): every one the panels do not always show, with what finds it, what takes it, and when it is
// past its default. A setting added to a panel behind useShown is added here: settings.spec.tsx proves that
// each is reached from "Add a setting".
import { ARROW_TEXT_SIZE, ARROW_THICK, ARROW_THIN } from '@applied/contracts/arrow';
import { BORDER_HALVES, BORDER_THIN, BORDER_WIDTHS, TEXT_SIZES } from '@applied/contracts/brick';
import {
  gapOf,
  isGraphMode,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_NONE,
  LAYOUT_ROW,
  type Layout,
  lineGapOf,
  paddingsOf,
  unpackLayout,
} from '@applied/contracts/layout';
import {
  ALIGN_FRAME,
  JUSTIFY_START,
  type LayoutMore,
  parseMore,
} from '@applied/contracts/layout-more';
import { FIGURE_NONE, PILL_RADIUS } from '@applied/contracts/look';
import { ALL_SIDES } from '@applied/contracts/style-more';
import type { PageDef } from '@applied/contracts/database';
import type { PageSettings } from '../../api/notebook.js';
import type { SelectedLinks } from '../../board/board-play.js';
import { effectsEdit } from '../../board/effect-edits.js';
import { effectItems, presetItem, withKind } from '../../board/effect-list.js';
import type { EffectKind } from '../../board/effect-kinds.js';
import { DOT_FORM, SHAPE_FORMS } from '../../board/inspector-edits.js';
import type {
  ArrowInspectorState,
  Common,
  InspectorState,
  ShownInspector,
} from '../../board/inspector-state.js';
import { boardPaints, COLOR_ROW } from '../../board/palette-glsl.js';
import { FIRST_PRESET } from '../../board/shadow-edits.js';
import { rounds } from './corners.js';
import type { Setting } from './settings.js';
import type { InspectorActions } from './shared.js';

/** What the table reads of a selection: its state, what its presses call, its links in Play. */
export interface Selected {
  state: ShownInspector;
  actions: InspectorActions;
  links?: SelectedLinks | undefined;
}

type Test<S> = (state: S, of: Selected) => boolean;
type Entry = [name: string, words: string, control: string];

// Whether a value is past the one it starts with; the bricks that differ are, a value left out is not
const past = (value: Common<unknown>, start: unknown = 0): boolean =>
  value !== undefined && value !== start;

// What a small table's panel shows of the others' parts: its Layout; the rest is its own (table.tsx)
const TABLES_PARTS = new Set([
  'position',
  'bounds',
  'span',
  'alignSelf',
  'pins',
  'cells',
  'tables',
]);

// The settings of a part of the panel of bricks: they apply and are past their default together
const ofBricks = (
  part: string,
  entries: readonly Entry[],
  applies: Test<InspectorState>,
  used: Test<InspectorState>,
): Setting<Selected>[] =>
  entries.map(([name, words, control]) => ({
    part,
    name,
    words,
    control,
    applies: (of) =>
      !('kind' in of.state) &&
      (of.state.tables !== true || TABLES_PARTS.has(part)) &&
      applies(of.state, of),
    used: (of) => !('kind' in of.state) && used(of.state, of),
  }));

const ofArrows = (
  part: string,
  entries: readonly Entry[],
  applies: Test<ArrowInspectorState>,
  used: Test<ArrowInspectorState>,
): Setting<Selected>[] =>
  entries.map(([name, words, control]) => ({
    part,
    name,
    words,
    control,
    applies: (of) => 'kind' in of.state && of.state.kind === 'arrows' && applies(of.state, of),
    used: (of) => 'kind' in of.state && of.state.kind === 'arrows' && used(of.state, of),
  }));

const always = (): boolean => true;
const never = (): boolean => false;

const placed = (state: InspectorState): boolean => !state.strokes;
const filled = (state: InspectorState): boolean =>
  !state.strokes && !state.texts && !state.icons && !state.images;
const outlined = (state: InspectorState): boolean =>
  !state.strokes && !state.texts && !state.icons && !state.cards;
const written = (state: InspectorState): boolean =>
  !state.strokes && !state.icons && !state.images && !state.cards && !state.frames;
const cornered = (state: InspectorState): boolean => (state.boxes || state.frames) && rounds(state);
const slanted = (state: InspectorState): boolean =>
  state.boxes &&
  state.rectangles &&
  state.form !== DOT_FORM &&
  (typeof state.form === 'number'
    ? (SHAPE_FORMS[state.form]?.figure ?? FIGURE_NONE)
    : FIGURE_NONE) === FIGURE_NONE;

// Whether the fill was taken away, as FillSection reads it
const noFill = ({ opacity, looks }: InspectorState): boolean =>
  opacity !== undefined &&
  (looks?.fills === undefined || looks.fills === 'mixed'
    ? opacity === 0 && !(looks?.fills === 'mixed' && !looks.plain)
    : looks.fills.length === 0);

// Whether the fill is more than one colour seen whole
function richFill({ opacity, looks, picture }: InspectorState): boolean {
  if (opacity === undefined) {
    return false;
  }

  const fills = looks?.fills;

  if (fills === undefined || fills === 'mixed') {
    return opacity !== 100 || picture !== undefined || (fills === 'mixed' && !looks?.plain);
  }

  const [first] = fills;
  return (
    fills.length > 1 || first?.kind !== 'colour' || first.hidden === true || first.opacity !== 100
  );
}

// A frame's layout, and what it says past it; undefined for frames that differ or without one
function layoutOf(state: InspectorState): { layout: Layout; more: LayoutMore } | undefined {
  if (!state.frames || state.layout === 'mixed' || state.layoutMore === 'mixed') {
    return undefined;
  }

  const layout = unpackLayout(state.layout);
  return layout.mode === LAYOUT_NONE ? undefined : { layout, more: parseMore(state.layoutMore) };
}

const laid =
  (test: (layout: Layout, more: LayoutMore) => boolean): Test<InspectorState> =>
  (state) => {
    const held = layoutOf(state);
    return held !== undefined && test(held.layout, held.more);
  };

const inLine = ({ mode }: Layout): boolean => mode === LAYOUT_ROW || mode === LAYOUT_COLUMN;

const CORNER_PRESETS: readonly unknown[] = [0, 8, 16, PILL_RADIUS];
const ARROW_PRESETS: readonly unknown[] = [BORDER_WIDTHS[ARROW_THIN], BORDER_WIDTHS[ARROW_THICK]];

// The effects, each added in one choice over those there are
const effect = (name: string, words: string, kind: EffectKind): Setting<Selected> => ({
  name,
  words,
  part: 'effects',
  control: 'Add an effect',
  applies: ({ state }) =>
    !('kind' in state) &&
    !state.strokes &&
    state.tables !== true &&
    state.effects?.kinds.includes(kind) === true,
  used: ({ state }) => !('kind' in state) && !state.strokes && past(state.effects?.list.length),
  start: ({ state, actions }) => {
    if ('kind' in state || !state.effects || state.effects.list === 'mixed') {
      return;
    }

    const held = effectItems(state.effects.list, (paint) => boardPaints.rgba(COLOR_ROW, paint));

    if (!held.some((item) => item.kind === kind)) {
      const item = withKind(presetItem(FIRST_PRESET), kind, FIRST_PRESET);
      actions.onPainted?.(effectsEdit([...held, item]));
    }
  },
});

/** The settings of objects and arrows, in the order of their panels. */
export const SELECTION_SETTINGS: readonly Setting<Selected>[] = [
  // A small table's, always shown: a word typed goes to them
  ...ofBricks(
    'cells',
    [
      ['Cell fill', 'table colour color background paint row column', 'Cell fill'],
      ['Column alignment', 'table cells align left center right numbers', 'Align left'],
    ],
    (state) => state.cells !== undefined,
    always,
  ),
  ...ofBricks(
    'tables',
    [
      ['Text size', 'table cells font bigger smaller', 'Text size'],
      ['Text colour', 'table cells color words', 'Text'],
      ['Lines colour', 'table color grid border outline stroke', 'Lines'],
    ],
    (state) => state.tables === true,
    always,
  ),
  ...ofBricks(
    'position',
    [['Position', 'x y place coordinates left top move where', 'X']],
    placed,
    never,
  ),
  ...ofBricks(
    'position',
    [['Absolute position', 'free float apart outside layout ignore', 'Absolute position']],
    (state) => state.absolute !== undefined,
    (state) => past(state.absolute, false),
  ),
  ...ofBricks(
    'bounds',
    [
      ['Least and largest width', 'min max minimum maximum bounds limit size', 'Least width'],
      ['Least and largest height', 'min max minimum maximum bounds limit size', 'Least height'],
    ],
    (state) => state.child !== undefined,
    ({ child }) =>
      child !== undefined &&
      [child.minWidth, child.maxWidth, child.minHeight, child.maxHeight].some((side) => past(side)),
  ),
  ...ofBricks(
    'span',
    [['Cells taken', 'span grid columns rows merge', 'Columns taken']],
    ({ child }) => child?.spanColumns !== undefined && child.spanRows !== undefined,
    ({ child }) => past(child?.spanColumns, 1) || past(child?.spanRows, 1),
  ),
  ...ofBricks(
    'alignSelf',
    [['Alignment in its frame', 'align self stretch start middle end', 'As the frame says']],
    ({ child }) => child?.align !== undefined,
    ({ child }) => past(child?.align, ALIGN_FRAME),
  ),
  ...ofBricks(
    'pins',
    [['Pins', 'constraints anchor resize frame edges follow left right scale', 'Pin left']],
    (state) => state.pinAcross !== undefined && state.pinDown !== undefined,
    (state) => past(state.pinAcross, 'start') || past(state.pinDown, 'start'),
  ),
  ...ofBricks(
    'angle',
    [['Angle', 'rotate rotation turn degrees tilt quarter', 'Angle']],
    (state) => !state.strokes && !state.frames,
    (state) => past(state.angle),
  ),
  ...ofBricks(
    'radius',
    [
      ['Corner radius', 'round rounded corners border', 'Corners'],
      ['Corners one by one', 'round rounded radius each apart', 'Corners one by one'],
    ],
    cornered,
    (state) => state.looks?.apart === true || !CORNER_PRESETS.includes(state.radius),
  ),
  ...ofBricks(
    'clip',
    [['Clip content', 'crop cut overflow hidden mask', 'Clip content']],
    (state) => state.clip !== undefined,
    (state) => past(state.clip, false),
  ),
  ...ofBricks(
    'opacity',
    [['Opacity', 'transparent transparency see through alpha fade', 'Opacity']],
    (state) => !state.strokes && !state.texts && state.looks !== undefined,
    (state) => past(state.looks?.opacity, 100),
  ),
  ...ofBricks(
    'flip',
    [['Flip', 'mirror reverse turn over horizontal vertical', 'Flip left to right']],
    (state) => !state.strokes && state.looks?.flip !== undefined,
    (state) => past(state.looks?.flip),
  ),
  ...ofBricks(
    'slant',
    [
      ['Slant', 'skew lean parallelogram italic shape', 'Slant'],
      ['Points', 'hexagon arrow sharp sides shape', 'Points'],
    ],
    slanted,
    (state) => past(state.slant) || past(state.points),
  ),
  ...ofBricks(
    'padSides',
    [['Padding by side', 'margin inside space left right top bottom', 'Padding left']],
    laid(always),
    laid((layout, more) => {
      const { left, right, top, bottom } = paddingsOf(layout, more);
      return left !== right || left !== top || left !== bottom;
    }),
  ),
  ...ofBricks(
    'distribute',
    [
      [
        'Distribute the children',
        'justify pack space between start end middle',
        'Pack at the start',
      ],
      ['Wrap', 'several lines flow break line gap', 'Wrap'],
    ],
    laid(inLine),
    laid((_, more) => past(more.justify ?? JUSTIFY_START, JUSTIFY_START) || more.wrap === true),
  ),
  ...ofBricks(
    'lineGap',
    [['Line gap', 'space between rows', 'Line gap']],
    laid(({ mode }) => mode === LAYOUT_GRID),
    laid((layout, more) => lineGapOf(layout, more) !== gapOf(layout, more)),
  ),
  ...ofBricks(
    'tracks',
    [['Widths of the columns', 'track grid one by one fixed shared hug', 'Columns, one by one']],
    laid(({ mode }) => mode === LAYOUT_GRID),
    laid((_, more) => (more.tracks?.length ?? 0) > 0),
  ),
  ...ofBricks(
    'children',
    [['Alignment of the children', 'align items stretch start middle end', 'Stretch']],
    laid(({ mode }) => !isGraphMode(mode)),
    laid(({ children }) => children !== 0),
  ),
  ...ofBricks(
    'fill',
    [['Fill', 'colour color background paint inside', 'Add a fill']],
    (state) => filled(state) && noFill(state),
    never,
  ).map((one) => ({
    ...one,
    start: ({ actions }: Selected) => {
      actions.onEdit('lookOpacity', 100);
    },
  })),
  ...ofBricks(
    'fillMore',
    [
      ['Fill opacity', 'transparent transparency see through alpha', 'Fill opacity'],
      ['Gradient', 'fill colour color shade linear radial', 'Fill'],
      ['Several fills', 'layers add second colour color hide', 'Add a fill'],
    ],
    (state) => filled(state) && state.opacity !== undefined && !noFill(state),
    (state) => filled(state) && !noFill(state) && richFill(state),
  ),
  ...ofBricks(
    'fillMore',
    [['Picture as a fill', 'image photo background texture', 'Fill']],
    (state) => state.boxes && !noFill(state),
    never,
  ),
  ...ofBricks(
    'fillMore',
    [['Fill colour code', 'hex hexadecimal colour color exact', 'Fill']],
    (state) => filled(state) && !noFill(state),
    never,
  ),
  ...ofBricks(
    'colourCode',
    [['Colour code', 'hex hexadecimal color exact', 'Colour']],
    (state) => state.icons || state.strokes,
    never,
  ),
  ...ofBricks(
    'stroke',
    [['Stroke', 'border outline line edge contour', 'Add a stroke']],
    (state) => outlined(state) && state.borderWidth === 0,
    never,
  ).map((one) => ({
    ...one,
    start: ({ actions }: Selected) => {
      actions.onEdit('borderWidth', BORDER_HALVES[BORDER_THIN] / 2);
    },
  })),
  ...ofBricks(
    'strokeWidth',
    [['Stroke width', 'border outline line thick thin weight thickness', 'Stroke width']],
    (state) => outlined(state) && state.borderWidth !== 0,
    (state) => past(state.borderWidth, BORDER_HALVES[BORDER_THIN] / 2),
  ),
  ...ofBricks(
    'strokeCode',
    [['Stroke colour code', 'border outline line hex hexadecimal color', 'Stroke colour']],
    (state) => outlined(state) && state.borderWidth !== 0,
    never,
  ),
  ...ofBricks(
    'strokeSides',
    [['Stroke sides', 'border outline line top bottom left right one', 'Top side']],
    (state) => outlined(state) && state.borderWidth !== 0 && state.looks?.sides !== undefined,
    (state) => past(state.looks?.sides, ALL_SIDES),
  ),
  effect('Shadow', 'drop effect depth elevation', 'drop'),
  effect('Inner shadow', 'effect depth inset hollow', 'inner'),
  effect('Blur', 'layer effect soft fuzzy', 'layer'),
  effect('Background blur', 'effect glass frosted behind', 'background'),
  ...ofBricks(
    'font',
    [
      ['Font', 'family typeface text letters handwriting serif', 'Font'],
      ['Weight', 'bold semibold medium regular text font', 'Weight'],
    ],
    written,
    (state) => past(state.fontFamily) || past(state.fontWeight),
  ),
  ...ofBricks(
    'lineHeight',
    [['Line height', 'text spacing leading interline', 'Line height']],
    written,
    (state) => past(state.lineHeight),
  ),
  ...ofBricks(
    'textCode',
    [['Text colour code', 'hex hexadecimal color exact', 'Text colour']],
    written,
    never,
  ),
  ...ofBricks(
    'underline',
    [
      ['Underline', 'text line under', 'Underline'],
      ['Strike through', 'text crossed barred done', 'Strike through'],
    ],
    (state) => written(state) && state.lineStyles !== undefined,
    ({ lineStyles }) => lineStyles?.underline === true || lineStyles?.strike === true,
  ),
  // Always in the panel, as is the link: found here too, by the words one would use
  ...ofBricks(
    'lines',
    [
      ['Checkboxes', 'text list task todo tick square done', 'Checkboxes'],
      ['Numbered list', 'text numbers ordered steps lines', 'Numbers'],
      ['Bullets', 'text list points dash lines', 'Bullets'],
    ],
    (state) => written(state) && state.lineStyles !== undefined,
    always,
  ),
  ...ofBricks(
    'copyLink',
    [['Copy the link', 'address url share object text', 'Copy the link']],
    (state, { actions }) => state.count === 1 && actions.onCopyLink !== undefined,
    always,
  ).map((one) => ({
    ...one,
    start: ({ actions }: Selected) => {
      actions.onCopyLink?.();
    },
  })),
  ...ofBricks(
    'lettering',
    [
      ['Letter spacing', 'text tracking kerning wide', 'Letter spacing'],
      ['Capitals', 'text case uppercase lowercase title', 'As typed'],
      ['Lines at most', 'text cut ellipsis clamp truncate', 'Lines at most'],
      ['Text at the top or the bottom', 'vertical align middle place', 'Align top'],
    ],
    (state, { actions }) =>
      written(state) && state.lettering !== undefined && actions.onStyle !== undefined,
    ({ lettering }) =>
      lettering !== undefined &&
      (past(lettering.spacing) ||
        past(lettering.case, 'typed') ||
        past(lettering.vertical, 'middle') ||
        past(lettering.lines)),
  ),
  ...ofBricks(
    'title',
    [['Title', 'text name font weight size colour color of the frame', 'Font']],
    (state) => state.frames,
    (state) =>
      past(state.fontFamily) ||
      past(state.fontWeight) ||
      past(state.textColor) ||
      past(state.textPx, TEXT_SIZES[1]),
  ),
  ...ofBricks(
    'crop',
    [['Crop', 'cut trim picture image reframe', 'Crop the picture']],
    (state, { actions }) =>
      state.images && state.looks?.crop === 'yes' && actions.onCrop !== undefined,
    never,
  ),
  ...ofArrows(
    'autoRoute',
    [['Auto route', 'path reset straighten redraw router', 'Auto route']],
    always,
    (state) => state.shaped,
  ),
  ...ofArrows(
    'colourCode',
    [['Colour code', 'hex hexadecimal color opacity exact', 'Colour']],
    always,
    never,
  ),
  ...ofArrows(
    'arrowWidth',
    [['Exact stroke width', 'line thick thin weight thickness', 'Stroke width']],
    always,
    (state) => !ARROW_PRESETS.includes(state.width),
  ),
  ...ofArrows('label', [['Label size', 'text font words', 'Label size']], always, (state) =>
    past(state.textPx, TEXT_SIZES[ARROW_TEXT_SIZE]),
  ),
  ...ofArrows(
    'follows',
    [['Free end follows', 'move with its brick anchored carried', 'Follows its brick']],
    (state) => state.follows !== undefined,
    (state) => past(state.follows ?? false, false),
  ),
  ...(
    [
      ['Link to a screen', 'press click go prototype navigate page transition', 'On press'],
      ['Link on hover', 'mouse over prototype overlay', 'On hover'],
    ] as const
  ).map(([name, words, control]): Setting<Selected> => ({
    name,
    words: `${words} play`,
    part: 'link',
    control,
    applies: ({ links }) => links !== undefined,
    used: ({ links }) =>
      links !== undefined &&
      (links.press !== undefined || links.hover !== undefined || links.first),
  })),
  {
    name: 'First screen',
    words: 'start prototype play home',
    part: 'link',
    control: 'First screen',
    applies: ({ links }) => links?.frame === true,
    used: never,
  },
  {
    name: 'Names of the colours',
    words: 'color variable token count used how many',
    part: 'colourNames',
    control: '',
    applies: ({ state }) => !('kind' in state && state.kind === 'pencil'),
    used: never,
  },
  {
    name: 'Scroll',
    words: 'play prototype overflow up down across',
    part: 'scroll',
    control: 'Scroll in Play',
    applies: ({ links }) => links?.scroll !== undefined,
    used: ({ links }) => past(links?.scroll, 'none'),
  },
  {
    name: 'Fixed while its frame scrolls',
    words: 'sticky stay play prototype header',
    part: 'stay',
    control: 'While its frame scrolls',
    applies: ({ links }) => links?.stay !== undefined,
    used: ({ links }) => past(links?.stay, 'none'),
  },
];

/** What the table reads of a page: its settings, and what it holds. */
export interface PageAbout {
  settings: PageSettings;
  frames: number;
  /** What a database page holds that is no block, undefined on another page. */
  database?: PageDef | undefined;
}

// What a database page holds that is no block: shown once there is one
const ofDatabase = (
  part: 'roles' | 'functions' | 'schemas' | 'extensions',
  name: string,
  words: string,
  control: string,
): Setting<PageAbout> => ({
  name,
  words,
  part,
  control,
  applies: ({ database }) => database !== undefined,
  used: ({ database }) => (database?.[part].length ?? 0) > 0,
});

/** The settings of a page. */
export const PAGE_SETTINGS: readonly Setting<PageAbout>[] = [
  {
    name: 'Scale',
    words: 'millimetre mm units size real',
    part: 'scale',
    control: 'Board units in 1 mm',
    applies: always,
    used: ({ settings }) => settings.mm !== 1,
  },
  {
    name: 'Text styles',
    words: 'font typography heading',
    part: 'textStyles',
    control: 'Add a text style',
    applies: always,
    used: ({ settings }) => settings.textStyles.length > 0,
  },
  {
    name: 'Names of the colours',
    words: 'color palette used count variables tokens',
    part: 'colourNames',
    control: 'Add a colour',
    applies: always,
    used: never,
  },
  ofDatabase('roles', 'Role', 'roles user who access security', 'Add a role'),
  ofDatabase('functions', 'Function', 'functions procedure trigger code', 'Add a function'),
  ofDatabase('schemas', 'Rights on the schemas', 'schema namespace access grant', ''),
  ofDatabase('extensions', 'Extension', 'extensions postgis uuid plugin', 'Add an extension'),
  {
    name: 'What agents may do',
    words: 'mcp ai read write claude',
    part: 'agents',
    control: '',
    applies: always,
    used: never,
  },
  {
    name: 'Frames of the page',
    words: 'screens list go zoom',
    part: 'frames',
    control: '1',
    applies: ({ frames }) => frames > 0,
    used: never,
  },
  {
    name: 'Objects and links',
    words: 'count number how many holds facts',
    part: 'facts',
    control: '',
    applies: always,
    used: never,
  },
];
