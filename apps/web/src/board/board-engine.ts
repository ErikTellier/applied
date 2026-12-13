// The engine assembled: the board drawn in a host element, the view held and changed by the
// controls within the zoom limits, kept on its centre when the host is resized; the pointer and
// the keys given to the active tool: the selection (docs/specs/selection.md), the hand, the
// creation of a brick (docs/specs/interface-shell.md); the view zoomed by the shell's buttons; and
// what the shell shows, kept in its store; the inspector's state, presses, duplicates and deletion
// (docs/specs/inspector.md); undo and redo of the page's own changes (docs/specs/undo-redo.md);
// the zoom menu's commands: zoom on the selection, the interface hidden (docs/specs/zoom-menu.md);
// the arrows and lines drawn with the A and L tools (docs/specs/arrows.md).
import {
  HEAD_ARROW,
  HEAD_NONE,
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import {
  COLOR_INK,
  INSIDE_PAD,
  INSIDE_SIDE,
  insideOrigin,
  isIconName,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  ORDER_STEP,
  ORDER_TOP,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_FRAME,
  SHAPE_STROKE,
  SHAPE_TEXT,
  NO_ROLE,
} from '@applied/contracts/brick';
import {
  DEFAULT_LAYOUT,
  LAYOUT_COLUMN,
  LAYOUT_LAYERS,
  LAYOUT_PADDINGS,
  LAYOUT_RADIAL,
  LAYOUT_ROW,
  LAYOUT_TREE,
  DIRECTION_RIGHT,
  isGraphMode,
  packLayout,
  unpackLayout,
} from '@applied/contracts/layout';
import { graphRoute } from '@applied/contracts/graph';
import type { BrickFields } from '@applied/contracts/change';
import { toBase64 } from '@applied/contracts/stroke';
import { LayoutOverflow } from './layouts.js';
import { attachControls, type Ink, type KeyInput } from './board-controls.js';
import type { BoardEditor, EditChange } from './board-editor.js';
import { iconBrick } from './icon-set.js';
import { keyOf } from './live-layer.js';
import { BoardRenderer, boundsOf, type RenderStats } from './board-renderer.js';
import { plainExcerpt } from './board-portals.js';
import {
  boardToScreen,
  fitRect,
  fitView,
  openingView,
  pan,
  screenToBoard,
  visibleRect,
  zoomAt,
  zoomLimits,
  type Point,
  type Insets,
  type View,
  type Viewport,
  type ZoomLimits,
} from './camera.js';
import {
  closeView,
  contentsOf,
  fitBox,
  fitInside,
  keepInLevel,
  LEAVE_FILL,
  openView,
  cardOf,
  entryOfCard,
  placeOfCard,
  portalUnder,
  type CardPlace,
  spaceOf,
  thumbRect,
  PREFETCH_FILL,
  fillOf,
  zoomCrossing,
  type InsideEntry,
} from './insides.js';
import {
  arrowInspectorEdits,
  duplicateArrows,
  duplicatePairs,
  inspectorEdits,
  isLayoutProperty,
  isLookProperty,
  lineEdits,
  lineStyleOf,
  layoutEdits,
  lookEdits,
  type InspectorProperty,
  type Picked,
} from './inspector-edits.js';
import { pickedArrowOf, type PickedArrow } from './arrow-copies.js';
import { pastedText, pastedWith, readClipboard, toClipboard } from './clipboard.js';
import {
  boardSize,
  fetchImageInfo,
  IMAGE_MAX_WIDTH,
  imageBrick,
  isImageFile,
  MAX_IMAGE_BYTES,
  pixelSize,
  placeImages,
  proportioned,
  unavailableImage,
  uploadImage,
} from './images.js';
import { MAX_SELECTED } from './hit-test.js';
import { intersects, type Rect } from './rect.js';
import type { History } from './history.js';
import {
  InspectorStore,
  arrowInspectorStateOf,
  groupSummary,
  inspectorStateOf,
  type GroupingState,
  type PortalAction,
} from './inspector-state.js';
import { arrowKeyOf, arrowTarget, isArrowKey } from './arrows.js';
import {
  connectArrow,
  copyOf,
  droppedPlace,
  handleCentre,
  quickConnectChanges,
  type Place as QuickPlace,
} from './quick-connect.js';
import { movedArrow, target, type PointerInput, type Selection } from './selection.js';
import { newBrick } from './creation.js';
import { stackOrders, type StackCommand, type Stacked } from './stacking.js';
import { saveStateOf, ShellStore, zoomPercent, type Tool } from './shell-store.js';
import type { Pencil } from './pencil.js';
import {
  arrowStyleOf,
  brickStyleOf,
  shapeToolOf,
  ToolSettingsStore,
  type SettingTool,
  type ToolSettings,
} from './tool-settings.js';
import type { RawPoint } from './stroke-shape.js';
import { reserveGroups, saveTitle, thumbUrl, type BoardDescription } from '../api/client.js';
import { PAGE_TYPES, pageTypeOf, untitled } from '../diagrams/types.js';
import { arrangedTables, editId, relationEnds } from '../diagrams/database-edits.js';
import type { ColumnFlag } from '../diagrams/columns.js';
import { ROLE_COLUMN, ROLE_ENUM, ROLE_RELATION, ROLE_TABLE } from '../diagrams/database.js';
import { relationNullable, tableOfText } from '../diagrams/database-relations.js';
import { writeTable, type Detail } from '../diagrams/database-model.js';
import { RelationLinks } from './relation-links.js';
import { DatabaseFocus } from './database-focus-view.js';
import {
  blockMeasureOf,
  DatabaseInteraction,
  type DatabaseEditor,
  type DatabaseGroups,
  type DatabaseHost,
} from './database-interaction.js';
import { viewSize } from '../diagrams/database-layout.js';
import { DomNameField } from './database-name-field.js';
import { ModelViews, type ModelCommands } from './model-views.js';
import {
  createPage,
  createSection,
  deletePage,
  deleteSection,
  keepView,
  updatePage,
  updateSection,
  writeOrder,
  type DeletedPage,
  type DeletedSection,
  type Notebook,
  type NotebookOrder,
  type NotebookPage,
  type PageProblem,
  type PageSettings,
} from '../api/notebook.js';
import { MARK_ERROR, MARK_WARNING } from './selection-overlay.js';
import {
  arranged,
  boardNotebook,
  boardPage,
  MAX_PAGE_DEPTH,
  orderOf,
  pageNear,
  placeOf,
  restoredPage,
  restoredSection,
  withoutPage,
  withoutSection,
  withPage,
  withSection,
} from './notebook.js';
import { GroupIds } from './group-ids.js';
import { grouped, remapped, ungrouped, unitsOf } from './groups.js';
import type { AlignEdge, DistributeAxis } from './align.js';
import type { SelectionBoxStore } from './selection-box.js';
import { selectionTools } from './selection-tools.js';

/** How much − and + zoom, a press. */
export const ZOOM_STEP = 1.25;

// "Zoom sur la sélection": the screen pixels kept around the selection, and the largest zoom
const SELECTION_MARGIN_PX = 48;
const SELECTION_MAX_SCALE = 4;

// The room left around the selection by a frame drawn around it, in board units
const FRAME_AROUND_MARGIN = 40;

/**
 * The size of a page's card dropped from the lists (docs/specs/ribbon-unified.md, item 12), in
 * board units: a thumbnail's.
 */
export const CARD_SIZE = { width: 320, height: 200 };

// The screen the page's header (its title and date, at the top left), its buttons (top
// right) and the zoom menu (bottom right) cover (styles.css, .page-header, .page-buttons,
// .zoom-menu): a page opened or fitted shows its contents below and between them
const PAGE_INSETS: Insets = { top: 104, right: 40, bottom: 80, left: 40 };

// Shift+A's layout (docs/specs/container-layout.md, item 8): gap 8 and padding 16, by their indexes
// in LAYOUT_GAPS and LAYOUT_PADDINGS
const WRAP_GAP = 1;
const WRAP_PADDING = 2;
// The graph modes' keys, with Shift, by the key's code (docs/specs/auto-layout.md, item 13)
const GRAPH_KEYS: Partial<Record<string, number>> = {
  KeyT: LAYOUT_TREE,
  KeyY: LAYOUT_LAYERS,
  KeyR: LAYOUT_RADIAL,
};

// How long a flight into a portal or out of it takes, in ms (docs/specs/portals.md, item 5)
const FLIGHT_MS = 250;

// The badge's corner of a portal, in screen pixels: a click there opens it (docs/specs/portals.md)
const BADGE_PX = { width: 48, height: 22 };

// A Database page's detail levels by Alt and a digit (docs/specs/database-detail-levels.md, item 5)
const ALT_LEVELS: Record<string, Detail | undefined> = {
  Digit1: 'full',
  Digit2: 'keys',
  Digit3: 'header',
};

// The tools' shortcuts (letters, any case, without Ctrl)
const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  r: 'rectangle',
  o: 'ellipse',
  d: 'diamond',
  n: 'note',
  t: 'text',
  f: 'frame',
  a: 'arrow',
  l: 'line',
  p: 'pencil',
};

// A Database page's keys, over the board's (docs/specs/diagram-pages.md, item 17): its tools take
// T, R and E, so its Text is X; the shapes and links of a whiteboard are not offered there
const DATABASE_KEYS: Record<string, Tool | undefined> = {
  t: 'table',
  r: 'relation',
  e: 'enum',
  w: 'view',
  // docs/specs/database-routines.md: S a sequence, U a function (F is the focus's)
  s: 'sequence',
  u: 'routine',
  x: 'text',
  o: undefined,
  d: undefined,
  f: undefined,
  l: undefined,
};

// A Database page's key on a selection of tables: G groups them (docs/specs/database-editor.md,
// item 16); its other keys are the interaction's (database-interaction.ts)
const DATABASE_SELECTION_KEYS: Record<string, 'group' | undefined> = {
  g: 'group',
};

// Whether a tool draws a brick (a rectangle, an ellipse, a diamond, a note, a free text or a
// frame), and which shape
const drawsBricks = (tool: Tool): boolean =>
  tool === 'rectangle' ||
  tool === 'ellipse' ||
  tool === 'diamond' ||
  tool === 'note' ||
  tool === 'text' ||
  tool === 'frame';
const TOOL_SHAPES: Partial<Record<Tool, number>> = {
  ellipse: SHAPE_ELLIPSE,
  diamond: SHAPE_DIAMOND,
  note: SHAPE_NOTE,
  text: SHAPE_TEXT,
  frame: SHAPE_FRAME,
};
const shapeOf = (tool: Tool): number => TOOL_SHAPES[tool] ?? SHAPE_RECTANGLE;

// Whether a tool draws an arrow or a line
const drawsArrows = (tool: Tool): boolean =>
  tool === 'arrow' || tool === 'line' || tool === 'relation';

// Whether a tool places a table or an enum where it is clicked (docs/specs/diagram-pages.md)
const placesTables = (tool: Tool): boolean =>
  tool === 'table' ||
  tool === 'enum' ||
  tool === 'view' ||
  tool === 'sequence' ||
  tool === 'routine';

/**
 * DatabaseCommand
 *
 * Usage:  a command of a Database page's selection tabs (docs/specs/database-editor.md, item 19):
 * a column added to the table selected (after the column selected), a column's switch toggled,
 * the columns selected moved, a table's colour or icon set (an icon library's name), a group's
 * frame taken off its tables.
 */
export type DatabaseCommand =
  | 'addRow'
  | `flag:${ColumnFlag}`
  | 'moveUp'
  | 'moveDown'
  | `color:${number}`
  | `icon:${string}`
  | 'ungroup';

/**
 * BoardEngine
 *
 * Usage:  what startBoard gives back while the board is shown.
 * Fields:
 *   - view:      the view now
 *   - stats:     what the last frame drew
 *   - editor:    the editing API (docs/specs/live-layer.md)
 *   - selection: the bricks selected and hovered (docs/specs/selection.md)
 *   - pencil:    the line drawn with the Pencil and its settings (docs/specs/pencil.md)
 *   - shell:     what the shell shows (docs/specs/interface-shell.md)
 *   - inspector: what the inspector shows, undefined while hidden (docs/specs/inspector.md)
 *   - history:   the page's own changes, in steps (docs/specs/undo-redo.md)
 *   - pointer:   the board point under the pointer, undefined off the board
 *   - viewport:  the board's size on the screen, in CSS pixels
 *   - description, lastSyncAt, pollFailing: the board's description last read, when, and
 *                whether reading it fails (for the stats)
 *   - setTool:   makes a tool the active one
 *   - zoomBy, zoomTo, fitAll: the view zoomed around the screen's centre by a factor, to a
 *                scale, or fitted to the board
 *   - zoomToSelection: the selected bricks centred, as large as they fit (at most 400 %)
 *   - setUiHidden: the title, the tools and the inspector hidden or shown again
 *   - rename:    the board's title saved; rejects, the title given back, when it is refused
 *   - edit:      sets a property of the bricks selected, one change per brick that differs
 *   - duplicate: copies the bricks selected, the copies selected; removeSelected: deletes them
 *   - stack:     a stacking command on the bricks selected (docs/specs/stacking-order.md);
 *                stackable: which of the four would change something seen
 *   - undo, redo: the last step undone, or redone; its bricks selected
 *   - copy, cut, paste: the clipboard's text of the bricks selected (cut: then deleted), or the
 *                bricks (or a text) of a clipboard's text pasted under the pointer
 *                (docs/specs/copy-paste.md)
 *   - focus:     gives the keyboard back to the board
 *   - stop:      removes the controls and the canvas, frees the GPU
 */
export interface BoardEngine {
  /** A whiteboard page's thumbnail by its region, as baked for its cards; undefined before. */
  pageThumb: (region: number) => string | undefined;
  readonly view: View;
  /** The level the view is in: the region of the page shown (0 for the first page). */
  readonly level: number;
  readonly stats: RenderStats;
  readonly editor: BoardEditor;
  readonly selection: Selection;
  readonly pencil: Pencil;
  /** Each tool's settings, kept for its next brick (docs/specs/whiteboard-shell.md, §4). */
  readonly toolSettings: ToolSettingsStore;
  /**
   * A tool's setting chosen in the tool's bar, for its next brick or arrow; a shape kind also
   * makes its tool (the Rectangle's for an outline) the one in use.
   */
  setToolSetting: <T extends SettingTool, K extends keyof ToolSettings[T]>(
    tool: T,
    key: K,
    value: ToolSettings[T][K],
  ) => void;
  readonly shell: ShellStore;
  readonly inspector: InspectorStore;
  readonly history: History;
  readonly pointer: Point | undefined;
  readonly viewport: Viewport;
  readonly description: BoardDescription;
  readonly lastSyncAt: number | undefined;
  readonly pollFailing: boolean;
  setTool: (tool: Tool) => void;
  zoomBy: (factor: number) => void;
  zoomTo: (scale: number) => void;
  fitAll: () => void;
  zoomToSelection: () => void;
  setUiHidden: (hidden: boolean) => void;
  rename: (title: string) => Promise<void>;
  edit: (property: InspectorProperty, value: number | boolean) => void;
  duplicate: () => void;
  /** The tables selected gathered in a table group (docs/specs/diagram-pages.md, item 17). */
  groupTables: () => void;
  /**
   * The bricks and arrows a problem is about selected and framed (docs/specs/diagram-pages.md,
   * item 7): ids as the API gives them.
   */
  showProblem: (bricks: readonly number[], arrows: readonly number[]) => void;
  /** A brick selected alone and the view flown to it (a path's table, a search's pick). */
  showBlock: (key: string) => void;
  /**
   * A diagram page's problems, marked on the board (docs/specs/diagram-pages.md, items 6 and 9):
   * an empty list on another page.
   */
  setProblems: (problems: readonly PageProblem[]) => void;
  /** A command of a Database page's selection tab (docs/specs/diagram-pages.md, item 17). */
  database: (command: DatabaseCommand) => void;
  /** Arrange every table of a Database page (Shift+A), in layers by their relations. */
  arrangeTables: () => void;
  /**
   * The side panel's API on a Database page (docs/specs/database-editor.md, item 12): what is
   * selected, the definitions, their edits, and `onFocusColumn` for the column to open; undefined
   * on another page.
   */
  databaseEditing: () => DatabaseEditor | undefined;
  /** A Database page's groups for the side panel: their names, tables and commands (item 16). */
  databaseGroups: () => DatabaseGroups | undefined;
  /** A Database page's focus and path (docs/specs/database-detail-levels.md); undefined on
   * another page. */
  databaseFocus: () => DatabaseFocus | undefined;
  /** The detail level the tables and enums given share (undefined: the page's), if one. */
  detailOf: (keys?: readonly string[]) => Detail | undefined;
  /** A detail level set on tables and enums (undefined: every one of the page), one step. */
  setDetail: (keys: readonly string[] | undefined, level: Detail) => void;
  /** A Database page's model on several pages (docs/specs/database-model-pages.md). */
  model: ModelCommands;
  stack: (command: StackCommand) => void;
  stackable: () => Record<StackCommand, boolean>;
  /** Ctrl+G and Ctrl+Shift+G (docs/specs/groups.md). */
  group: () => void;
  ungroup: () => void;
  /** Ctrl+Shift+L and the inspector's padlock (docs/specs/lock.md). */
  toggleLock: () => void;
  /**
   * The whiteboard shell's selection bar and context menu (docs/specs/whiteboard-shell.md, items
   * 5 and 6): the selection's box on the screen; the objects selected lined up or spaced, one
   * step each; Ctrl+A; the context menu opened at a point of the window (on the selection, or
   * on the board when nothing is selected), or closed (the shell's `contextMenu`).
   */
  readonly selectionBox: SelectionBoxStore;
  align: (edge: AlignEdge) => void;
  distribute: (axis: DistributeAxis) => void;
  selectAll: () => void;
  openContextMenu: (x: number, y: number, on?: 'selection' | 'board') => void;
  closeContextMenu: () => void;
  removeSelected: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => string | undefined;
  cut: () => string | undefined;
  paste: (text: string) => boolean;
  /** Pictures chosen in a file picker, placed at the view's centre as a drop places them. */
  addImages: (files: readonly File[]) => void;
  /** The pictures selected given their file's proportions, their width kept (docs/specs/images.md). */
  originalProportions: () => void;
  /**
   * The icon library (docs/specs/icon-library.md): opened to add icons, or to replace the icon
   * selected; closed.
   */
  openLibrary: (mode: 'add' | 'replace') => void;
  closeLibrary: () => void;
  /** An icon placed at a point of the screen (a drop), or the view's centre; selected. */
  placeIcon: (name: string, point?: Point) => void;
  /** The icon selected given another name. */
  replaceIcon: (name: string) => void;
  /** Move to new page and Open page, from the ribbon and the inspector (docs/specs/notebook.md, items 4 and 6). */
  portalAction: (action: PortalAction) => void;
  /** The notebook's sections and pages, and the page shown (docs/specs/notebook.md). */
  readonly notebook: NotebookActions;
  focus: () => void;
  stop: () => void;
}

