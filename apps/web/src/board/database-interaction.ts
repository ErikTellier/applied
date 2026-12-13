// A Database page's interaction (docs/specs/database-editor.md, items 7 to 16 and 22): a table,
// an enum and a group are one brick each, and this is what the engine does with them on that
// page. The Table and Enum tools place one brick whose text is its definition; a click on a row
// of the selected table selects that column; the keys (Enter, Delete, Alt+↑ ↓, K N U, Tab, the
// arrows) edit the definitions; "+" adds a column and a row dragged within its table reorders it;
// the header's name is written in place; deletes, copies and groups keep the definitions and the
// relations whole. It is also the `DatabaseEditing` the side panel reads and calls.
//
// Every edit is one `apply` of the brick's text, width and height (sizes from `tableSize` and
// `enumSize`), so undo, redo, saving and the live layer work as for any brick. The engine gives
// it the board through `DatabaseHost`; what it computes alone (sizes, names, directions, groups'
// boxes, cardinalities) is exported pure, for the tests.
import {
  BORDER_NONE,
  BORDER_THIN,
  COLOR_INK,
  ORDER_TOP,
  SHAPE_FRAME,
  SHAPE_RECTANGLE,
  ALIGN_LEFT,
} from '@applied/contracts/brick';
import { HEAD_MANY, HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY } from '@applied/contracts/arrow';
import { endOfHead, headOf } from '../diagrams/relation-ends.js';
import type { BrickFields } from '@applied/contracts/change';
import {
  addColumn,
  moveColumns,
  moveColumnTo,
  newTableDef,
  readEnum,
  endMinimum,
  pairsOf,
  readRelation,
  readTable,
  removeColumns,
  updateColumn,
  writeEnum,
  writeRelation,
  writeTable,
  type DatabaseEditing,
  type Detail,
  type DatabaseSelection,
  type EnumDef,
  type RelationDef,
  type TableDef,
} from '../diagrams/database-model.js';
import {
  addViewColumn,
  fullName,
  moveViewColumnTo,
  moveViewColumns,
  newViewDef,
  readView,
  readViewLink,
  refreshReadNames,
  removeViewColumns,
  resolveName,
  splitName,
  inSchema,
  writeView,
  type NamedObject,
  type ViewDef,
} from '../diagrams/database-views.js';
import {
  ROLE_VIEW,
  ROLE_VIEW_READ,
  readLinkArrow,
  viewOfText,
} from '../diagrams/database-view-links.js';
import {
  BLOCK_BORDER,
  BLOCK_FONTS,
  BLOCK_HEADER,
  BODY_PADDING_X,
  CELL_GAP,
  HEADER_ICON,
  HEADER_PADDING_LEFT,
  HEADER_PADDING_RIGHT,
  ROW_GAP,
  ROW_HEIGHT,
  enumSize,
  rowAt,
  detailOf,
  rowTop,
  shownColumns,
  tableSize,
  viewSize,
  type BlockTextMeasure,
} from '../diagrams/database-layout.js';
import { arrangedTables } from '../diagrams/database-edits.js';
import {
  addCheck,
  addIndex,
  checksOf,
  indexesOf,
  removeCheck,
  removeIndex,
} from '../diagrams/database-indexes.js';
import { FOOTER_HEIGHT, FOOTER_PADDING_Y, FOOTER_ROW } from '../diagrams/database-layout.js';
import { blockLayout, type FooterLine } from './table-blocks.js';
import {
  newRoutineDef,
  newSequenceDef,
  readRoutine,
  readSequence,
  ROLE_ROUTINE,
  ROLE_SEQUENCE,
  writeRoutine,
  writeSequence,
  type RoutineDef,
  type SequenceDef,
} from '../diagrams/database-routines.js';
import { routineSize, sequenceSize } from '../diagrams/database-routines-layout.js';
import type { PartFocus } from '../diagrams/database-model.js';
import {
  ownedSequences,
  ownersFollowing,
  renameFollowing,
  routineBrick,
  sequenceBrick,
} from './database-routines-interaction.js';
import { withoutKey } from '../diagrams/database-model-pages.js';
import type { EditChange } from './board-editor.js';
import { isArrowKey, type PageArrow } from './arrows.js';
import type { Rect } from './rect.js';
import { FACE_BOLD } from './text-faces.js';
import type { Measure } from './text-layout.js';

/** The roles of a Database page's objects (diagrams/database.ts): a table, a relation, a group,
 * an enum. The roles of the old row bricks (2, 3 and 7) are retired. */
export const ROLE_TABLE = 1;
export const ROLE_RELATION = 4;
export const ROLE_GROUP = 5;
export const ROLE_ENUM = 6;
export { ROLE_VIEW, ROLE_VIEW_READ };

/** The colours a table, an enum and a group are made with: Blue, Green and Purple. */
export const TABLE_COLOR = 2;
export const ENUM_COLOR = 3;
export const GROUP_COLOR = 7;
/** A view's colour when made: Orange (docs/specs/database-schemas-views.md). */
export const VIEW_COLOR = 5;

// The roles a block of rows is: a table or a view
const ROWED = [ROLE_TABLE, ROLE_VIEW];
// The roles of the page's blocks: tables, enums and views, sequences and routines
const BLOCKS = [ROLE_TABLE, ROLE_ENUM, ROLE_VIEW, ROLE_SEQUENCE, ROLE_ROUTINE];

/** The room a group keeps around its tables, and above them for its tab. */
export const GROUP_MARGIN = 24;
export const GROUP_TITLE_ROOM = 28;

/** How far right of a table Tab places the next one (workbench's 80). */
export const TAB_GAP = 80;

/** The zoom from which a table's footer unfolds (docs/specs/database-indexes.md, item 14). */
export const SHEET_MIN_SCALE = 0.5;

/** The "+" under a table: its diameter, and how far a press reaches it, in CSS pixels. */
export const PLUS_PX = 18;
export const PLUS_REACH_PX = 12;

// How far a press moves before a row is dragged, in CSS pixels
const DRAG_PX = 3;

// The keys of a column's switches (docs/specs/database-editor.md, item 13)
const FLAG_KEYS: Readonly<Record<string, 'pk' | 'notNull' | 'unique' | undefined>> = {
  k: 'pk',
  n: 'notNull',
  u: 'unique',
};

// A letter that starts a table's name (workbench's test): a letter or an underscore
const NAME_LETTER = /^[\p{L}_]$/u;

/**
 * blockMeasureOf
 *
 * Args:    measure: the board font's widths at a size of 1, in a face, once loaded
 * Returns: the blocks' measure (database-layout.ts): each text at its font's size, the header and
 *          the flags bold; before the font is loaded, an estimate of 0.56 em a character, so a
 *          table made at once still gets a size the next edit corrects
 * Purpose: the one place the interaction measures; the drawing's own measure can take its place
 */
export function blockMeasureOf(measure: Measure | undefined): BlockTextMeasure {
  return (text, font) => {
    const { size, weight } = BLOCK_FONTS[font];

    if (!measure) {
      return Array.from(text).length * size * 0.56;
    }

    return measure(text, weight >= 500 ? FACE_BOLD : 0) * size;
  };
}

// The fields every object brick starts from
const blockBase = (role: number): BrickFields => ({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  fill: 0,
  color: COLOR_INK,
  border: BORDER_NONE,
  dashed: false,
  text: '',
  textSize: 0,
  align: ALIGN_LEFT,
  shape: SHAPE_RECTANGLE,
  handSized: true,
  points: '',
  order: ORDER_TOP,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  role,
});

/**
 * tableBrick
 *
 * Args:    table: a definition; x, y: its top-left corner; measure: the blocks' measure;
 *          color: its colour's index
 * Returns: the one brick a table is: role 1, a rectangle sized by its definition (never by hand
 *          on the board: `handSized`, so its text never grows it), its text the definition
 */
export function tableBrick(
  table: TableDef,
  x: number,
  y: number,
  measure: BlockTextMeasure,
  color = TABLE_COLOR,
): BrickFields {
  const size = tableSize(table, measure);
  return { ...blockBase(ROLE_TABLE), x, y, ...size, color, text: writeTable(table) };
}

/**
 * enumBrick
 *
 * Args:    enumeration: a definition; x, y: its top-left corner; measure; color
 * Returns: the one brick an enum is: role 6, sized by its values
 */
export function enumBrick(
  enumeration: EnumDef,
  x: number,
  y: number,
  measure: BlockTextMeasure,
  color = ENUM_COLOR,
): BrickFields {
  const size = enumSize(enumeration, measure);
  return {
    ...blockBase(ROLE_ENUM),
    x,
    y,
    ...size,
    color,
    text: writeEnum(enumeration),
  };
}

/**
 * viewBrick
 *
 * Args:    view: a definition; x, y: its top-left corner; measure; color
 * Returns: the one brick a view is: role 8, sized by its columns
 */
export function viewBrick(
  view: ViewDef,
  x: number,
  y: number,
  measure: BlockTextMeasure,
  color = VIEW_COLOR,
): BrickFields {
  const size = viewSize(view, measure);
  return { ...blockBase(ROLE_VIEW), x, y, ...size, color, text: writeView(view) };
}

/**
 * groupBox
 *
 * Args:    around: the boxes of a group's tables
 * Returns: the group's box: around them with a margin of 24, and 28 more above for its tab
 */
export function groupBox(
  around: readonly { x: number; y: number; width: number; height: number }[],
): { x: number; y: number; width: number; height: number } {
  const left = Math.min(...around.map((box) => box.x)) - GROUP_MARGIN;
  const top = Math.min(...around.map((box) => box.y)) - GROUP_MARGIN - GROUP_TITLE_ROOM;
  const right = Math.max(...around.map((box) => box.x + box.width)) + GROUP_MARGIN;
  const bottom = Math.max(...around.map((box) => box.y + box.height)) + GROUP_MARGIN;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * groupBrick
 *
 * Args:    around: its tables' boxes; name: its name; order: its stacking order (under them)
 * Returns: a group: a tinted frame around its tables, its text its name (drawn in its tab)
 */
export function groupBrick(
  around: readonly { x: number; y: number; width: number; height: number }[],
  name: string,
  order: number,
): BrickFields {
  return {
    ...blockBase(ROLE_GROUP),
    ...groupBox(around),
    shape: SHAPE_FRAME,
    fill: GROUP_COLOR,
    color: GROUP_COLOR,
    border: BORDER_THIN,
    text: name,
    textSize: 1,
    order,
  };
}

/**
 * freeName
 *
 * Args:    taken: the names in use; stem: a new object's stem (`table`, `enum`)
 * Returns: `<stem>_<n>`, the first n from 1 not taken
 */
export function freeName(taken: ReadonlySet<string>, stem: string): string {
  for (let n = 1; ; n += 1) {
    const name = `${stem}_${String(n)}`;

    if (!taken.has(name)) {
      return name;
    }
  }
}

/**
 * copyName
 *
 * Args:    taken: the names in use; name: a copied table's
 * Returns: its name when free, else `<name>_2`, `<name>_3`… the first free (item 10)
 */
export function copyName(taken: ReadonlySet<string>, name: string): string {
  if (!taken.has(name)) {
    return name;
  }

  for (let n = 2; ; n += 1) {
    const next = `${name}_${String(n)}`;

    if (!taken.has(next)) {
      return next;
    }
  }
}

/** A box on the board, in board units. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A direction the arrow keys select toward. */
export type Way = 'left' | 'right' | 'up' | 'down';

/**
 * towards
 *
 * Args:    boxes: the page's tables' boxes, by key; from: the table selected; way: an arrow key's
 * Returns: the table nearest in that direction, within a cone of 1.5 across for 1 along, the
 *          nearer along and the nearer across winning (workbench's `towards`); undefined for none
 */
export function towards(
  boxes: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
  from: string,
  way: Way,
): string | undefined {
  const start = boxes.get(from);

  if (!start) {
    return undefined;
  }

  const cx = start.x + start.width / 2;
  const cy = start.y + start.height / 2;
  let best: { key: string; score: number } | undefined;

  for (const [key, box] of boxes) {
    if (key === from) {
      continue;
    }

    const dx = box.x + box.width / 2 - cx;
    const dy = box.y + box.height / 2 - cy;
    const along = way === 'left' ? -dx : way === 'right' ? dx : way === 'up' ? -dy : dy;
    const across = way === 'left' || way === 'right' ? Math.abs(dy) : Math.abs(dx);

    if (along <= 0 || across > along * 1.5) {
      continue;
    }

    const score = along + across * 2;

    if (!best || score < best.score) {
      best = { key, score };
    }
  }

  return best?.key;
}

const MANY_HEADS: readonly number[] = [HEAD_MANY, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY];

/**
 * cardinalityOf
 *
 * Args:    startHead, endHead: a relation's heads
 * Returns: its cardinality as workbench writes it, the start's side first: `N:1` for many to
 *          one, `1:1`, `1:N`, `N:N`
 */
export function cardinalityOf(startHead: number, endHead: number): string {
  const side = (head: number): string => (MANY_HEADS.includes(head) ? 'N' : '1');
  return `${side(startHead)}:${side(endHead)}`;
}

/**
 * headsOf
 *
 * Args:    cardinality: `1:1`, `1:N`, `N:1` or `N:N`
 * Returns: the heads that say it (one: HEAD_ONE, many: HEAD_ONE_OR_MANY); undefined for another
 *          text
 */
export function headsOf(cardinality: string): { startHead: number; endHead: number } | undefined {
  const match = /^([1N]):([1N])$/.exec(cardinality);

  if (!match) {
    return undefined;
  }

  const head = (side: string | undefined): number => (side === 'N' ? HEAD_ONE_OR_MANY : HEAD_ONE);
  return { startHead: head(match[1]), endHead: head(match[2]) };
}

/**
 * dropIndex
 *
 * Args:    y: the pointer's height from the table's top; count: its columns
 * Returns: where a row dropped there goes among the rows, 0 to count: before the row whose
 *          middle is under the pointer
 */
export function dropIndex(y: number, count: number): number {
  const inBody = y - rowTop(0);
  const index = Math.round(inBody / (ROW_HEIGHT + ROW_GAP));
  return Math.max(0, Math.min(count, index));
}

/**
 * DatabaseGroups
 *
 * Usage:  a Database page's groups as the side panel reads and edits them (the panel's
 * DatabaseActions, docs/specs/database-editor.md, items 12 and 16), by the bricks' live keys.
 */
export interface DatabaseGroups {
  groups: () => { key: string; name: string }[];
  groupOf: (table: string) => string | undefined;
  groupName: (group: string) => string;
  groupTables: (group: string) => string[];
  renameGroup: (group: string, name: string) => void;
  ungroup: (group: string) => void;
  joinGroup: (table: string, group: string | null) => void;
  arrangeGroup: (group: string) => void;
}

// Whether a box lies wholly inside a group's
function holdsBox(
  group: { x: number; y: number; width: number; height: number },
  box: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    box.x >= group.x &&
    box.y >= group.y &&
    box.x + box.width <= group.x + group.width &&
    box.y + box.height <= group.y + group.height
  );
}