/**
 * NotebookActions
 *
 * Usage:  what the lists, the page header and the keys do to the notebook (docs/specs/
 * notebook.md). Each change is shown at once, sent to the API, and kept as a step of the history
 * of the page shown once it is done (adding a page opens it, so its step is the new page's;
 * deleting the page shown opens the one before it, whose step it becomes).
 *   - openPage: a page shown, its view as last left; `back`, `forward`: the window's history
 *   - addSection: a section at the end, with a first page, opened; addPage: a page at the end of
 *     a section, or under a page (after its subpages), opened; of the type given (a page type's
 *     id: `whiteboard`, `note`, or a diagram's, `database`), else of the page shown's
 *     (docs/specs/notes.md, diagram-pages.md)
 *   - renameSection, recolourSection, renamePage: their names; deleteSection, deletePage: gone
 *     (a section with its pages), the last one refused
 *   - arrange: the notebook arranged so (a drag in the lists)
 *   - foldPage: a page's subpages folded or unfolded in the lists, kept in the project; a view,
 *     not a step of the history (docs/specs/page-tree.md)
 *   - setPageSettings: a diagram page's settings (its design checks,
 *     docs/specs/database-design-checks.md, item 21), saved; not a step of the history
 */
export interface NotebookActions {
  openPage: (id: number) => void;
  back: () => void;
  forward: () => void;
  addSection: () => void;
  addPage: (section: number, parent?: number, type?: string) => void;
  /** A view of a Database page's model, opened with the table picker (database-model-pages.md). */
  addView: (main: number) => void;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  arrange: (order: NotebookOrder) => void;
  foldPage: (id: number, folded: boolean) => void;
  setPageSettings?: (id: number, settings: PageSettings) => Promise<void>;
  /**
   * A card of a page, centred on a point of the window (where a page of the lists was dropped,
   * docs/specs/ribbon-unified.md, item 12), at the view's centre without one; selected.
   */
  addCard: (id: number, point?: Point) => void;
  /**
   * A search's result: its page opened, the view flown to the brick found on it, if any, and that
   * brick selected once there.
   */
  find: (
    id: number,
    box?: { x: number; y: number; width: number; height: number },
    brick?: number,
    then?: () => void,
  ) => void;
}

/**
 * startBoard
 *
 * Args:    host: the element the board fills; board: the board's description
 * Returns: the running engine, the whole board in view (an empty board's origin at 100 %);
 * rejects when the browser cannot draw it (no WebGL)
 */
export async function startBoard(host: HTMLElement, board: BoardDescription): Promise<BoardEngine> {
  let limits = zoomLimits(boundsOf(board), { width: 1, height: 1 });
  let view: View = { centerX: 0, centerY: 0, scale: 1 };
  // The page's own references for the bricks it creates: unique within the page
  const prefix = `n${Math.random().toString(36).slice(2, 8)}-`;
  let created = 0;

  const onResize = (viewport: Viewport): void => {
    // The view keeps its centre and its zoom, within the limits of the new size
    limits = zoomLimits(levelBounds(), viewport);
    setView({ ...view, scale: Math.min(Math.max(view.scale, limits.minScale), limits.maxScale) });
  };

  const renderer = await BoardRenderer.create(host, board, onResize);
  const selection = renderer.selection;
  const creation = renderer.creation;
  const arrowCreation = renderer.arrowCreation;
  const pencil = renderer.pencil;
  const toolSettings = new ToolSettingsStore();
  const editor = renderer.editor;
  const history = renderer.history;
  const shell = new ShellStore({
    tool: 'select',
    zoom: 100,
    save: 'saved',
    empty: board.count === 0,
    title: board.title,
    uiHidden: false,
    hasSelection: false,
    unreadable: false,
    library: 'closed',
    notebook: board.notebook ?? boardNotebook(board.title),
    page: 0,
    canBack: false,
    canForward: false,
  });
  // The title's revision last shown from the description, the title the API last gave, and
  // whether one is being saved (the description's title then waits for its new revision)
  let titleRev = board.titleRev;
  let savedTitle = board.title;
  let renaming = false;
  const inspector = new InspectorStore();
  // The selection's bar and context menu (docs/specs/whiteboard-shell.md, items 5 and 6)
  const tools = selectionTools({
    selection,
    fieldsOf: (key) => editor.fieldsOf(key),
    arrowRoute: (key) => editor.arrowRoute(key),
    groupsOf: (key) => editor.groupsOf(key),
    apply: (changes) => {
      history.apply(changes);
    },
    shell,
    view: () => view,
    viewport: () => renderer.viewport,
    level: () => level,
    input: (point) => input(point, false),
    canvas: renderer.canvas,
  });
  // The group ids this page hands out, a block reserved ahead (docs/specs/groups.md)
  const groupIds = new GroupIds(reserveGroups);
  void groupIds.ready().catch(() => undefined);

  // The bricks selected, with their fields
  const picked = (keys: Iterable<string> = selection.selected): Picked[] => {
    const bricks: Picked[] = [];

    for (const key of keys) {
      const fields = editor.fieldsOf(key);

      if (fields) {
        bricks.push({ key, fields });
      }
    }

    return bricks;
  };

  // The arrows selected, with their fields and the direction of their middle segments
  const pickedArrows = (keys: Iterable<string> = selection.selected): PickedArrow[] => {
    const arrows: PickedArrow[] = [];

    for (const key of keys) {
      const drawn = isArrowKey(key) ? editor.arrowRoute(key) : undefined;

      if (drawn) {
        arrows.push(pickedArrowOf(key, drawn));
      }
    }

    return arrows;
  };

  // The bricks and arrows selected, and those inside a frame selected (docs/specs/frames.md, Key
  // functionality 6): what a copy, a cut or a duplicate takes
  const carried = (): string[] => {
    const contents = selection.contentsOf(selection.selected);
    // On a Database page, with the relations between the tables taken
    // (docs/specs/database-editor.md, item 10)
    return databaseUi.withRelations([
      ...selection.selected,
      ...contents.bricks,
      ...contents.arrows,
    ]);
  };

  // The inspector shown for the bricks selected with the Selection tool (for the arrows when no
  // brick is), hidden while they move
  const refreshInspector = (): void => {
    // The Pencil's card shows its settings while it is on (docs/specs/pencil.md)
    if (shell.get().tool === 'pencil') {
      inspector.set({
        kind: 'pencil',
        color: pencil.settings.color,
        width: pencil.settings.width,
        strokeKind: pencil.settings.kind,
      });
      return;
    }

    if (shell.get().tool !== 'select' || selection.dragging) {
      inspector.set(undefined);
      return;
    }

    const bricks = picked();
    const shown =
      bricks.length > 0
        ? inspectorStateOf(
            bricks.map((brick) => brick.fields),
            pickedArrows().map((arrow) => arrow.fields),
          )
        : arrowInspectorStateOf(pickedArrows().map((arrow) => arrow.fields));
    // While a text is written, the Lines row shows the lines under its caret
    const covered = renderer.textField?.covered();
    inspector.set(
      shown && {
        ...shown,
        ...(covered && 'lineStyles' in shown && shown.lineStyles ? { lineStyles: covered } : {}),
        ...grouping(bricks),
        ...(selection.locked ? { locked: true } : {}),
      },
    );
  };

  // What the inspector shows of groups: Ungroup and the count of what it holds for a group,
  // Group for several objects, nothing otherwise
  const grouping = (bricks: Picked[]): GroupingState => {
    if (selection.locked) {
      return {};
    }

    if (selection.group !== undefined) {
      const strokes = bricks.filter((brick) => brick.fields.shape === SHAPE_STROKE).length;
      const arrows = [...selection.selected].filter((key) => isArrowKey(key)).length;

      return {
        grouping: 'ungroup',
        groupSummary: groupSummary(bricks.length - strokes, strokes, arrows),
      };
    }

    const paths = [...selection.selected].map((key) => editor.groupsOf(key));
    return unitsOf(paths, selection.scope) >= 2 ? { grouping: 'group' } : {};
  };

  // The changes giving the objects selected these groups, those whose groups change
  const regroup = (keys: string[], before: (readonly number[])[], after: number[][]) =>
    keys.flatMap((key, i): EditChange[] =>
      JSON.stringify(before[i]) === JSON.stringify(after[i])
        ? []
        : isArrowKey(key)
          ? [
              {
                op: 'update',
                kind: 'arrow',
                id: arrowTarget(key),
                fields: { groups: after[i] ?? [] },
              },
            ]
          : [{ op: 'update', id: target(key), fields: { groups: after[i] ?? [] } }],
    );

  // Ctrl+G: the objects selected made one group, below the groups the selection is inside, one
  // step; the selection then that group. Waits for an id when none is reserved yet
  const group = (): void => {
    // A locked object's groups are not changed (docs/specs/lock.md)
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = [...selection.selected];
    const paths = keys.map((key) => editor.groupsOf(key));

    if (unitsOf(paths, selection.scope) < 2) {
      return;
    }

    const id = groupIds.take();

    if (id === undefined) {
      void groupIds.ready().then(group, () => undefined);
      return;
    }

    const next = grouped(paths, selection.scope, id);

    if (!next) {
      return;
    }

    selection.close();

    try {
      history.apply(regroup(keys, paths, next));
    } catch {
      // A member no longer on the page: nothing grouped
      return;
    }

    selection.selectOnly(keys, true);
  };

  // Ctrl+Shift+G: the groups selected undone, what each held selected, one step
  const ungroup = (): void => {
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = [...selection.selected];
    const paths = keys.map((key) => editor.groupsOf(key));
    const next = ungrouped(paths, selection.scope);

    if (!next) {
      return;
    }

    selection.close();

    try {
      history.apply(regroup(keys, paths, next));
    } catch {
      return;
    }

    selection.selectOnly(keys, true);
  };

  // Copies made with new groups: the groups copied given ids of their own, so the copies are not
  // members of the originals' (docs/specs/groups.md); without enough ids reserved, in none. A copy
  // is never locked (docs/specs/lock.md)
  const freshGroups = <T extends EditChange & { op: 'create' }>(copies: T[]): T[] => {
    const made = copies.map((change) =>
      'kind' in change
        ? { ...change, arrow: { ...change.arrow, locked: false } }
        : { ...change, brick: { ...change.brick, locked: false } },
    );
    const paths = made.map((change) => ('kind' in change ? change.arrow : change.brick).groups);
    const old = new Set(paths.flat());

    if (old.size === 0) {
      return made;
    }

    const enough = groupIds.left >= old.size;
    const next = enough ? remapped(paths, () => groupIds.take() ?? 0) : paths.map(() => []);

    if (!enough) {
      void groupIds.ready().catch(() => undefined);
    }

    return made.map((change, i) =>
      'kind' in change
        ? { ...change, arrow: { ...change.arrow, groups: next[i] ?? [] } }
        : { ...change, brick: { ...change.brick, groups: next[i] ?? [] } },
    );
  };

  // The path last shown, as a key: the shell is told only when it changed
  // The keyboard given back to the board
  const focusBoard = (): void => {
    renderer.canvas.focus({ preventScroll: true });
  };

  // The notebook (docs/specs/notebook.md): its sections and pages as last shown, the page shown
  // (the one the address names, else the first) and its level, the region its bricks live in (0
  // for the board). The description's notebook waits while a change is under way, so the lists
  // never step back to what the API had before it
  let notebook = shell.get().notebook;
  let page = pageAsked(notebook);
  let pageLevel = page.region;
  // Relations (docs/specs/database-editor.md, item 3): whether a table's column may be null, and
  // a table's definition (its relations' ends' minimums and composite rows, docs/specs/
  // database-relations-plus.md); the definition read once per text
  const databaseRows = {
    nullable: (brick: number | string, column: number): boolean =>
      relationNullable(editor.fieldsOf(typeof brick === 'number' ? keyOf(brick) : brick), column),
    table: (brick: number | string) => {
      const fields = editor.fieldsOf(typeof brick === 'number' ? keyOf(brick) : brick);
      return fields?.role === ROLE_TABLE ? tableOfText(fields.text) : undefined;
    },
  };
  // A focus is the page's: another page ends it (docs/specs/database-detail-levels.md, item 9).
  // Set once the focus exists, which is made after the first page is followed.
  const endFocus: { current?: () => void } = {};
  // The arrows told whether the page shown is a Database page: its relations drawn as such
  const followPage = (): void => {
    editor.arrows.setDatabase(page.diagram === 'database' ? databaseRows : undefined);
    endFocus.current?.();
  };
  followPage();
  let notebookPending = 0;
  let notebookSeen = board.notebook;
  // How many entries of the window's history this board pushed before the one shown: Back
  // leads somewhere of the board while there are some
  let depth = historyDepth();
  // The deepest entry pushed since the last page opened: Forward leads there while deeper than
  // the one shown
  let top = depth;
  shell.set({ page: page.id, canBack: depth > 0 });
  history.usePage(String(page.id));
  // The level the view is in: the page's region (pageLevel). A page's view never leaves it
  let level = pageLevel;
  // The last view of each level left in this session, where coming back to it lands
  const lastViews = new Map<number, View>();

  // A Database page's interaction (docs/specs/database-editor.md, items 7 to 16 and 22): its
  // tables, enums and groups one brick each, the columns selected, the keys, the header's name
  // written in place, and the side panel's API (DatabaseEditing)
  const nameField = new DomNameField(renderer.canvas, focusBoard);
  const databaseHost: DatabaseHost = {
    active: () => page.diagram === 'database' && shell.get().tool === 'select',
    page: () => page.diagram === 'database',
    fieldsOf: (key) => editor.fieldsOf(key),
    arrowOf: (key) => editor.arrowOf(key),
    bricks: () => {
      const bounds = diagramArea();
      return bounds ? renderer.bricksIn(bounds).map((hit) => hit.key) : [];
    },
    bricksNear: (x, y) => renderer.bricksAt(x, y),
    anchoredTo: (key) => editor.arrows.anchoredTo(key),
    renamed: (key) => editor.renamed(key),
    apply: (changes) => {
      try {
        history.apply(changes);
        modelViews.applied(changes);
        return true;
      } catch {
        // Refused (out of the board's extent): nothing changed
        return false;
      }
    },
    nextRef: () => nextRef(),
    measure: () => renderer.measure,
    selected: () => selection.selected,
    selectOnly: (keys) => {
      selection.selectOnly(keys);
    },
    busy: () => selection.busy || selection.editing !== undefined,
    bottomOrder: () => Math.max(1, editor.orders().bottom - ORDER_STEP),
    toScreen: (x, y) => boardToScreen(view, renderer.viewport, { x, y }),
    scale: () => view.scale,
    editId: (key) => editId(key),
    arrowId: (key) => arrowTarget(key),
    reveal: (box) => {
      const topLeft = boardToScreen(view, renderer.viewport, box);
      const { width, height } = renderer.viewport;

      if (
        topLeft.x < 40 ||
        topLeft.y < 80 ||
        topLeft.x + box.width * view.scale > width - 40 ||
        topLeft.y + box.height * view.scale > height - 100
      ) {
        setView({ ...view, centerX: box.x + box.width / 2, centerY: box.y + box.height / 2 });
        moved();
      }
    },
    openTitle: (key) => {
      selection.openNew(key);
    },
    // One model on several pages (docs/specs/database-model-pages.md)
    modelNames: () => modelViews.names(),
    modelEnums: () => modelViews.enums(),
    modelDelete: (texts, fromModel) => modelViews.deleteOf(texts, fromModel),
    confirm: (message, yes) => {
      modelViews.confirm(message, yes);
    },
    removedFromModel: (keys) => {
      modelViews.removed(keys);
    },
  };
  const databaseUi = new DatabaseInteraction(databaseHost, nameField, (decor) => {
    renderer.setDatabaseDecor(decor);
  });
  // A view's size, for the views kept in step with what they read (the editor's expand), in the
  // board's font once it is loaded (docs/specs/database-schemas-views.md, item 12)
  editor.viewSize = (definition) => viewSize(definition, blockMeasureOf(renderer.measure));

  // A Database page's focus on a table's neighbours and path between two tables
  // (docs/specs/database-detail-levels.md, items 9 to 13): a view, drawn by the renderer
  const databaseFocus = new DatabaseFocus({
    page: () => page.diagram === 'database',
    bricks: () => databaseHost.bricks(),
    fieldsOf: (key) => editor.fieldsOf(key),
    arrowOf: (key) => editor.arrowOf(key),
    anchoredTo: (key) => editor.arrows.anchoredTo(key),
    keysOf: (key) => editor.keysOf(key),
    selected: () => selection.selected,
    show: (bricks, faded, lit) => {
      renderer.setFocus(bricks, faded, lit);
    },
    reveal: (boxes) => {
      revealBoxes(boxes);
    },
    notice: (text) => {
      renderer.uploads.notice(text);
    },
  });
  endFocus.current = () => {
    databaseFocus.end();
  };
  // The model of a Database page shown and its other pages (docs/specs/database-model-pages.md)
  const modelViews = new ModelViews({
    page: () => page,
    seq: () => renderer.description.seq,
    pending: () => editor.pending,
    shell,
    history,
    ui: () => databaseUi,
    fieldsOf: (key) => editor.fieldsOf(key),
    keyOfId: (id) => editor.keyOfId(id),
    idOf: (key) => editor.idOf(key),
    selected: () => selection.selected,
    center: () => ({ x: view.centerX, y: view.centerY }),
    scale: () => view.scale,
    toScreen: (x, y) => boardToScreen(view, renderer.viewport, { x, y }),
    canvas: renderer.canvas,
    show: (shown, id) => {
      openPage(shown);
      showBrickWhenLoaded(id);
    },
  });

  // The view set, kept within its level, the zoom and the path shown
  const setView = (next: View): void => {
    view = keepInLevel(next, level);
    renderer.setView(view);
    shell.set({ zoom: zoomPercent(view.scale) });
    tools.place();
    // A table's name being written follows its header, a model's hints their tables
    databaseUi.follow();
    modelViews.follow();
  };

  // What the page shown holds: the board's bounds for the board's page, else its region's
  const pageBounds = (): Rect | undefined =>
    page.region === 0 ? boundsOf(renderer.description) : (page.bounds ?? undefined);

  // The view a page opens on: its contents whole (at 100 % at most), or for an empty page of a
  // region its origin at the screen's top left
  const openingPage = (): View => {
    const bounds = pageBounds();

    if (bounds || page.region === 0) {
      return openingView(bounds, renderer.viewport, PAGE_INSETS);
    }

    const origin = insideOrigin(page.region);
    return {
      centerX: origin.x + renderer.viewport.width / 2,
      centerY: origin.y + renderer.viewport.height / 2,
      scale: 1,
    };
  };

  // What the level holds: the page's bounds
  const levelBounds = (): Rect | undefined => pageBounds();

  // The zoom's range: from the level's own bounds, as the board's from its own
  const limitsOf = (): ZoomLimits => limits;

  // The view showing the page whole
  const fitLevel = (): View => {
    const bounds = pageBounds();
    return bounds ? fitView(bounds, renderer.viewport, PAGE_INSETS) : openingPage();
  };

  // A flight under way, to stop when another begins
  let flight: number | undefined;

  // The view flown from where it is to `to` in its level: the centre straight, the zoom on a log
  // scale, in FLIGHT_MS; `done` once there
  const fly = (to: View, done?: () => void): void => {
    if (flight !== undefined) {
      cancelAnimationFrame(flight);
    }

    const from = view;
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / FLIGHT_MS);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      setView({
        centerX: from.centerX + (to.centerX - from.centerX) * eased,
        centerY: from.centerY + (to.centerY - from.centerY) * eased,
        scale: from.scale * (to.scale / from.scale) ** eased,
      });
      moved();

      if (t < 1) {
        flight = requestAnimationFrame(step);
      } else {
        flight = undefined;
        done?.();
      }
    };
    flight = requestAnimationFrame(step);
  };

  // The view moved to another level, at `next` (in its units): the level left remembers where
  // the view was (`left`: before the flight that led to the swap), the selection and any text
  // open are closed, the zoom's range is the new level's
  const enter = (space: number, next: View, left: View = view): void => {
    lastViews.set(level, left);
    selection.close();
    selection.selectOnly([]);
    level = space;
    limits = zoomLimits(levelBounds(), renderer.viewport);
    setView(next);
  };

  // The page's address: `?page=<id>` (docs/specs/notebook.md, item 5)
  const addressOf = (): string => {
    const url = new URL(window.location.href);
    url.searchParams.set('page', String(page.id));
    url.searchParams.delete('in');
    return url.pathname + url.search + url.hash;
  };

  // The page's address pushed in the browser's history, with the card it was opened through (so
  // a zoom out can go Back through it), unless the page is there already
  const pushAddress = (via?: CardPlace): void => {
    const here = window.location.pathname + window.location.search + window.location.hash;

    if (addressOf() !== here) {
      depth += 1;
      // A new page opened drops the pages Forward led to, as the browser does
      top = depth;
      window.history.pushState({ page: page.id, depth, via }, '', addressOf());
      shell.set({ canBack: true, canForward: false });
    }
  };

  // A page opened through one of its cards on the page shown (docs/specs/notebook.md, item 5):
  // a flight until the card fills the screen, then the swap to the page, its contents where the
  // thumbnail was, and on to the view last had there. A card of no page known opens nothing
  const openThrough = (entry: InsideEntry): void => {
    const target = notebook.pages.find((candidate) => candidate.region === entry.id);

    if (!target || target.id === page.id) {
      return;
    }

    const inside = fitInside(entry, renderer.viewport, 0);
    // Its contents asked for now, so that they are there at the swap
    renderer.prefetch = [visibleRect(inside, renderer.viewport)];
    renderer.portals.prefetch(entry, renderer.description.version);
    const before = view;
    fly(fitBox(entry, renderer.viewport), () => {
      renderer.prefetch = [];
      const last = lastViews.get(target.region) ?? keptView(target);
      openPage(target.id, { at: openView(view, entry), left: before, via: entry });

      if (last && sameLevel(last, target.region) && showsContents(last)) {
        fly(last);
      }
    });
  };

  // Whether a zoom out is going Back through a card, until the page it leads to is shown
  let leaving = false;

  // The view zoomed toward a screen point, then taken across a level when the zoom crosses one
  // (docs/specs/portal-zoom.md): into the portal under the point once its box fills ENTER_FILL of
  // the screen, out of the inside once its contents fill less than LEAVE_FILL. The swap leaves
  // the picture where it is, so the gesture goes on in the other level
  const zoomed = (point: Point, factor: number): void => {
    const viewport = renderer.viewport;
    const wanted = view.scale * factor;
    setView(zoomAt(view, viewport, point, factor, limitsOf()));
    const stopped = wanted > limits.maxScale || wanted < limits.minScale;

    if (flight === undefined) {
      const crossing = zoomCrossing(
        renderer.insides,
        level,
        view,
        viewport,
        point,
        factor,
        stopped,
      );

      const target =
        crossing?.kind === 'enter'
          ? notebook.pages.find((candidate) => candidate.region === crossing.entry.id)
          : undefined;

      if (crossing?.kind === 'enter' && target && target.id !== page.id) {
        const entry = crossing.entry;
        // The page left remembers a view where the card is small enough not to be entered
        // again at once: Back lands near it
        const fill = fillOf(thumbRect(entry, contentsOf(entry)), view, viewport);
        const back = { ...view, scale: (view.scale * LEAVE_FILL) / Math.max(fill, LEAVE_FILL) };
        renderer.prefetch = [];
        openPage(target.id, { at: openView(view, entry), left: back, via: entry });
        renderer.fadeIn();
      } else if (factor < 1 && !leaving && zoomedOutOfCard(stopped)) {
        leaving = true;
        window.history.back();
      } else {
        prefetchUnder(point);
      }
    }

    moved();
  };

  // The inside of the portal under the zoom asked for once it fills PREFETCH_FILL of the screen,
  // so that the swap into it shows its contents (docs/specs/portal-zoom.md, item 4)
  const prefetchUnder = (point: Point): void => {
    const viewport = renderer.viewport;
    const entry = portalUnder(renderer.insides, level, view, viewport, point);
    const near =
      entry && fillOf(thumbRect(entry, contentsOf(entry)), view, viewport) >= PREFETCH_FILL;

    if (near) {
      renderer.prefetch = [visibleRect(openView(view, entry), viewport)];
      renderer.portals.prefetch(entry, renderer.description.version);
    } else if (renderer.prefetch.length > 0 && flight === undefined) {
      renderer.prefetch = [];
    }
  };

  limits = zoomLimits(boundsOf(board), renderer.viewport);
  renderer.refreshInsides();
  // An address of the portals' time (`?in=<id>`) loses its inside: pages replaced them
  if (new URLSearchParams(window.location.search).has('in')) {
    window.history.replaceState(window.history.state, '', addressOf());
  }

  limits = zoomLimits(levelBounds(), renderer.viewport);
  // A load opens the page whole, as before pages: the view kept is for coming back to it
  setView(openingPage());

  // Back and Forward go through the pages and the levels (docs/specs/notebook.md)
  const onPop = (event: PopStateEvent): void => {
    const params = new URLSearchParams(window.location.search);
    depth = historyDepth(event.state);
    shell.set({ canBack: depth > 0, canForward: depth < top });
    const asked = notebook.pages.find((candidate) => candidate.id === Number(params.get('page')));
    leaving = false;
    showPage(asked ?? notebook.pages[0] ?? page);
  };
  window.addEventListener('popstate', onPop);

  // The view kept on the page left, in the file: it opens there next time it is opened from
  // another page
  const keepPageView = (): void => {
    const kept = { x: view.centerX, y: view.centerY, zoom: view.scale };
    keepView(page.id, kept);
    notebook = {
      ...notebook,
      pages: notebook.pages.map((candidate) =>
        candidate.id === page.id ? { ...candidate, view: kept } : candidate,
      ),
    };
  };

  // A page shown: the view's level becomes its region, at the view last had there in this
  // window, else the view kept in the file, else its opening view; its own history in use
  const showPage = (next: NotebookPage, through?: Through): void => {
    if (next.id === page.id) {
      page = next;
      return;
    }

    if (flight !== undefined) {
      cancelAnimationFrame(flight);
      flight = undefined;
    }

    keepPageView();
    // The selection is of the page left: nothing selected on the one shown
    selection.selectOnly([]);
    renderer.prefetch = [];
    page = next;
    followPage();
    pageLevel = next.region;
    history.usePage(String(next.id));
    shell.set({ page: next.id });
    modelViews.poll();
    const last = through?.at ?? lastViews.get(next.region) ?? keptView(next);
    enter(next.region, last ?? openingPage(), through?.left);

    // The page's view kept from another visit lies where its region is and shows some of what
    // it holds: one kept elsewhere, or left on contents since moved or replaced, is not used
    if (last && (!sameLevel(last, next.region) || !showsContents(last))) {
      setView(openingPage());
    }
  };

  // A page opened by the user: shown, and pushed in the window's history; through a card, at
  // the view mapped from it, the card kept for a zoom out
  const openPage = (id: number, through?: Through): void => {
    const next = notebook.pages.find((candidate) => candidate.id === id);

    if (!next || next.id === page.id) {
      return;
    }

    const from = page.id;
    showPage(next, through);
    pushAddress(through?.via ? placeOfCard(through.via, from) : undefined);
    focusBoard();
  };

  // Whether a view shows some of the page's contents; an empty page's any view
  function showsContents(of: View): boolean {
    const bounds = pageBounds();
    return !bounds || intersects(visibleRect(of, renderer.viewport), bounds);
  }

  // The view a page was left at, as the file keeps it
  function keptView(of: NotebookPage): View | undefined {
    return of.view ? { centerX: of.view.x, centerY: of.view.y, scale: of.view.zoom } : undefined;
  }

  // Whether a zoom out leaves the page back through the card it was opened by: its contents
  // fill less than LEAVE_FILL of the screen (or the zoom stopped at its least), and Back leads to
  // the page holding that card. The view on that page is set where the card shows the same
  const zoomedOutOfCard = (stopped: boolean): boolean => {
    const via = cardOf(window.history.state);
    const from = via && notebook.pages.find((candidate) => candidate.id === via.page);

    if (!via || !from || via.inside !== page.region) {
      return false;
    }

    const entry = entryOfCard(via, pageBounds());

    if (!stopped && fillOf(contentsOf(entry), view, renderer.viewport) >= LEAVE_FILL) {
      return false;
    }

    lastViews.set(from.region, closeView(view, entry));
    return true;
  };

  // The notes' cards show their first lines (docs/specs/notes.md, item 4): read again with the
  // notebook, which carries them
  const showExcerpts = (next: Notebook): void => {
    renderer.portals.excerpts = new Map(
      next.pages
        .filter((entry) => entry.kind === 'note')
        .map((entry) => [entry.region, plainExcerpt(entry.excerpt ?? '')]),
    );
    // Drawn at the next frame, as a thumbnail arrived would be
    renderer.portals.onLoaded();
  };
  showExcerpts(notebook);

  // The notebook shown: the page shown followed (renamed, moved), or another shown when it is
  // gone (deleted elsewhere)
  const setNotebook = (next: Notebook): void => {
    showExcerpts(next);
    const gone = !next.pages.some((candidate) => candidate.id === page.id);
    const instead = gone ? (pageNear(notebook, page.id) ?? next.pages[0]) : undefined;
    notebook = next;
    shell.set({ notebook: next });
    const now = next.pages.find((candidate) => candidate.id === page.id);

    if (now) {
      page = now;
      limits = zoomLimits(levelBounds(), renderer.viewport);
    } else if (instead) {
      const shown = next.pages.find((candidate) => candidate.id === instead.id) ?? next.pages[0];

      if (shown) {
        showPage(shown);
        window.history.replaceState({ page: shown.id, depth }, '', addressOf());
      }
    }
  };

  // A change of the notebook sent: the description's notebook waits until it is answered; a
  // refusal or a failure is let go, the next description showing what the API holds
  const sending = (request: () => Promise<unknown>): void => {
    notebookPending += 1;
    void request()
      .catch(() => {
        notebookSeen = undefined;
      })
      .finally(() => {
        notebookPending -= 1;
      });
  };

  // Several requests one after the other (a page given back, then the arrangement it was in)
  const inTurn =
    (...requests: (() => Promise<unknown>)[]) =>
    async (): Promise<void> => {
      for (const request of requests) {
        await request();
      }
    };

  // A step of the notebook kept in the history of the page shown once it is done
  const recordStep = (undo: () => void, redo: () => void): void => {
    history.record({ undo, redo });
  };

  // How a page just made is undone (deleted, the page shown left for `from` if it was it) and
  // redone (given back whole, opened when `open`)
  const pageStep = (
    made: NotebookPage,
    from: number,
    open: boolean,
  ): [undo: () => void, redo: () => void] => {
    let deleted: DeletedPage | undefined = { ...made, children: [] };
    let place = placeOf(notebook, made.id);

    return [
      () => {
        const gone = deleted;

        if (!gone) {
          return;
        }

        place = placeOf(notebook, gone.id);
        leaveFor(from, (candidate) => candidate.id !== gone.id);
        setNotebook(withoutPage(notebook, gone));
        sending(async () => {
          deleted = await deletePage(gone.id);
        });
      },
      () => {
        const back = deleted;

        if (!back) {
          return;
        }

        const restored = restoredPage(notebook, back, place);
        setNotebook(restored);
        sending(
          inTurn(
            () => createPage(back),
            () => writeOrder(orderOf(restored)),
          ),
        );

        if (open) {
          openPage(back.id);
        }
      },
    ];
  };

  // Where a page made from the page shown goes: under it, or beside it once it is as deep as a
  // page may be (docs/specs/notebook.md)
  const childPlace = (): { section: number; parent?: number } => {
    let depthHere = 0;
    let at: NotebookPage | undefined = page;

    while (at && at.parent > 0 && depthHere < MAX_PAGE_DEPTH + 1) {
      const parent: number = at.parent;
      at = notebook.pages.find((candidate) => candidate.id === parent);
      depthHere += 1;
    }

    const parent = depthHere >= MAX_PAGE_DEPTH ? page.parent : page.id;
    return parent > 0 ? { section: page.section, parent } : { section: page.section };
  };

  const notebookActions: NotebookActions = {
    openPage,
    addCard: (id, point) => {
      addCard(id, point);
    },
    find: (id, box, brick, then) => {
      openPage(id);

      if (page.id === id && box) {
        fly(
          fitRect(
            { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height },
            renderer.viewport,
            SELECTION_MARGIN_PX,
            SELECTION_MAX_SCALE,
          ),
          () => {
            // Selected once there, its chunk loaded by the flight, so it shows which one it was
            if (brick !== undefined && page.id === id) {
              selection.selectOnly([`#${String(brick)}`]);
              then?.();
            }
          },
        );
      }

      focusBoard();
    },
    back: () => {
      if (depth > 0) {
        window.history.back();
      }
    },
    forward: () => {
      window.history.forward();
    },
    addSection: () => {
      const colour = (notebook.sections.length + 2) % 8;
      const name = `Section ${String(notebook.sections.length + 1)}`;
      const from = page.id;
      notebookPending += 1;
      void (async () => {
        try {
          const section = await createSection({ name, colour });
          const first = await createPage({ section: section.id });
          setNotebook(withPage(withSection(notebook, section), first));
          openPage(first.id);
          let deleted: DeletedSection | undefined = { ...section, pages: [first] };
          recordStep(
            () => {
              const gone = deleted;

              if (!gone) {
                return;
              }

              leaveFor(from, (candidate) => candidate.section !== gone.id);
              setNotebook(withoutSection(notebook, gone));
              sending(async () => {
                deleted = await deleteSection(gone.id);
              });
            },
            () => {
              const back = deleted;

              if (!back) {
                return;
              }

              const restored = restoredSection(notebook, back, notebook.sections.length);
              setNotebook(restored);
              sending(
                inTurn(
                  () => createSection(back),
                  () => writeOrder(orderOf(restored)),
                ),
              );
              const shown = back.pages[0];

              if (shown) {
                openPage(shown.id);
              }
            },
          );
        } catch {
          notebookSeen = undefined;
        } finally {
          notebookPending -= 1;
        }
      })();
    },
    addPage: (section, parent, typeId) => {
      const from = page.id;
      const type =
        PAGE_TYPES.find((candidate) => candidate.id === typeId && candidate.ready) ??
        pageTypeOf(page) ??
        PAGE_TYPES[0];

      if (!type?.ready) {
        return;
      }

      const body = {
        section,
        kind: type.kind,
        title: untitled(type),
        ...(parent ? { parent } : {}),
        ...(type.kind === 'diagram' ? { diagram: type.id } : {}),
      };
      notebookPending += 1;
      void (async () => {
        try {
          const made = await createPage(body);
          setNotebook(withPage(notebook, made));
          openPage(made.id);
          recordStep(...pageStep(made, from, true));
        } catch {
          notebookSeen = undefined;
        } finally {
          notebookPending -= 1;
        }
      })();
    },
    addView: (main) => {
      const from = page.id;
      notebookPending += 1;
      void (async () => {
        try {
          const made = await createPage({ view_of: main });
          setNotebook(withPage(notebook, made));
          openPage(made.id);
          modelViews.pickerOnRead();
          recordStep(...pageStep(made, from, true));
        } catch {
          notebookSeen = undefined;
        } finally {
          notebookPending -= 1;
        }
      })();
    },
    renameSection: (id, name) => {
      const before = notebook.sections.find((section) => section.id === id);
      const trimmed = name.trim();

      if (!before || trimmed === '' || trimmed === before.name) {
        return;
      }

      const rename = (to: string): void => {
        const now = notebook.sections.find((section) => section.id === id);

        if (now) {
          setNotebook(withSection(notebook, { ...now, name: to }));
          sending(() => updateSection(id, { name: to }));
        }
      };
      rename(trimmed);
      recordStep(
        () => {
          rename(before.name);
        },
        () => {
          rename(trimmed);
        },
      );
    },
    recolourSection: (id, colour) => {
      const before = notebook.sections.find((section) => section.id === id);

      if (!before || before.colour === colour) {
        return;
      }

      const recolour = (to: number): void => {
        const now = notebook.sections.find((section) => section.id === id);

        if (now) {
          setNotebook(withSection(notebook, { ...now, colour: to }));
          sending(() => updateSection(id, { colour: to }));
        }
      };
      recolour(colour);
      recordStep(
        () => {
          recolour(before.colour);
        },
        () => {
          recolour(colour);
        },
      );
    },
    deleteSection: (id) => {
      const section = notebook.sections.find((candidate) => candidate.id === id);

      if (!section || notebook.sections.length <= 1) {
        return;
      }

      let deleted: DeletedSection = {
        ...section,
        pages: notebook.pages.filter((candidate) => candidate.section === id),
      };
      let place = notebook.sections.findIndex((candidate) => candidate.id === id);
      const remove = (): void => {
        place = notebook.sections.findIndex((candidate) => candidate.id === id);
        leaveFor(undefined, (candidate) => candidate.section !== id);
        setNotebook(withoutSection(notebook, deleted));
        sending(async () => {
          deleted = await deleteSection(id);
        });
      };
      remove();
      recordStep(() => {
        const restored = restoredSection(notebook, deleted, place);
        setNotebook(restored);
        const back = deleted;
        sending(
          inTurn(
            () => createSection(back),
            () => writeOrder(orderOf(restored)),
          ),
        );
      }, remove);
    },
    renamePage: async (id, title) => {
      const before = notebook.pages.find((candidate) => candidate.id === id);
      const trimmed = title.trim();

      if (!before || trimmed === before.title) {
        return;
      }

      const rename = (to: string): Promise<unknown> => {
        const now = notebook.pages.find((candidate) => candidate.id === id);

        if (!now) {
          return Promise.resolve();
        }

        setNotebook(withPage(notebook, { ...now, title: to }));
        const request = updatePage(id, { title: to });
        sending(() => request);
        return request;
      };
      recordStep(
        () => {
          void rename(before.title).catch(() => undefined);
        },
        () => {
          void rename(trimmed).catch(() => undefined);
        },
      );

      try {
        await rename(trimmed);
      } catch (error) {
        setNotebook(withPage(notebook, before));
        throw error;
      }
    },
    deletePage: (id) => {
      const doomed = notebook.pages.find((candidate) => candidate.id === id);

      if (!doomed || notebook.pages.length <= 1) {
        return;
      }

      // A main page's views go with it (docs/specs/database-model-pages.md, item 21)
      const viewsOf = (): NotebookPage[] =>
        notebook.pages.filter((candidate) => candidate.settings?.['model'] === id);
      const gone = new Set([id, ...viewsOf().map((view) => view.id)]);

      if (gone.size >= notebook.pages.length) {
        return;
      }

      const children = notebook.pages
        .filter((candidate) => candidate.parent === id)
        .map((candidate) => candidate.id);
      let deleted: DeletedPage = { ...doomed, children };
      let place = placeOf(notebook, id);
      let views: { page: DeletedPage; place: number }[] = [];
      const remove = (): void => {
        place = placeOf(notebook, id);
        const shownViews = viewsOf();
        views = shownViews.map((view) => ({
          page: { ...view, children: [] },
          place: placeOf(notebook, view.id),
        }));
        leaveFor(undefined, (candidate) => !gone.has(candidate.id));
        setNotebook(
          shownViews.reduce(
            (without, view) => withoutPage(without, view),
            withoutPage(notebook, deleted),
          ),
        );
        sending(async () => {
          deleted = await deletePage(id, shownViews.length > 0);
          // Each view as the API answered it, to be given back whole
          views = views.map((view) => ({
            ...view,
            page: deleted.views?.find((one) => one.id === view.page.id) ?? view.page,
          }));
        });
      };
      remove();
      recordStep(() => {
        // The main page first, its views under it after
        let restored = restoredPage(notebook, deleted, place);

        for (const view of views) {
          restored = restoredPage(restored, view.page, view.place);
        }

        setNotebook(restored);
        const back = deleted;
        const backViews = views.map((view) => view.page);
        sending(
          inTurn(
            () => createPage(back),
            ...backViews.map((view) => () => createPage(view)),
            () => writeOrder(orderOf(restored)),
          ),
        );
        openPage(back.id);
      }, remove);
    },
    foldPage: (id, folded) => {
      const now = notebook.pages.find((candidate) => candidate.id === id);

      if (!now || (now.folded ?? false) === folded) {
        return;
      }

      setNotebook(withPage(notebook, { ...now, folded }));
      sending(() => updatePage(id, { folded }));
    },
    setPageSettings: async (id, settings) => {
      const now = notebook.pages.find((candidate) => candidate.id === id);

      if (!now) {
        return;
      }

      setNotebook(withPage(notebook, { ...now, settings }));
      const request = updatePage(id, { settings });
      sending(() => request);
      const saved = await request;
      const after = notebook.pages.find((candidate) => candidate.id === id);

      if (after) {
        setNotebook(withPage(notebook, { ...after, settings: saved.settings ?? settings }));
      }
    },
    arrange: (order) => {
      const before = orderOf(notebook);
      const write = (to: NotebookOrder): void => {
        setNotebook(arranged(notebook, to));
        sending(() => writeOrder(to));
      };
      write(order);
      recordStep(
        () => {
          write(before);
        },
        () => {
          write(order);
        },
      );
    },
  };

  // The page shown left for another when it is about to go: `prefer` (where the user came from)
  // if it stays, else the page before it, else the first that stays
  const leaveFor = (
    prefer: number | undefined,
    stays: (candidate: NotebookPage) => boolean,
  ): void => {
    if (stays(page)) {
      return;
    }

    const preferred = notebook.pages.find(
      (candidate) => candidate.id === prefer && stays(candidate),
    );
    const near = pageNear(notebook, page.id);
    const next =
      preferred ??
      (near && stays(near) ? near : notebook.pages.find((candidate) => stays(candidate)));

    if (next) {
      openPage(next.id);
    }
  };

  // What the shell shows, read again from the description, the editor and the poll
  renderer.onShell = () => {
    tools.refresh();
    const description = renderer.description;

    if (!renaming && description.titleRev !== titleRev) {
      titleRev = description.titleRev;
      savedTitle = description.title;
      shell.set({ title: savedTitle });
    }

    // The notebook as the API holds it, once no change of it is under way
    if (description.notebook && description.notebook !== notebookSeen && notebookPending === 0) {
      notebookSeen = description.notebook;

      if (JSON.stringify(description.notebook) !== JSON.stringify(notebook)) {
        setNotebook(description.notebook);
      }
    }

    limits = zoomLimits(levelBounds(), renderer.viewport);
    shell.set({
      empty: (page.region === 0 ? description.count === 0 : !page.bounds) && editor.live === 0,
      save: saveStateOf(editor.pending, editor.retrying, renderer.pollFailing, editor.givenUp),
      unreadable: renderer.unreadable,
    });
    refreshInspector();
    // The side panel follows its objects' edits (undo, another page)
    databaseUi.notify();
    // A focus drawn again from the page as the edit left it
    databaseFocus.refresh();
    // The model read again once what changed is saved
    modelViews.poll();
  };
  renderer.onSelection = () => {
    shell.set({ hasSelection: selection.selected.size > 0 });
    tools.refresh();
    refreshInspector();
    databaseUi.notify();
  };
  renderer.onShell();

  // A pointer's place, as the tools read it
  // (the board's rectangle on the screen given: a move or a resize snaps to the bricks there)
  const input = (point: Point, shift: boolean, alt = false): PointerInput => {
    const topLeft = screenToBoard(view, renderer.viewport, { x: 0, y: 0 });
    const bottomRight = screenToBoard(view, renderer.viewport, {
      x: renderer.viewport.width,
      y: renderer.viewport.height,
    });

    return {
      screen: point,
      board: screenToBoard(view, renderer.viewport, point),
      scale: view.scale,
      shift,
      alt,
      view: { minX: topLeft.x, minY: topLeft.y, maxX: bottomRight.x, maxY: bottomRight.y },
    };
  };
  // The last place the pointer was seen over the board: the hover follows a scroll or a zoom
  let pointer: { point: Point; shift: boolean } | undefined;
  const moved = (): void => {
    if (pointer && shell.get().tool === 'select' && !selection.busy) {
      selection.move(input(pointer.point, pointer.shift));
    }
  };

  const setTool = (tool: Tool): void => {
    if (tool === shell.get().tool) {
      return;
    }

    creation.cancel();
    arrowCreation.cancel();
    relationLinks.cancel();
    pencil.cancel();
    applyArrowStyle(tool);
    selection.connectable = tool === 'select';
    selection.leave();
    shell.set({ tool });
    tools.refresh();
    renderer.canvas.style.cursor = cursorOf(tool, selection.cursor);
    refreshInspector();
  };

  // The tools' settings (docs/specs/whiteboard-shell.md, §4): the Arrow's taken by the A and L
  // tools (L with no head), a relation's and a quick connect's own look otherwise
  const applyArrowStyle = (tool: Tool): void => {
    if (tool === 'arrow' || tool === 'line') {
      Object.assign(arrowCreation, arrowStyleOf(tool, toolSettings.get()));
      return;
    }

    arrowCreation.endHead = tool === 'relation' ? HEAD_ONE : HEAD_ARROW;
    arrowCreation.startHead = HEAD_NONE;
    arrowCreation.dashed = false;
    arrowCreation.color = COLOR_INK;
  };

  const setToolSetting = <T extends SettingTool, K extends keyof ToolSettings[T]>(
    tool: T,
    key: K,
    value: ToolSettings[T][K],
  ): void => {
    toolSettings.set(tool, key, value);
    const now = toolSettings.get();

    if (tool === 'draw') {
      pencil.settings = now.draw;
      refreshInspector();
    }

    if (tool === 'shapes' && key === 'shape') {
      setTool(shapeToolOf(now.shapes.shape));
    }

    // The route is also the one a quick connect draws (docs/specs/arrow-heads-and-curves.md)
    if (tool === 'arrow' && key === 'route') {
      arrowCreation.route = now.arrow.route;
    }

    applyArrowStyle(shell.get().tool);
  };

  // A reference of the page for a brick it creates
  const nextRef = (): string => {
    created += 1;
    return `${prefix}${String(created)}`;
  };

  const edit = (property: InspectorProperty, value: number | boolean): void => {
    // The Pencil's card sets what its next line takes
    if (shell.get().tool === 'pencil') {
      const settings = pencil.settings;
      pencil.settings = {
        color: property === 'color' ? Number(value) : settings.color,
        width: property === 'strokeWidth' ? Number(value) : settings.width,
        kind: property === 'strokeKind' ? Number(value) : settings.kind,
      };
      toolSettings.set('draw', 'color', pencil.settings.color);
      toolSettings.set('draw', 'width', pencil.settings.width);
      toolSettings.set('draw', 'kind', pencil.settings.kind);
      refreshInspector();
      return;
    }

    // The route chosen is the one the A and L tools draw next on this page
    // (docs/specs/arrow-heads-and-curves.md, Key functionality 5)
    if (property === 'route') {
      arrowCreation.route = Number(value);
      toolSettings.set('arrow', 'route', Number(value));
    }

    // A frame's layout settings (docs/specs/container-layout.md, item 9), refused with a message
    // past a layout's bound
    if (isLayoutProperty(property)) {
      const changes = layoutEdits(picked(), property, Number(value));

      if (changes.length > 0) {
        refusing(() => {
          history.apply(changes);
        });
      }

      return;
    }

    // A line style (docs/specs/rich-text.md, item 5): on the lines under the caret while a text
    // is written, on every line of the bricks selected otherwise
    const lineStyle = lineStyleOf(property);

    if (lineStyle) {
      if (renderer.textField?.applyStyle(lineStyle) === true) {
        return;
      }

      const changes = lineEdits(picked(), lineStyle, renderer.measure);

      if (changes.length > 0) {
        refusing(() => {
          history.apply(changes);
        });
      }

      return;
    }

    // A brick's look (docs/specs/shape-settings.md, item 8): those that take it
    if (isLookProperty(property)) {
      const changes = lookEdits(picked(), property, Number(value));

      if (changes.length > 0) {
        refusing(() => {
          history.apply(changes);
        });
      }

      return;
    }

    // The bricks' properties set the bricks, the arrows' the arrows, the colour both
    const changes: EditChange[] =
      property === 'color'
        ? [
            ...inspectorEdits(picked(), property, value, renderer.measure),
            ...arrowInspectorEdits(pickedArrows(), property, value),
          ]
        : property === 'fill' ||
            property === 'border' ||
            property === 'dashed' ||
            property === 'textSize' ||
            property === 'align' ||
            property === 'shape' ||
            property === 'strokeWidth' ||
            property === 'strokeKind' ||
            property === 'angle' ||
            property === 'turnBy'
          ? inspectorEdits(picked(), property, value, renderer.measure)
          : arrowInspectorEdits(pickedArrows(), property, value);

    if (changes.length > 0) {
      history.apply(changes);
    }
  };

  // The bricks selected copied, right and down; the copies selected
  const duplicate = (): void => {
    if (shell.get().tool !== 'select' || selection.busy) {
      return;
    }

    // The open text closed first: its step ends, the copies make their own
    selection.close();
    const keys = carried();
    const pairs = duplicatePairs(picked(keys), nextRef);
    const copies = pairs.map((pair) => pair.copy);
    // The arrows with them: an end on a brick copied goes to its copy
    const copied = new Map(pairs.map((pair) => [pair.key, pair.copy.ref]));
    const arrows = duplicateArrows(pickedArrows(keys), copied, nextRef);

    if (copies.length + arrows.length === 0) {
      return;
    }

    try {
      // A table copied whose name is taken gets `_2` (docs/specs/database-editor.md, item 10)
      const made = databaseUi.renamedCopies(
        freshGroups<EditChange & { op: 'create' }>([...copies, ...arrows]),
      );
      history.apply(made);
      modelViews.applied(made);
    } catch {
      // Out of the board's extent: nothing copied
      return;
    }

    selection.selectOnly([...copies.map((copy) => copy.ref), ...arrows.map((copy) => copy.ref)]);
  };

  // The orders a stacking command writes (docs/specs/stacking-order.md): on the bricks selected,
  // and on the bricks around them it shifts when no order is free
  const stackChanges = (command: StackCommand): EditChange[] => {
    const bricks = picked();

    if (bricks.length === 0) {
      return [];
    }

    const keys = new Set(bricks.map((brick) => brick.key));
    const selected: Stacked[] = bricks.map(({ key, fields }) => ({
      key,
      order: fields.order,
      frame: fields.shape === SHAPE_FRAME,
      x: fields.x,
      y: fields.y,
      width: fields.width,
      height: fields.height,
    }));
    const box = {
      minX: Math.min(...selected.map((brick) => brick.x)),
      minY: Math.min(...selected.map((brick) => brick.y)),
      maxX: Math.max(...selected.map((brick) => brick.x + brick.width)),
      maxY: Math.max(...selected.map((brick) => brick.y + brick.height)),
    };
    // A brick's rank is its order, live or baked. Upward, only those above the lowest selected
    // can be passed or shifted; downward, only those below the highest
    const orders = selected.map((brick) => brick.order);
    const upward = command === 'front' || command === 'forward';
    const ranks = upward
      ? { min: Math.min(...orders) + 1, max: Infinity }
      : { min: -Infinity, max: Math.max(...orders) - 1 };
    const around: Stacked[] = selection
      .meeting(box, ranks)
      .filter((met) => !keys.has(met.key))
      .map((met) => ({
        key: met.key,
        order: met.rank,
        frame: met.shape === SHAPE_FRAME,
        x: met.x,
        y: met.y,
        width: met.width,
        height: met.height,
      }));

    return stackOrders(command, selected, around, editor.orders()).map(({ key, order }) => ({
      op: 'update' as const,
      id: target(key),
      fields: { order },
    }));
  };

  const stack = (command: StackCommand): void => {
    if (shell.get().tool !== 'select' || selection.busy) {
      return;
    }

    const changes = stackChanges(command);

    if (changes.length === 0) {
      return;
    }

    try {
      history.apply(changes);
    } catch {
      // A brick no longer on the page: nothing reordered
    }
  };

  const stackable = (): Record<StackCommand, boolean> => ({
    front: stackChanges('front').length > 0,
    forward: stackChanges('forward').length > 0,
    backward: stackChanges('backward').length > 0,
    back: stackChanges('back').length > 0,
  });

  // The view zoomed around the screen's centre
  const zoomCentred = (factor: number): void => {
    const viewport = renderer.viewport;
    zoomed({ x: viewport.width / 2, y: viewport.height / 2 }, factor);
  };

  // A brick drawn with a shape's tool or the Text tool: created, selected alone, its text open. A
  // free text's creation and its writing are one step of the history, so one left empty, removed
  // when its text closes, leaves no step (docs/specs/free-text.md)
  const create = (released: PointerInput): void => {
    const brick = creation.release(released);

    if (!brick) {
      return;
    }

    const ref = nextRef();

    if (brick.shape === SHAPE_TEXT) {
      history.begin();
    }

    try {
      history.apply([{ op: 'create', ref, brick }]);
    } catch {
      // Out of the board's extent: nothing created
      history.end();
      return;
    }

    const { bold, italic } = toolSettings.get().text;
    setTool('select');
    selection.openNew(ref);

    // The Text tool's bold and italic (docs/specs/whiteboard-shell.md, §4): the new text's first
    // line styled as Ctrl+B and Ctrl+I would, its field opened now rather than at the next frame
    if (brick.shape === SHAPE_TEXT && (bold || italic)) {
      renderer.textField?.update(view, renderer.viewport);

      if (bold) {
        renderer.textField?.applyStyle('bold');
      }

      if (italic) {
        renderer.textField?.applyStyle('italic');
      }
    }
  };

  // Where a diagram page's bricks may be: its whole region (the bounds the page opened with miss
  // what was made since), or the board's bounds for the first page
  const diagramArea = (): Rect | undefined => {
    if (page.region === 0) {
      return pageBounds();
    }

    const origin = insideOrigin(page.region);
    const minX = origin.x - INSIDE_PAD;
    const minY = origin.y - INSIDE_PAD;
    return { minX, minY, maxX: minX + INSIDE_SIDE, maxY: minY + INSIDE_SIDE };
  };

  // A table or an enum placed with its tool, its top-left corner where it was clicked: one brick,
  // its name being written (docs/specs/database-editor.md, items 1 and 15)
  const placeTable = (
    at: { x: number; y: number },
    enumeration: boolean | 'sequence' | 'routine',
  ): void => {
    const view = shell.get().tool === 'view';
    setTool('select');

    // A view (docs/specs/database-schemas-views.md, item 15)
    if (view) {
      databaseUi.placeView(at);
      return;
    }

    databaseUi.place(at, enumeration);
  };

  // Every table in layers by its relations, left to right, a group's inside it, one step
  // (docs/specs/database-editor.md, item 22); the relations' ends follow their tables
  const arrangeTables = (): void => {
    const changes = databaseUi.arranged(arrangedTables);

    if (changes.length === 0) {
      return;
    }

    try {
      history.apply(changes);
    } catch {
      return;
    }

    fitAll();
  };

  // A Database page's command of the ribbon's tabs on the selection (docs/specs/database-editor.md,
  // item 19), each one step
  const database = (command: DatabaseCommand): void => {
    const selected = databaseUi.selection();

    if (command === 'addRow') {
      const table =
        selected.kind === 'columns'
          ? selected.table
          : selected.kind === 'tables' && selected.keys.length === 1
            ? selected.keys[0]
            : undefined;

      if (table !== undefined) {
        databaseUi.addColumn(table, selected.kind === 'columns' ? selected.ids.at(-1) : undefined);
      }
    } else if (command.startsWith('flag:')) {
      const flag = command.slice(5);

      if (flag === 'pk' || flag === 'notNull' || flag === 'unique') {
        databaseUi.toggleFlags(flag);
      }
    } else if (command === 'moveUp' || command === 'moveDown') {
      databaseUi.moveSelected(command === 'moveUp' ? -1 : 1);
    } else if (command.startsWith('color:')) {
      const color = Number(command.slice(6));

      for (const key of selection.selected) {
        databaseUi.setColor(key, color);
      }
    } else if (command.startsWith('icon:')) {
      const icon = command.slice(5);
      const keys =
        selected.kind === 'columns'
          ? [selected.table]
          : selected.kind === 'tables'
            ? selected.keys
            : [];

      for (const key of keys) {
        const table = databaseUi.editing.table(key);

        if (table && table.icon !== icon) {
          databaseUi.setTable(key, { ...table, icon: icon === 'table' ? null : icon });
        }
      }
    } else if (command === 'ungroup') {
      if (selected.kind === 'group') {
        databaseUi.deleteSelection();
      }
    }

    refreshInspector();
  };

  // The tables selected gathered in a group, its name being written (item 16)
  // The side panel's view of the groups, made once (its functions read the page as it is)
  const databaseGroups = databaseUi.groupActions();

  const groupTables = (): void => {
    databaseUi.group();
  };

  // A line drawn with the Pencil: its strokes created, one step of the history, the Pencil left
  // on for the next line (docs/specs/pencil.md)
  const draw = (): void => {
    const strokes = pencil.release(view.scale);

    if (strokes.length === 0) {
      return;
    }

    const { color } = pencil.settings;
    // A long line's pieces made one group (docs/specs/groups.md, functionality 7), when an id is
    // reserved
    const id = strokes.length > 1 ? groupIds.take() : undefined;
    const groups = id === undefined ? [] : [id];

    try {
      history.apply(
        strokes.map((stroke) => ({
          op: 'create' as const,
          ref: nextRef(),
          brick: {
            locked: false,
            role: NO_ROLE,
            image: '',
            x: stroke.x,
            y: stroke.y,
            width: stroke.width,
            height: stroke.height,
            fill: 0,
            color,
            border: 0,
            dashed: false,
            text: '',
            textSize: 0,
            align: 0,
            shape: SHAPE_STROKE,
            handSized: false,
            points: toBase64(stroke.points),
            order: ORDER_TOP,
            groups,
            angle: 0,
          },
        })),
      );
    } catch {
      // Out of the board's extent: nothing drawn
    }
  };

  // The pen's points seen, on the board
  const inkOf = (ink: Ink): RawPoint => ({
    ...screenToBoard(view, renderer.viewport, ink),
    pressure: ink.pressure,
    time: ink.time,
  });

  // An arrow or a line drawn with the A or L tool: created, selected alone, the tool back to
  // Sélection
  const createArrow = (released: PointerInput): void => {
    const made = arrowCreation.release(released);

    if (!made) {
      return;
    }

    // A relation: from the many side's row to the one side's, its heads its cardinality
    const rowOf = (key: string | null): BrickFields | undefined => {
      const fields = key === null ? undefined : editor.fieldsOf(key);
      return fields?.role === ROLE_COLUMN ? fields : undefined;
    };
    const arrow =
      shell.get().tool === 'relation'
        ? {
            ...made,
            ...relationEnds(made.start, made.end, rowOf(made.start.brick), rowOf(made.end.brick)),
            role: ROLE_RELATION,
            startHead: HEAD_ONE_OR_MANY,
            endHead: HEAD_ONE,
          }
        : made;
    const ref = `a:${nextRef()}`;

    try {
      history.apply([{ op: 'create', kind: 'arrow', ref, arrow }]);
    } catch {
      // Out of the board's extent: nothing created
      return;
    }

    setTool('select');
    selection.selectOnly([ref]);
  };

  // Relations (docs/specs/database-editor.md, item 17): made by dragging from a row's handles,
  // or with the Relation tool by two clicks; the handles drawn by the overlay
  const relationLinks = new RelationLinks(
    {
      database: () => editor.arrows.database,
      brickAt: (x, y) => renderer.bricksNear(x, y, 0, undefined)?.key,
      fieldsOf: (key) => editor.fieldsOf(key),
      apply: (changes) => {
        try {
          history.apply(changes);
          return true;
        } catch {
          // Out of the board's extent: nothing made
          return false;
        }
      },
      tableEdit: (key, table) => ({
        op: 'update',
        id: editId(key),
        fields: { text: writeTable(table) },
      }),
      nextRef,
      selectedColumns: (key) => {
        const now = databaseUi.selection();
        return now.kind === 'columns' && editor.keysOf(now.table).includes(key) ? now.ids : [];
      },
      made: (key) => {
        setTool('select');
        selection.selectOnly([key]);
      },
      onChange: () => {
        // The arrow tool's own call for a frame
        arrowCreation.onChange();
      },
    },
    editor.arrows,
    arrowCreation,
  );
  renderer.rowHandles = relationLinks.handles;

  // A quick connect (docs/specs/quick-connect.md): the copy of a brick at a place and the arrow
  // to it created in one batch, the copy selected alone and its text opened, all one step with
  // the text typed until it closes (a free text's copy left empty goes with its arrow)
  const quickConnect = (key: string, side: number, place: QuickPlace): void => {
    const fields = editor.fieldsOf(key);

    if (!fields) {
      return;
    }

    const made = quickConnectChanges(key, fields, side, place, nextRef, arrowCreation.route);
    selection.close();
    history.begin();

    try {
      history.apply(made.changes);
    } catch {
      // Out of the board's extent: nothing created
      history.end();
      return;
    }

    selection.openNew(made.brick);
    selection.connected = { brick: made.brick, arrow: made.arrow };
  };

  // The quick connects' handles: a click, a drag drawn as the A tool's arrow (its copy on the
  // empty board drawn where it would drop), its release
  // The changes moving bricks and arrows from the board, or the level they are in, into an
  // inside's region (docs/specs/insides.md): the point `corner` lands on the region's origin, all
  // of them moved by the same step, so they keep their sizes and places one to another; an arrow
  // anchored to a brick left behind keeps that end where it is
  const packed = (bricks: string[], arrows: string[], corner: Point, id: number): EditChange[] => {
    const origin = insideOrigin(id);
    const dx = origin.x - corner.x;
    const dy = origin.y - corner.y;
    const moved = new Set(bricks);
    const changes: EditChange[] = [];

    for (const key of bricks) {
      const fields = editor.fieldsOf(key);

      if (fields) {
        changes.push({
          op: 'update',
          id: target(key),
          fields: { x: fields.x + dx, y: fields.y + dy },
        });
      }
    }

    for (const key of arrows) {
      const fields = editor.arrowOf(key);
      const next = fields ? movedArrow({ fields }, dx, dy, (brick) => moved.has(brick)) : undefined;

      if (next) {
        changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields: next });
      }
    }

    return changes;
  };

  // A page made under the page shown, for a card: added to the notebook at once. Undefined when
  // the API refused or failed, nothing changed then
  const madePage = async (title?: string): Promise<NotebookPage | undefined> => {
    notebookPending += 1;

    try {
      const made = await createPage({ ...childPlace(), ...(title ? { title } : {}) });
      setNotebook(withPage(notebook, made));
      return made;
    } catch {
      notebookSeen = undefined;
      return undefined;
    } finally {
      notebookPending -= 1;
    }
  };

  // Move to new page, Ctrl+Alt+F (docs/specs/notebook.md, item 6): the bricks selected (or what a
  // plain frame selected alone holds) moved to a new page under this one, and a card of it in
  // their place: the frame itself, else one drawn around them, no larger than a brick may be,
  // its title open for typing. One step with the page made; nothing when something is locked
  const moveToNewPage = (): void => {
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = carried();
    const only = selection.selected.size === 1 ? [...selection.selected][0] : undefined;
    const single = only === undefined ? undefined : editor.fieldsOf(only);
    const framing =
      only !== undefined && single?.shape === SHAPE_FRAME && (single.inside ?? 0) === 0
        ? only
        : undefined;
    const contents = framing
      ? selection.contentsOf([framing])
      : {
          bricks: keys.filter((key) => !isArrowKey(key)),
          arrows: keys.filter((key) => isArrowKey(key)),
        };
    const rects = (framing ? [framing] : contents.bricks).flatMap((key) => {
      const fields = editor.fieldsOf(key);
      return fields ? [fields] : [];
    });

    if (
      rects.length === 0 ||
      contents.bricks.some((brick) => editor.fieldsOf(brick)?.locked) ||
      (framing === undefined && contents.bricks.length === 0)
    ) {
      return;
    }

    const minX = framing
      ? (single?.x ?? 0)
      : Math.min(...rects.map((r) => r.x)) - FRAME_AROUND_MARGIN;
    const minY = framing
      ? (single?.y ?? 0)
      : Math.min(...rects.map((r) => r.y)) - FRAME_AROUND_MARGIN;
    const width = Math.max(...rects.map((r) => r.x + r.width)) + FRAME_AROUND_MARGIN - minX;
    const height = Math.max(...rects.map((r) => r.y + r.height)) + FRAME_AROUND_MARGIN - minY;
    const titled = framing ? (single?.text ?? '').trim() : '';
    const from = page.id;
    selection.close();

    void madePage(titled || undefined).then((made) => {
      // The page left meanwhile, or a brick moved gone: the page made stays, empty
      if (!made || page.id !== from) {
        return;
      }

      const scale = Math.min(1, MAX_BRICK_SIDE / Math.max(width, height));
      const ref = nextRef();
      const card = framing
        ? ({
            op: 'update',
            id: target(framing),
            fields: { inside: made.region, insideScale: 1, text: made.title, rich: false },
          } as const)
        : ({
            op: 'create',
            ref,
            brick: {
              ...newBrick({ x: minX, y: minY }, { x: minX + 1, y: minY + 1 }, true, SHAPE_FRAME),
              x: minX,
              y: minY,
              width: Math.max(Math.round(width * scale), MIN_BRICK_SIDE),
              height: Math.max(Math.round(height * scale), MIN_BRICK_SIDE),
              text: made.title,
              inside: made.region,
              insideScale: 1,
            },
          } as const);

      try {
        history.apply([
          ...packed(
            contents.bricks.filter((key) => editor.fieldsOf(key)),
            contents.arrows,
            { x: minX, y: minY },
            made.region,
          ),
          card,
        ]);
      } catch {
        return;
      }

      const [undo, redo] = pageStep(made, from, false);
      history.attach({ undo, redo });

      if (!framing) {
        selection.openNew(ref);
      }
    });
  };

  // Page card (docs/specs/notebook.md, item 4): a card of a page drawn at the view's centre,
  // titled as the page; for 'new', of a new page made under this one, undone with it. No card of
  // the page shown, nor of the first page (region 0, which is no inside)
  // A card of another whiteboard page, centred on a point of the window or on the view's centre:
  // one step, selected (the page shown, and the project's first page, the board itself, have none)
  const addCard = (id: number, point?: Point): void => {
    const shown = notebook.pages.find((candidate) => candidate.id === id);

    if (!shown || shown.region <= 0 || shown.id === page.id || shown.kind === 'note') {
      return;
    }

    const at = point
      ? screenToBoard(view, renderer.viewport, point)
      : { x: view.centerX, y: view.centerY };
    const ref = nextRef();
    const x = Math.round(at.x - CARD_SIZE.width / 2);
    const y = Math.round(at.y - CARD_SIZE.height / 2);

    try {
      history.apply([
        {
          op: 'create',
          ref,
          brick: {
            ...newBrick({ x, y }, { x: x + 1, y: y + 1 }, true, SHAPE_FRAME),
            x,
            y,
            width: CARD_SIZE.width,
            height: CARD_SIZE.height,
            text: shown.title,
            inside: shown.region,
            insideScale: 1,
          },
        },
      ]);
    } catch {
      return;
    }

    selection.selectOnly([ref]);
    focusBoard();
  };

  // Shift+A (docs/specs/container-layout.md, item 8): the bricks selected wrapped in a frame
  // with a layout, padding 16 and gap 8, a column when they spread more down than across and a row
  // otherwise, laid out as they read; a frame selected alone with no layout given a column. The
  // frame goes under the frames selected, so they stay its contents. Shift+T, Shift+Y and Shift+R
  // (docs/specs/auto-layout.md, item 13) do the same with a Tree, Layers or Radial, and set a
  // frame selected alone to it, whatever layout it had
  const wrapInLayout = (graph?: number): void => {
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = [...selection.selected].filter((key) => !isArrowKey(key));
    const only = selection.selected.size === 1 ? keys[0] : undefined;
    const single = only === undefined ? undefined : editor.fieldsOf(only);
    selection.close();

    if (only !== undefined && single?.shape === SHAPE_FRAME && (single.inside ?? 0) === 0) {
      if (graph !== undefined) {
        const now = unpackLayout(single.layout ?? 0);
        const fields = { layout: packLayout({ ...now, mode: graph }) };
        refusing(() => {
          history.apply([{ op: 'update', id: target(only), fields }]);
        });
      } else if ((single.layout ?? 0) === 0) {
        refusing(() => {
          history.apply([
            { op: 'update', id: target(only), fields: { layout: packLayout(DEFAULT_LAYOUT) } },
          ]);
        });
      }

      return;
    }

    const rects = keys.flatMap((key) => {
      const fields = editor.fieldsOf(key);
      return fields ? [fields] : [];
    });

    if (rects.length === 0) {
      return;
    }

    const minX = Math.min(...rects.map((r) => r.x));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxX = Math.max(...rects.map((r) => r.x + r.width));
    const maxY = Math.max(...rects.map((r) => r.y + r.height));
    const frames = rects.filter((r) => r.shape === SHAPE_FRAME).map((r) => r.order);
    const layout = packLayout({
      ...DEFAULT_LAYOUT,
      // Several bricks keep the axis they are spread along; one alone starts a column, the
      // default layout, as a list or a kanban's column does
      mode:
        graph ?? (rects.length === 1 || maxY - minY >= maxX - minX ? LAYOUT_COLUMN : LAYOUT_ROW),
      gap: WRAP_GAP,
      padding: WRAP_PADDING,
    });
    const pad = LAYOUT_PADDINGS[WRAP_PADDING];
    const ref = nextRef();
    const frame = {
      ...newBrick({ x: minX, y: minY }, { x: minX + 1, y: minY + 1 }, true, SHAPE_FRAME),
      x: minX - pad,
      y: minY - pad,
      width: Math.min(Math.max(maxX - minX + 2 * pad, MIN_BRICK_SIDE), MAX_BRICK_SIDE),
      height: Math.min(Math.max(maxY - minY + 2 * pad, MIN_BRICK_SIDE), MAX_BRICK_SIDE),
      layout,
      ...(frames.length > 0 ? { order: Math.max(0, Math.min(...frames) - 1) } : {}),
    };

    // Its title's editor opened, as for a frame drawn
    refusing(() => {
      history.apply([{ op: 'create', ref, brick: frame }]);
      selection.openNew(ref);
    });
  };

  // A change refused for a layout grown past its bound shows why, and changes nothing
  // (docs/specs/container-layout.md, question 5); any other error goes on
  const refusing = (run: () => void): void => {
    try {
      run();
    } catch (error) {
      if (error instanceof LayoutOverflow) {
        renderer.uploads.notice(error.message);
        return;
      }

      throw error;
    }
  };
  selection.refused = (message) => {
    renderer.uploads.notice(message);
  };

  // Move to new page and Open, from the ribbon
  const portalAction = (action: PortalAction): void => {
    if (action === 'make') {
      moveToNewPage();
      return;
    }

    const only = selection.selected.size === 1 ? [...selection.selected][0] : undefined;
    const id = only === undefined ? 0 : (editor.fieldsOf(only)?.inside ?? 0);

    if (only === undefined || id === 0) {
      return;
    }

    const entry = renderer.insides
      .within(pageLevel)
      .find((candidate) => candidate.key === only || candidate.card === only);

    if (entry) {
      openThrough(entry);
    }
  };

  const handleHere = { x: 0, y: 0 };
  const dropped: QuickPlace = { x: 0, y: 0, side: 0 };
  let connectDragging = false;
  selection.connector = {
    drag: (key, side, dragged) => {
      const fields = editor.fieldsOf(key);

      if (!fields) {
        return;
      }

      if (!connectDragging) {
        connectDragging = true;
        arrowCreation.pressFrom({ key, box: fields }, side, dragged);
      }

      arrowCreation.move(dragged);
      renderer.connectDrop = dropsOn(key, side, dragged)
        ? { ...fields, text: '', x: dropped.x, y: dropped.y }
        : undefined;
    },
    finish: (key, side, released, dragged) => {
      connectDragging = false;
      const fields = editor.fieldsOf(key);
      renderer.connectDrop = undefined;

      if (!dragged) {
        arrowCreation.cancel();

        if (fields) {
          quickConnect(key, side, renderer.quickPlaceOf(key, fields, side, dropped));
        }

        return;
      }

      const drop = dropsOn(key, side, released);
      const arrow = arrowCreation.release(released);

      if (!arrow || !fields) {
        return;
      }

      // On a brick: the arrow alone, as the A tool's
      if (arrow.end.brick !== null) {
        const ref = `a:${nextRef()}`;

        try {
          history.apply([{ op: 'create', kind: 'arrow', ref, arrow }]);
        } catch {
          return;
        }

        selection.selectOnly([ref]);
        return;
      }

      // On the empty board: the copy where it was dropped; over the brick itself, nothing
      if (drop) {
        quickConnect(key, side, dropped);
      }
    },
    cancel: () => {
      connectDragging = false;
      renderer.connectDrop = undefined;
      arrowCreation.cancel();
    },
  };

  // Whether a quick connect's drag from a handle would drop a copy where the pointer is (no
  // brick near it, not over the brick itself), its place then in `dropped`
  const dropsOn = (key: string, side: number, at: PointerInput): boolean => {
    const fields = editor.fieldsOf(key);

    if (!fields || arrowCreation.target !== undefined) {
      return false;
    }

    const { x, y } = at.board;

    if (
      x >= fields.x &&
      x <= fields.x + fields.width &&
      y >= fields.y &&
      y <= fields.y + fields.height
    ) {
      return false;
    }

    handleCentre(fields, side, at.scale, handleHere);
    droppedPlace(fields, handleHere, x, y, dropped);
    return true;
  };

  // Ctrl+Arrow along a layout's direction (docs/specs/container-layout.md, item 7): a copy of the
  // brick selected alone, its text empty, added after it (Down, Right) or before it (Up, Left)
  // in the layout it is a child of, selected and its text opened, one step with the text typed.
  // Put half a unit past it, the copy reads right after (or before) it, then is laid out
  const sibling = (key: string, fields: BrickFields, side: number): boolean => {
    const parent = editor.layoutParentOf(key);

    if (!parent) {
      return false;
    }

    if (isGraphMode(parent.mode)) {
      return graphChild(key, fields, side, parent.frame);
    }

    const column = parent.mode === LAYOUT_COLUMN;
    const along = column ? side === SIDE_N || side === SIDE_S : side === SIDE_E || side === SIDE_W;

    if (!along) {
      return false;
    }

    const step = side === SIDE_S || side === SIDE_E ? 0.5 : -0.5;
    const ref = nextRef();
    const copy = copyOf(fields, fields.x + (column ? 0 : step), fields.y + (column ? step : 0));
    selection.close();
    history.begin();
    editor.adoptInLayout(ref, parent.frame);

    try {
      history.apply([{ op: 'create', ref, brick: copy }]);
    } catch (error) {
      history.end();

      if (error instanceof LayoutOverflow) {
        renderer.uploads.notice(error.message);
        return true;
      }

      throw error;
    }

    selection.openNew(ref);
    return true;
  };

  // Ctrl+Arrow in a graph frame (docs/specs/auto-layout.md, item 11): along the graph's direction
  // (any way around a centre, and back up the direction too), a copy of the brick linked from it;
  // across it, a copy linked from the brick's parent, after it (Right, Down) or before it (Left,
  // Up). The copy is put half a unit past the brick, so it reads right after (or before) it, then
  // is placed by the graph; its text opened, one step with the text typed
  const graphChild = (key: string, fields: BrickFields, side: number, frame: string): boolean => {
    const layout = unpackLayout(editor.fieldsOf(frame)?.layout ?? 0);
    const right = layout.mode !== LAYOUT_RADIAL && layout.direction === DIRECTION_RIGHT;
    const horizontal = side === SIDE_E || side === SIDE_W;
    const across = layout.mode !== LAYOUT_RADIAL && horizontal !== right;
    const route = graphRoute(layout.mode);
    // The arrow reaching the brick from another child of the frame: its parent's, under any key
    // the brick is known by
    const keys = editor.keysOf(key);
    const from = across
      ? keys
          .flatMap((one) => editor.arrows.anchoredTo(one))
          .map((arrow) => editor.arrowOf(arrow))
          .find(
            (arrow) =>
              arrow !== undefined &&
              keys.includes(arrow.end.brick ?? '') &&
              arrow.start.brick !== null &&
              !keys.includes(arrow.start.brick) &&
              editor.layoutParentOf(arrow.start.brick)?.frame === frame,
          )?.start.brick
      : undefined;
    const source = from ?? key;
    const sourceFields = editor.fieldsOf(source);

    if (!sourceFields) {
      return false;
    }

    const step = side === SIDE_S || side === SIDE_E ? 0.5 : -0.5;
    const ref = nextRef();
    const arrowRef = `a:${nextRef()}`;
    // Down the graph's direction for a child; across it, beside the brick, for a sibling
    const alongX = from === undefined ? right : !right;
    const copy = copyOf(fields, fields.x + (alongX ? step : 0), fields.y + (alongX ? 0 : step));
    const startSide = right ? SIDE_E : SIDE_S;
    const endSide = right ? SIDE_W : SIDE_N;
    selection.close();
    history.begin();
    editor.adoptInLayout(ref, frame);

    try {
      history.apply([
        { op: 'create', ref, brick: copy },
        {
          op: 'create',
          kind: 'arrow',
          ref: arrowRef,
          arrow: connectArrow(source, sourceFields, startSide, ref, copy, endSide, route),
        },
      ]);
    } catch (error) {
      history.end();

      if (error instanceof LayoutOverflow) {
        renderer.uploads.notice(error.message);
        return true;
      }

      throw error;
    }

    selection.openNew(ref);
    selection.connected = { brick: ref, arrow: arrowRef };
    return true;
  };

  // Ctrl+Arrow: a click on that side's handle of the brick selected alone
  const quickConnectKey = (key: string): boolean => {
    const sides: Record<string, number> = {
      ArrowUp: SIDE_N,
      ArrowRight: SIDE_E,
      ArrowDown: SIDE_S,
      ArrowLeft: SIDE_W,
    };
    const side = sides[key];
    const alone = selection.alone;
    const fields = alone === undefined || isArrowKey(alone) ? undefined : editor.fieldsOf(alone);

    if (
      side === undefined ||
      alone === undefined ||
      !fields ||
      selection.busy ||
      selection.editing !== undefined
    ) {
      return false;
    }

    if (sibling(alone, fields, side)) {
      return true;
    }

    if (fields.shape === SHAPE_FRAME) {
      return false;
    }

    quickConnect(alone, side, renderer.quickPlaceOf(alone, fields, side, dropped));
    return true;
  };

  // The last step undone or redone, in one change, its bricks then selected; nothing during a
  // gesture or with a text open (its field has its own undo)
  const revert = (way: 'undo' | 'redo'): void => {
    if (creation.busy || arrowCreation.busy || selection.busy || selection.editing !== undefined) {
      return;
    }

    const reverted = way === 'undo' ? history.undo(nextRef) : history.redo(nextRef);

    if (!reverted) {
      return;
    }

    // A change to a locked object, other than its lock or its order, is skipped: the server would
    // refuse it (docs/specs/lock.md)
    const allowed = reverted.changes.filter((change) => !lockedOut(change));

    try {
      if (allowed.length > 0) {
        editor.apply(allowed);
      }
    } catch {
      // Refused (out of the board's extent): nothing changed
      return;
    }

    selection.selectOnly(
      reverted.keys.filter((key) => editor.fieldsOf(key) ?? editor.arrowOf(key)),
    );
  };

  // Whether a change would touch a locked object in a way the server refuses: anything but its
  // lock and its order
  const lockedOut = (change: EditChange): boolean => {
    if (change.op === 'create') {
      return false;
    }

    const arrow = 'kind' in change;
    const key =
      typeof change.id === 'number'
        ? arrow
          ? arrowKeyOf(change.id)
          : keyOf(change.id)
        : change.id;
    const now = arrow ? editor.arrowOf(key) : editor.fieldsOf(key);

    if (now?.locked !== true || change.op === 'delete') {
      return now?.locked === true;
    }

    // A change may carry fields whole: only those whose value differs count
    const fields = now as unknown as Record<string, unknown>;

    return Object.entries(change.fields).some(
      ([name, value]) =>
        name !== 'locked' &&
        name !== 'order' &&
        JSON.stringify(value) !== JSON.stringify(fields[name]),
    );
  };

  // Ctrl+Shift+L, or the inspector's padlock: the selection locked, or unlocked (docs/specs/lock.md)
  const toggleLock = (): void => {
    if (shell.get().tool !== 'select' || selection.busy) {
      return;
    }

    selection.toggleLock();
    refreshInspector();
  };

  // The bricks and arrows selected as the clipboard's text; nothing during a gesture or with none
  // selected
  const copy = (): string | undefined => {
    if (creation.busy || selection.busy) {
      return undefined;
    }

    const keys = carried();
    const bricks = picked(keys);
    const arrows = pickedArrows(keys);

    if (bricks.length + arrows.length === 0) {
      return undefined;
    }

    return toClipboard(bricks, arrows);
  };

  // A copy, then the bricks deleted, one step
  const cut = (): string | undefined => {
    const text = copy();

    if (text !== undefined) {
      if (page.diagram === 'database') {
        databaseUi.deleteSelection();
      } else {
        selection.deleteSelected();
      }
    }

    return text;
  };

  // The bricks of the clipboard (or a text from elsewhere, as one brick) created under the
  // pointer, or at the view's centre; selected alone, one step
  const paste = (text: string): boolean => {
    if (creation.busy || selection.busy) {
      return false;
    }

    const at = pointer
      ? screenToBoard(view, renderer.viewport, pointer.point)
      : { x: view.centerX, y: view.centerY };
    const clipped = readClipboard(text);
    const made = clipped
      ? pastedWith(
          {
            bricks: clipped.bricks.slice(0, MAX_SELECTED),
            arrows: clipped.arrows.slice(0, MAX_SELECTED),
          },
          at,
          nextRef,
        )
      : undefined;
    const changes: (EditChange & { op: 'create' })[] = made
      ? databaseUi.renamedCopies(
          freshGroups<EditChange & { op: 'create' }>([...made.bricks, ...made.arrows]),
        )
      : [pastedText(text, at, nextRef, renderer.measure)].flatMap((one) => (one ? [one] : []));

    if (changes.length === 0) {
      return false;
    }

    const land = (landed: (EditChange & { op: 'create' })[]): boolean => {
      // An open text closed first: its step ends, the paste makes its own
      selection.close();

      try {
        history.apply(landed);
        modelViews.applied(landed);
      } catch {
        // Refused: nothing pasted
        return false;
      }

      if (drawsBricks(shell.get().tool)) {
        setTool('select');
      }

      selection.selectOnly(landed.map((change) => change.ref));
      return true;
    };

    // Pictures the page does not know yet (copied from another board or another server): asked
    // of the server first; one it lacks lands as a grey box (docs/specs/images.md)
    const unknown = [
      ...new Set(
        changes.flatMap((change) =>
          'brick' in change &&
          change.brick.image !== '' &&
          !editor.imageAverages.has(change.brick.image)
            ? [change.brick.image]
            : [],
        ),
      ),
    ];

    if (unknown.length === 0) {
      return land(changes);
    }

    void Promise.all(unknown.map((hash) => fetchImageInfo(hash).catch(() => undefined))).then(
      (infos) => {
        const missing = new Set<string>();

        unknown.forEach((hash, i) => {
          const info = infos[i];

          if (info) {
            editor.imageAverages.set(hash, info.average);
          } else {
            missing.add(hash);
          }
        });

        land(
          changes.map((change) =>
            'brick' in change && missing.has(change.brick.image)
              ? { ...change, brick: unavailableImage(change.brick) }
              : change,
          ),
        );
      },
    );

    return true;
  };

  // Pictures pasted or dropped (docs/specs/images.md): each shown at once as a grey box at its
  // place and final size while it uploads; its brick created, one step, once the server has it,
  // and the pictures of the paste or drop selected as they arrive. Other files refused with a
  // message.
  const addFiles = (files: readonly File[], point?: Point): boolean => {
    const pictures = files.filter(isImageFile);
    const fitting = pictures.filter((file) => file.size <= MAX_IMAGE_BYTES);

    if (pictures.length < files.length) {
      renderer.uploads.notice('Only images can be added');
    } else if (fitting.length < pictures.length) {
      renderer.uploads.notice('An image can be 20 MB at most');
    }

    if (fitting.length === 0) {
      return files.length > 0;
    }

    const at = point
      ? screenToBoard(view, renderer.viewport, point)
      : { x: view.centerX, y: view.centerY };
    const made: string[] = [];

    void Promise.all(fitting.map(pixelSize)).then((sizes) => {
      // A picture the page cannot read waits in a box of the widest size, then takes its own
      const boxes = sizes.map((size) =>
        boardSize(size?.width ?? IMAGE_MAX_WIDTH, size?.height ?? (IMAGE_MAX_WIDTH * 3) / 4),
      );
      const corners = placeImages(boxes, at);

      fitting.forEach((file, i) => {
        const corner = corners[i] ?? at;
        const box = boxes[i] ?? boardSize(IMAGE_MAX_WIDTH, IMAGE_MAX_WIDTH);
        const shown = renderer.uploads.add({ ...corner, ...box });

        const send = (): void => {
          uploadImage(file, (share) => {
            shown.progress(share);
          })
            .then((uploaded) => {
              // The server's size where the page could not read it, about the box's centre
              const size = sizes[i] ? box : boardSize(uploaded.width, uploaded.height);
              const place = {
                x: Math.round(corner.x + (box.width - size.width) / 2),
                y: Math.round(corner.y + (box.height - size.height) / 2),
              };
              const ref = nextRef();
              editor.imageAverages.set(uploaded.hash, uploaded.average);
              history.apply([{ op: 'create', ref, brick: imageBrick(uploaded.hash, place, size) }]);
              shown.remove();
              made.push(ref);

              if (!selection.busy) {
                if (drawsBricks(shell.get().tool)) {
                  setTool('select');
                }

                selection.selectOnly(made);
              }
            })
            .catch((error: unknown) => {
              shown.fail(
                error instanceof Error ? error.message : 'The picture could not be uploaded.',
                send,
              );
            });
        };

        send();
      });
    });

    return true;
  };

  // The pictures selected given their file's proportions: each keeps its width (its height then
  // within the limits), its top-left corner in place; one step
  const originalProportions = (): void => {
    const pictures = picked().filter(({ fields }) => fields.shape === SHAPE_IMAGE);

    void Promise.all(pictures.map(({ fields }) => fetchImageInfo(fields.image))).then((infos) => {
      const changes: EditChange[] = [];

      pictures.forEach(({ key, fields }, i) => {
        const info = infos[i];

        if (!info || info.width <= 0 || info.height <= 0) {
          return;
        }

        const size = proportioned(fields.width, info.width, info.height);

        if (size.width !== fields.width || size.height !== fields.height) {
          changes.push({ op: 'update', id: target(key), fields: size });
        }
      });

      if (changes.length > 0) {
        history.apply(changes);
      }
    });
  };

  // The icon library (docs/specs/icon-library.md): its card opened over the board, the select
  // tool kept, so the board is still selected and moved while it is open
  const openLibrary = (mode: 'add' | 'replace'): void => {
    if (mode === 'add' && shell.get().tool !== 'select') {
      setTool('select');
    }

    shell.set({ library: mode });
  };

  const closeLibrary = (): void => {
    shell.set({ library: 'closed' });
  };

  // An icon placed about a point of the screen, or the view's centre: one step, selected
  const placeIcon = (name: string, point?: Point): void => {
    if (!isIconName(name)) {
      return;
    }

    const at = point
      ? screenToBoard(view, renderer.viewport, point)
      : { x: view.centerX, y: view.centerY };
    const ref = nextRef();
    history.apply([{ op: 'create', ref, brick: iconBrick(name, at) }]);

    if (!selection.busy) {
      selection.selectOnly([ref]);
    }
  };

  // The icon selected, alone, given another name: one step
  const replaceIcon = (name: string): void => {
    const [one, ...others] = picked();

    if (!one || others.length > 0 || one.fields.shape !== SHAPE_ICON || !isIconName(name)) {
      return;
    }

    if (one.fields.text !== name) {
      history.apply([{ op: 'update', id: target(one.key), fields: { text: name } }]);
    }
  };

  const key = (pressed: KeyInput): boolean => {
    // A relation being drawn dropped
    if (pressed.key === 'Escape' && relationLinks.busy) {
      relationLinks.cancel();
      return true;
    }

    const tool = shell.get().tool;
    const letter = pressed.key.toLowerCase();

    // A Database page's focus, path and detail levels (docs/specs/database-detail-levels.md):
    // Escape ends a focus before anything else; F focuses on the tables selected (the path
    // between two); Alt+1, 2, 3 set Full, Keys, Header on those selected, or on the page's
    if (page.diagram === 'database' && !selection.busy && selection.editing === undefined) {
      if (pressed.key === 'Escape' && databaseFocus.end()) {
        return true;
      }

      if (
        tool === 'select' &&
        !pressed.ctrl &&
        pressed.alt !== true &&
        !pressed.shift &&
        (letter === 'f' || pressed.code === 'KeyF') &&
        databaseFocus.press()
      ) {
        return true;
      }

      const level = pressed.alt === true && !pressed.ctrl ? ALT_LEVELS[pressed.code] : undefined;

      if (level !== undefined) {
        setDetail(level);
        return true;
      }
    }

    // A Database page's keys on its tables and columns (docs/specs/database-editor.md, item 13):
    // Enter, F2, Delete, Alt+↑ ↓, K N U, Tab, the arrows, a letter writing a name; the board's own
    // keys (a tool's letter, G, I) keep their meaning
    if (
      page.diagram === 'database' &&
      databaseUi.key(
        pressed,
        (typed) =>
          (typed in DATABASE_KEYS ? DATABASE_KEYS[typed] : TOOL_KEYS[typed]) !== undefined ||
          typed === 'g' ||
          typed === 'i' ||
          typed === 'f' ||
          // M, the table picker, on a view of a model
          (typed === 'm' && modelViews.current !== undefined && modelViews.current.id !== page.id),
      )
    ) {
      return true;
    }

    // G groups the tables selected
    const databaseCommand =
      page.diagram === 'database' &&
      tool === 'select' &&
      !pressed.ctrl &&
      !pressed.shift &&
      !pressed.alt &&
      selection.editing === undefined &&
      !selection.busy &&
      [...selection.selected].length > 0
        ? DATABASE_SELECTION_KEYS[letter]
        : undefined;

    // Shift+A arranges every table of a Database page
    if (
      page.diagram === 'database' &&
      pressed.shift &&
      !pressed.ctrl &&
      !pressed.alt &&
      (letter === 'a' || pressed.code === 'KeyA') &&
      selection.editing === undefined
    ) {
      arrangeTables();
      return true;
    }

    if (databaseCommand === 'group') {
      groupTables();
      return true;
    }

    // M opens the table picker on a view (docs/specs/database-model-pages.md, item 8)
    if (
      page.diagram === 'database' &&
      !pressed.shift &&
      !pressed.ctrl &&
      !pressed.alt &&
      (letter === 'm' || pressed.code === 'KeyM') &&
      selection.editing === undefined &&
      modelViews.current !== undefined &&
      modelViews.current.id !== page.id
    ) {
      shell.set({ picker: true });
      return true;
    }

    if (pressed.ctrl) {
      if (letter === 'd' && !pressed.shift) {
        duplicate();
        return true;
      }

      // Ctrl+A: every object of the level shown (docs/specs/whiteboard-shell.md, item 6)
      if ((letter === 'a' || pressed.code === 'KeyA') && !pressed.shift && tool === 'select') {
        tools.selectAll();
        return true;
      }

      // Ctrl+] and Ctrl+[: forward and backward; with Shift, to the front and to the back
      // (docs/specs/stacking-order.md). By the key's code too: Shift makes them { and } on a
      // US keyboard
      const up = pressed.code === 'BracketRight' || pressed.key === ']' || pressed.key === '}';
      const down = pressed.code === 'BracketLeft' || pressed.key === '[' || pressed.key === '{';

      if (up || down) {
        stack(up ? (pressed.shift ? 'front' : 'forward') : pressed.shift ? 'back' : 'backward');
        return true;
      }

      // Ctrl+Shift+L: the selection locked or unlocked (docs/specs/lock.md)
      if (pressed.shift && (letter === 'l' || pressed.code === 'KeyL')) {
        toggleLock();
        return true;
      }

      // Ctrl+Alt+F: a frame drawn around the selection (docs/specs/insides.md)
      if (pressed.alt && (letter === 'f' || pressed.code === 'KeyF')) {
        moveToNewPage();
        return true;
      }

      // Ctrl+G and Ctrl+Shift+G: a group made and undone (docs/specs/groups.md)
      if (letter === 'g' || pressed.code === 'KeyG') {
        if (pressed.shift) {
          ungroup();
        } else {
          group();
        }

        return true;
      }

      // The browser's copy, cut and paste: their events follow (onCopy, onPaste)
      if (letter === 'c' || letter === 'x' || letter === 'v') {
        return false;
      }

      // Ctrl+0: 100 % (the browser's zoom reset prevented); Ctrl+\ : the interface hidden or
      // shown. The key's code too, for keyboards where the character differs (0 is à on AZERTY)
      if (pressed.code === 'Digit0' || pressed.key === '0') {
        zoomTo(1);
        return true;
      }

      if (pressed.key === '\\' || pressed.code === 'Backslash') {
        setUiHidden(!shell.get().uiHidden);
        return true;
      }

      if (letter === 'z' || letter === 'y') {
        revert(letter === 'z' && !pressed.shift ? 'undo' : 'redo');
        return true;
      }

      if (pressed.key === '+' || pressed.key === '=') {
        zoomCentred(ZOOM_STEP);
        return true;
      }

      if (pressed.key === '-') {
        zoomCentred(1 / ZOOM_STEP);
        return true;
      }

      if (tool === 'select' && !pressed.shift && quickConnectKey(pressed.key)) {
        return true;
      }

      return tool === 'select' && selectionKey(pressed);
    }

    if (pressed.shift && pressed.code === 'Digit0') {
      zoomTo(1);
      return true;
    }

    if (pressed.shift && pressed.code === 'Digit1') {
      fitAll();
      return true;
    }

    if (pressed.shift && pressed.code === 'Digit2') {
      zoomToSelection();
      return true;
    }

    // I opens and closes the icon library (docs/specs/icon-library.md); Escape closes it
    if (letter === 'i' && !pressed.shift && !creation.busy && !selection.busy) {
      if (shell.get().library === 'closed') {
        openLibrary('add');
      } else {
        closeLibrary();
      }

      return true;
    }

    if (pressed.key === 'Escape' && shell.get().library !== 'closed') {
      closeLibrary();
      return true;
    }

    // Shift+A: the selection wrapped in a layout (docs/specs/container-layout.md, item 8)
    if (pressed.shift && (letter === 'a' || pressed.code === 'KeyA') && tool === 'select') {
      wrapInLayout();
      return true;
    }

    // Shift+T, Shift+Y, Shift+R: in a Tree, Layers or Radial (docs/specs/auto-layout.md, item 13)
    const graph = pressed.shift && tool === 'select' ? GRAPH_KEYS[pressed.code] : undefined;

    if (graph !== undefined) {
      wrapInLayout(graph);
      return true;
    }

    const keys = page.diagram === 'database' && letter in DATABASE_KEYS ? DATABASE_KEYS : TOOL_KEYS;
    const chosen = pressed.shift ? undefined : keys[letter];

    if (chosen && !creation.busy && !arrowCreation.busy && !selection.busy && !pencil.busy) {
      // R, O and D choose the Shapes tool's shape too (docs/specs/whiteboard-shell.md, §3)
      if (chosen === 'rectangle' || chosen === 'ellipse' || chosen === 'diamond') {
        toolSettings.set('shapes', 'shape', chosen);
      }

      setTool(chosen);
      return true;
    }

    if (tool !== 'select') {
      if (pressed.key === 'Escape') {
        setTool('select');
        return true;
      }

      return false;
    }

    return selectionKey(pressed);
  };

  // A key the selection takes, a change refused past a layout's bound shown as such
  const selectionKey = (pressed: KeyInput): boolean => {
    let taken = true;
    refusing(() => {
      taken = selection.key(pressed.key, pressed.shift);
    });
    return taken;
  };

  const zoomTo = (scale: number): void => {
    zoomCentred(scale / view.scale);

    // The factor's rounding can land a hair off the scale asked (0.9999999999999999 for 1): the
    // scale set exactly, the centre unchanged, so 100 % is 100 % and the board's units fall on
    // whole pixels
    if (view.scale !== scale && Math.abs(view.scale - scale) < 1e-9 * scale) {
      setView({ ...view, scale });
    }
  };

  const fitAll = (): void => {
    setView(fitLevel());
    moved();
  };

  // A brick of the page just opened selected and framed once its chunk is read (a model's page
  // opened on a table, docs/specs/database-model-pages.md), given up after a few seconds
  const showBrickWhenLoaded = (id: number, tries = 0): void => {
    const key = editor.keyOfId(id);

    if (editor.fieldsOf(key) !== undefined) {
      setTool('select');
      selection.selectOnly([key]);
      zoomToSelection();
      return;
    }

    if (tries < 120) {
      requestAnimationFrame(() => {
        showBrickWhenLoaded(id, tries + 1);
      });
    }
  };

  const zoomToSelection = (): void => {
    let frame: { minX: number; minY: number; maxX: number; maxY: number } | undefined;

    // At most MAX_SELECTED bricks, read once when asked
    for (const key of selection.selected) {
      const fields = editor.fieldsOf(key);

      if (!fields) {
        continue;
      }

      const maxX = fields.x + fields.width;
      const maxY = fields.y + fields.height;
      frame = frame
        ? {
            minX: Math.min(frame.minX, fields.x),
            minY: Math.min(frame.minY, fields.y),
            maxX: Math.max(frame.maxX, maxX),
            maxY: Math.max(frame.maxY, maxY),
          }
        : { minX: fields.x, minY: fields.y, maxX, maxY };
    }

    if (!frame) {
      return;
    }

    const fitted = fitRect(frame, renderer.viewport, SELECTION_MARGIN_PX, SELECTION_MAX_SCALE);
    setView({
      ...fitted,
      scale: Math.min(Math.max(fitted.scale, limitsOf().minScale), limitsOf().maxScale),
    });
    moved();
  };

  // The view brought to boxes when some are out of it: fitted to them all, never zooming in (a
  // focus's tables, docs/specs/database-detail-levels.md, item 9)
  const revealBoxes = (
    boxes: readonly { x: number; y: number; width: number; height: number }[],
  ): void => {
    const frame = {
      minX: Math.min(...boxes.map((box) => box.x)),
      minY: Math.min(...boxes.map((box) => box.y)),
      maxX: Math.max(...boxes.map((box) => box.x + box.width)),
      maxY: Math.max(...boxes.map((box) => box.y + box.height)),
    };
    const topLeft = boardToScreen(view, renderer.viewport, { x: frame.minX, y: frame.minY });
    const bottomRight = boardToScreen(view, renderer.viewport, { x: frame.maxX, y: frame.maxY });
    const { width, height } = renderer.viewport;

    if (topLeft.x >= 0 && topLeft.y >= 0 && bottomRight.x <= width && bottomRight.y <= height) {
      return;
    }

    const fitted = fitRect(frame, renderer.viewport, SELECTION_MARGIN_PX, view.scale);
    setView({
      ...fitted,
      scale: Math.min(Math.max(fitted.scale, limitsOf().minScale), view.scale),
    });
    moved();
  };

  // The detail level set on the tables and enums selected, or every one of the page when none is
  // (docs/specs/database-detail-levels.md, item 5): one step
  const setDetail = (level: Detail): void => {
    const keys = [...selection.selected].filter((key) => {
      const role = editor.fieldsOf(key)?.role;
      return role === ROLE_TABLE || role === ROLE_ENUM;
    });
    databaseUi.setDetail(keys.length > 0 ? keys : undefined, level);
    refreshInspector();
  };

  const setUiHidden = (hidden: boolean): void => {
    shell.set({ uiHidden: hidden });
  };

  // The portal of the level under a screen point, its box anywhere, or its badge's corner alone
  const portalAt = (point: Point, badge = false): InsideEntry | undefined => {
    const at = screenToBoard(view, renderer.viewport, point);

    return renderer.insides.within(level).find((entry) => {
      const right = entry.x + entry.width;
      const bottom = entry.y + entry.height;

      if (!badge) {
        return at.x >= entry.x && at.x <= right && at.y >= entry.y && at.y <= bottom;
      }

      return (
        entry.width * view.scale >= BADGE_PX.width * 2 &&
        at.x <= right &&
        at.y <= bottom &&
        at.x >= right - BADGE_PX.width / view.scale &&
        at.y >= bottom - BADGE_PX.height / view.scale
      );
    });
  };

  const detach = attachControls(renderer.canvas, {
    pan: (dx, dy) => {
      setView(pan(view, dx, dy));
      moved();
    },
    zoom: zoomed,
    leftPans: () => shell.get().tool === 'hand',
    press: (point, shift, ink) => {
      // A relation drawn from a row's handle, or with the Relation tool
      if (relationLinks.press(input(point, shift), shell.get().tool)) {
        return;
      }

      if (shell.get().tool === 'pencil') {
        pencil.press(inkOf(ink ?? { ...point, pressure: undefined, time: performance.now() }));
      } else if (placesTables(shell.get().tool)) {
        // Placed where the press ends (release)
      } else if (drawsBricks(shell.get().tool)) {
        const drawing = shell.get().tool;
        creation.press(
          input(point, shift),
          shapeOf(drawing),
          brickStyleOf(drawing, toolSettings.get()),
        );
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.press(input(point, shift));
      } else {
        // A click on a card's badge opens its page (docs/specs/portals.md, item 5)
        const badged = shell.get().tool === 'select' ? portalAt(point, true) : undefined;

        if (badged) {
          openThrough(badged);
          return;
        }

        // A Database page's "+" and rows first (docs/specs/database-editor.md, items 8 and 14)
        const at = input(point, shift);

        if (databaseUi.press({ board: at.board, screen: point, shift })) {
          return;
        }

        databaseUi.snapshot();
        selection.press(at);
      }
    },
    move: (point, shift, alt, trail) => {
      pointer = { point, shift };

      if (relationLinks.move(input(point, shift), shell.get().tool)) {
        return;
      }

      if (shell.get().tool === 'pencil') {
        if (pencil.busy) {
          pencil.add(
            (trail ?? [{ ...point, pressure: undefined, time: performance.now() }]).map(inkOf),
          );
        }
      } else if (placesTables(shell.get().tool)) {
        // Nothing drawn while it moves: a table is placed whole
      } else if (drawsBricks(shell.get().tool)) {
        creation.move(input(point, shift));
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.move(input(point, shift));
      } else {
        const at = input(point, shift, alt);

        // A row dragged within its table (docs/specs/database-editor.md, item 14)
        if (databaseUi.move({ board: at.board, screen: point, shift }, selection.busy)) {
          return;
        }

        refusing(() => {
          selection.move(at);
        });
      }
    },
    release: (point, shift) => {
      if (relationLinks.release(input(point, shift))) {
        return;
      }

      if (shell.get().tool === 'pencil') {
        draw();
      } else if (placesTables(shell.get().tool)) {
        const placing = shell.get().tool;
        placeTable(
          input(point, shift).board,
          placing === 'sequence' || placing === 'routine' ? placing : placing === 'enum',
        );
      } else if (drawsBricks(shell.get().tool)) {
        create(input(point, shift));
      } else if (drawsArrows(shell.get().tool)) {
        createArrow(input(point, shift));
      } else {
        // A Database page's drag dropped: its groups fitted to their tables, in the drag's step
        const moving = selection.moving;

        if (moving) {
          const fitted = databaseUi.dropped();

          if (fitted.length > 0) {
            refusing(() => {
              history.apply(fitted);
            });
          }
        }

        if (databaseUi.release(moving)) {
          return;
        }

        refusing(() => {
          selection.release(input(point, shift));
        });
      }
    },
    doubleClick: (point) => {
      // A double click on a portal's box opens it (docs/specs/portals.md, item 5); on its
      // title, above the box, it edits the title as on any frame
      const into = shell.get().tool === 'select' ? portalAt(point) : undefined;

      if (into) {
        openThrough(into);
        return;
      }

      // A table's header opens its name, a row its column (docs/specs/database-editor.md, item 11)
      const at = input(point, false);

      if (databaseUi.doubleClick({ board: at.board, screen: point, shift: false })) {
        return;
      }

      selection.doubleClick(at);
    },
    leave: () => {
      pointer = undefined;
      selection.leave();
      databaseUi.leave();
      relationLinks.leave();

      if (!arrowCreation.busy) {
        arrowCreation.cancel();
      }
    },
    key,
    cursor: () => relationLinks.cursor ?? cursorOf(shell.get().tool, selection.cursor),
    copy,
    cut,
    paste,
    files: addFiles,
    dragging: (count) => {
      renderer.uploads.dropping(count);
    },
    icon: (name, point) => {
      placeIcon(name, point);
      renderer.canvas.focus({ preventScroll: true });
    },
    page: (id, point) => {
      addCard(id, point);
    },
  });

  return {
    get view() {
      return view;
    },
    get level() {
      return level;
    },
    stats: renderer.stats,
    editor,
    selection,
    pencil,
    toolSettings,
    setToolSetting,
    shell,
    inspector,
    history,
    get pointer() {
      return pointer ? screenToBoard(view, renderer.viewport, pointer.point) : undefined;
    },
    get viewport() {
      return renderer.viewport;
    },
    get description() {
      return renderer.description;
    },
    get lastSyncAt() {
      return renderer.lastSyncAt;
    },
    get pollFailing() {
      return renderer.pollFailing;
    },
    setTool,
    zoomBy: zoomCentred,
    zoomTo,
    fitAll,
    zoomToSelection,
    setUiHidden,
    rename: async (title) => {
      const before = savedTitle;
      renaming = true;
      shell.set({ title: title.trim() });

      try {
        savedTitle = await saveTitle(title);
        shell.set({ title: savedTitle });
      } catch (error) {
        shell.set({ title: before });
        throw error;
      } finally {
        renaming = false;
      }
    },
    edit,
    duplicate,
    groupTables,
    database,
    arrangeTables,
    databaseEditing: () => (page.diagram === 'database' ? databaseUi.editing : undefined),
    databaseGroups: () => (page.diagram === 'database' ? databaseGroups : undefined),
    databaseFocus: () => (page.diagram === 'database' ? databaseFocus : undefined),
    detailOf: (keys) => databaseUi.detailOf(keys),
    setDetail: (keys, level) => {
      databaseUi.setDetail(keys, level);
      refreshInspector();
    },
    model: modelViews.commands(() => {
      databaseUi.deleteSelection(true);
    }),
    setProblems: (problems) => {
      if (problems.length === 0) {
        renderer.setMarks(undefined);
        return;
      }

      // Each brick and arrow with its worst severity
      const marked = { bricks: new Map<number, number>(), arrows: new Map<number, number>() };

      // A model's problems on its other pages are not this page's (database-model-pages.md)
      for (const problem of problems.filter((one) => one.page === undefined)) {
        // A hint is advice, listed and never drawn (docs/specs/database-design-checks.md, item 2)
        if (problem.severity === 'hint') {
          continue;
        }

        const severity = problem.severity === 'error' ? MARK_ERROR : MARK_WARNING;

        for (const [ids, into] of [
          [problem.bricks, marked.bricks],
          [problem.arrows, marked.arrows],
        ] as const) {
          for (const id of ids) {
            into.set(id, Math.max(into.get(id) ?? 0, severity));
          }
        }
      }

      renderer.setMarks(marked);
    },
    showBlock: (key) => {
      if (editor.fieldsOf(key)) {
        setTool('select');
        selection.selectOnly([key]);
        zoomToSelection();
      }
    },
    showProblem: (bricks, arrows) => {
      const keys = [
        ...bricks.map((id) => editor.keyOfId(id)),
        ...arrows.map((id) => arrowKeyOf(id)),
      ].filter((key) => editor.fieldsOf(key) !== undefined || editor.arrowOf(key) !== undefined);

      if (keys.length > 0) {
        setTool('select');
        selection.selectOnly(keys);
        zoomToSelection();
      }
    },
    stack,
    stackable,
    group,
    ungroup,
    toggleLock,
    selectionBox: tools.box,
    align: tools.align,
    distribute: tools.distribute,
    selectAll: tools.selectAll,
    openContextMenu: tools.openMenu,
    closeContextMenu: tools.closeMenu,
    removeSelected: () => {
      if (page.diagram === 'database') {
        databaseUi.deleteSelection();
      } else {
        selection.deleteSelected();
      }
    },
    undo: () => {
      revert('undo');
    },
    redo: () => {
      revert('redo');
    },
    addImages: (files) => {
      addFiles(files);
    },
    copy,
    cut,
    paste,
    originalProportions,
    openLibrary,
    closeLibrary,
    // A note shows a whiteboard as its card's thumbnail (docs/specs/notes.md, item 4), baked for
    // every whiteboard page, shown by a portal or not (docs/specs/page-thumbs.md)
    pageThumb: (region: number): string | undefined => {
      const thumb = renderer.description.pageThumbs.find((entry) => entry.region === region);

      return thumb ? thumbUrl(renderer.description.version, region, thumb.rev) : undefined;
    },
    placeIcon,
    replaceIcon,
    portalAction,
    notebook: notebookActions,
    focus: focusBoard,
    stop: () => {
      nameField.destroy();
      modelViews.stop();
      keepPageView();
      window.removeEventListener('popstate', onPop);
      detach();
      tools.detach();
      renderer.destroy();
    },
  };
}