/**
 * fittedGroups
 *
 * Args:    groups: the page's groups' boxes by key; before: the tables' boxes before a change;
 *          after: the tables' boxes once changed (those moved, grown or added); gone: the tables
 *          deleted
 * Returns: each group's new box, for those that change: a table is in the group its box was
 *          wholly inside before, or, moved, the one its centre lands in (a table dropped on a
 *          group joins it, dragged out leaves it); a group's box fits its tables again, and keeps
 *          its box when it has none left (item 16)
 */
export function fittedGroups(
  groups: ReadonlyMap<string, Rect>,
  before: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
  after: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
  gone: ReadonlySet<string> = new Set(),
): Map<string, { x: number; y: number; width: number; height: number }> {
  const holds = (group: Rect, box: { x: number; y: number; width: number; height: number }) =>
    box.x >= group.minX &&
    box.y >= group.minY &&
    box.x + box.width <= group.maxX &&
    box.y + box.height <= group.maxY;
  const centreIn = (group: Rect, box: { x: number; y: number; width: number; height: number }) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    return cx >= group.minX && cy >= group.minY && cx <= group.maxX && cy <= group.maxY;
  };
  // Each table's group before, then after the change
  const groupOf = (box: { x: number; y: number; width: number; height: number }) =>
    [...groups].find(([, group]) => holds(group, box))?.[0];
  const members = new Map<string, { x: number; y: number; width: number; height: number }[]>();
  const touched = new Set<string>();

  for (const [table, box] of before) {
    const was = groupOf(box);
    const now = after.get(table);
    const moved = now !== undefined && (now.x !== box.x || now.y !== box.y);
    let into = was;

    if (gone.has(table)) {
      into = undefined;
    } else if (moved) {
      // Where it lands: the group its centre is in; a table moved within its group stays
      into = [...groups].find(([, group]) => centreIn(group, now))?.[0];
    }

    if (was !== undefined && (was !== into || now !== undefined)) {
      touched.add(was);
    }

    if (into !== undefined) {
      touched.add(into);
      members.set(into, [...(members.get(into) ?? []), now ?? box]);
    }
  }

  // A table added (in `after` alone) joins the group its centre lands in
  for (const [table, box] of after) {
    if (!before.has(table)) {
      const into = [...groups].find(([, group]) => centreIn(group, box))?.[0];

      if (into !== undefined) {
        touched.add(into);
        members.set(into, [...(members.get(into) ?? []), box]);
      }
    }
  }

  const fitted = new Map<string, { x: number; y: number; width: number; height: number }>();

  for (const key of touched) {
    const group = groups.get(key);
    const own = members.get(key) ?? [];

    if (!group || own.length === 0) {
      continue;
    }

    const box = groupBox(own);

    if (
      Math.abs(box.x - group.minX) > 0.01 ||
      Math.abs(box.y - group.minY) > 0.01 ||
      Math.abs(box.x + box.width - group.maxX) > 0.01 ||
      Math.abs(box.y + box.height - group.maxY) > 0.01
    ) {
      fitted.set(key, box);
    }
  }

  return fitted;
}

/**
 * DatabaseHost
 *
 * Usage:  the board as the interaction reads and changes it (the engine implements it): bricks
 * and arrows by key, the page's bricks, one step of changes, the selection, the font's widths.
 */
export interface DatabaseHost {
  /** Whether the page shown is a Database page and the Select tool is on. */
  active: () => boolean;
  /** Whether the page shown is a Database page. */
  page: () => boolean;
  fieldsOf: (key: string) => BrickFields | undefined;
  arrowOf: (key: string) => PageArrow | undefined;
  /** The page's bricks' keys (its region). */
  bricks: () => string[];
  /** The bricks whose box holds a board point, or is within a few units of it. */
  bricksNear: (x: number, y: number) => string[];
  /** The arrows with an end on a brick. */
  anchoredTo: (key: string) => string[];
  /** The key a brick created here goes by once saved, else undefined. */
  renamed: (key: string) => string | undefined;
  /** One step of the history; false when refused (out of the board's extent). */
  apply: (changes: EditChange[]) => boolean;
  nextRef: () => string;
  /** The board font's widths, undefined while loading. */
  measure: () => Measure | undefined;
  selected: () => ReadonlySet<string>;
  selectOnly: (keys: string[]) => void;
  /** Whether a gesture or a text is under way (keys then go elsewhere). */
  busy: () => boolean;
  /** The order under the page's bricks, for a group made. */
  bottomOrder: () => number;
  /** A board point on the screen, in CSS pixels from the canvas's corner, and the view's zoom. */
  toScreen: (x: number, y: number) => { x: number; y: number };
  scale: () => number;
  /** A brick's id as a change names it. */
  editId: (key: string) => number | string;
  arrowId: (key: string) => number | string;
  /** The view brought to a box when it is out of it. */
  reveal: (box: { x: number; y: number; width: number; height: number }) => void;
  /** The group's frame title opened for writing (a group's name, item 16). */
  openTitle: (key: string) => void;
  /**
   * The model's objects that are not on this page (docs/specs/database-model-pages.md, item 15):
   * their names, taken as the page's own, and their enums, offered by the Type list.
   */
  modelNames?: () => string[];
  modelEnums?: () => { key: string; name: string; values: string[] }[];
  /**
   * What deleting tables and enums (their definitions' texts) does to their model (item 11):
   * undefined when nothing beyond this page; `pageOnly` on a view (Remove from page); else the
   * keys deleted from the model's other pages, and what to ask first.
   */
  modelDelete?: (texts: string[], fromModel: boolean) => ModelDelete | undefined;
  /** A question asked before a delete from the model; `yes` called once answered so. */
  confirm?: (message: string, yes: () => void) => void;
  /** The keys of objects deleted from this page, to delete from the model's other pages. */
  removedFromModel?: (keys: number[]) => void;
}

/**
 * ModelDelete
 *
 * Usage:  what a delete of tables and enums does beyond the page (docs/specs/database-model-
 * pages.md, item 11): on a view, removes them from it only (`pageOnly`: the model keeps them, an
 * enum's columns keep their type); else deletes their copies elsewhere (`keys`), once `ask` is
 * answered.
 */
export interface ModelDelete {
  pageOnly: boolean;
  keys: number[];
  ask?: string;
}

/**
 * DatabaseDecor
 *
 * Usage:  what the overlay draws for the interaction, in board units: the selected columns' rows
 * (tinted), the row under the pointer, the "+" under a table (its centre), the line where a row
 * dragged would go. The drawing (board-blocks.ts) may take the rows over.
 */
export interface DatabaseDecor {
  selected: { x: number; y: number; width: number; height: number }[];
  hovered: { x: number; y: number; width: number; height: number } | undefined;
  plus: { x: number; y: number } | undefined;
  line: { x0: number; x1: number; y: number } | undefined;
  /** A table's unfolded footer (docs/specs/database-indexes.md, item 12), while it shows. */
  sheet?: DatabaseSheet;
}

/**
 * DatabaseSheet
 *
 * Usage:  a table's footer unfolded: its box on the board (hung under the card, whose folded
 *         line stays as its title), its lines' left edge from the box's (`rowX`), its first line's top, its lines
 *         (laid out by table-blocks.ts), the one hovered and the one selected (-1 for none).
 */
export interface DatabaseSheet {
  x: number;
  y: number;
  width: number;
  height: number;
  rowX: number;
  lineTop: number;
  lines: FooterLine[];
  hovered: number;
  selected: number;
}

/** An index or a check of a table, as the interaction selects it. */
export interface TablePart {
  table: string;
  kind: 'index' | 'check';
  id: number;
}

/** A board point under the pointer, its screen point, and the keys held. */
export interface DatabasePointer {
  board: { x: number; y: number };
  screen: { x: number; y: number };
  shift: boolean;
}

/** A key pressed, as the controls give it. */
export interface DatabaseKey {
  key: string;
  code: string;
  shift: boolean;
  ctrl: boolean;
  alt?: boolean;
}

/**
 * DatabaseEditor
 *
 * Usage:  the side panel's `DatabaseEditing` (database-model.ts), with the column to open.
 */
export interface DatabaseEditor extends DatabaseEditing {
  /** Calls back with a column to open in the side panel, its name selected (Enter, "+", a new
   * column, a double click on its row); returns the unsubscribe. */
  onFocusColumn: (listener: (table: string, column: number) => void) => () => void;
  /** Calls back with an index or a check to open in the side panel, its first field focused
   * (Enter, I, a new one); returns the unsubscribe. */
  onFocusPart: (listener: (part: TablePart) => void) => () => void;
  /** Calls back with a field of the side panel to open: a new view's Query once its name is kept
   * (docs/specs/database-schemas-views.md, item 15); returns the unsubscribe. */
  onFocusField: (listener: (field: 'query') => void) => () => void;
}

// The row a press is on, and what it does: a click selects the column, a drag reorders it
interface RowPress {
  table: string;
  id: number;
  from: { x: number; y: number };
  // Whether its row was selected at the press: only then does a drag reorder it
  reorders: boolean;
  shift: boolean;
  moved: boolean;
  index: number;
}

/**
 * NameField
 *
 * Usage:  the header's name written in place (item 11): an input over the header, opened by the
 * interaction; the engine gives the DOM one (database-name-field.ts).
 */
export interface NameField {
  /** Opens over a screen box with a text; `done` gets the text kept, or undefined (Escape). */
  open: (
    box: { x: number; y: number; width: number; height: number; fontSize: number },
    text: string,
    check: (name: string) => string | undefined,
    done: (name: string | undefined) => void,
  ) => void;
  /** Placed again over the box (the view moved). */
  place: (box: { x: number; y: number; width: number; height: number; fontSize: number }) => void;
  close: () => void;
}

/**
 * DatabaseInteraction
 *
 * Usage:  made once by the engine with its host and its name field; the engine passes it the
 * pointer and keys of a Database page first (press, move, release, doubleClick, key), and calls
 * its commands (place, group, arrange, deleteSelection, copies); `editing` is the panel's API.
 */
export class DatabaseInteraction {
  // The columns selected: of the table selected alone; cleared when the selection changes
  private columns: { table: string; ids: number[] } | undefined;
  private hoveredTable: string | undefined;
  private hoveredRow = -1;
  // The line of the unfolded footer under the pointer, -1 for none
  private hoveredLine = -1;
  // The index or check selected: of the table selected alone; cleared as the columns are
  private part: TablePart | undefined;
  private readonly partListeners = new Set<(part: TablePart) => void>();
  private press_: RowPress | undefined;
  // The table whose name is being written, if any
  private naming: string | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly focusListeners = new Set<(table: string, column: number) => void>();
  private readonly fieldListeners = new Set<(field: 'query') => void>();
  // What the watchers last saw: the selection and its objects' texts
  private seen = '';
  // The definitions read, by text: a brick's text read once, not at every frame
  private readonly tables = new Map<string, TableDef | undefined>();
  private decorSeen = '';
  // The objects' boxes at the last press (snapshot)
  private before: Map<string, Box> | undefined;
  // A table's part the panel was last asked to open (a footer's badge clicked)
  private partFocus: PartFocus | undefined;

  /** The side panel's API (database-model.ts's DatabaseEditing, with the column to open). */
  readonly editing: DatabaseEditor;

  constructor(
    private readonly host: DatabaseHost,
    private readonly nameField: NameField,
    private readonly decorate: (decor: DatabaseDecor | undefined) => void,
  ) {
    this.editing = this.makeEditing();
  }

  // A table's definition by its brick's text, cached
  private tableOf(key: string): TableDef | undefined {
    const fields = this.host.fieldsOf(key);

    if (fields?.role !== ROLE_TABLE) {
      return undefined;
    }

    if (!this.tables.has(fields.text)) {
      if (this.tables.size > 2_048) {
        this.tables.clear();
      }

      this.tables.set(fields.text, readTable(fields.text));
    }

    return this.tables.get(fields.text);
  }

  private enumOf(key: string): EnumDef | undefined {
    const fields = this.host.fieldsOf(key);
    return fields?.role === ROLE_ENUM ? readEnum(fields.text) : undefined;
  }

  // A view's definition by its brick's text, read once per text
  private viewOf(key: string): ViewDef | undefined {
    const fields = this.host.fieldsOf(key);
    return fields?.role === ROLE_VIEW ? viewOfText(fields.text) : undefined;
  }

  // The rows of a table or a view: its columns' ids and names
  private rowsOf(key: string): readonly { id: number; name: string; type: string }[] | undefined {
    // A table's as its level shows them (docs/specs/database-detail-levels.md): a row's index on
    // the board is its place among these
    const table = this.tableOf(key);
    return table ? shownColumns(table) : this.viewOf(key)?.columns;
  }

  // The page's tables, enums and views, of the roles given (all when none)
  private blocks(roles: readonly number[] = BLOCKS): { key: string; fields: BrickFields }[] {
    return this.host.bricks().flatMap((key) => {
      const fields = this.host.fieldsOf(key);
      return fields && roles.includes(fields.role) ? [{ key, fields }] : [];
    });
  }

  // A block's name and schema, as names are found (docs/specs/database-schemas-views.md, item 4)
  private namedOf(key: string): NamedObject | undefined {
    const fields = this.host.fieldsOf(key);
    const def =
      fields?.role === ROLE_TABLE
        ? this.tableOf(key)
        : fields?.role === ROLE_ENUM
          ? this.enumOf(key)
          : fields?.role === ROLE_VIEW
            ? this.viewOf(key)
            : undefined;

    if (!fields || !def) {
      return undefined;
    }

    const kind = fields.role === ROLE_TABLE ? 'table' : fields.role === ROLE_ENUM ? 'enum' : 'view';
    return {
      key,
      kind,
      name: def.name,
      ...(def.schema === undefined ? {} : { schema: def.schema }),
    };
  }