// How a page is opened through a card: the view on it mapped from the card, the view left on
// the page holding the card, and the card
interface Through {
  at: View;
  left: View;
  via: InsideEntry;
}

/**
 * pageAsked
 *
 * Args:    notebook
 * Returns: the page the address names (`?page=<id>`), else the notebook's first page
 */
export function pageAsked(notebook: Notebook): NotebookPage {
  const asked = Number(new URLSearchParams(window.location.search).get('page'));
  const fallback = notebook.pages[0] ?? boardPage('');

  return notebook.pages.find((candidate) => candidate.id === asked) ?? fallback;
}

/**
 * historyDepth
 *
 * Args:    state: an entry's state in the window's history (the current one's by default)
 * Returns: how many entries the board pushed before it, 0 for one it did not push
 */
export function historyDepth(state: unknown = window.history.state): number {
  const depth =
    typeof state === 'object' && state !== null ? (state as { depth?: unknown }).depth : undefined;

  return typeof depth === 'number' && Number.isInteger(depth) && depth > 0 ? depth : 0;
}

// Whether a view lies in a level's region
function sameLevel(view: View, level: number): boolean {
  return spaceOf(view) === level;
}

/**
 * cursorOf
 *
 * Args:    tool: the active one; selecting: the selection's cursor
 * Returns: the cursor over the board: the selection's, a hand, or a crosshair to draw a brick,
 * an arrow or a line
 */
export function cursorOf(tool: Tool, selecting: string): string {
  return tool === 'hand' ? 'grab' : tool === 'select' ? selecting : 'crosshair';
}