  /**
   * namedObjects
   *
   * Returns: the page's tables, enums and views with their names and schemas
   */
  namedObjects(): NamedObject[] {
    return this.blocks().flatMap(({ key }) => {
      const named = this.namedOf(key);
      return named ? [named] : [];
    });
  }

  private measure(): BlockTextMeasure {
    return blockMeasureOf(this.host.measure());
  }

  // The page's objects of a role, with their fields
  private objects(role: number): { key: string; fields: BrickFields }[] {
    return this.host.bricks().flatMap((key) => {
      const fields = this.host.fieldsOf(key);
      return fields?.role === role ? [{ key, fields }] : [];
    });
  }

  // The page's bricks with their fields, for the cascades (database-routines-interaction.ts)
  private pageBricks(): { key: string; fields: BrickFields }[] {
    return this.host.bricks().flatMap((key) => {
      const fields = this.host.fieldsOf(key);
      return fields ? [{ key, fields }] : [];
    });
  }

  private sequenceOf(key: string): SequenceDef | undefined {
    const fields = this.host.fieldsOf(key);
    return fields?.role === ROLE_SEQUENCE ? readSequence(fields.text) : undefined;
  }

  private routineOf(key: string): RoutineDef | undefined {
    const fields = this.host.fieldsOf(key);
    return fields?.role === ROLE_ROUTINE ? readRoutine(fields.text) : undefined;
  }

  // A block's name and the word its messages give it
  private nameOf(key: string): { name: string; what: string } | undefined {
    const role = this.host.fieldsOf(key)?.role;
    const name =
      role === ROLE_TABLE
        ? this.tableOf(key)?.name
        : role === ROLE_ENUM
          ? this.enumOf(key)?.name
          : role === ROLE_SEQUENCE
            ? this.sequenceOf(key)?.name
            : role === ROLE_ROUTINE
              ? this.routineOf(key)?.name
              : undefined;
    const what =
      role === ROLE_ENUM
        ? 'An enum'
        : role === ROLE_SEQUENCE
          ? 'A sequence'
          : role === ROLE_ROUTINE
            ? 'A function'
            : 'A table';
    return name === undefined ? undefined : { name, what };
  }

  // The full names of the page's tables, enums and views (one space of names per schema,
  // docs/specs/database-schemas-views.md, item 2) and its sequences, but one's own
  private names(except?: string): Set<string> {
    const names = new Set<string>();

    for (const named of this.namedObjects()) {
      if (named.key !== except) {
        names.add(fullName(named.schema, named.name));
      }
    }

    // A sequence's name is in the tables' space too (docs/specs/database-routines.md)
    for (const { key, fields } of this.objects(ROLE_SEQUENCE)) {
      if (key !== except) {
        names.add(readSequence(fields.text)?.name ?? '');
      }
    }

    // The model's other objects too (docs/specs/database-model-pages.md, item 15)
    for (const name of this.host.modelNames?.() ?? []) {
      names.add(name);
    }

    return names;
  }

  // The columns selected, still valid: their table is the selection alone and holds them
  private columnsNow(): { table: string; ids: number[] } | undefined {
    let columns = this.columns;

    if (!columns) {
      return undefined;
    }

    // The table saved since: known by its id now
    const renamed = this.host.renamed(columns.table);

    if (renamed !== undefined) {
      columns = { ...columns, table: renamed };
      this.columns = columns;
    }

    const selected = this.host.selected();
    const rows = this.rowsOf(columns.table);

    if (selected.size !== 1 || !selected.has(columns.table) || !rows) {
      this.columns = undefined;
      return undefined;
    }

    const ids = columns.ids.filter((id) => rows.some((column) => column.id === id));

    if (ids.length === 0) {
      this.columns = undefined;
      return undefined;
    }

    return { table: columns.table, ids };
  }

  // The index or check selected, still valid: its table is the selection alone and holds it
  private partNow(): TablePart | undefined {
    let part = this.part;

    if (!part) {
      return undefined;
    }

    const renamed = this.host.renamed(part.table);

    if (renamed !== undefined) {
      part = { ...part, table: renamed };
      this.part = part;
    }

    const { kind, id } = part;
    const selected = this.host.selected();
    const table = this.tableOf(part.table);
    const held =
      table !== undefined &&
      (kind === 'index' ? indexesOf(table) : checksOf(table)).some((one) => one.id === id);

    if (selected.size !== 1 || !selected.has(part.table) || !held) {
      this.part = undefined;
      return undefined;
    }

    return part;
  }

  /**
   * selection
   *
   * Returns: what is selected, as the panel and the keys read it (database-model.ts)
   */
  selection(): DatabaseSelection {
    const columns = this.columnsNow();

    if (columns) {
      return { kind: 'columns', table: columns.table, ids: columns.ids };
    }

    const part = this.partNow();

    if (part) {
      return part.kind === 'index'
        ? { kind: 'index', table: part.table, id: part.id }
        : { kind: 'check', table: part.table, id: part.id };
    }

    const keys = [...this.host.selected()];

    if (keys.length === 0) {
      return { kind: 'none' };
    }

    const roles = keys.map((key) =>
      isArrowKey(key) ? this.host.arrowOf(key)?.role : this.host.fieldsOf(key)?.role,
    );
    const [first] = keys;

    if (roles.every((role) => role === ROLE_TABLE)) {
      return { kind: 'tables', keys };
    }

    if (keys.length === 1 && first !== undefined) {
      if (roles[0] === ROLE_ENUM) {
        return { kind: 'enum', key: first };
      }

      if (roles[0] === ROLE_GROUP) {
        return { kind: 'group', key: first };
      }

      if (roles[0] === ROLE_RELATION) {
        return { kind: 'relation', key: first };
      }

      if (roles[0] === ROLE_VIEW) {
        return { kind: 'view', key: first };
      }

      if (roles[0] === ROLE_VIEW_READ) {
        return { kind: 'read', key: first };
      }

      if (roles[0] === ROLE_SEQUENCE) {
        return { kind: 'sequence', key: first };
      }

      if (roles[0] === ROLE_ROUTINE) {
        return { kind: 'routine', key: first };
      }
    }

    return { kind: 'mixed', count: keys.length };
  }

  // The one table or view selected (alone, or the columns'), if any
  private soleTable(): string | undefined {
    const selection = this.selection();

    if (selection.kind === 'columns' || selection.kind === 'index' || selection.kind === 'check') {
      return selection.table;
    }

    if (selection.kind === 'view') {
      return selection.key;
    }

    return selection.kind === 'tables' && selection.keys.length === 1
      ? selection.keys[0]
      : undefined;
  }

  // The one table, enum, view, sequence or routine selected alone, if any
  private soleBlock(): string | undefined {
    const selection = this.selection();

    if (
      selection.kind === 'enum' ||
      selection.kind === 'view' ||
      selection.kind === 'sequence' ||
      selection.kind === 'routine'
    ) {
      return selection.key;
    }

    return selection.kind === 'tables' && selection.keys.length === 1
      ? selection.keys[0]
      : undefined;
  }

  /**
   * notify
   *
   * Purpose: the watchers called when the selection or one of its objects changed (the engine
   * calls it on every selection change and every edit); the overlay's decor drawn again
   */
  notify(): void {
    // Another page: nothing to follow, nothing drawn (an edit of a whiteboard costs nothing here)
    if (!this.host.page()) {
      this.seen = '';
      this.columns = undefined;
      this.part = undefined;
      this.showDecor();
      return;
    }

    const selection = this.selection();
    const keys =
      selection.kind === 'tables'
        ? selection.keys
        : selection.kind === 'columns' || selection.kind === 'index' || selection.kind === 'check'
          ? [selection.table]
          : 'key' in selection
            ? [selection.key]
            : [];
    const texts = keys.map((key) => {
      const fields = isArrowKey(key) ? this.host.arrowOf(key) : this.host.fieldsOf(key);
      return fields
        ? `${fields.text}|${String(fields.color)}|${'startHead' in fields ? `${String(fields.startHead)}${String(fields.endHead)}${fields.start.brick ?? ''}${fields.end.brick ?? ''}` : ''}`
        : '';
    });
    const seen = JSON.stringify([selection, texts]);

    if (seen !== this.seen) {
      this.seen = seen;

      for (const listener of [...this.listeners]) {
        listener();
      }
    }

    this.showDecor();
  }

  // The bands, "+" and line the overlay draws, sent when they change
  private showDecor(): void {
    if (!this.host.page()) {
      if (this.decorSeen !== '') {
        this.decorSeen = '';
        this.decorate(undefined);
      }

      return;
    }

    const decor: DatabaseDecor = {
      selected: [],
      hovered: undefined,
      plus: undefined,
      line: undefined,
    };
    const columns = this.columnsNow();
    const rowBox = (fields: BrickFields, index: number) => ({
      x: fields.x + BLOCK_BORDER + BODY_PADDING_X,
      y: fields.y + rowTop(index),
      width: fields.width - 2 * (BLOCK_BORDER + BODY_PADDING_X),
      height: ROW_HEIGHT,
    });

    if (columns) {
      const fields = this.host.fieldsOf(columns.table);
      const rows = this.rowsOf(columns.table);

      if (fields && rows) {
        rows.forEach((column, index) => {
          if (columns.ids.includes(column.id)) {
            decor.selected.push(rowBox(fields, index));
          }
        });
      }
    }

    this.usedBy(decor);
    const hovered =
      this.hoveredTable === undefined ? undefined : this.host.fieldsOf(this.hoveredTable);

    if (hovered && this.hoveredRow >= 0 && !this.press_?.moved) {
      decor.hovered = rowBox(hovered, this.hoveredRow);
    }

    const owner = this.sheetTable();
    const sheet = owner === undefined ? undefined : this.sheetOf(owner);

    if (sheet && !this.press_?.moved) {
      const part = this.partNow();
      const kind = part && part.table === owner ? part.kind : undefined;
      decor.sheet = {
        ...sheet,
        hovered: owner === this.hoveredTable ? this.hoveredLine : -1,
        selected: sheet.lines.findIndex((line) => line.kind === kind && line.id === part?.id),
      };
    }

    const plusOn = this.plusTable();
    const plusAt = plusOn === undefined ? undefined : this.plusAt(plusOn);

    if (plusAt && this.host.active() && !this.press_?.moved) {
      decor.plus = plusAt;
    }

    const pressed = this.press_;
    const pressedFields = pressed?.moved ? this.host.fieldsOf(pressed.table) : undefined;

    if (pressed && pressedFields) {
      const y = pressedFields.y + rowTop(pressed.index) - ROW_GAP / 2;
      decor.line = {
        x0: pressedFields.x + BLOCK_BORDER + BODY_PADDING_X,
        x1: pressedFields.x + pressedFields.width - BLOCK_BORDER - BODY_PADDING_X,
        y,
      };
    }

    const seen = JSON.stringify(decor);

    if (seen !== this.decorSeen) {
      this.decorSeen = seen;
      this.decorate(decor);
    }
  }

  // The table whose "+" shows: the one hovered, else the one selected alone
  private plusTable(): string | undefined {
    if (this.naming !== undefined) {
      return undefined;
    }

    return this.hoveredTable ?? this.soleTable();
  }

  // The table whose footer unfolds (docs/specs/database-indexes.md, item 12): the one hovered,
  // else the one selected alone, when it has indexes or checks, from 50 % of zoom, not while a
  // name is written
  private sheetTable(): string | undefined {
    if (this.naming !== undefined || this.host.scale() < SHEET_MIN_SCALE) {
      return undefined;
    }

    const table = this.hoveredTable ?? this.soleTable();
    return table !== undefined && this.sheetOf(table) ? table : undefined;
  }

  // A table's unfolded footer: its box hung under the card, and its lines
  private sheetOf(table: string): Omit<DatabaseSheet, 'hovered' | 'selected'> | undefined {
    const fields = this.host.fieldsOf(table);

    if (fields?.role !== ROLE_TABLE) {
      return undefined;
    }

    const layout = blockLayout(ROLE_TABLE, fields.text, fields.width, this.measure());
    const footer = layout?.footer;

    if (!layout || !footer || footer.lines.length === 0) {
      return undefined;
    }

    // Hung under the card, its folded line staying as the list's title
    const top = fields.y + fields.height - BLOCK_BORDER;
    return {
      x: fields.x,
      y: top,
      width: fields.width,
      height: FOOTER_PADDING_Y * 2 + footer.lines.length * FOOTER_ROW,
      rowX: layout.rowX,
      lineTop: top + FOOTER_PADDING_Y,
      lines: footer.lines,
    };
  }

  // Where a point is on the unfolded footer shown: its table and the line under it (-1 for its
  // margins), or undefined when it is not on it
  private onSheet(point: { x: number; y: number }): { table: string; line: number } | undefined {
    const table = this.sheetTable();
    const sheet = table === undefined ? undefined : this.sheetOf(table);

    if (
      table === undefined ||
      !sheet ||
      point.x < sheet.x ||
      point.x > sheet.x + sheet.width ||
      point.y < sheet.y ||
      point.y > sheet.y + sheet.height
    ) {
      return undefined;
    }

    const line = Math.floor((point.y - sheet.lineTop) / FOOTER_ROW);
    return { table, line: line >= 0 && line < sheet.lines.length ? line : -1 };
  }

  // A table's "+": under its card, or under its footer while it is unfolded
  private plusAt(table: string): { x: number; y: number } | undefined {
    const fields = this.host.fieldsOf(table);

    if (!fields) {
      return undefined;
    }

    const sheet = this.sheetTable() === table ? this.sheetOf(table) : undefined;
    return {
      x: fields.x + fields.width / 2,
      y: sheet ? sheet.y + sheet.height : fields.y + fields.height,
    };
  }

  // Whether a point is on a table's "+"
  private onPlus(table: string, point: DatabasePointer): boolean {
    const at = this.plusAt(table);

    if (!at) {
      return false;
    }

    const centre = this.host.toScreen(at.x, at.y);
    return Math.hypot(point.screen.x - centre.x, point.screen.y - centre.y) <= PLUS_REACH_PX;
  }

  // The table or enum brick under a point: the topmost whose box holds it
  private blockAt(
    point: { x: number; y: number },
    roles: readonly number[] = ROWED,
  ): string | undefined {
    let found: { key: string; order: number } | undefined;

    for (const key of this.host.bricksNear(point.x, point.y)) {
      const fields = this.host.fieldsOf(key);

      if (
        fields !== undefined &&
        roles.includes(fields.role) &&
        point.x >= fields.x &&
        point.y >= fields.y &&
        point.x <= fields.x + fields.width &&
        point.y <= fields.y + fields.height &&
        (!found || fields.order >= found.order)
      ) {
        found = { key, order: fields.order };
      }
    }

    return found?.key;
  }

  // The kind of the footer's badge of a table under a point, if any
  private footerBadgeAt(
    table: string,
    point: { x: number; y: number },
  ): 'triggers' | 'partition' | 'security' | undefined {
    const fields = this.host.fieldsOf(table);
    const footer = fields
      ? blockLayout(fields.role, fields.text, fields.width, this.measure())?.band
      : undefined;

    if (!fields || !footer) {
      return undefined;
    }

    const x = point.x - fields.x;
    const y = point.y - fields.y;

    if (y < footer.top || y > footer.top + FOOTER_HEIGHT) {
      return undefined;
    }

    return footer.badges.find((badge) => x >= badge.x && x <= badge.x + badge.width)?.kind;
  }

  /**
   * openPart
   *
   * Args:    table: a table's key; part: its triggers, partitioning or row security; id: an
   *          item's (0 for the section)
   * Purpose: the panel asked to open that part of the table, the watchers told
   */
  openPart(table: string, part: PartFocus['part'], id: number): void {
    this.partFocus = { table, part, id, n: (this.partFocus?.n ?? 0) + 1 };

    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  // The rows outlined for a sequence or a routine selected alone: what uses it (the owner's
  // column, the footers' trigger badges of the tables running it)
  private usedBy(decor: DatabaseDecor): void {
    const selection = this.selection();

    if (selection.kind === 'sequence') {
      const sequence = this.sequenceOf(selection.key);
      const owner = sequence?.owner;

      for (const { key, fields } of owner ? this.objects(ROLE_TABLE) : []) {
        const table = this.tableOf(key);
        const index =
          table !== undefined && table.name === owner?.table
            ? table.columns.findIndex((column) => column.name === owner.column)
            : -1;

        if (index >= 0) {
          decor.selected.push({
            x: fields.x + BLOCK_BORDER + BODY_PADDING_X,
            y: fields.y + rowTop(index),
            width: fields.width - 2 * (BLOCK_BORDER + BODY_PADDING_X),
            height: ROW_HEIGHT,
          });
        }
      }
    }

    if (selection.kind === 'routine') {
      const name = this.routineOf(selection.key)?.name;

      for (const { key, fields } of this.objects(ROLE_TABLE)) {
        if (this.tableOf(key)?.triggers?.some((trigger) => trigger.function === name) !== true) {
          continue;
        }

        const footer = blockLayout(fields.role, fields.text, fields.width, this.measure())?.band;
        const badge = footer?.badges.find((b) => b.kind === 'triggers');

        if (footer && badge) {
          decor.selected.push({
            x: fields.x + badge.x - 2,
            y: fields.y + footer.top + 3,
            width: badge.width + 4,
            height: FOOTER_HEIGHT - 6,
          });
        }
      }
    }
  }

  // The row index of a table under a point, -1 for none
  private rowUnder(table: string, point: { x: number; y: number }): number {
    const fields = this.host.fieldsOf(table);
    const rows = this.rowsOf(table);
    return fields && rows ? rowAt(point.y - fields.y, rows.length) : -1;
  }

  /**
   * press
   *
   * Args:    point: where the left button went down
   * Returns: whether the interaction took it (the selection then does nothing): the "+" of a
   *          table; a row of the table selected alone (a click selects its column, Shift adds
   *          it, a drag from a column selected reorders it). A press elsewhere leaves the columns
   */
  press(point: DatabasePointer): boolean {
    if (!this.host.active()) {
      return false;
    }

    const plus = this.plusTable();

    if (plus !== undefined && this.onPlus(plus, point)) {
      this.host.selectOnly([plus]);
      this.addColumn(plus);
      return true;
    }

    // A line of the unfolded footer selects its index or check; its margins, the table
    const sheet = this.onSheet(point.board);

    if (sheet) {
      const line = this.sheetOf(sheet.table)?.lines[sheet.line];
      this.press_ = undefined;
      this.columns = undefined;
      this.host.selectOnly([sheet.table]);
      this.part = line ? { table: sheet.table, kind: line.kind, id: line.id } : undefined;
      this.notify();
      return true;
    }

    const sole = this.soleTable();
    const under = this.blockAt(point.board);
    const badge = under === undefined ? undefined : this.footerBadgeAt(under, point.board);

    // A footer's badge opens its part in the panel (docs/specs/database-routines.md, item 14)
    if (under !== undefined && badge !== undefined) {
      this.columns = undefined;
      this.host.selectOnly([under]);
      this.openPart(under, badge, 0);
      return true;
    }

    if (sole !== undefined && under === sole) {
      const index = this.rowUnder(sole, point.board);
      const column = this.rowsOf(sole)?.[index];

      if (column) {
        const columns = this.columnsNow();
        const selected = columns?.ids.includes(column.id) === true;

        if (point.shift) {
          // Shift: the column added, or taken out (the table back when none is left)
          const current = columns?.ids ?? [];
          const ids = selected ? current.filter((id) => id !== column.id) : [...current, column.id];
          this.columns = ids.length > 0 ? { table: sole, ids } : undefined;
          this.part = undefined;
          this.notify();
          return true;
        }

        this.press_ = {
          table: sole,
          id: column.id,
          from: point.screen,
          reorders: selected,
          shift: false,
          moved: false,
          index,
        };

        // A row not selected: a drag moves the table, as the selection does
        return selected;
      }
    }

    this.press_ = undefined;
    this.columns = undefined;
    this.part = undefined;
    return false;
  }

  /**
   * move
   *
   * Args:    point: the pointer moved; pressed: whether the selection's own gesture is under way
   * Returns: whether a row is being dragged (its press is this interaction's, the selection then
   *          does nothing); else, no button down, the table and row under the pointer followed,
   *          for the "+" and the hover band
   */
  move(point: DatabasePointer, pressed: boolean): boolean {
    if (!this.host.page()) {
      return false;
    }

    const press = this.press_;

    if (press?.reorders === true) {
      if (
        !press.moved &&
        Math.hypot(point.screen.x - press.from.x, point.screen.y - press.from.y) < DRAG_PX
      ) {
        return true;
      }

      const fields = this.host.fieldsOf(press.table);
      const rows = this.rowsOf(press.table);

      if (fields && rows) {
        press.moved = true;
        press.index = dropIndex(point.board.y - fields.y, rows.length);
        this.showDecor();
      }

      return true;
    }

    if (!pressed) {
      this.hover(point);
    }

    return false;
  }

  // The table and row under the pointer, kept while it is on the table's "+" below it
  // The pointer on the unfolded footer keeps its table hovered (over what lies under it)
  private hover(point: DatabasePointer): void {
    const kept = this.hoveredTable;
    const sheet = this.onSheet(point.board);
    let table = sheet?.table ?? this.blockAt(point.board);

    if (table === undefined && kept !== undefined && this.onPlus(kept, point)) {
      table = kept;
    }

    const row = table === undefined || sheet ? -1 : this.rowUnder(table, point.board);
    const line = sheet?.line ?? -1;

    if (table !== this.hoveredTable || row !== this.hoveredRow || line !== this.hoveredLine) {
      this.hoveredTable = table;
      this.hoveredRow = row;
      this.hoveredLine = line;
      this.showDecor();
    }
  }

  /** The pointer left the board: nothing hovered. */
  leave(): void {
    this.hoveredTable = undefined;
    this.hoveredRow = -1;
    this.hoveredLine = -1;
    this.showDecor();
  }

  /**
   * release
   *
   * Args:    moved: whether the selection's gesture moved (a table dragged)
   * Returns: whether the interaction took the release: a row dropped at its place (one step), or
   *          a click on a row selecting its column (after the selection selected the table)
   */
  release(moved: boolean): boolean {
    const press = this.press_;
    this.press_ = undefined;

    if (!press) {
      return false;
    }

    if (press.reorders && press.moved) {
      const table = this.tableOf(press.table);
      const view = this.viewOf(press.table);
      const from = this.rowsOf(press.table)?.findIndex((column) => column.id === press.id) ?? -1;

      if (from >= 0) {
        // The drop's place among the rows shown, as a place among every column: before the row
        // shown there, or after the last row shown (a level may hide a table's columns between
        // them; a view shows them all)
        const every: readonly { id: number }[] = table?.columns ?? view?.columns ?? [];
        const shown = this.rowsOf(press.table) ?? [];
        const before = shown[press.index];
        const last = shown.at(-1);
        const at = before
          ? every.findIndex((column) => column.id === before.id)
          : last
            ? every.findIndex((column) => column.id === last.id) + 1
            : every.length;
        // The place among the others once it is taken out
        const index = at > from ? at - 1 : at;

        if (index !== from && table) {
          this.setTable(press.table, moveColumnTo(table, press.id, index));
        } else if (index !== from && view) {
          this.setView(press.table, moveViewColumnTo(view, press.id, index));
        }
      }

      this.showDecor();
      return true;
    }

    if (!moved) {
      this.columns = { table: press.table, ids: [press.id] };
      this.part = undefined;
      this.notify();
    }

    return press.reorders;
  }

  /**
   * doubleClick
   *
   * Args:    point: where the board was double clicked
   * Returns: whether the interaction took it: a table's or an enum's header opens its name; a
   *          table's row opens its column in the side panel
   */
  doubleClick(point: DatabasePointer): boolean {
    if (!this.host.active()) {
      return false;
    }

    const block =
      this.blockAt(point.board) ??
      this.blockAt(point.board, [ROLE_ENUM, ROLE_SEQUENCE, ROLE_ROUTINE]);
    const fields = block === undefined ? undefined : this.host.fieldsOf(block);

    if (block === undefined || !fields) {
      return false;
    }

    if (point.board.y - fields.y <= BLOCK_BORDER + BLOCK_HEADER) {
      this.host.selectOnly([block]);
      this.openName(block);
      return true;
    }

    const column = this.rowsOf(block)?.[this.rowUnder(block, point.board)];
    this.host.selectOnly([block]);

    if (column) {
      this.columns = { table: block, ids: [column.id] };
      this.part = undefined;
      this.notify();
      this.focus(block, column.id);
    }

    return true;
  }

  /**
   * key
   *
   * Args:    pressed: a key on the board; command: whether its letter is a board's key (a tool,
   *          Group, the icon library), which keeps its meaning
   * Returns: whether the interaction took it (item 13)
   */
  key(pressed: DatabaseKey, command: (letter: string) => boolean): boolean {
    if (!this.host.active() || pressed.ctrl || this.host.busy()) {
      return false;
    }

    const selection = this.selection();
    const columns = selection.kind === 'columns' ? selection : undefined;
    const part = this.partNow();
    const block = this.soleBlock();
    const letter = pressed.key.toLowerCase();

    if (pressed.alt) {
      if (columns && (pressed.key === 'ArrowUp' || pressed.key === 'ArrowDown')) {
        this.moveColumns(pressed.key === 'ArrowUp' ? -1 : 1);
        return true;
      }

      return false;
    }

    if (pressed.key === 'Escape' && columns) {
      this.columns = undefined;
      this.notify();
      return true;
    }

    // An index or check selected (docs/specs/database-indexes.md, item 16): Escape goes back to
    // its table, Enter opens it in the side panel
    if (pressed.key === 'Escape' && part) {
      this.part = undefined;
      this.notify();
      return true;
    }

    if (pressed.key === 'Enter' && !pressed.shift && part) {
      this.focusPart(part);
      return true;
    }

    if (pressed.key === 'Enter' && !pressed.shift) {
      if (columns) {
        this.addColumn(columns.table, columns.ids.at(-1));
        return true;
      }

      if (block !== undefined) {
        this.openName(block);
        return true;
      }

      return false;
    }

    if (pressed.key === 'F2' && block !== undefined) {
      this.openName(block);
      return true;
    }

    if (pressed.key === 'Delete' || pressed.key === 'Backspace') {
      // Annotations alone (notes, texts, drawings) are deleted as on a whiteboard
      if (selection.kind === 'none' || (selection.kind === 'mixed' && !this.holdsObjects())) {
        return false;
      }

      // Shift+Delete: Delete from model (docs/specs/database-model-pages.md, item 11)
      this.deleteSelection(pressed.shift);
      return true;
    }

    // I: an index on the selected columns, Shift+I a unique one (item 18)
    if (columns && letter === 'i') {
      this.indexColumns(pressed.shift);
      return true;
    }

    if (columns && !pressed.shift) {
      const flag = FLAG_KEYS[letter];

      if (flag !== undefined) {
        this.toggleFlag(flag);
        return true;
      }
    }

    const table = this.soleTable();

    if (pressed.key === 'Tab' && !pressed.shift && table !== undefined) {
      this.tabTable(table);
      return true;
    }

    if (
      pressed.key.startsWith('Arrow') &&
      (selection.kind === 'tables' || selection.kind === 'view' || columns)
    ) {
      const from = table ?? (selection.kind === 'tables' ? selection.keys[0] : undefined);
      const way = pressed.key.slice(5).toLowerCase() as Way;

      if (from !== undefined) {
        this.selectToward(from, way);
      }

      return true;
    }

    // A letter on a table (or enum) selected alone: its name written from it, but for the
    // board's own keys (T, G…), which keep their meaning
    if (
      block !== undefined &&
      !columns &&
      !pressed.shift &&
      NAME_LETTER.test(pressed.key) &&
      !command(letter)
    ) {
      this.openName(block, pressed.key);
      return true;
    }

    return false;
  }

  // Whether the selection holds a table, an enum, a group or a relation
  private holdsObjects(): boolean {
    return [...this.host.selected()].some((key) => {
      const role = isArrowKey(key) ? this.host.arrowOf(key)?.role : this.host.fieldsOf(key)?.role;
      return (
        role === ROLE_TABLE ||
        role === ROLE_ENUM ||
        role === ROLE_GROUP ||
        role === ROLE_RELATION ||
        role === ROLE_VIEW ||
        role === ROLE_VIEW_READ ||
        role === ROLE_SEQUENCE ||
        role === ROLE_ROUTINE
      );
    });
  }

  // The table nearest in a direction selected, brought into view when out of it
  private selectToward(from: string, way: Way): void {
    const boxes = new Map(this.blocks().map(({ key, fields }) => [key, fields]));
    const next = towards(boxes, from, way);
    const box = next === undefined ? undefined : boxes.get(next);

    if (next !== undefined && box) {
      this.columns = undefined;
      this.host.selectOnly([next]);
      this.host.reveal(box);
    }
  }

  /**
   * place
   *
   * Args:    at: the board point clicked with the Table, Enum, Sequence or Function tool;
   *          enumeration: true for the Enum tool, 'sequence' or 'routine' for the Sequence's and
   *          the Function's (docs/specs/database-routines.md)
   * Returns: the key of the block made (one step), its name being written; undefined when refused
   */
  place(
    at: { x: number; y: number },
    enumeration: boolean | 'sequence' | 'routine',
  ): string | undefined {
    const names = this.names();
    const measure = this.measure();
    const routines = new Set(
      this.objects(ROLE_ROUTINE).map(({ fields }) => readRoutine(fields.text)?.name ?? ''),
    );
    const brick =
      enumeration === 'sequence'
        ? sequenceBrick(newSequenceDef(freeName(names, 'sequence')), at.x, at.y, measure)
        : enumeration === 'routine'
          ? routineBrick(newRoutineDef(freeName(routines, 'function')), at.x, at.y, measure)
          : enumeration
            ? enumBrick(
                { name: freeName(names, 'enum'), values: [{ name: 'value_1', note: null }] },
                at.x,
                at.y,
                measure,
              )
            : tableBrick(newTableDef(freeName(names, 'table')), at.x, at.y, measure);
    const ref = this.host.nextRef();

    if (
      !this.host.apply([
        { op: 'create', ref, brick },
        ...this.groupChanges(new Map([[ref, brick]])),
      ])
    ) {
      return undefined;
    }

    this.host.selectOnly([ref]);
    this.openName(ref);
    return ref;
  }

  /**
   * placeView
   *
   * Args:    at: the board point clicked with the View tool
   * Returns: the key of the view made (one step), its name being written; undefined when refused
   *          (docs/specs/database-schemas-views.md, item 15)
   */
  placeView(at: { x: number; y: number }): string | undefined {
    const brick = viewBrick(newViewDef(freeName(this.names(), 'view')), at.x, at.y, this.measure());
    const ref = this.host.nextRef();

    if (
      !this.host.apply([
        { op: 'create', ref, brick },
        ...this.groupChanges(new Map([[ref, brick]])),
      ])
    ) {
      return undefined;
    }

    this.host.selectOnly([ref]);
    this.openName(ref);
    return ref;
  }

  /**
   * placeCopies
   *
   * Args:    copies: objects of the page's model (docs/specs/database-model-pages.md, item 8):
   *          their role, definition (with its key), colour, size as the model has it, and top
   *          left corner
   * Returns: their references, selected, one step; none when refused
   * Purpose: tables and enums put on a view; the server draws their relations to those there
   */
  placeCopies(
    copies: readonly {
      role: number;
      text: string;
      color: number;
      width: number;
      height: number;
      x: number;
      y: number;
    }[],
  ): string[] {
    const measure = this.measure();
    const bricks = new Map<string, BrickFields>();

    for (const copy of copies) {
      const table = copy.role === ROLE_TABLE ? readTable(copy.text) : undefined;
      const enumeration = copy.role === ROLE_ENUM ? readEnum(copy.text) : undefined;
      // A table's and an enum's size made here; another kind's (a later role) the model's
      const size = table
        ? tableSize(table, measure)
        : enumeration
          ? enumSize(enumeration, measure)
          : { width: copy.width, height: copy.height };
      bricks.set(this.host.nextRef(), {
        ...blockBase(copy.role),
        x: copy.x,
        y: copy.y,
        ...size,
        color: copy.color,
        text: copy.text,
      });
    }

    if (
      bricks.size === 0 ||
      !this.host.apply([
        ...[...bricks].map(([ref, brick]): EditChange => ({ op: 'create', ref, brick })),
        ...this.groupChanges(bricks),
      ])
    ) {
      return [];
    }

    const refs = [...bricks.keys()];
    this.host.selectOnly(refs);
    return refs;
  }

  // Tab: a new table right of the one selected, its name being written
  private tabTable(from: string): void {
    const fields = this.host.fieldsOf(from);

    if (fields) {
      this.place({ x: fields.x + fields.width + TAB_GAP, y: fields.y }, false);
    }
  }

  // The header's box on the screen, for the name field
  private nameBox(
    key: string,
  ): { x: number; y: number; width: number; height: number; fontSize: number } | undefined {
    const fields = this.host.fieldsOf(key);

    if (!fields) {
      return undefined;
    }

    const scale = this.host.scale();
    const left = HEADER_PADDING_LEFT + HEADER_ICON + CELL_GAP - 4;
    const topLeft = this.host.toScreen(fields.x + left, fields.y + BLOCK_BORDER + 8);

    return {
      x: topLeft.x,
      y: topLeft.y,
      width: Math.max(80, (fields.width - left - HEADER_PADDING_RIGHT + 4) * scale),
      height: (BLOCK_HEADER - 16) * scale,
      fontSize: BLOCK_FONTS.header.size * scale,
    };
  }

  /**
   * openName
   *
   * Args:    key: a table or an enum; typed: a letter typed that replaces its name
   * Purpose: its name written in place over its header (item 11): Enter keeps it (a table with
   *          only `id` then gets its first column, open in the panel), Escape cancels, a name
   *          taken is refused with its message
   */
  openName(key: string, typed?: string): void {
    const named = this.namedOf(key);
    // A sequence or a routine: named apart from the schemas
    const plain = named === undefined ? this.nameOf(key) : undefined;
    const box = this.nameBox(key);
    // A function's name may be another's (an overload): the rules tell twins apart
    const shared = this.host.fieldsOf(key)?.role !== ROLE_ROUTINE;

    if ((named === undefined && plain === undefined) || !box) {
      return;
    }

    const kind = named
      ? named.kind === 'enum'
        ? 'An enum'
        : named.kind === 'view'
          ? 'A view'
          : 'A table'
      : (plain?.what ?? 'A table');
    // Written whole: a dotted name moves it to that schema (item 3)
    const name = named ? fullName(named.schema, named.name) : (plain?.name ?? '');

    this.naming = key;
    this.showDecor();
    this.nameField.open(
      box,
      typed ?? name,
      (next) => {
        const split = splitName(next);

        if (split.name === '') {
          return 'A name is needed';
        }

        if (split.name.includes('.') || (named === undefined && split.schema !== undefined)) {
          return 'A name holds no dot';
        }

        const whole = fullName(split.schema, split.name);
        return shared && this.names(key).has(whole) ? `${kind} named ${whole} exists` : undefined;
      },
      (kept) => {
        this.naming = undefined;
        this.rename(key, kept?.trim());
      },
    );
  }

  /** The name field placed again over its header (the view moved). */
  follow(): void {
    if (this.naming === undefined) {
      return;
    }

    const box = this.nameBox(this.naming);

    if (box) {
      this.nameField.place(box);
    } else {
      this.nameField.close();
    }
  }

  // A name kept (or not) from the field: written, then for a table with only `id` its first
  // column added (use case 1)
  private rename(key: string, name: string | undefined): void {
    const live = this.host.renamed(key) ?? key;

    if (name !== undefined) {
      const table = this.tableOf(live);
      const enumeration = this.enumOf(live);
      const view = this.viewOf(live);
      // `billing.payments`: the name, and its schema (docs/specs/database-schemas-views.md, item 3)
      const split = splitName(name);
      const named = <T extends { name: string; schema?: string }>(def: T): T =>
        inSchema({ ...def, name: split.name }, split.schema);
      const sequence = this.sequenceOf(live);
      const routine = this.routineOf(live);

      if (table) {
        this.setTable(live, named(table));
      } else if (enumeration) {
        this.setEnum(live, named(enumeration));
      } else if (view) {
        this.setView(live, named(view));

        // A view with no query yet: its Query next, as a table's first column
        if (view.query === '') {
          for (const listener of [...this.fieldListeners]) {
            listener('query');
          }
        }
      } else if (sequence && sequence.name !== name) {
        this.setSequence(live, { ...sequence, name });
      } else if (routine && routine.name !== name) {
        this.setRoutine(live, { ...routine, name });
      }

      const now = this.tableOf(live);

      if (now?.columns.every((column) => column.name === 'id') === true) {
        this.addColumn(live);
      }
    }

    this.showDecor();
  }

  /**
   * addColumn
   *
   * Args:    table: a table's key; after: the column the new one follows (undefined: the end)
   * Purpose: a column `column_<n>` added (one step), selected and opened in the side panel
   */
  addColumn(table: string, after?: number): void {
    const def = this.tableOf(table);
    const view = this.viewOf(table);
    let id: number;

    if (def) {
      const made = addColumn(def, after);

      // A compact table shows all its columns again, so the new one is seen being written
      // (docs/specs/database-detail-levels.md, item 6), in the same step
      if (!this.setTable(table, { ...made.table, detail: 'full', linked: [] })) {
        return;
      }

      id = made.id;
    } else if (view) {
      const made = addViewColumn(view, after);

      if (!this.setView(table, made.view)) {
        return;
      }

      id = made.id;
    } else {
      return;
    }

    const made = { id };

    this.host.selectOnly([table]);
    this.columns = { table, ids: [made.id] };
    this.notify();
    this.focus(table, made.id);
  }

  /**
   * detailOf
   *
   * Args:    keys: tables and enums; undefined for every one of the page
   * Returns: their detail level when they all share one, undefined when they differ or there is
   *          none (docs/specs/database-detail-levels.md, item 5)
   */
  detailOf(keys?: readonly string[]): Detail | undefined {
    let found: Detail | undefined;

    for (const key of this.detailTargets(keys)) {
      const definition = this.tableOf(key) ?? this.enumOf(key);
      const detail = definition ? detailOf(definition) : undefined;

      if (detail === undefined || (found !== undefined && detail !== found)) {
        return undefined;
      }

      found = detail;
    }

    return found;
  }

  /**
   * setDetail
   *
   * Args:    keys: tables and enums; undefined for every one of the page; detail: the level
   * Returns: whether it was applied: every block's definition and size, its relations' ends and
   *          its groups fitted, in one step (docs/specs/database-detail-levels.md, item 5); an
   *          enum at keys is at its header
   */
  setDetail(keys: readonly string[] | undefined, detail: Detail): boolean {
    const measure = this.measure();
    const changes: EditChange[] = [];
    const boxes = new Map<string, BrickFields>();

    for (const key of this.detailTargets(keys)) {
      const fields = this.host.fieldsOf(key);
      const table = this.tableOf(key);
      const enumeration = table ? undefined : this.enumOf(key);

      if (!fields || (!table && !enumeration)) {
        continue;
      }

      let text: string;
      let size: { width: number; height: number };

      if (table) {
        const next: TableDef = {
          ...table,
          detail,
          linked: detail === 'keys' ? this.linkedOf(key) : [],
        };
        text = writeTable(next);
        size = tableSize(next, measure);
      } else if (enumeration) {
        const next: EnumDef = {
          ...enumeration,
          detail: detail === 'full' ? 'full' : 'header',
        };
        text = writeEnum(next);
        size = enumSize(next, measure);
      } else {
        continue;
      }

      if (text === fields.text && size.width === fields.width && size.height === fields.height) {
        continue;
      }

      changes.push({ op: 'update', id: this.host.editId(key), fields: { text, ...size } });
      boxes.set(key, { ...fields, ...size });
    }

    if (changes.length === 0) {
      return true;
    }

    return this.host.apply([...changes, ...this.groupChanges(boxes)]);
  }

  // The tables and enums a level is set on: those given, else the page's
  private detailTargets(keys: readonly string[] | undefined): string[] {
    const all =
      keys ?? [...this.objects(ROLE_TABLE), ...this.objects(ROLE_ENUM)].map(({ key }) => key);
    return all.filter((key) => {
      const role = this.host.fieldsOf(key)?.role;
      return role === ROLE_TABLE || role === ROLE_ENUM;
    });
  }

  // The columns of a table the page's relations join, at either end
  private linkedOf(table: string): number[] {
    const own = new Set([table, this.host.renamed(table) ?? table]);
    const linked = new Set<number>();

    for (const key of this.relationsOf(table)) {
      const arrow = this.relationArrow(key);

      if (!arrow) {
        continue;
      }

      const relation = readRelation(arrow.text);

      if (arrow.start.brick !== null && own.has(arrow.start.brick) && relation.from > 0) {
        linked.add(relation.from);
      }

      if (arrow.end.brick !== null && own.has(arrow.end.brick) && relation.to > 0) {
        linked.add(relation.to);
      }
    }

    return [...linked];
  }

  // A column to open in the side panel
  private focus(table: string, column: number): void {
    for (const listener of [...this.focusListeners]) {
      listener(table, column);
    }
  }

  // An index or a check to open in the side panel
  private focusPart(part: TablePart): void {
    for (const listener of [...this.partListeners]) {
      listener(part);
    }
  }

  /**
   * selectPart
   *
   * Args:    table: a table's key; kind, id: one of its indexes or checks (undefined: the table)
   * Purpose: the table selected alone, with that index or check
   */
  selectPart(table: string, kind?: 'index' | 'check', id?: number): void {
    this.host.selectOnly([table]);
    this.columns = undefined;
    this.part = kind !== undefined && id !== undefined ? { table, kind, id } : undefined;
    this.notify();
  }

  /**
   * indexColumns
   *
   * Args:    unique: whether the index is unique
   * Purpose: an index on the selected columns, in the table's order (one step), selected and
   *          opened in the side panel (docs/specs/database-indexes.md, item 18)
   */
  indexColumns(unique: boolean): void {
    const columns = this.columnsNow();
    const table = columns ? this.tableOf(columns.table) : undefined;

    if (!columns || !table) {
      return;
    }

    const ids = table.columns
      .filter((column) => columns.ids.includes(column.id))
      .map((column) => column.id);
    this.addPart(columns.table, 'index', addIndex(table, ids, unique));
  }

  /**
   * addTablePart
   *
   * Args:    key: a table's; kind: an index (on its first column that is not the key, else its
   *          first) or a check (empty)
   * Purpose: added (one step), selected and opened in the side panel, from the ribbon
   */
  addTablePart(key: string, kind: 'index' | 'check'): void {
    const table = this.tableOf(key);

    if (!table) {
      return;
    }

    if (kind === 'check') {
      this.addPart(key, 'check', addCheck(table));
      return;
    }

    const column = table.columns.find((one) => !one.pk) ?? table.columns[0];
    this.addPart(key, 'index', addIndex(table, column ? [column.id] : []));
  }

  // An index or a check made: saved, selected and opened
  private addPart(key: string, kind: 'index' | 'check', made: { table: TableDef; id: number }) {
    if (!this.setTable(key, made.table)) {
      return;
    }

    this.selectPart(key, kind, made.id);
    this.focusPart({ table: key, kind, id: made.id });
  }

  // The selected columns moved up or down, together (Alt+↑ ↓)
  private moveColumns(delta: -1 | 1): void {
    const columns = this.columnsNow();
    const table = columns ? this.tableOf(columns.table) : undefined;
    const view = columns ? this.viewOf(columns.table) : undefined;

    if (columns && table) {
      this.setTable(columns.table, moveColumns(table, columns.ids, delta));
    } else if (columns && view) {
      this.setView(columns.table, moveViewColumns(view, columns.ids, delta));
    }
  }

  // K, N, U: the switch set on every selected column when one lacks it, else cleared
  private toggleFlag(flag: 'pk' | 'notNull' | 'unique'): void {
    const columns = this.columnsNow();
    const table = columns ? this.tableOf(columns.table) : undefined;

    if (!columns || !table) {
      return;
    }

    const chosen = table.columns.filter((column) => columns.ids.includes(column.id));
    const on = chosen.some((column) => !column[flag]);
    let next = table;

    for (const column of chosen) {
      // A key stays not null: clearing Not null leaves a key's alone
      if (flag === 'notNull' && !on && column.pk) {
        continue;
      }

      next = updateColumn(next, column.id, { [flag]: on });
    }

    this.setTable(columns.table, next);
  }

  /**
   * toggleFlags
   *
   * Args:    flag: a column's switch, from the ribbon's Column tab
   * Purpose: as K, N and U do, on the selected columns
   */
  toggleFlags(flag: 'pk' | 'notNull' | 'unique'): void {
    this.toggleFlag(flag);
  }

  /** Alt+↑ ↓ from the ribbon. */
  moveSelected(delta: -1 | 1): void {
    this.moveColumns(delta);
  }

  // The changes making the groups fit their tables, once some tables' boxes change
  private groupChanges(
    after: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
    gone: ReadonlySet<string> = new Set(),
  ): EditChange[] {
    const groups = new Map(
      this.objects(ROLE_GROUP).map(({ key, fields }) => [
        key,
        {
          minX: fields.x,
          minY: fields.y,
          maxX: fields.x + fields.width,
          maxY: fields.y + fields.height,
        },
      ]),
    );

    if (groups.size === 0) {
      return [];
    }

    const before = new Map(this.blocks().map(({ key, fields }) => [key, fields]));
    const fitted = fittedGroups(groups, before, after, gone);
    return [...fitted].map(([key, box]) => ({
      op: 'update' as const,
      id: this.host.editId(key),
      fields: box,
    }));
  }

  /**
   * snapshot
   *
   * Purpose: the tables', enums' and groups' boxes kept at a press, for `dropped` to tell which
   * moved and where they were
   */
  snapshot(): void {
    if (!this.host.page()) {
      this.before = undefined;
      return;
    }

    this.before = new Map(
      [...this.blocks(), ...this.objects(ROLE_GROUP)].map(({ key, fields }) => [
        key,
        { x: fields.x, y: fields.y, width: fields.width, height: fields.height },
      ]),
    );
  }

  /**
   * dropped
   *
   * Returns: the changes fitting the groups to their tables once a drag moved some (a table
   *          dropped on a group joins it, one dragged out leaves it; a group dragged takes its
   *          tables along, unchanged), for the drag's own step
   */
  dropped(): EditChange[] {
    const snapshot = this.before;
    this.before = undefined;

    if (!snapshot || !this.host.page()) {
      return [];
    }

    const groups = new Map<string, Rect>();
    const before = new Map<string, Box>();
    const after = new Map<string, Box>();
    // The moves of the groups dragged: their tables moved with them, and stay theirs
    const carried: { from: Box; dx: number; dy: number }[] = [];

    for (const { key, fields } of this.objects(ROLE_GROUP)) {
      groups.set(key, {
        minX: fields.x,
        minY: fields.y,
        maxX: fields.x + fields.width,
        maxY: fields.y + fields.height,
      });
      const was = snapshot.get(key);

      if (was && (was.x !== fields.x || was.y !== fields.y)) {
        carried.push({ from: was, dx: fields.x - was.x, dy: fields.y - was.y });
      }
    }

    if (groups.size === 0) {
      return [];
    }

    for (const { key, fields } of this.blocks()) {
      const was = snapshot.get(key);
      const now = { x: fields.x, y: fields.y, width: fields.width, height: fields.height };

      if (!was || (was.x === now.x && was.y === now.y)) {
        before.set(key, now);
        continue;
      }

      const along = carried.find(
        ({ from, dx, dy }) =>
          now.x - was.x === dx &&
          now.y - was.y === dy &&
          was.x >= from.x &&
          was.y >= from.y &&
          was.x + was.width <= from.x + from.width &&
          was.y + was.height <= from.y + from.height,
      );

      if (along) {
        before.set(key, now);
      } else {
        before.set(key, was);
        after.set(key, now);
      }
    }

    // Where the groups were, for the tables moved: their membership read before the move
    const groupsBefore = new Map(groups);

    for (const [key] of groups) {
      const was = snapshot.get(key);

      if (was && !carried.some(({ from }) => from === was)) {
        groupsBefore.set(key, {
          minX: was.x,
          minY: was.y,
          maxX: was.x + was.width,
          maxY: was.y + was.height,
        });
      }
    }

    const fitted = fittedGroups(groupsBefore, before, after);
    return [...fitted].map(([key, box]) => ({
      op: 'update' as const,
      id: this.host.editId(key),
      fields: box,
    }));
  }

  /**
   * setTable
   *
   * Args:    key: a table's; table: its new definition
   * Returns: whether it was applied: its text, width and height in one step, its group fitted to
   *          it; nothing when nothing changes
   */
  setTable(key: string, table: TableDef): boolean {
    const fields = this.host.fieldsOf(key);

    if (fields?.role !== ROLE_TABLE) {
      return false;
    }

    const text = writeTable(table);
    const size = tableSize(table, this.measure());
    const before = this.tableOf(key);
    // The sequences it owns follow its rename and its columns' (docs/specs/database-routines.md)
    const owners = before
      ? ownersFollowing(
          before,
          table,
          this.pageBricks(),
          (k) => this.host.editId(k),
          this.measure(),
        )
      : [];
    return this.setBlock(key, fields, text, size, owners);
  }

  /**
   * setSequence
   *
   * Args:    key: a sequence's; sequence: its new definition
   * Returns: whether it was applied: renamed, the defaults calling it follow (one step)
   */
  setSequence(key: string, sequence: SequenceDef): boolean {
    const fields = this.host.fieldsOf(key);
    const before = this.sequenceOf(key);

    if (fields?.role !== ROLE_SEQUENCE || !before) {
      return false;
    }

    const measure = this.measure();
    const follow = renameFollowing(
      ROLE_SEQUENCE,
      before.name,
      sequence.name,
      this.pageBricks(),
      (k) => this.host.editId(k),
      measure,
    );
    return this.setBlock(
      key,
      fields,
      writeSequence(sequence),
      sequenceSize(sequence, measure),
      follow,
    );
  }

  /**
   * setRoutine
   *
   * Args:    key: a routine's; routine: its new definition
   * Returns: whether it was applied: renamed, the triggers running it follow (one step)
   */
  setRoutine(key: string, routine: RoutineDef): boolean {
    const fields = this.host.fieldsOf(key);
    const before = this.routineOf(key);

    if (fields?.role !== ROLE_ROUTINE || !before) {
      return false;
    }

    const measure = this.measure();
    const follow = renameFollowing(
      ROLE_ROUTINE,
      before.name,
      routine.name,
      this.pageBricks(),
      (k) => this.host.editId(k),
      measure,
    );
    return this.setBlock(key, fields, writeRoutine(routine), routineSize(routine, measure), follow);
  }

  /**
   * setEnum
   *
   * Args:    key: an enum's; enumeration: its new definition
   * Returns: whether it was applied, as setTable
   */
  setEnum(key: string, enumeration: EnumDef): boolean {
    const fields = this.host.fieldsOf(key);

    if (fields?.role !== ROLE_ENUM) {
      return false;
    }

    return this.setBlock(
      key,
      fields,
      writeEnum(enumeration),
      enumSize(enumeration, this.measure()),
    );
  }

  /**
   * setView
   *
   * Args:    key: a view's; view: its new definition; links: the objects its reads link to, by
   *          read id (those given are made or pointed there; a read no longer in the view loses
   *          its link)
   * Returns: whether it was applied, one step: its text and size, its links, its reads' last
   *          names written again (docs/specs/database-schemas-views.md, items 9 to 11)
   */
  setView(key: string, view: ViewDef, links?: ReadonlyMap<number, string>): boolean {
    const fields = this.host.fieldsOf(key);

    if (fields?.role !== ROLE_VIEW) {
      return false;
    }

    const own = new Map<number, string>();

    for (const link of this.host.anchoredTo(key)) {
      const arrow = this.host.arrowOf(link);

      if (arrow?.role === ROLE_VIEW_READ && arrow.start.brick === key) {
        own.set(readViewLink(arrow.text), link);
      }
    }

    const reads = new Set(view.reads.map((read) => read.id));
    const objectOf = (read: number): string | undefined => {
      const given = links?.get(read);

      if (given !== undefined) {
        return given;
      }

      const link = own.get(read);
      return link === undefined ? undefined : (this.host.arrowOf(link)?.end.brick ?? undefined);
    };
    const named = refreshReadNames(view, (read) => {
      const object = objectOf(read);
      const found = object === undefined ? undefined : this.namedOf(object);
      return found ? fullName(found.schema, found.name) : undefined;
    });
    const arrows: EditChange[] = [];

    for (const [read, link] of own) {
      const given = links?.get(read);
      const arrow = this.host.arrowOf(link);

      if (!reads.has(read) || (given !== undefined && arrow?.end.brick !== given)) {
        arrows.push({ op: 'delete', kind: 'arrow', id: this.host.arrowId(link) });
      }
    }

    for (const [read, object] of links ?? []) {
      const target = this.host.fieldsOf(object);
      const kept = own.get(read);

      if (
        !reads.has(read) ||
        !target ||
        (kept !== undefined && this.host.arrowOf(kept)?.end.brick === object)
      ) {
        continue;
      }

      arrows.push({
        op: 'create',
        kind: 'arrow',
        ref: `a:${this.host.nextRef()}`,
        arrow: readLinkArrow({ key, ...fields }, { key: object, ...target }, read),
      });
    }

    return this.setBlock(key, fields, writeView(named), viewSize(named, this.measure()), arrows);
  }

  private setBlock(
    key: string,
    fields: BrickFields,
    text: string,
    size: { width: number; height: number },
    more: readonly EditChange[] = [],
  ): boolean {
    const changed: Partial<BrickFields> = {};

    if (text !== fields.text) {
      changed.text = text;
    }

    if (size.width !== fields.width) {
      changed.width = size.width;
    }

    if (size.height !== fields.height) {
      changed.height = size.height;
    }

    if (Object.keys(changed).length === 0 && more.length === 0) {
      return true;
    }

    const groups =
      changed.width !== undefined || changed.height !== undefined
        ? this.groupChanges(new Map([[key, { ...fields, ...size }]]))
        : [];
    return this.host.apply([
      ...(Object.keys(changed).length > 0
        ? [{ op: 'update' as const, id: this.host.editId(key), fields: changed }]
        : []),
      ...more,
      ...groups,
    ]);
  }

  // A relation's arrow, when the key is one
  private relationArrow(key: string): PageArrow | undefined {
    const arrow = isArrowKey(key) ? this.host.arrowOf(key) : undefined;
    return arrow?.role === ROLE_RELATION ? arrow : undefined;
  }

  // The relations with an end on a table
  private relationsOf(table: string): string[] {
    return this.host.anchoredTo(table).filter((key) => this.relationArrow(key) !== undefined);
  }

  // The relations and the views' read links with an end on a block
  private linksOf(block: string): string[] {
    return this.host.anchoredTo(block).filter((key) => {
      const role = this.host.arrowOf(key)?.role;
      return role === ROLE_RELATION || role === ROLE_VIEW_READ;
    });
  }

  /**
   * withRelations
   *
   * Args:    keys: what a copy or a duplicate takes
   * Returns: the same with the relations whose two ends are on tables taken (item 10)
   */
  withRelations(keys: readonly string[]): string[] {
    if (!this.host.page()) {
      return [...keys];
    }

    const taken = new Set(keys);
    const added: string[] = [];

    for (const key of keys) {
      for (const relation of this.linksOf(key)) {
        const arrow = this.host.arrowOf(relation);

        if (
          arrow &&
          !taken.has(relation) &&
          arrow.start.brick !== null &&
          arrow.end.brick !== null &&
          taken.has(arrow.start.brick) &&
          taken.has(arrow.end.brick)
        ) {
          taken.add(relation);
          added.push(relation);
        }
      }
    }

    return [...keys, ...added];
  }

  /**
   * renamedCopies
   *
   * Args:    changes: the creations of a paste or a duplicate
   * Returns: the same, each table, enum or view whose name is taken in its schema renamed
   *          `<name>_2` (or the next free), its size made again (item 10); a view whose read's
   *          object was not taken linked to the page's object of the read's last name, when there
   *          is one (docs/specs/database-schemas-views.md, item 19)
   */
  renamedCopies(
    given: readonly (EditChange & { op: 'create' })[],
  ): (EditChange & { op: 'create' })[] {
    // New objects, never copies of a model's: their keys left out (docs/specs/database-model-
    // pages.md, item 16), the server giving them their own
    const changes = given.map((change): EditChange & { op: 'create' } => {
      if ('brick' in change && change.brick.text.startsWith('{"v":')) {
        return { ...change, brick: { ...change.brick, text: withoutKey(change.brick.text) } };
      }

      if ('arrow' in change && change.arrow.text.startsWith('{"v":')) {
        return { ...change, arrow: { ...change.arrow, text: withoutKey(change.arrow.text) } };
      }

      return change;
    });

    if (!this.host.page()) {
      return changes;
    }

    const taken = this.names();
    const measure = this.measure();
    const routineNames = new Set(
      this.objects(ROLE_ROUTINE).map(({ fields }) => readRoutine(fields.text)?.name ?? ''),
    );
    // A copy's name free in its schema
    const free = <T extends { name: string; schema?: string }>(def: T): T => {
      const whole = copyName(taken, fullName(def.schema, def.name));
      taken.add(whole);
      return { ...def, name: splitName(whole).name };
    };
    const renamed = changes.map((change) => {
      if (!('brick' in change)) {
        return change;
      }

      const brick = change.brick;
      const table = brick.role === ROLE_TABLE ? readTable(brick.text) : undefined;
      const enumeration = brick.role === ROLE_ENUM ? readEnum(brick.text) : undefined;
      const view = brick.role === ROLE_VIEW ? readView(brick.text) : undefined;

      if (table) {
        const next = free(table);
        return next.name === table.name
          ? change
          : { ...change, brick: { ...brick, text: writeTable(next), ...tableSize(next, measure) } };
      }

      if (enumeration) {
        const next = free(enumeration);
        return next.name === enumeration.name
          ? change
          : { ...change, brick: { ...brick, text: writeEnum(next), ...enumSize(next, measure) } };
      }

      if (view) {
        const next = free(view);
        return next.name === view.name
          ? change
          : { ...change, brick: { ...brick, text: writeView(next), ...viewSize(next, measure) } };
      }

      // A sequence's name is the tables'; a function copied whole would be its own twin
      if (brick.role === ROLE_SEQUENCE || brick.role === ROLE_ROUTINE) {
        const sequence = brick.role === ROLE_SEQUENCE ? readSequence(brick.text) : undefined;
        const routine = brick.role === ROLE_ROUTINE ? readRoutine(brick.text) : undefined;
        const def = sequence ?? routine;

        if (!def) {
          return change;
        }

        const own = routine ? routineNames : taken;
        const name = copyName(own, def.name);
        own.add(name);

        if (name === def.name) {
          return change;
        }

        const made = sequence
          ? {
              text: writeSequence({ ...sequence, name }),
              ...sequenceSize({ ...sequence, name }, measure),
            }
          : routine
            ? {
                text: writeRoutine({ ...routine, name }),
                ...routineSize({ ...routine, name }, measure),
              }
            : {};
        return { ...change, brick: { ...brick, ...made } };
      }

      return change;
    });
    // The reads the copies' own links carry, by the view's ref
    const linked = new Map<string, Set<number>>();

    for (const change of renamed) {
      if ('arrow' in change && change.arrow.role === ROLE_VIEW_READ && change.arrow.start.brick) {
        const reads = linked.get(change.arrow.start.brick) ?? new Set<number>();
        reads.add(readViewLink(change.arrow.text));
        linked.set(change.arrow.start.brick, reads);
      }
    }

    const objects = this.namedObjects();
    const links: (EditChange & { op: 'create' })[] = [];

    for (const change of renamed) {
      if (!('brick' in change) || change.brick.role !== ROLE_VIEW) {
        continue;
      }

      const view = readView(change.brick.text);

      for (const read of view?.reads ?? []) {
        if (linked.get(change.ref)?.has(read.id) === true) {
          continue;
        }

        const found = resolveName(objects, read.name, ['table', 'view']);
        const target = 'key' in found ? this.host.fieldsOf(found.key) : undefined;

        if ('key' in found && target) {
          links.push({
            op: 'create',
            kind: 'arrow',
            ref: `a:${this.host.nextRef()}`,
            arrow: readLinkArrow(
              { key: change.ref, ...change.brick },
              { key: found.key, ...target },
              read.id,
            ),
          });
        }
      }
    }

    return [...renamed, ...links];
  }

  /**
   * deleteSelection
   *
   * Purpose: what is selected deleted, one step (item 9): columns out of their table with their
   *          relations; tables and enums with their relations (an enum's columns typed `text`);
   *          a group alone, its tables left where they are; relations. On a page of a model with
   *          views (docs/specs/database-model-pages.md, item 11): on a view, tables and enums
   *          removed from it only, unless `fromModel`; else deleted from every page, asked first
   */
  deleteSelection(fromModel = false, confirmed = false): void {
    const selection = this.selection();

    if (selection.kind === 'none') {
      return;
    }

    if (selection.kind === 'columns') {
      this.deleteColumns(selection.table, selection.ids);
      return;
    }

    // An index or a check out of its table, which stays selected
    if (selection.kind === 'index' || selection.kind === 'check') {
      const table = this.tableOf(selection.table);

      if (table) {
        this.part = undefined;
        this.setTable(
          selection.table,
          selection.kind === 'index'
            ? removeIndex(table, selection.id)
            : removeCheck(table, selection.id),
        );
        this.notify();
      }

      return;
    }

    const keys = [...this.host.selected()];
    const changes: EditChange[] = [];
    const deleted = new Set<string>();
    const arrows = new Set<string>();
    const gone = new Set<string>();
    const enums = new Set<string>();

    for (const key of keys) {
      if (isArrowKey(key)) {
        if (this.host.arrowOf(key)) {
          arrows.add(key);
        }

        continue;
      }

      const fields = this.host.fieldsOf(key);

      if (!fields || fields.locked) {
        continue;
      }

      deleted.add(key);

      if (BLOCKS.includes(fields.role)) {
        gone.add(key);

        // Its relations and read links go with it; its readers keep the read, missing (item 19)
        for (const relation of this.linksOf(key)) {
          arrows.add(relation);
        }
      }

      if (fields.role === ROLE_ENUM) {
        enums.add(readEnum(fields.text)?.name ?? '');
      }

      // The sequences a table owns go with it, as PostgreSQL drops them
      if (fields.role === ROLE_TABLE) {
        for (const owned of ownedSequences(
          this.tableOf(key)?.name ?? '',
          undefined,
          this.pageBricks(),
        )) {
          deleted.add(owned);
        }
      }
    }

    // What the delete does to the model (item 11), asked first when it reaches other pages
    const model =
      gone.size > 0
        ? this.host.modelDelete?.(
            [...gone].map((key) => this.host.fieldsOf(key)?.text ?? ''),
            fromModel,
          )
        : undefined;

    if (model?.ask !== undefined && !confirmed && this.host.confirm) {
      this.host.confirm(model.ask, () => {
        this.deleteSelection(fromModel, true);
      });
      return;
    }

    // An enum's columns typed `text` (a problem the rules show); not when it only leaves a view
    if (enums.size > 0 && model?.pageOnly !== true) {
      for (const { key } of this.objects(ROLE_TABLE)) {
        const table = this.tableOf(key);

        if (!table || deleted.has(key)) {
          continue;
        }

        let next = table;

        for (const column of table.columns) {
          const base = column.type.replace(/\[\]$/, '');

          if (enums.has(base)) {
            next = updateColumn(next, column.id, { type: 'text' });
          }
        }

        if (next !== table) {
          changes.push({
            op: 'update',
            id: this.host.editId(key),
            fields: { text: writeTable(next), ...tableSize(next, this.measure()) },
          });
        }
      }
    }

    for (const key of arrows) {
      changes.push({ op: 'delete', kind: 'arrow', id: this.host.arrowId(key) });
    }

    for (const key of deleted) {
      changes.push({ op: 'delete', id: this.host.editId(key) });
    }

    changes.push(...this.groupChanges(new Map(), gone));

    if (changes.length > 0 && this.host.apply(changes)) {
      this.columns = undefined;
      this.host.selectOnly([]);

      if (model && !model.pageOnly && model.keys.length > 0) {
        this.host.removedFromModel?.(model.keys);
      }
    }
  }

  // Columns deleted from their table, with the relations on them, one step
  private deleteColumns(key: string, ids: readonly number[]): void {
    const fields = this.host.fieldsOf(key);
    const table = this.tableOf(key);
    const view = this.viewOf(key);

    if (fields && view) {
      if (this.setView(key, removeViewColumns(view, ids))) {
        this.columns = undefined;
        this.host.selectOnly([key]);
        this.notify();
      }

      return;
    }

    if (!fields || !table) {
      return;
    }

    const next = removeColumns(table, ids);
    const changes: EditChange[] = [];
    const size = tableSize(next, this.measure());
    // The sequences the columns own go with them
    const names = table.columns.filter((column) => ids.includes(column.id)).map((c) => c.name);

    for (const owned of ownedSequences(table.name, names, this.pageBricks())) {
      changes.push({ op: 'delete', id: this.host.editId(owned) });
    }

    for (const relation of this.relationsOf(key)) {
      const arrow = this.relationArrow(relation);

      if (!arrow) {
        continue;
      }

      const def = readRelation(arrow.text);
      const onStart = arrow.start.brick === key && ids.includes(def.from);
      const onEnd = arrow.end.brick === key && ids.includes(def.to);

      if (onStart || onEnd) {
        changes.push({ op: 'delete', kind: 'arrow', id: this.host.arrowId(relation) });
      }
    }

    changes.push(
      {
        op: 'update',
        id: this.host.editId(key),
        fields: { text: writeTable(next), ...size },
      },
      ...this.groupChanges(new Map([[key, { ...fields, ...size }]])),
    );

    if (this.host.apply(changes)) {
      this.columns = undefined;
      this.host.selectOnly([key]);
      this.notify();
    }
  }

  /**
   * group
   *
   * Returns: the group made around the tables and enums selected (one step), its name being
   *          written in its tab (item 16); undefined when none is selected
   */
  group(): string | undefined {
    const boxes = [...this.host.selected()]
      .map((key) => this.host.fieldsOf(key))
      .filter(
        (fields): fields is BrickFields => fields !== undefined && BLOCKS.includes(fields.role),
      );

    if (boxes.length === 0) {
      return undefined;
    }

    const ref = this.host.nextRef();
    const names = new Set(this.objects(ROLE_GROUP).map(({ fields }) => fields.text));
    const brick = groupBrick(boxes, freeName(names, 'group'), this.host.bottomOrder());

    if (!this.host.apply([{ op: 'create', ref, brick }])) {
      return undefined;
    }

    this.host.selectOnly([ref]);
    this.host.openTitle(ref);
    return ref;
  }

  /**
   * groupActions
   *
   * Returns: a group's data and commands for the side panel (docs/specs/database-editor.md,
   *          items 12 and 16): a group's name is its brick's text, its tables those wholly
   *          inside its box; each command is one step
   */
  groupActions(): DatabaseGroups {
    return {
      groups: () => this.objects(ROLE_GROUP).map(({ key, fields }) => ({ key, name: fields.text })),
      groupOf: (table) => this.groupHolding(table),
      groupName: (group) => this.host.fieldsOf(group)?.text ?? '',
      groupTables: (group) => this.tablesIn(group),
      renameGroup: (group, name) => {
        const fields = this.host.fieldsOf(group);

        if (fields?.role === ROLE_GROUP && name !== '' && name !== fields.text) {
          this.host.apply([{ op: 'update', id: this.host.editId(group), fields: { text: name } }]);
        }
      },
      ungroup: (group) => {
        const tables = this.tablesIn(group);

        if (this.host.apply([{ op: 'delete', id: this.host.editId(group) }])) {
          this.host.selectOnly(tables);
        }
      },
      joinGroup: (table, group) => {
        this.joinGroup(table, group);
      },
      arrangeGroup: (group) => {
        const changes = this.arranged(arrangedTables, group);

        if (changes.length > 0) {
          this.host.apply(changes);
        }
      },
    };
  }

  // The group whose box wholly holds a table or enum, if any
  private groupHolding(table: string): string | undefined {
    const box = this.host.fieldsOf(table);

    if (!box) {
      return undefined;
    }

    return this.objects(ROLE_GROUP).find(({ fields }) => holdsBox(fields, box))?.key;
  }

  // The tables and enums wholly inside a group's box
  private tablesIn(group: string): string[] {
    const fields = this.host.fieldsOf(group);

    if (fields?.role !== ROLE_GROUP) {
      return [];
    }

    return this.blocks()
      .filter((block) => holdsBox(fields, block.fields))
      .sort((a, b) => a.fields.y - b.fields.y || a.fields.x - b.fields.x)
      .map(({ key }) => key);
  }

  // A table put in a group (under its tables), in a new one (its name being written) or out of
  // any (to the right of its group), the groups fitted to their tables again, one step
  private joinGroup(table: string, group: string | null): void {
    const fields = this.host.fieldsOf(table);

    if (!fields || !BLOCKS.includes(fields.role)) {
      return;
    }

    if (group === 'new') {
      this.host.selectOnly([table]);
      this.group();
      return;
    }

    const from = this.groupHolding(table);

    if (from === (group ?? undefined)) {
      return;
    }

    const boxOf = (f: BrickFields): Box => ({ x: f.x, y: f.y, width: f.width, height: f.height });
    const groups = new Map<string, Rect>(
      this.objects(ROLE_GROUP).map(({ key, fields: g }) => [
        key,
        { minX: g.x, minY: g.y, maxX: g.x + g.width, maxY: g.y + g.height },
      ]),
    );
    let to: Box;

    if (group === null) {
      // Out: beside its group, at its height
      const holder = from === undefined ? undefined : this.host.fieldsOf(from);
      to = {
        ...boxOf(fields),
        x: (holder ? holder.x + holder.width : fields.x) + 2 * GROUP_MARGIN,
      };
    } else {
      const target = this.host.fieldsOf(group);

      if (target?.role !== ROLE_GROUP) {
        return;
      }

      // In: under the group's lowest table, the group's box taking it in to find it there
      const bottom = this.tablesIn(group).reduce(
        (most, key) => {
          const f = this.host.fieldsOf(key);
          return f ? Math.max(most, f.y + f.height) : most;
        },
        target.y + 2 * GROUP_MARGIN,
      );
      to = { ...boxOf(fields), x: target.x + GROUP_MARGIN, y: bottom + GROUP_MARGIN };
      const rect = groups.get(group);

      if (rect) {
        groups.set(group, {
          minX: Math.min(rect.minX, to.x),
          minY: Math.min(rect.minY, to.y),
          maxX: Math.max(rect.maxX, to.x + to.width),
          maxY: Math.max(rect.maxY, to.y + to.height),
        });
      }
    }

    const before = new Map<string, Box>(this.blocks().map(({ key, fields: f }) => [key, boxOf(f)]));
    const fitted = fittedGroups(groups, before, new Map([[table, to]]));
    this.host.apply([
      { op: 'update', id: this.host.editId(table), fields: { x: to.x, y: to.y } },
      ...[...fitted].map(([key, box]) => ({
        op: 'update' as const,
        id: this.host.editId(key),
        fields: box,
      })),
    ]);
  }

  /**
   * arranged
   *
   * Args:    place: the layered places of some tables (arrangedTables), from their boxes and
   *          their relations' links; only: a group's key, to arrange its tables alone
   * Returns: the moves of Arrange every table (item 22): the tables out of groups in layers by
   *          their relations; each group's tables in layers inside it, the group fitted to them
   */
  arranged(
    place: (
      tables: readonly { key: string; fields: BrickFields }[],
      links: readonly { from: number; to: number }[],
    ) => Map<string, { x: number; y: number }>,
    only?: string,
  ): EditChange[] {
    const groups = this.objects(ROLE_GROUP);
    const blocks = this.blocks().sort((a, b) => a.fields.y - b.fields.y || a.fields.x - b.fields.x);
    const inside = (
      group: BrickFields,
      box: { x: number; y: number; width: number; height: number },
    ): boolean =>
      box.x >= group.x &&
      box.y >= group.y &&
      box.x + box.width <= group.x + group.width &&
      box.y + box.height <= group.y + group.height;
    const sets: { group?: { key: string; fields: BrickFields }; tables: typeof blocks }[] = [
      { tables: blocks.filter(({ fields }) => !groups.some((g) => inside(g.fields, fields))) },
      ...groups.map((group) => ({
        group,
        tables: blocks.filter(({ fields }) => inside(group.fields, fields)),
      })),
    ];
    const changes: EditChange[] = [];

    for (const set of sets) {
      // One group's alone, when asked (its Arrange its tables)
      if (set.tables.length === 0 || (only !== undefined && set.group?.key !== only)) {
        continue;
      }

      const index = new Map(set.tables.map((table, at) => [table.key, at]));
      const links: { from: number; to: number }[] = [];

      for (const table of set.tables) {
        for (const relation of this.linksOf(table.key)) {
          const arrow = this.host.arrowOf(relation);

          if (arrow?.start.brick !== table.key || arrow.end.brick === null) {
            continue;
          }

          // From the table a relation ends on (its key's) to the one it starts from
          const from = index.get(arrow.end.brick);
          const to = index.get(table.key);

          if (from !== undefined && to !== undefined && from !== to) {
            links.push({ from, to });
          }
        }
      }

      const placed = place(set.tables, links);
      const boxes: { x: number; y: number; width: number; height: number }[] = [];

      for (const table of set.tables) {
        const to = placed.get(table.key) ?? table.fields;
        boxes.push({ ...table.fields, x: to.x, y: to.y });

        if (to.x !== table.fields.x || to.y !== table.fields.y) {
          changes.push({
            op: 'update',
            id: this.host.editId(table.key),
            fields: { x: to.x, y: to.y },
          });
        }
      }

      if (set.group && boxes.length > 0) {
        const box = groupBox(boxes);
        const g = set.group.fields;

        if (box.x !== g.x || box.y !== g.y || box.width !== g.width || box.height !== g.height) {
          changes.push({ op: 'update', id: this.host.editId(set.group.key), fields: box });
        }
      }
    }

    return changes;
  }

  /**
   * setColor
   *
   * Args:    key: a table's, an enum's or a group's; color: a colour's index
   * Purpose: its colour set, one step. A group's fill is its tint, so it follows the colour; a
   *          table's or an enum's fill stays 0, as the server's edit_database writes them.
   */
  setColor(key: string, color: number): void {
    const arrow = this.relationArrow(key);

    // A relation's colour is its arrow's (docs/specs/database-relations-plus.md, item 12)
    if (arrow) {
      if (arrow.color !== color) {
        this.host.apply([
          { op: 'update', kind: 'arrow', id: this.host.arrowId(key), fields: { color } },
        ]);
      }

      return;
    }

    const fields = this.host.fieldsOf(key);
    const fill = fields?.role === ROLE_GROUP ? color : 0;

    if (fields && (fields.color !== color || fields.fill !== fill)) {
      this.host.apply([{ op: 'update', id: this.host.editId(key), fields: { color, fill } }]);
    }
  }

  // The panel's API, over this
  private makeEditing(): DatabaseEditor {
    return {
      selection: () => this.selection(),
      watch: (listener) => {
        this.listeners.add(listener);
        return () => {
          this.listeners.delete(listener);
        };
      },
      onFocusColumn: (listener) => {
        this.focusListeners.add(listener);
        return () => {
          this.focusListeners.delete(listener);
        };
      },
      onFocusPart: (listener) => {
        this.partListeners.add(listener);
        return () => {
          this.partListeners.delete(listener);
        };
      },
      selectPart: (table, kind, id) => {
        this.selectPart(table, kind, id);
      },
      onFocusField: (listener) => {
        this.fieldListeners.add(listener);
        return () => {
          this.fieldListeners.delete(listener);
        };
      },
      table: (key) => this.tableOf(key),
      enumeration: (key) => this.enumOf(key),
      relation: (key) => {
        const arrow = this.relationArrow(key);
        return arrow ? readRelation(arrow.text) : undefined;
      },
      colorOf: (key) => this.relationArrow(key)?.color ?? this.host.fieldsOf(key)?.color,
      relationEnds: (key) => {
        const arrow = this.relationArrow(key);
        const from = arrow?.start.brick ?? null;
        const to = arrow?.end.brick ?? null;

        if (arrow === undefined || from === null || to === null) {
          return undefined;
        }

        return {
          from,
          to,
          cardinality: cardinalityOf(arrow.startHead, arrow.endHead),
          startMin: endOfHead(arrow.startHead).min,
          endMin: endMinimum(this.tableOf(from), readRelation(arrow.text)),
        };
      },
      tables: () =>
        this.objects(ROLE_TABLE).map(({ key }) => ({ key, name: this.tableOf(key)?.name ?? '' })),
      enums: () =>
        this.objects(ROLE_ENUM)
          .flatMap(({ key, fields }) => {
            const enumeration = readEnum(fields.text);
            return enumeration
              ? [
                  {
                    key,
                    name: enumeration.name,
                    values: enumeration.values.map((value) => value.name),
                  },
                ]
              : [];
          })
          .concat(this.host.modelEnums?.() ?? []),
      setTable: (key, table) => {
        this.setTable(key, table);
      },
      setEnum: (key, enumeration) => {
        this.setEnum(key, enumeration);
      },
      setRelation: (key, relation, cardinality) => {
        this.setRelation(key, relation, cardinality);
      },
      setColor: (key, color) => {
        this.setColor(key, color);
      },
      setStartMinimum: (key, min) => {
        this.setStartMinimum(key, min);
      },
      setEndMandatory: (key, mandatory) => {
        this.setEndMandatory(key, mandatory);
      },
      selectColumns: (table, ids) => {
        this.host.selectOnly([table]);
        this.columns = ids.length > 0 ? { table, ids: [...ids] } : undefined;
        this.notify();
      },
      deleteSelection: (fromModel) => {
        this.deleteSelection(fromModel);
      },
      view: (key) => this.viewOf(key),
      views: () =>
        this.blocks([ROLE_VIEW]).flatMap(({ key }) => {
          const named = this.namedOf(key);
          return named ? [{ key, name: fullName(named.schema, named.name) }] : [];
        }),
      objects: () => this.namedObjects(),
      schemas: () =>
        [
          ...new Set(
            this.namedObjects().flatMap((named) =>
              named.schema === undefined ? [] : [named.schema],
            ),
          ),
        ].sort(),
      readLink: (key) => {
        const arrow = isArrowKey(key) ? this.host.arrowOf(key) : undefined;

        if (arrow?.role !== ROLE_VIEW_READ || arrow.start.brick === null) {
          return undefined;
        }

        return {
          view: arrow.start.brick,
          read: readViewLink(arrow.text),
          object: arrow.end.brick ?? undefined,
        };
      },
      readObject: (view, read) => {
        for (const link of this.host.anchoredTo(view)) {
          const arrow = this.host.arrowOf(link);

          if (
            arrow?.role === ROLE_VIEW_READ &&
            arrow.start.brick === view &&
            readViewLink(arrow.text) === read
          ) {
            return arrow.end.brick ?? undefined;
          }
        }

        return undefined;
      },
      setView: (key, view, links) => {
        this.setView(key, view, links);
      },
      setSchema: (keys, schema) => {
        this.setSchema(keys, schema);
      },
      // Sequences, routines and a table's parts (docs/specs/database-routines.md)
      sequence: (key) => this.sequenceOf(key),
      routine: (key) => this.routineOf(key),
      sequences: () =>
        this.objects(ROLE_SEQUENCE).map(({ key, fields }) => ({
          key,
          name: readSequence(fields.text)?.name ?? '',
        })),
      routines: () =>
        this.objects(ROLE_ROUTINE).flatMap(({ key, fields }) => {
          const routine = readRoutine(fields.text);
          return routine
            ? [{ key, name: routine.name, returns: routine.returns, args: routine.args.length }]
            : [];
        }),
      setSequence: (key, sequence) => {
        this.setSequence(key, sequence);
      },
      setRoutine: (key, routine) => {
        this.setRoutine(key, routine);
      },
      placeRoutine: (beside, routine) => this.placeRoutine(beside, routine),
      openPart: (table, part, id) => {
        this.openPart(table, part, id);
      },
      partFocus: () => this.partFocus,
      keyOfId: (id, arrow) => {
        const owners = [...this.objects(ROLE_TABLE), ...this.objects(ROLE_ENUM)];

        if (!arrow) {
          return owners.find(({ key }) => this.host.editId(key) === id)?.key;
        }

        for (const { key } of owners) {
          const found = this.relationsOf(key).find(
            (relation) => this.host.arrowId(relation) === id,
          );

          if (found !== undefined) {
            return found;
          }
        }

        return undefined;
      },
      deleteRelation: (key) => {
        if (this.relationArrow(key)) {
          this.host.apply([{ op: 'delete', kind: 'arrow', id: this.host.arrowId(key) }]);
        }
      },
    };
  }

  // A routine made right of a table (a trigger's new function), the table kept selected
  private placeRoutine(beside: string, routine: RoutineDef): string | undefined {
    const fields = this.host.fieldsOf(beside);

    if (!fields) {
      return undefined;
    }

    const brick = routineBrick(
      routine,
      fields.x + fields.width + TAB_GAP,
      fields.y,
      this.measure(),
    );
    return this.host.apply([{ op: 'create', ref: this.host.nextRef(), brick }])
      ? routine.name
      : undefined;
  }

  /**
   * setStartMinimum
   *
   * Args:    key: a relation's arrow; min: its minimum at its foreign key's end, 0 or 1
   * Purpose: its start's head set by hand (docs/specs/database-relations-plus.md, item 7), one step
   */
  setStartMinimum(key: string, min: number): void {
    const arrow = this.relationArrow(key);

    if (!arrow) {
      return;
    }

    const startHead = headOf(endOfHead(arrow.startHead).many, min);

    if (startHead !== arrow.startHead) {
      this.host.apply([
        { op: 'update', kind: 'arrow', id: this.host.arrowId(key), fields: { startHead } },
      ]);
    }
  }

  /**
   * setEndMandatory
   *
   * Args:    key: a relation's arrow; mandatory: whether its end is to say 1 (else 0..1)
   * Purpose: Not null set or cleared on its foreign key's columns, its keys left not null: the
   * end's head follows in the same step (followRelations, docs/specs/database-relations-plus.md,
   * item 6)
   */
  setEndMandatory(key: string, mandatory: boolean): void {
    const arrow = this.relationArrow(key);
    const start = arrow?.start.brick ?? null;
    const table = start === null ? undefined : this.tableOf(start);

    if (!arrow || start === null || !table) {
      return;
    }

    const columns = new Set(pairsOf(readRelation(arrow.text)).map(([from]) => from));
    const next = table.columns.reduce(
      (changed, column) =>
        columns.has(column.id) && !column.pk && column.notNull !== mandatory
          ? updateColumn(changed, column.id, { notNull: mandatory })
          : changed,
      table,
    );

    if (next !== table) {
      this.setTable(start, next);
    }
  }

  /**
   * setSchema
   *
   * Args:    keys: tables, enums and views; schema: the schema to put them in (undefined: the
   *          default)
   * Purpose: their schema set, one step (docs/specs/database-schemas-views.md, items 1 and 3:
   *          a group's Move its tables to a schema…)
   */
  setSchema(keys: readonly string[], schema: string | undefined): void {
    const measure = this.measure();
    const changes: EditChange[] = [];

    for (const key of keys) {
      const fields = this.host.fieldsOf(key);
      const table = this.tableOf(key);
      const enumeration = this.enumOf(key);
      const view = this.viewOf(key);
      const made = table
        ? {
            text: writeTable(inSchema(table, schema)),
            size: tableSize(inSchema(table, schema), measure),
          }
        : enumeration
          ? {
              text: writeEnum(inSchema(enumeration, schema)),
              size: enumSize(inSchema(enumeration, schema), measure),
            }
          : view
            ? {
                text: writeView(inSchema(view, schema)),
                size: viewSize(inSchema(view, schema), measure),
              }
            : undefined;

      if (fields && made && made.text !== fields.text) {
        changes.push({
          op: 'update',
          id: this.host.editId(key),
          fields: { text: made.text, ...made.size },
        });
      }
    }

    if (changes.length > 0) {
      this.host.apply(changes);
    }
  }

  /**
   * setRelation
   *
   * Args:    key: a relation's arrow; relation: its definition; cardinality: its new one, if
   *          changed (`1:1`, `1:N`, `N:1`, `N:N`)
   * Purpose: its text and heads written, one step; its ends are the relations' own code's
   */
  setRelation(key: string, relation: RelationDef, cardinality?: string): void {
    const arrow = this.relationArrow(key);

    if (!arrow) {
      return;
    }

    const text = writeRelation(relation);
    const many = cardinality === undefined ? undefined : headsOf(cardinality);
    // Each end keeps its minimum (the end's follows its foreign key, database-relations.ts)
    const heads = many && {
      startHead: headOf(endOfHead(many.startHead).many, endOfHead(arrow.startHead).min),
      endHead: headOf(endOfHead(many.endHead).many, endOfHead(arrow.endHead).min),
    };
    const fields: Partial<PageArrow> = {};

    if (text !== arrow.text) {
      fields.text = text;
    }

    if (heads && (heads.startHead !== arrow.startHead || heads.endHead !== arrow.endHead)) {
      fields.startHead = heads.startHead;
      fields.endHead = heads.endHead;
    }

    if (Object.keys(fields).length > 0) {
      this.host.apply([{ op: 'update', kind: 'arrow', id: this.host.arrowId(key), fields }]);
    }
  }
}
