// The engine assembled: the board drawn in a host element, the view held and changed by the
// controls within the zoom limits, kept on its centre when the host is resized; the pointer and
// the keys given to the active tool: the selection (docs/specs/selection.md), the hand, the
// creation of a brick (docs/specs/interface-shell.md); the view zoomed by the shell's buttons; and
// what the shell shows, kept in its store; the inspector's state, presses, duplicates and deletion
// (docs/specs/inspector.md); undo and redo of the page's own changes (docs/specs/undo-redo.md);
// the zoom menu's commands: zoom on the selection, the interface hidden (docs/specs/zoom-menu.md);
// the arrows and lines drawn with the A and L tools (docs/specs/arrows.md).
import { HEAD_ARROW, HEAD_NONE, SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
import {
  COLOR_INK,
  insideAt,
  insideOrigin,
  isIconName,
  BRICK_COLORS,
  hasImageFill,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  ORDER_TOP,
  BORDER_NONE,
  SHAPE_CARD,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_FRAME,
  SHAPE_GRID,
  SHAPE_STROKE,
  SHAPE_TEXT,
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
import { boardPaints, COLOR_ROW } from './palette-glsl.js';
import { attachControls, type Ink, type KeyInput } from './board-controls.js';
import type { BoardDatabase } from '../database/board-database.js';
import type { DatabaseDesk } from '../database/editing/desk.js';
import type { BoardEditor, EditChange } from './board-editor.js';
import { iconBrick } from './icon-set.js';
import { keyOf } from './live-layer.js';
import { type LinkPlace, objectAddress } from '../api/links.js';
import { TextParts } from './text-parts.js';
import { BlockDesk, lineOfBrick } from './blocks.js';
import { boardArrows, boardCases, boardSections, lineActions, type LineActions } from './lines.js';
import { boardVariables, variableActions, type VariableActions } from './variables.js';
import { BoardRenderer, boundsOf, type RenderStats } from './board-renderer.js';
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
  duplicateArrowPairs,
  duplicatePairs,
  boxShifts,
  fontEdits,
  inspectorEdits,
  isBoxProperty,
  isFontProperty,
  isSizeProperty,
  formEdits,
  isLookProperty,
  lineEdits,
  lineStyleOf,
  layoutBoxEdits,
  lookEdits,
  absoluteEdits,
  clipEdits,
  sizingEdits,
  type InspectorProperty,
  type PaintedEdit,
  type Picked,
  drawingOrder,
} from './inspector-edits.js';
import { fillPictureEdits, isPictureProperty, pictureEdits } from './shadow-edits.js';
import { pickedArrowOf, wholeRelations, type PickedArrow } from './arrow-copies.js';
import { pastedText, pastedWith, readClipboard, toClipboard } from './clipboard.js';
import {
  boardSize,
  fetchImageInfo,
  originalUrl,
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
import { arrowPaints, seenPaints } from './colour-usage.js';
import { brickAt, frameInsideAt, MAX_SELECTED } from './hit-test.js';
import { codeOf, databaseCode, holdsPlot, untilLoaded } from './plot-code.js';
import { intersects, type Rect } from './rect.js';
import type { History } from './history.js';
import {
  InspectorStore,
  arrowInspectorStateOf,
  groupSummary,
  inspectorStateOf,
  placeStateOf,
  childStateOf,
  sizingStateOf,
  type GroupingState,
  type PortalAction,
} from './inspector-state.js';
import { ownNumber } from './count.js';
import { copyLook, pasteLookEdits, type CopiedLook } from './look-copy.js';
import type { RulerLayer } from './ruler-layer.js';
import type { GridDesk } from './grid-desk.js';
import type { WritingLine } from './writing-line.js';
import { guideLines } from './rulers.js';
import { childEdits, isChildProperty, isLayoutProperty, layoutEdits } from './layout-edits.js';
import { type Restyle, styleEdits } from './style-edits.js';
import { isPinProperty, pinEdits } from './pin-edits.js';
import { AwaitedField } from './awaited-field.js';
import { LatePlay } from './late-play.js';
import { keepKeys } from './kept-keys.js';
import { remarkAsks } from './remark-asks.js';
import type { RemarksHost } from './remark-pins.js';
import { lookStateOf } from './look-state.js';
import { blockColourEdits, ColourPreview, type TriedColour } from './colour-preview.js';
import { newPageTarget } from '../ui/shell/page-tree-rows.js';
import { setPipetteBoard } from '../ui/pipette-board.js';
import { arrowKeyOf, arrowTarget, isArrowKey } from './arrows.js';
import {
  askLine,
  isVariablesPage,
  keptVariablesPage,
  lastVariablesPage,
} from './variables-home.js';
import {
  connectArrow,
  copyOf,
  droppedPlace,
  handleCentre,
  quickConnectChanges,
  type Place as QuickPlace,
} from './quick-connect.js';
import {
  DRAG_THRESHOLD_PX,
  movedArrow,
  target,
  type PointerInput,
  type Selection,
} from './selection.js';
import { newBrick } from './creation.js';
import { contentsIn } from './containers.js';
import { arrowPlace, crosses, stackOrders, type StackCommand, type Stacked } from './stacking.js';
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
import { fetchHidden } from '../api/layers.js';
import { viewedVersion } from '../api/versions.js';
import { registerColour, reserveGroups, saveTitle, type BoardDescription } from '../api/client.js';
import {
  createPage,
  createSection,
  deletePage,
  deleteSection,
  keepView,
  settingsOf,
  updatePage,
  updateSection,
  writeOrder,
  type DeletedPage,
  type DeletedSection,
  type Notebook,
  type NotebookOrder,
  type NotebookPage,
  type PageKind,
  type PageSettings,
  type PageTextStyle,
} from '../api/notebook.js';
import type { ReplaceAsk } from '../api/replace.js';
import {
  arranged,
  boardNotebook,
  boardPage,
  canDeleteSection,
  deletedSectionOf,
  movePage,
  orderOf,
  pageNear,
  placeOf,
  restoredPage,
  restoredSection,
  sectionChildren,
  sectionSubtree,
  withoutPage,
  withoutSection,
  withPage,
  withSection,
} from './notebook.js';
import { pageLook } from './page-look.js';
import { textStyleEdits } from './text-style-edits.js';
import { GroupIds } from './group-ids.js';
import { grouped, remapped, ungrouped, unitsOf } from './groups.js';
import type { AlignEdge, DistributeAxis } from './align.js';
import type { Eraser, EraserHost } from './eraser.js';
import { selectionTools } from './selection-tools.js';
import { PrefabActions } from './prefab-actions.js';
import { copySources } from './prefab-parts.js';

/** How much − and + zoom, a press. */
export const ZOOM_STEP = 1.25;

// "Zoom sur la sélection": the screen pixels kept around the selection, and the largest zoom
const SELECTION_MARGIN_PX = 48;
const SELECTION_MAX_SCALE = 4;
// The room left around a block made beside another: its handles and what stands under it
const BESIDE_ROOM = 120;

// How near an arrow's line the pipette reads the arrow, in CSS pixels: on it, not near it
const PIPETTE_REACH_PX = 1;

// The room left around the selection by a frame drawn around it, in board units
const FRAME_AROUND_MARGIN = 40;

/**
 * The size of a page's card dropped from the lists (docs/specs/ribbon-unified.md, item 12), in
 * board units: a thumbnail's.
 */
export const CARD_SIZE = { width: 320, height: 200 };

// The screen the zoom menu (bottom right) covers (styles.css, .zoom-menu), and a margin on the
// other sides: a page opened or fitted shows its contents between them. No title sits over the
// board's top left any more, so the top needs no more room than the sides.
const PAGE_INSETS: Insets = { top: 40, right: 40, bottom: 80, left: 40 };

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
// An object reached whose chunk is not read yet: how often it is looked for, and for how long, in ms
const REACH_EVERY_MS = 30;
// How often the saving is looked at by what waits for it, in ms
const SAVED_EVERY_MS = 30;
const REACH_MS = 15_000;

const eraserCode = (): Promise<typeof import('./eraser.js')> => import('./eraser.js');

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
  c: 'remark',
  e: 'eraser',
};

// Those of a database page, whose shapes give way to its tables (docs/specs/database-diagram.md, item 4)
const DATABASE_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  p: 'pencil',
  n: 'note',
  x: 'text',
  t: 'table',
  r: 'relation',
  e: 'enum',
  y: 'type',
  g: 'group',
  c: 'remark',
};

// Whether a tool draws a brick (a rectangle, an ellipse, a diamond, a note, a free text or a
// frame), and which shape
const drawsBricks = (tool: Tool): boolean =>
  tool === 'rectangle' ||
  tool === 'ellipse' ||
  tool === 'diamond' ||
  tool === 'note' ||
  tool === 'text' ||
  tool === 'frame' ||
  tool === 'group';
const TOOL_SHAPES: Partial<Record<Tool, number>> = {
  ellipse: SHAPE_ELLIPSE,
  diamond: SHAPE_DIAMOND,
  note: SHAPE_NOTE,
  text: SHAPE_TEXT,
  frame: SHAPE_FRAME,
  group: SHAPE_FRAME,
};
const shapeOf = (tool: Tool): number => TOOL_SHAPES[tool] ?? SHAPE_RECTANGLE;

// What makes a frame a group of tables, as writeDefinition writes one that says nothing yet (it is not in
// the first script). Its colour is the desk's to choose (`tint`), blue before its code is there
const GROUP = {
  fill: 2,
  color: 2,
  definition: '{"kind":"group"}',
};

// Whether a tool draws an arrow or a line
const drawsArrows = (tool: Tool): boolean => tool === 'arrow' || tool === 'line';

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
  /** A colour property tried on the objects selected, given back without a paint: nothing is sent
   * (docs/specs/one-simple-app.md, item 5). */
  tryColour: (property: TriedColour, paint?: number) => void;
  /** Ctrl+Alt+C: the look of the object selected alone copied, false when there is none;
   * Ctrl+Alt+V: that look put on every brick selected, one step; whether a look is held
   * (docs/specs/variables-and-prefabs.md, item 7). */
  copyLook: () => boolean;
  /** The address of the object selected alone, undefined for none, several or an arrow
   * (docs/specs/one-simple-app.md, item 26). */
  objectLink: () => string | undefined;
  pasteLook: () => void;
  lookHeld: () => boolean;
  /** Ctrl+Alt+R: the rulers and the page's guides shown or hidden (the same spec, item 8). */
  toggleRulers: () => void;
  /** A number field's change set on each brick selected from its own value, one step of the
   * history (docs/specs/variables-and-prefabs.md, item 8). */
  editEach: (property: InspectorProperty, of: (own: number) => number) => void;
  /** The looks past the columns of the bricks selected changed, one step of the history
   * (docs/specs/inspector-looks.md). */
  restyle: (change: Restyle) => void;
  /** The crop of the picture selected, or of the one filling the box selected, opened on the board
   * (docs/specs/inspector-looks.md, item 5). */
  cropPicture: () => void;
  /** The bricks selected changed in colours that may be new to the board, as their effects are
   * (docs/specs/inspector-looks.md, item 9). */
  editPainted: (edit: PaintedEdit) => void;
  /** A text style of the page applied to the texts selected (docs/specs/page-settings.md). */
  applyTextStyle: (style: PageTextStyle) => void;
  duplicate: () => void;
  /** A brick selected alone and the view flown to it (a frame of the inspector, a search's pick). */
  showBlock: (key: string) => void;
  stack: (command: StackCommand) => void;
  stackable: () => Record<StackCommand, boolean>;
  /** Ctrl+G and Ctrl+Shift+G (docs/specs/groups.md). */
  group: () => void;
  ungroup: () => void;
  /** Ctrl+Shift+L and the inspector's padlock (docs/specs/lock.md). */
  toggleLock: () => void;
  /** Ctrl+Shift+H and the inspector's "Show all" (docs/specs/layers-and-modes.md, item 27). */
  toggleHide: () => void;
  /** The context menu's "Select layer": an object under the right-click selected alone
   * (docs/specs/variables-and-prefabs.md, item 4). */
  selectLayer: (key: string) => void;
  showHidden: () => void;
  /** Whether a change to a locked object is one the server refuses. */
  lockedOut: (change: EditChange) => boolean;
  /**
   * An object the page may not hold yet, its chunk read next (docs/specs/layers-and-modes.md): true
   * once it is held, false when it does not come.
   */
  reach: (key: string, box: Rect) => Promise<boolean>;
  /** The tables of the page shown (docs/specs/database-diagram.md), once their code is there: a page
   * of that kind asks for it, a table met on another too; undefined until then. */
  readonly database: BoardDatabase | undefined;
  /** Told of each change of the selection, the hover and the objects; gives what stops it. */
  onObjects: (listener: () => void) => () => void;
  /** The box of what the page shown holds, undefined for an empty one. */
  pageBounds: () => Rect | undefined;
  /**
   * The whiteboard shell's selection bar and context menu (docs/specs/whiteboard-shell.md, items
   * 5 and 6): the selection's box on the screen; the objects selected lined up or spaced, one
   * step each; Ctrl+A; the context menu opened at a point of the window (on the selection, or
   * on the board when nothing is selected), or closed (the shell's `contextMenu`).
   */
  align: (edge: AlignEdge) => void;
  distribute: (axis: DistributeAxis) => void;
  tidy: () => Promise<void>;
  selectAll: () => void;
  openContextMenu: (
    x: number,
    y: number,
    on?: 'selection' | 'board',
    onRename?: () => void,
  ) => void;
  closeContextMenu: () => void;
  removeSelected: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => string | undefined;
  cut: () => string | undefined;
  paste: (text: string) => boolean;
  /** Pictures chosen in a file picker, placed at the view's centre as a drop places them. */
  addImages: (files: readonly File[]) => void;
  /** The boxes selected filled with a picture (docs/specs/shadow-and-image-fill.md). */
  fillWithPicture: (file: File) => void;
  /** The pictures selected given their file's proportions, their width kept (docs/specs/images.md). */
  originalProportions: () => void;
  /**
   * The icon library (docs/specs/icon-library.md): opened to add icons, or to replace the icon
   * selected; closed.
   */
  openLibrary: (mode: 'add' | 'replace') => void;
  /** The cells chosen of the small table worked on, 'writing' while one is; undefined for none. */
  readonly cells: string | undefined;
  /** A small table added at the view's centre, its first cell opened. */
  addTable: () => void;
  closeLibrary: () => void;
  /** An icon placed at a point of the screen (a drop), or the view's centre; selected. */
  placeIcon: (name: string, point?: Point) => void;
  /** The icon selected given another name. */
  replaceIcon: (name: string) => void;
  /** Move to new page and Open page, from the ribbon and the inspector (docs/specs/notebook.md, items 4 and 6). */
  portalAction: (action: PortalAction) => void;
  /** The notebook's sections and pages, and the page shown (docs/specs/notebook.md). */
  readonly notebook: NotebookActions;
  /** The project's variables and the colours of the page or the selection
   * (docs/specs/variables-and-prefabs.md, step 2). */
  readonly variables: VariableActions;
  /** The variables pages' changes (docs/specs/variables-pages.md). */
  readonly lines: LineActions;
  /** The blocks that calculate (docs/specs/formulas.md, step 3). */
  readonly blocks: BlockDesk;
  /** The prefabs: made, placed, and the inspector's Prefab section
   * (docs/specs/variables-and-prefabs.md, steps 3 and 4). */
  readonly prefabs: PrefabActions;
  /** Play and the links (docs/specs/variables-and-prefabs.md, step 5). */
  readonly play: LatePlay;
  /** What the bars above the screens ask of the board (docs/specs/one-simple-app.md, C). */
  readonly screens: RemarksHost;
  focus: () => void;
  stop: () => void;
}

/**
 * NewPageOptions
 *
 * Usage:  a new page's kind (a whiteboard when not given), its title ("Untitled page" when not
 * given), and whether it goes first in its section rather than at its end, or right after the page
 * `after` (and its subpages) when that one is in its section.
 */
export interface NewPageOptions {
  kind?: PageKind;
  title?: string;
  first?: boolean;
  after?: number;
}

/**
 * NotebookActions
 *
 * Usage:  what the lists, the page header and the keys do to the notebook (docs/specs/
 * notebook.md). Each change is shown at once, sent to the API, and kept as a step of the history
 * of the page shown once it is done (adding a page opens it, so its step is the new page's;
 * deleting the page shown opens the one before it, whose step it becomes).
 *   - openPage: a page shown, its view as last left; `back`, `forward`: the window's history
 *   - addSection: a section at the end, or a folder inside the folder `parent`
 *     (docs/specs/page-tree-nesting.md), with a first page, opened; addPage: a page at the end of
 *     a section, or under a page (after its subpages), opened: a whiteboard, or a variables page
 *     (docs/specs/variables-pages.md, item 1), titled or at the top of the tree when asked
 *   - renameSection, recolourSection, renamePage: their names; deleteSection, deletePage: gone
 *     (a section with its pages and its folders), the last one of the first level refused
 *   - arrange: the notebook arranged so (a drag in the lists)
 *   - foldPage: a page's subpages folded or unfolded in the lists, kept in the project; a view,
 *     not a step of the history (docs/specs/page-tree.md)
 */
interface NotebookActions {
  openPage: (id: number) => void;
  back: () => void;
  forward: () => void;
  addSection: (parent?: number) => void;
  addPage: (section: number, parent?: number, options?: NewPageOptions) => void;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  /**
   * The lines of a variables page moved to another, with what follows them (docs/specs/
   * variables-pages.md, item 18): one step of the history; refused (said so) when a name is taken.
   */
  moveLines: (from: number, to: number) => Promise<boolean>;
  arrange: (order: NotebookOrder) => void;
  foldPage: (id: number, folded: boolean) => void;
  /** Words replaced on a page or on all (docs/specs/one-simple-app.md, item 31): how many times. */
  replace: (ask: ReplaceAsk) => Promise<number>;
  /**
   * A page's settings set, those given alone (docs/specs/page-settings.md), as one step of the
   * history; nothing when each is so already.
   */
  setSettings: (id: number, settings: Partial<PageSettings>) => void;
  /**
   * A card of a page, centred on a point of the window (where a page of the lists was dropped,
   * docs/specs/ribbon-unified.md, item 12), at the view's centre without one; selected.
   */
  addCard: (id: number, point?: Point) => void;
  /**
   * A search's result: its page opened, the view flown to the object found on it, if any, and that
   * object, a brick or an arrow by its key, selected once there. Several objects (the objects that
   * use a line, docs/specs/variables-pages.md, item 11) are all selected, `box` holding them all. Of a
   * database's table, `column` is the one found.
   */
  find: (
    id: number,
    box?: { x: number; y: number; width: number; height: number },
    object?: string | readonly string[],
    column?: number,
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
  boardPaints.setOwn(board.colours ?? []);
  boardVariables.set(board.variables ?? []);
  boardSections.set(board.variableSections ?? []);
  boardArrows.set(board.variableArrows ?? []);
  boardCases.set(board.variableCases ?? []);
  let limits = zoomLimits(boundsOf(board), { width: 1, height: 1 });
  let view: View = { centerX: 0, centerY: 0, scale: 1 };
  // The page's own references for the bricks it creates: unique within the page
  const prefix = `n${Math.random().toString(36).slice(2, 8)}-`;
  let created = 0;

  // The view a page was opened on, while nobody has moved it nor pressed on the board: it follows
  // the window's size (docs/specs/zoom-menu.md, A page opens whole)
  let opened: View | undefined;

  const onResize = (viewport: Viewport): void => {
    limits = zoomLimits(levelBounds(), viewport);

    // Still as opened: whole in the new size too (the panels take their room after the opening)
    if (opened === view) {
      openWhole();
      return;
    }

    // The view keeps its centre and its zoom, within the limits of the new size
    setView({ ...view, scale: Math.min(Math.max(view.scale, limits.minScale), limits.maxScale) });
  };

  const renderer = await BoardRenderer.create(host, board, onResize);
  // The pipette reads the board's canvas (docs/specs/variables-and-prefabs.md, item 8) and the
  // object seen at a point, for the variable it is linked to
  const pipettePoint = (clientX: number, clientY: number): Point => {
    const box = host.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const seenAt = (point: Point): { arrow?: string | undefined; brick?: string | undefined } => {
    const { x, y } = screenToBoard(view, renderer.viewport, point);
    const arrow = renderer.editor.arrowAt(x, y, PIPETTE_REACH_PX / view.scale);
    const source = renderer.hitSource;

    return arrow === undefined
      ? { brick: frameInsideAt(source, x, y) ?? brickAt(source, x, y)?.key }
      : { arrow };
  };
  setPipetteBoard({
    host,
    pixelAt: (clientX, clientY) => {
      const point = pipettePoint(clientX, clientY);
      const { arrow, brick } = seenAt(point);
      const text =
        arrow === undefined
          ? brick === undefined
            ? undefined
            : renderer.editor.fieldsOf(brick)?.text
          : renderer.editor.arrowOf(arrow)?.text;
      return renderer.pixelAt(point, text !== undefined && text !== '');
    },
    paintsAt: (clientX, clientY) => {
      const { arrow, brick } = seenAt(pipettePoint(clientX, clientY));
      const color = arrow === undefined ? undefined : renderer.editor.arrowOf(arrow)?.color;

      if (color !== undefined) {
        return arrowPaints(color);
      }

      const fields = brick === undefined ? undefined : renderer.editor.fieldsOf(brick);
      return fields && seenPaints(fields);
    },
  });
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
    hidden: 0,
    saves: 0,
  });
  // The title's revision last shown from the description, the title the API last gave, and
  // whether one is being saved (the description's title then waits for its new revision)
  let titleRev = board.titleRev;
  let savedTitle = board.title;
  let renaming = false;
  const inspector = new InspectorStore();
  // Align, distribute and the context menu (docs/specs/whiteboard-shell.md, item 6)
  const tools = selectionTools({
    selection,
    fieldsOf: (key) => editor.fieldsOf(key),
    arrowRoute: (key) => editor.arrowRoute(key),
    groupsOf: (key) => editor.groupsOf(key),
    apply: (changes) => {
      history.apply(changes);
    },
    shell,
    level: () => level,
    input: (point) => input(point, false),
    canvas: renderer.canvas,
  });
  // The group ids this page hands out, a block reserved ahead (docs/specs/groups.md)
  const groupIds = new GroupIds(reserveGroups);
  void groupIds.ready().catch(() => undefined);

  // The tables of the page shown (docs/specs/database-diagram.md), once a page has some
  let tables: BoardDatabase | undefined;
  let desk: DatabaseDesk | undefined;
  void databaseCode.arrived.then(() => {
    const code = databaseCode.now;

    if (code) {
      tables = new code.BoardDatabase({
        editor,
        live: renderer.live,
        history,
        apply: (changes) => {
          history.apply(changes);
        },
        ref: nextRef,
        reach,
        redraw: () => {
          renderer.requestFrame();
        },
        setLevel: (to) => {
          notebookActions.setSettings(page.id, { level: to });
        },
        saved,
        go: (key, box, column) => {
          notebookActions.find(page.id, box, key, column);
        },
      });
      renderer.drawTables(tables);
      tables.show(page);
      desk = new code.DatabaseDesk({
        tables,
        editor,
        selection,
        shell,
        history,
        view: () => view,
        viewport: () => renderer.viewport,
        setView,
        setTool,
        onObjects,
        focus: focusBoard,
        notice: (message) => {
          renderer.uploads.notice(message);
        },
        go: (key, box) => {
          notebookActions.find(page.id, box, key);
        },
      });
      shell.set({ desk });
    }
  });

  // The bricks selected, with their fields
  const picked = (keys: Iterable<string> = selection.selected): Picked[] => {
    // One object at a time while a counted field sets each from its own value (editEach)
    if (pickedAlone && keys === selection.selected) {
      return pickedAlone;
    }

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
        // Its ends' bricks by the keys the selection has: one saved and not baked yet has two
        const now = <E extends { brick: string | null }>(end: E): E =>
          end.brick === null ? end : { ...end, brick: editor.keyNow(end.brick) };
        const { fields } = drawn;
        const ends = { start: now(fields.start), end: now(fields.end) };
        arrows.push(pickedArrowOf(key, { ...drawn, fields: { ...fields, ...ends } }));
      }
    }

    return arrows;
  };

  // The bricks and arrows selected, and those inside a frame selected (docs/specs/frames.md, Key
  // functionality 6): what a copy, a cut or a duplicate takes
  const carried = (): string[] => {
    const contents = selection.contentsOf(selection.selected);
    return [...selection.selected, ...contents.bricks, ...contents.arrows];
  };

  // The inspector shown for the bricks selected with the Selection tool (for the arrows when no
  // brick is), hidden while they move
  // Whether an undo is being applied: it selects its bricks next, which refreshes the inspector
  let reverting = false;
  const preview = new ColourPreview({
    fieldsOf: (key) => editor.fieldsOf(editor.keyNow(key)),
    arrowOf: (key) => editor.arrowOf(key),
    show: (key, fields) => {
      editor.show(key, fields);
    },
    showArrow: (key, fields) => {
      editor.showArrow(key, fields);
    },
  });
  const refreshInspector = (): void => {
    if (reverting || preview.on) {
      return;
    }

    grids?.follow();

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
    // W and H's menus, for a layout's children and frames (docs/specs/frame-sizing.md)
    const sizing = sizingStateOf(bricks, (key) => editor.layoutParentOf(key));
    const child = childStateOf(bricks, (key) => editor.layoutParentOf(key));
    inspector.set(
      shown && {
        ...shown,
        ...placeStateOf(bricks, frameFields, pageOrigin()),
        ...(sizing ? { sizing } : {}),
        ...(child ? { child } : {}),
        ...(covered && 'lineStyles' in shown && shown.lineStyles ? { lineStyles: covered } : {}),
        ...grouping(bricks),
        ...(grids && 'tables' in shown && shown.tables ? { cells: grids.look() } : {}),
        ...(selection.locked ? { locked: true } : {}),
        ...(selection.hidden ? { hidden: true } : {}),
      },
    );
  };

  // A counted field's change set on each brick selected from its own value
  // (docs/specs/variables-and-prefabs.md, item 8): the inspector's state of each alone read, then
  // the same edit made to it alone, every brick in one step of the history
  let pickedAlone: Picked[] | undefined;
  const editEach = (property: InspectorProperty, of: (own: number) => number): void => {
    const bricks = picked();
    history.begin();

    try {
      for (const brick of bricks) {
        const alone = [brick];
        const own = ownNumber(
          {
            ...inspectorStateOf([brick.fields]),
            ...placeStateOf(alone, frameFields, pageOrigin()),
            child: childStateOf(alone, (key) => editor.layoutParentOf(key)),
          },
          property,
        );
        const value = own === undefined ? Number.NaN : of(own);

        if (Number.isFinite(value)) {
          pickedAlone = alone;
          edit(property, value);
        }
      }
    } finally {
      pickedAlone = undefined;
      history.end();
      refreshInspector();
    }
  };

  // The page's origin: X and Y in the inspector are the page's, as the agents read them
  // (docs/specs/inspector-figma.md, open question 1), its region far out on the board's plane
  const pageOrigin = (): { x: number; y: number } =>
    page.region > 0 ? insideOrigin(page.region) : { x: 0, y: 0 };
  // Where a brick's X and Y count from: its frame's corner for an absolute child
  const frameFields = (key: string): BrickFields | undefined => {
    const frame = editor.frameOf(key);
    return frame === undefined ? undefined : editor.fieldsOf(frame);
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
  // The whiteboard the engine sleeps on while a variables page is shown (docs/specs/variables-pages.md,
  // "No engine on this page"): its page and its selection, given back when it is shown again. The
  // view stays on it meanwhile, its chunks on the GPU, so that it is drawn whole at the first frame
  let asleepOn: { page: NotebookPage; selected: string[] } | undefined;

  // Opened on a variables page: nothing drawn until a whiteboard is shown
  if (isVariablesPage(page)) {
    renderer.sleep();
  }
  // The bricks and arrows copied last, in the clipboard's order: a paste of that text gives the copies
  // what they calculate
  let copiedLast: { text: string; keys: string[]; arrows: string[] } | undefined;
  let notebookPending = 0;
  // When the API last took a change of it: a description asked for before may lack that change, and
  // would put a setting just chosen back for the time of a poll
  let notebookTakenAt = 0;
  // The pages' settings sent last, the next ones waiting for their answer
  let settingsSent: Promise<unknown> = Promise.resolve();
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

  // The rulers and the page's guides (docs/specs/variables-and-prefabs.md, item 8), off at first:
  // their layer made when they are shown and taken away when hidden, so that nothing of them is
  // drawn nor computed while they are off, and its code fetched the first time, out of the first script.
  // The guides snap the gestures only while they are shown
  let rulerLayer: RulerLayer | undefined;
  let rulersOn = false;
  const showRulers = (): void => {
    if (!rulerLayer) {
      return;
    }

    const origin = pageOrigin();
    const guides = page.guides ?? [];
    rulerLayer.show({ view, viewport: renderer.viewport, origin, guides });
    selection.rulerGuides = guideLines(guides, origin);
  };
  const toggleRulers = (): void => {
    rulersOn = !rulersOn;
    shell.set({ rulers: rulersOn });

    if (!rulersOn) {
      rulerLayer?.destroy();
      rulerLayer = undefined;
      selection.rulerGuides = undefined;
      return;
    }

    void untilLoaded(() => import('./ruler-layer.js')).then((code) => {
      // Hidden again, or the page gone, meanwhile
      if (rulersOn && !rulerLayer) {
        rulerLayer = new code.RulerLayer(host, (guides) => {
          notebookActions.setSettings(page.id, { guides });
        });
        showRulers();
      }
    });
  };

  // The line written on the empty board (docs/specs/one-simple-app.md, items 9 to 12), once its code is there
  let writing: WritingLine | undefined;
  // The small table worked on (docs/specs/one-simple-app.md, item 21), once its code is there
  let grids: GridDesk | undefined;
  let stopped = false;
  // What was asked of them before that
  const lineAwaited = new AwaitedField<WritingLine>('.writing-line input');
  const cellAwaited = new AwaitedField<GridDesk>('.grid-field');
  // A press on the empty board, before the line's code is there
  let pressedEarly: PointerInput | undefined;
  // Gives the keys back to the board, while they wait for the field of the text opened
  let giveTextKeys: (() => void) | undefined;

  // The view set, kept within its level, the zoom and the path shown
  const setView = (next: View): void => {
    view = keepInLevel(next, level);

    renderer.setView(view);
    shell.set({ zoom: zoomPercent(view.scale) });
    showRulers();
    writing?.place();
    grids?.place();
  };

  // What the page shown holds: the board's bounds for the board's page, else its region's, which the
  // server tells of a few seconds late, and what was made or moved on it since
  const pageBounds = (): Rect | undefined =>
    page.region === 0
      ? boundsOf(renderer.description)
      : renderer.live.boundsWith(
          page.bounds ?? undefined,
          (x, y) => insideAt(x, y) === page.region,
        );

  // Whether the page shown holds nothing, as its hint says. Told with each page shown: the page left
  // may have been empty (a variables page always is), and the next description is seconds away
  const holdsNothing = (): boolean =>
    (page.region === 0 ? renderer.description.count === 0 : !page.bounds) && editor.live === 0;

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

  // The page shown whole, and kept so as the window changes size until the view is moved
  const openWhole = (): void => {
    setView(openingPage());
    opened = view;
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
    url.searchParams.delete('object');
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
  // thumbnail was, and on to the page whole. A card of no page known opens nothing
  const openThrough = (entry: InsideEntry): void => {
    const target = notebook.pages.find((candidate) => candidate.region === entry.id);

    if (!target || target.id === page.id) {
      return;
    }

    const inside = fitInside(entry, renderer.viewport, 0);
    // Its contents asked for now, so that they are there at the swap
    renderer.prefetch = [visibleRect(inside, renderer.viewport)];
    const before = view;
    fly(fitBox(entry, renderer.viewport), () => {
      renderer.prefetch = [];
      openPage(target.id, { at: openView(view, entry), left: before, via: entry });
      fly(openingPage(), openWhole);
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
  openWhole();
  // A press on the board: what is done there next must not be moved by a panel opened or closed
  const onPress = (): void => {
    opened = undefined;
  };
  host.addEventListener('pointerdown', onPress, { capture: true });

  // Back and Forward go through the pages and the levels (docs/specs/notebook.md)
  const onPop = (event: PopStateEvent): void => {
    const params = new URLSearchParams(window.location.search);
    depth = historyDepth(event.state);
    shell.set({ canBack: depth > 0, canForward: depth < top });
    const asked = notebook.pages.find((candidate) => candidate.id === Number(params.get('page')));
    leaving = false;
    const next = asked ?? notebook.pages[0] ?? page;

    // Within a page, between the places a link led from and to (goTo)
    if (next.id === page.id) {
      const { from, to } = (event.state ?? {}) as { from?: View; to?: LinkPlace };

      if (from) {
        setView(from);
      } else if (to) {
        showTarget(to);
      }
    }

    showPage(next, { back: true });
  };
  window.addEventListener('popstate', onPop);

  // The page goes: what is not saved is sent, what is typed with it; asked about first when that may not be enough
  // (leaving.ts)
  const onAsk = (event: BeforeUnloadEvent): void => {
    if (renderer.asksToStay(blocks.unsaved())) {
      event.preventDefault();
    }
  };
  const onLeave = (): void => {
    writing?.end();
    // The cell written, in a step of its own
    grids?.end();
    // The formula too, ended or not, with those that wait for an answer
    renderer.leave(blocks.goWith());
  };
  // Shown again as it was left (Back), it would neither save nor know what was saved: it starts over
  const onShown = (event: PageTransitionEvent): void => {
    if (event.persisted) {
      window.location.reload();
    }
  };
  window.addEventListener('beforeunload', onAsk);
  window.addEventListener('pagehide', onLeave);
  window.addEventListener('pageshow', onShown);

  // The view kept on the page left, in the file: Back and Forward show the page there after a
  // reload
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

  // A page shown: the view's level becomes its region, the page whole; through a card, at the view
  // mapped from it; by Back or Forward (`back`), at the view last had there in this window, else
  // the view kept in the file. Its own history in use
  const showPage = (
    next: NotebookPage,
    { through, back = false }: { through?: Through | undefined; back?: boolean } = {},
  ): void => {
    if (next.id === page.id) {
      page = next;
      return;
    }

    writing?.end();
    grids?.end();
    lineAwaited.forget();
    cellAwaited.forget();

    if (flight !== undefined) {
      cancelAnimationFrame(flight);
      flight = undefined;
    }

    // A variables page is HTML over the board: the whiteboard left keeps its view and its chunks,
    // its selection noted, and the engine sleeps. The page's own history is in use, as any page's
    if (isVariablesPage(next)) {
      if (!isVariablesPage(page)) {
        keepPageView();
        asleepOn = { page, selected: [...selection.selected] };
      }

      selection.selectOnly([]);
      renderer.prefetch = [];
      page = next;
      snapToPage();
      history.usePage(String(next.id));
      shell.set({ page: next.id, empty: holdsNothing() });
      renderer.sleep();
      return;
    }

    const slept = asleepOn;
    asleepOn = undefined;
    renderer.wake();

    // Back on the whiteboard slept on: its view as it was left, its selection given back (less what
    // was deleted meanwhile), what changed drawn at the first frame
    if (slept?.page.id === next.id) {
      page = next;
      snapToPage();
      history.usePage(String(next.id));
      shell.set({ page: next.id, empty: holdsNothing() });
      selection.selectOnly(slept.selected.filter(stillThere));
      return;
    }

    // A variables page's view is the whiteboard's it slept on, or none: not kept for it
    if (!isVariablesPage(page)) {
      keepPageView();
    }

    // The selection is of the page left: nothing selected on the one shown
    selection.selectOnly([]);
    renderer.prefetch = [];
    page = next;
    snapToPage();
    pageLevel = next.region;
    history.usePage(String(next.id));
    shell.set({ page: next.id, empty: holdsNothing() });
    const last = through?.at ?? (back ? (lastViews.get(next.region) ?? keptView(next)) : undefined);
    enter(next.region, last ?? openingPage(), through?.left);

    // The page's view kept from another visit lies where its region is and shows some of what
    // it holds: one kept elsewhere, or left on contents since moved or replaced, is not used
    if (!last || !sameLevel(last, next.region) || !showsContents(last)) {
      openWhole();
    }
  };

  // Whether an object selected before a sleep is still on the board
  const stillThere = (key: string): boolean =>
    isArrowKey(key) ? Boolean(editor.arrows.get(key)?.fields) : editor.fieldsOf(key) !== undefined;

  // A page opened by the user: shown, and pushed in the window's history; through a card, at
  // the view mapped from it, the card kept for a zoom out
  const openPage = (id: number, through?: Through): void => {
    const next = notebook.pages.find((candidate) => candidate.id === id);

    if (!next || next.id === page.id) {
      return;
    }

    const from = page.id;
    showPage(next, { through });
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

  // The pages' looks given to the renderer, and the grid of the page shown to the gestures when it
  // snaps to it (docs/specs/page-settings.md)
  const showLooks = (): void => {
    renderer.setPages(notebook.pages);
    snapToPage();
  };
  const snapToPage = (): void => {
    const look = pageLook(page);
    const grid = look.snap ? look.grid : undefined;
    selection.grid = grid;
    creation.grid = grid;
    // A Dark page's colour variables take their dark values (docs/specs/variables-and-prefabs.md,
    // item 15): the palette is the page's
    boardPaints.setDark(page.dark ?? false);
    showRulers();

    if (page.kind === 'database') {
      void databaseCode.ask();
    }

    tables?.show(page);
  };

  // The notebook shown: the page shown followed (renamed, moved), or another shown when it is
  // gone (deleted elsewhere)
  const setNotebook = (next: Notebook): void => {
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

    showLooks();
  };

  // A change of the notebook sent: the description's notebook waits until it is answered; a
  // refusal or a failure is let go, the next description showing what the API holds
  const sending = (request: () => Promise<unknown>): void => {
    notebookPending += 1;
    void request()
      .then(() => {
        notebookTakenAt = performance.now();
      })
      .catch(() => {
        notebookSeen = undefined;
      })
      .finally(() => {
        notebookPending -= 1;
      });
  };

  // Once every edit made is saved, or given up
  const saved = async (): Promise<void> => {
    while (editor.pending > 0 && !editor.givenUp) {
      await new Promise((resolve) => setTimeout(resolve, SAVED_EVERY_MS));
    }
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

  // Where a page made from the page shown goes: under it, at any depth
  // (docs/specs/page-tree-nesting.md)
  const childPlace = (): { section: number; parent?: number } =>
    page.id > 0 ? { section: page.section, parent: page.id } : { section: page.section };

  // Where a link of a text leads (docs/specs/one-simple-app.md, item 24): Back comes back, on the same page too, whose
  // address does not change: the place left is kept in the entry left
  const showTarget = ({ page: on, box, object }: LinkPlace): void => {
    notebookActions.find(
      on,
      box && { x: box[0], y: box[1], width: box[2], height: box[3] },
      object === undefined ? undefined : keyOf(object),
    );
  };
  const goTo = (to: LinkPlace): void => {
    if (to.page === page.id && to.box) {
      window.history.replaceState({ page: page.id, depth, from: view }, '');
      depth += 1;
      top = depth;
      window.history.pushState({ page: page.id, depth, to }, '');
      shell.set({ canBack: true, canForward: false });
    }

    showTarget(to);
  };

  const notebookActions: NotebookActions = {
    openPage,
    addCard: (id, point) => {
      addCard(id, point);
    },
    find: (id, box, object, column) => {
      openPage(id);

      if (column !== undefined && typeof object === 'string') {
        void databaseCode.arrived.then(() => desk?.expect(object, column));
      }

      if (page.id === id && box) {
        fly(
          fitRect(
            { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height },
            renderer.viewport,
            SELECTION_MARGIN_PX,
            // A table is read with those around it, never as large as the screen
            page.kind === 'database' ? 1 : SELECTION_MAX_SCALE,
          ),
          () => {
            // Selected once there, its chunk loaded by the flight, so it shows which one it was
            if (object !== undefined && page.id === id) {
              if (typeof object === 'string') {
                selection.selectOnly([object]);
              } else {
                // Several objects are a selection to work on: the select tool takes them
                setTool('select');
                selection.selectOnly([...object]);
              }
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
    addSection: (parent = 0) => {
      // A folder inside another takes its colour; one of the first level the next of the palette
      const holder = notebook.sections.find((section) => section.id === parent);
      const colour = holder ? holder.colour : (notebook.sections.length + 2) % 8;
      const name = holder
        ? `Folder ${String(sectionChildren(notebook, parent).length + 1)}`
        : `Section ${String(sectionChildren(notebook, 0).length + 1)}`;
      const from = page.id;
      notebookPending += 1;
      void (async () => {
        try {
          const section = await createSection({ name, colour, ...(holder ? { parent } : {}) });
          const first = await createPage({ section: section.id });
          setNotebook(withPage(withSection(notebook, section), first));
          openPage(first.id);
          let deleted: DeletedSection | undefined = { ...section, pages: [first] };
          let addedAt = notebook.sections.length;
          recordStep(
            () => {
              const gone = deleted;

              if (!gone) {
                return;
              }

              addedAt = notebook.sections.findIndex((candidate) => candidate.id === gone.id);
              const inside = new Set(sectionSubtree(notebook, gone.id));
              leaveFor(from, (candidate) => !inside.has(candidate.section));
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

              const restored = restoredSection(notebook, back, addedAt);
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
    addPage: (section, parent, options = {}) => {
      const from = page.id;
      const body = {
        section,
        title: options.title ?? 'Untitled page',
        ...(parent ? { parent } : {}),
        ...(options.kind ? { kind: options.kind } : {}),
        ...(options.first ? { first: true } : {}),
      };
      notebookPending += 1;
      void (async () => {
        try {
          const made = await createPage(body);
          // Put after the page it follows in the step of its making: one undo takes it away
          const added = withPage(notebook, made);
          const target =
            options.after === undefined ? undefined : newPageTarget(added, made.id, options.after);
          const order = target ? movePage(added, made.id, target) : undefined;
          setNotebook(order ? arranged(added, order) : added);

          if (order) {
            sending(() => writeOrder(order));
          }

          openPage(made.id);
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
      const taken = deletedSectionOf(notebook, id);

      if (!taken || !canDeleteSection(notebook, id)) {
        return;
      }

      let deleted: DeletedSection = taken;
      let place = notebook.sections.findIndex((candidate) => candidate.id === id);
      const remove = (): void => {
        place = notebook.sections.findIndex((candidate) => candidate.id === id);
        const inside = new Set(sectionSubtree(notebook, id));
        leaveFor(undefined, (candidate) => !inside.has(candidate.section));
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

      const children = notebook.pages
        .filter((candidate) => candidate.parent === id)
        .map((candidate) => candidate.id);
      let deleted: DeletedPage = { ...doomed, children };
      let place = placeOf(notebook, id);
      // The deletion's answer, awaited by its undo: a Ctrl+Z quicker than the answer still gives
      // the page back whole, with a variables page's lines and links (docs/specs/variables-pages.md)
      let deleting: Promise<void> = Promise.resolve();
      const remove = (): void => {
        place = placeOf(notebook, id);
        leaveFor(undefined, (candidate) => candidate.id !== id);
        setNotebook(withoutPage(notebook, deleted));
        deleting = deletePage(id).then((answer) => {
          deleted = answer;
        });
        sending(() => deleting);
      };
      remove();
      recordStep(() => {
        const restored = restoredPage(notebook, deleted, place);
        setNotebook(restored);
        sending(
          inTurn(
            () => deleting.catch(() => undefined).then(() => createPage(deleted)),
            () => writeOrder(orderOf(restored)),
          ),
        );
        openPage(id);
      }, remove);
    },
    moveLines: async (from, to) => {
      const lines = boardVariables.all().filter((variable) => variable.home === from);

      if (lines.length === 0) {
        return true;
      }

      const before = boardVariables.all().filter((variable) => variable.home === to).length;
      await variableActionsOf.save(lines.map((line) => ({ id: line.id, home: to })));
      return (
        boardVariables.all().filter((variable) => variable.home === to).length ===
        before + lines.length
      );
    },
    setSettings: (id, settings) => {
      const asked = notebook.pages.find((candidate) => candidate.id === id);

      if (!asked) {
        return;
      }

      const held = settingsOf(asked);
      const before: Partial<PageSettings> = Object.fromEntries(
        Object.keys(settings).map((key) => [key, held[key as keyof PageSettings]]),
      );

      if (JSON.stringify(before) === JSON.stringify({ ...before, ...settings })) {
        return;
      }

      const set = (to: Partial<PageSettings>): void => {
        const now = notebook.pages.find((candidate) => candidate.id === id);

        if (now) {
          setNotebook(withPage(notebook, { ...now, ...to }));
          // One after the other: a list is written whole, so the last must arrive last
          sending(() => {
            settingsSent = settingsSent
              .catch(() => undefined)
              // The server gives the tables their size at another level: once it has the edits made before
              .then(() => (to.level === undefined ? undefined : saved()))
              .then(() => updatePage(id, to))
              // The page's styles are variables too, as the server makes them: applied before the next
              // description, a text would get the values it had, and an undo not give back the others
              .then(() =>
                to.level === undefined && to.textStyles === undefined
                  ? undefined
                  : renderer.syncNow(),
              );
            return settingsSent;
          });
        }
      };
      set(settings);
      recordStep(
        () => {
          set(before);
        },
        () => {
          set(settings);
        },
      );
    },
    replace: async (ask) =>
      (await import('./replacing.js')).replaceOn(
        {
          saved,
          sync: () => renderer.syncNow(),
          idOf: (key) => {
            const now = history.resolve(key);
            return editor.arrowIdOf(now) ?? editor.idOf(now);
          },
          recordOn: (on, step) => {
            history.recordOn(String(on), step);
          },
          refuse: (message) => {
            renderer.uploads.notice(message);
          },
        },
        ask,
      ),
    foldPage: (id, folded) => {
      const now = notebook.pages.find((candidate) => candidate.id === id);

      if (!now || (now.folded ?? false) === folded) {
        return;
      }

      setNotebook(withPage(notebook, { ...now, folded }));
      sending(() => updatePage(id, { folded }));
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

  // Whether a place is on the page shown, not on another page's region
  const isOnPage = (place: { x: number; y: number } | undefined): boolean =>
    place !== undefined && spaceOf({ centerX: place.x, centerY: place.y, scale: 1 }) === level;

  // What is hidden on the page, for the inspector's "3 hidden objects": as the server last said, and
  // as the page changed it since. What it says of a chunk still to come is taken as it is
  const hiddenOnPage = (): { bricks: string[]; arrows: string[] } => {
    const { bricks, arrows } = editor.hiddenKeys();
    const endOf = (key: string): { x: number; y: number } | undefined => {
      const arrow = editor.arrowOf(key);
      const brick = arrow?.start.brick ?? arrow?.end.brick;
      return brick === null || brick === undefined
        ? arrow?.start
        : (editor.fieldsOf(brick) ?? { x: 0, y: 0 });
    };

    return {
      bricks: bricks.filter((key) => {
        const fields = editor.fieldsOf(key);
        return fields === undefined || isOnPage(fields);
      }),
      arrows: arrows.filter((key) => isOnPage(endOf(key))),
    };
  };
  const countHidden = (): void => {
    const { bricks, arrows } = hiddenOnPage();
    shell.set({ hidden: bricks.length + arrows.length });
  };

  // What is hidden asked of the server again, once a change of the board is known: the arrows hidden
  // by a brick whose chunk is still to come, and the objects to count there
  let hiddenSaid = '';
  let hiddenAsked: { page: number; seq: number } | undefined;
  const askHidden = async (): Promise<void> => {
    const asked = { page: page.id, seq: editor.seq };

    if (hiddenAsked?.page === asked.page && hiddenAsked.seq === asked.seq) {
      return;
    }

    hiddenAsked = asked;
    const hidden = await fetchHidden(asked.page);
    const said = JSON.stringify(hidden);

    if (hidden && page.id === asked.page && said !== hiddenSaid) {
      hiddenSaid = said;
      editor.noteHidden(hidden);
    }

    countHidden();
  };

  // Those told of the objects' changes: the layers
  const objectListeners = new Set<() => void>();
  const tellObjects = (): void => {
    for (const listener of objectListeners) {
      listener();
    }
  };
  const onObjects = (listener: () => void): (() => void) => {
    objectListeners.add(listener);

    return () => {
      objectListeners.delete(listener);
    };
  };

  renderer.isRead = (brick) => lineOfBrick(brick)?.block.plain === true;
  // What the shell shows, read again from the description, the editor and the poll
  renderer.onShell = () => {
    const description = renderer.description;
    // The page's copies' links, read again when the prefabs moved (docs/specs/variables-and-prefabs.md)
    prefabs.sync(description.prefabRev ?? 0);
    remarkAsks.described(description.remarkRev ?? 0);
    // The board's own colours, numbered by this page or another (docs/specs/free-values.md)
    boardPaints.setOwn(description.colours ?? []);

    if (boardVariables.described(description.variables, renderer.describedAt)) {
      boardSections.set(description.variableSections ?? []);
      boardArrows.set(description.variableArrows ?? []);
      boardCases.set(description.variableCases ?? []);
    }

    if (!renaming && description.titleRev !== titleRev) {
      titleRev = description.titleRev;
      savedTitle = description.title;
      shell.set({ title: savedTitle });
    }

    // The notebook as the API holds it, once no change of it is under way
    if (
      description.notebook &&
      description.notebook !== notebookSeen &&
      notebookPending === 0 &&
      renderer.describedAt >= notebookTakenAt
    ) {
      notebookSeen = description.notebook;

      if (JSON.stringify(description.notebook) !== JSON.stringify(notebook)) {
        setNotebook(description.notebook);
      }
    }

    limits = zoomLimits(levelBounds(), renderer.viewport);
    shell.set({
      empty: holdsNothing(),
      save: saveStateOf(editor.pending, editor.retrying, renderer.pollFailing, editor.givenUp),
      unreadable: renderer.unreadable,
      saves: editor.seq,
    });

    if (!selection.busy) {
      countHidden();
      void askHidden();
    }

    tables?.changed();
    tables?.described(description.baked);
    refreshInspector();
    tellObjects();
  };
  renderer.onSelection = () => {
    shell.set({ hasSelection: selection.selected.size > 0 });
    prefabs.selectionChanged();
    refreshInspector();
    tellObjects();

    // A text opened before its field's code is there: what is typed is for it
    if (selection.editing === undefined) {
      giveTextKeys?.();
      giveTextKeys = undefined;
    } else if (!renderer.textField) {
      giveTextKeys ??= keepKeys('.brick-text-field', () => {
        selection.close();
      });
    }
  };

  // A pointer's place, as the tools read it
  // (the board's rectangle on the screen given: a move or a resize snaps to the bricks there)
  const input = (point: Point, shift: boolean, alt = false, ctrl = false): PointerInput => {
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
      ctrl,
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
  // A brick moved by another page or an agent leaves the pointer that was over it
  renderer.onBaked = () => {
    if (selection.hovered !== undefined) {
      moved();
    }
  };

  // The Eraser (docs/specs/one-simple-app.md, item 32), once its tool is taken
  let eraser: Eraser | undefined;
  const rubbed: EraserHost = {
    source: renderer.live,
    fieldsOf: (key) => editor.fieldsOf(key),
    groupsOf: (key) => editor.groupsOf(key),
    inGroup: (group) => editor.inGroup(group),
    // A copy of a prefab keeps its strokes, as from the Delete key
    kept: (key) => selection.isLocked(key) || selection.isHidden(key) || !selection.guard([key]),
    begin: () => {
      history.begin();
    },
    end: () => {
      history.end();
    },
    remove: (keys) => {
      history.apply(keys.map((key) => ({ op: 'delete', id: editor.idOf(key) ?? key })));
    },
  };

  const setTool = (tool: Tool): void => {
    if (tool === shell.get().tool) {
      return;
    }

    creation.cancel();
    arrowCreation.cancel();
    pencil.cancel();
    applyArrowStyle(tool);
    eraser?.release();

    if (tool === 'eraser') {
      void eraserCode().then(({ eraserOf }) => {
        eraser ??= eraserOf(rubbed);
      });
    }

    selection.connectable = tool === 'select';
    selection.leave();
    shell.set({ tool });

    if (tool === 'remark') {
      remarkAsks.ready();
    }

    renderer.canvas.style.cursor = cursorOf(tool, selection.cursor);
    refreshInspector();
  };

  // The tools' settings (docs/specs/whiteboard-shell.md, §4): the Arrow's taken by the A and L
  // tools (L with no head), a quick connect's own look otherwise
  const applyArrowStyle = (tool: Tool): void => {
    if (tool === 'arrow' || tool === 'line') {
      Object.assign(arrowCreation, arrowStyleOf(tool, toolSettings.get()));
      return;
    }

    arrowCreation.endHead = HEAD_ARROW;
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

  // The prefabs (docs/specs/variables-and-prefabs.md, steps 3 and 4)
  const prefabs = new PrefabActions({
    editor,
    history,
    selected: () => [...selection.selected],
    selectOnly: (keys) => {
      setTool('select');
      selection.selectOnly(keys);
    },
    pageId: () => page.id,
    nextRef,
    toBoard: (point) =>
      point ? screenToBoard(view, renderer.viewport, point) : { x: view.centerX, y: view.centerY },
    showBlock: (key) => {
      showBrick(key);
      // On a page just opened, once its chunks are read
      setTimeout(() => {
        showBrick(key);
      }, 800);
    },
    openPage: (id) => {
      openPage(id);
    },
  });
  // A copy's contents are its original's: a delete that takes them alone is refused
  selection.guard = (keys) => prefabs.guarded(keys);
  prefabs.subscribe(() => {
    renderer.requestFrame();
  });
  // The shell read once at the start, now that what it reads (the prefabs above) is made
  renderer.onShell();

  // A brick selected alone and the view flown to it, when the page holds it
  const showBrick = (key: string): void => {
    if (editor.fieldsOf(key)) {
      setTool('select');
      selection.selectOnly([key]);
      zoomToSelection();
    }
  };

  // A colour's paint when the page holds it: the theme's, or the board's own
  const knownPaint = (rgba: number): number | undefined => {
    for (let paint = 0; paint < BRICK_COLORS.length; paint += 1) {
      if (boardPaints.rgba(COLOR_ROW, paint) === rgba) {
        return paint;
      }
    }

    return boardPaints.idOf(rgba);
  };

  // A colour's paint, or a new one numbered by the server first
  const paintOf = async (rgba: number): Promise<number> => {
    const known = knownPaint(rgba);

    if (known !== undefined) {
      return known;
    }

    const id = await registerColour(rgba);
    boardPaints.add(id, rgba);

    return id;
  };

  // Keys' bricks as they are now, those gone meanwhile left out: a brick created here and baked
  // since its key was read is known by another, its change would be lost
  const bricksOfKeys = (keys: readonly string[]): Picked[] =>
    keys
      .map((key) => history.resolve(key))
      .flatMap((key) => {
        const fields = editor.fieldsOf(key);
        return fields ? [{ key, fields }] : [];
      });

  // A press of the Effects section (docs/specs/inspector-looks.md, item 9), one step: at once when the
  // board holds every colour it needs, else once the server numbered the others
  const editPainted = ({ colours, edits }: PaintedEdit): void => {
    const bricks = picked();
    const apply = (on: readonly Picked[]): void => {
      const changes = edits(on, (rgba) => knownPaint(rgba) ?? COLOR_INK);

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
    };
    const unknown = colours.filter((rgba) => knownPaint(rgba) === undefined);

    if (unknown.length === 0) {
      apply(bricks);
      return;
    }

    void Promise.all(unknown.map(paintOf)).then(
      () => {
        apply(bricksOfKeys(bricks.map(({ key }) => key)));
      },
      (error: unknown) => {
        renderer.uploads.notice(
          error instanceof Error ? error.message : 'This colour was not kept.',
        );
      },
    );
  };

  const restyle = (change: Restyle): void => {
    const changes = styleEdits(picked(), change, renderer.measure);

    if (changes.length > 0) {
      history.apply(changes);
    }

    refreshInspector();
  };

  // The crop open on the board, if any: what closes it without keeping it
  let closeCrop: (() => void) | undefined;

  const cropPicture = (): void => {
    const [only, ...others] = picked();

    if (!only || others.length > 0 || selection.isLocked(only.key)) {
      return;
    }

    const { key, fields } = only;

    if (lookStateOf([fields]).crop !== 'yes') {
      return;
    }

    void Promise.all([
      import('./crop.js'),
      // A picture's own brick stretches it over its sides, a box keeps its proportions
      fields.shape === SHAPE_IMAGE ? undefined : fetchImageInfo(fields.image),
    ]).then(
      ([{ openCrop }, info]) => {
        closeCrop?.();
        closeCrop = openCrop({
          host,
          canvas: renderer.canvas,
          fields,
          url: originalUrl(fields.image),
          ratio: info && info.width / info.height,
          place: () => ({ view, viewport: renderer.viewport }),
          keep: (crop) => {
            const changes = styleEdits(picked([key]), (style) => ({ style: { ...style, crop } }));

            if (changes.length > 0) {
              history.apply(changes);
            }

            refreshInspector();
          },
        });
      },
      () => {
        renderer.uploads.notice('The picture could not be opened.');
      },
    );
  };

  const edit = (property: InspectorProperty, value: number | boolean): void => {
    preview.clear();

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

    // The Layout section (docs/specs/inspector-figma.md, item 2): X and Y move each brick as a
    // drag does, its frame's contents and arrows following; W and H size it as a handle does.
    // One step of the history, the layouts refusing with a message past their bound
    if (isBoxProperty(property)) {
      const changes =
        property === 'x' || property === 'y'
          ? selection.shiftChanges(
              picked().flatMap((brick) => {
                const frame = brick.fields.absolute === true ? frameFields(brick.key) : undefined;
                const origin = (frame ?? pageOrigin())[property];
                return boxShifts([brick], property, Number(value) + origin);
              }),
            )
          : layoutBoxEdits(picked(), property, Number(value), renderer.measure, (key) =>
              editor.layoutParentOf(key),
            );

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // Out of its layout where it lies, or back in it (docs/specs/layouts-without-limits.md, item 8)
    if (property === 'absolute') {
      const changes = absoluteEdits(picked(), value === true, (key) => editor.layoutParentOf(key));

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // What the frames hold cut to their outline, or shown whole (the same spec, item 12)
    if (property === 'clip') {
      const changes = clipEdits(picked(), value === true);

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // W and H's menus: Fixed, Hug or Fill (docs/specs/frame-sizing.md, items 2 and 3)
    if (isSizeProperty(property)) {
      const changes = sizingEdits(picked(), property, Number(value), (key) =>
        editor.layoutParentOf(key),
      );

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // What a child asks of its layout, and the sides a brick stays within
    // (docs/specs/layouts-without-limits.md, step 4)
    if (isChildProperty(property)) {
      const changes = childEdits(picked(), property, Number(value), (key) =>
        editor.layoutParentOf(key),
      );

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // What a child no layout places follows of its frame (docs/specs/inspector-looks.md, item 18)
    if (isPinProperty(property)) {
      const changes = pinEdits(picked(), property, Number(value), frameFields);

      if (changes.length > 0) {
        history.apply(changes);
      }

      refreshInspector();
      return;
    }

    // A frame's layout settings (docs/specs/container-layout.md, item 9)
    if (isLayoutProperty(property)) {
      const changes = layoutEdits(picked(), property, Number(value), (key) =>
        editor.layoutParentOf(key),
      );

      if (changes.length > 0) {
        history.apply(changes);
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
        history.apply(changes);
      }

      return;
    }

    // A text's family, weight and line height (docs/specs/typography.md), its box following
    if (isFontProperty(property)) {
      const changes = fontEdits(picked(), property, Number(value), renderer.measure);

      if (changes.length > 0) {
        history.apply(changes);
      }

      return;
    }

    if (property === 'cellFill' || property === 'cellAlign') {
      grids?.set(property, Number(value));
      return;
    }

    // A box's shape and outline together (docs/specs/inspector-per-element.md, items 2 and 3)
    if (property === 'form') {
      const changes = formEdits(picked(), Number(value), renderer.measure);

      if (changes.length > 0) {
        history.apply(changes);
      }

      return;
    }

    // A brick's look (docs/specs/shape-settings.md, item 8): those that take it
    if (isLookProperty(property)) {
      const changes = lookEdits(picked(), property, Number(value));

      if (changes.length > 0) {
        history.apply(changes);
      }

      return;
    }

    // A box's picture (docs/specs/shadow-and-image-fill.md)
    if (isPictureProperty(property)) {
      const changes = pictureEdits(picked(), property, Number(value));

      if (changes.length > 0) {
        history.apply(changes);
      }

      return;
    }

    // The bricks' properties set the bricks, the arrows' the arrows, the colour (the texts' too)
    // both
    const changes: EditChange[] =
      property === 'color' || property === 'textColor'
        ? [
            ...inspectorEdits(picked(), property, value, renderer.measure),
            ...arrowInspectorEdits(pickedArrows(), property, value),
          ]
        : property === 'fill' ||
            property === 'strokeColor' ||
            property === 'border' ||
            property === 'borderWidth' ||
            property === 'textPx' ||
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

  // A colour tried while the pointer is over it, given back without one (colour-preview.ts)
  const tryColour = (property: TriedColour, paint?: number): void => {
    if (paint === undefined) {
      preview.clear();
      refreshInspector();
      return;
    }

    preview.show(
      property === 'block'
        ? blockColourEdits(picked(), paint)
        : [
            ...inspectorEdits(picked(), property, paint, renderer.measure),
            ...arrowInspectorEdits(pickedArrows(), property, paint),
          ],
    );
  };

  // A text style's values copied into the texts selected, in one step
  // (docs/specs/page-settings.md, item 5)
  const applyTextStyle = (style: PageTextStyle): void => {
    const changes = textStyleEdits(picked(), style, renderer.measure);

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
    const made = copyOnPage(carried());

    if (made !== undefined && made !== 'refused') {
      selection.selectOnly([...made.values()]);
    }
  };

  // Whether a formula or a calculation says what an object shows, and not its own text
  const calculatesItself = (key: string): boolean => {
    const shown = blocks.of(key);
    return (shown !== undefined && shown.block.plain !== true) || blocks.copyOf(key) !== undefined;
  };

  // A copy of a block that calculates, calculating for itself (docs/specs/formulas.md, item 26): the server
  // makes its line from the one it is a copy of
  const calculatesToo = (key: string, ref: string): void => {
    const id = editor.idOf(key);

    if (id !== undefined && calculatesItself(key)) {
      editor.prefabs.expectLinks(ref, id);
    }
  };

  // Objects of the page copied on it, what their frames hold among the keys given, `offset` right
  // and down of where they are: the copies' references by the objects' keys, bricks first; none when
  // nothing could be copied, 'refused' for what may not be. What Ctrl+D and Alt and a drag share
  const copyOnPage = (
    keys: readonly string[],
    offset?: number,
  ): Map<string, string> | 'refused' | undefined => {
    // A copy's contents are its original's: copied alone, refused (its frame whole is fine)
    if (!prefabs.guarded(keys)) {
      return 'refused';
    }

    const pairs = duplicatePairs(picked(keys), nextRef, (key) => editor.frameOf(key), offset);
    // Duplicating an original or a copy gives a copy (docs/specs/variables-and-prefabs.md, item 23)
    const sources = copySources(
      pairs.map((pair) => pair.key),
      (key) => editor.idOf(key),
      (key) => editor.frameOf(key),
      editor.prefabs,
    );

    for (const pair of pairs) {
      const source = sources.get(pair.key);

      if (source !== undefined) {
        editor.prefabs.expect(pair.copy.ref, source, editor.idOf(pair.key));
      } else {
        calculatesToo(pair.key, pair.copy.ref);
      }
    }
    // The arrows with them: an end on a brick copied goes to its copy
    const copied = new Map(pairs.map((pair) => [pair.key, pair.copy.ref]));
    const arrows = duplicateArrowPairs(pickedArrows(keys), copied, nextRef, offset);

    for (const { key, copy } of arrows) {
      editor.carryArrow(editor.arrowIdOf(key), copy.ref);
    }

    if (pairs.length + arrows.length === 0) {
      return undefined;
    }

    try {
      const made = freshGroups<EditChange & { op: 'create' }>(
        [...pairs, ...arrows].map((pair) => pair.copy),
      );
      history.apply(tables?.land(made) ?? made);
    } catch {
      // Out of the board's extent: nothing copied
      return undefined;
    }

    for (const { key, copy } of arrows) {
      copied.set(key, copy.ref);
    }

    return copied;
  };

  // Alt and a drag (docs/specs/variables-and-prefabs.md, item 5): copies of the objects dragged
  // where they stand, with what their frames hold and the arrows among them, in the drag's step;
  // the copies of those given returned for the drag to carry
  selection.copier = (keys) => {
    const contents = selection.contentsOf(keys);
    const copied = copyOnPage([...keys, ...contents.bricks, ...contents.arrows], 0);
    return copied instanceof Map ? keys.flatMap((key) => copied.get(key) ?? []) : copied;
  };

  // A brick as the stacking commands read it
  const stacked = (key: string): Stacked | undefined => {
    const fields = editor.fieldsOf(key);
    return (
      fields && {
        key,
        order: fields.order,
        parent: editor.frameOf(key),
        x: fields.x,
        y: fields.y,
        width: fields.width,
        height: fields.height,
      }
    );
  };

  // The orders a stacking command writes (docs/specs/stacking-order.md): on the bricks selected,
  // with what the frames among them hold, and on the bricks around them it shifts when no order is
  // free; and the places the arrows selected take among the bricks
  const stackChanges = (command: StackCommand): EditChange[] => [
    ...brickPlaces(command),
    ...arrowPlaces(command),
  ];

  const brickPlaces = (command: StackCommand): EditChange[] => {
    const keys = new Set([...selection.selected].filter((key) => !isArrowKey(key)));

    for (const key of selection.contentsOf(keys).bricks) {
      keys.add(key);
    }

    const selected = [...keys].flatMap((key) => stacked(key) ?? []);

    if (selected.length === 0) {
      return [];
    }

    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

    for (const brick of selected) {
      box.minX = Math.min(box.minX, brick.x);
      box.minY = Math.min(box.minY, brick.y);
      box.maxX = Math.max(box.maxX, brick.x + brick.width);
      box.maxY = Math.max(box.maxY, brick.y + brick.height);
    }

    // Upward, only the bricks above the lowest selected can be passed or shifted; downward, only
    // those below the highest. Read from what met them: tens of thousands on a full screen
    const upward = command === 'front' || command === 'forward';
    let lowest = Infinity;
    let highest = -Infinity;

    for (const { order } of selected) {
      lowest = Math.min(lowest, order);
      highest = Math.max(highest, order);
    }

    const near = new Map<string, Stacked>();
    const frames: string[] = [];

    for (const met of selection.meeting(
      box,
      upward ? { min: lowest + 1, max: Infinity } : { min: -Infinity, max: highest - 1 },
    )) {
      if (!keys.has(met.key)) {
        near.set(met.key, {
          key: met.key,
          order: met.rank,
          parent: editor.frameOfMet(met),
          x: met.x,
          y: met.y,
          width: met.width,
          height: met.height,
        });

        if (met.shape === SHAPE_FRAME) {
          frames.push(met.key);
        }
      }
    }

    // With them, what the frames met hold and the frames holding them: one shifted would else go
    // under its frame, or over its children
    const add = (key: string): void => {
      const brick = near.has(key) || keys.has(key) ? undefined : stacked(key);

      if (brick) {
        near.set(key, brick);
      }
    };
    contentsIn(frames, editor).forEach(add);

    for (const { parent } of [...near.values(), ...selected]) {
      for (
        let at = parent;
        at !== undefined && !near.has(at) && !keys.has(at);
        at = editor.frameOf(at)
      ) {
        add(at);
      }
    }

    const around = [...near.values()];

    return stackOrders(command, selected, around, editor.orders()).map(({ key, order }) => ({
      op: 'update' as const,
      id: target(key),
      fields: { order },
    }));
  };

  const arrowPlaces = (command: StackCommand): EditChange[] => {
    const changes: EditChange[] = [];

    for (const key of selection.selected) {
      const drawn = isArrowKey(key) ? editor.arrowRoute(key) : undefined;

      if (!drawn) {
        continue;
      }

      const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

      for (let i = 0; i < drawn.count; i += 1) {
        box.minX = Math.min(box.minX, drawn.route[i * 2] ?? 0);
        box.maxX = Math.max(box.maxX, drawn.route[i * 2] ?? 0);
        box.minY = Math.min(box.minY, drawn.route[i * 2 + 1] ?? 0);
        box.maxY = Math.max(box.maxY, drawn.route[i * 2 + 1] ?? 0);
      }

      let floor = -1;
      const crossed: number[] = [];

      for (const met of selection.meeting(box)) {
        // A frame it lies in is its ground: it never goes under it
        if (
          met.shape === SHAPE_FRAME &&
          met.x <= box.minX &&
          met.y <= box.minY &&
          met.x + met.width >= box.maxX &&
          met.y + met.height >= box.maxY
        ) {
          floor = Math.max(floor, met.rank);
        } else if (crosses(drawn.route, drawn.count, met)) {
          crossed.push(met.rank);
        }
      }

      const order = arrowPlace(command, drawn.fields.order ?? null, crossed, floor);

      if (order !== undefined) {
        changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields: { order } });
      }
    }

    return changes;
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
    const drawn = creation.release(released);

    if (!drawn) {
      return;
    }

    // A frame drawn with the Group tool is a group of tables (docs/specs/database-diagram.md, item 4)
    const brick = shell.get().tool === 'group' ? { ...drawn, ...GROUP, ...desk?.tint } : drawn;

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

    const ref = `a:${nextRef()}`;

    try {
      history.apply([{ op: 'create', kind: 'arrow', ref, arrow: made }]);
    } catch {
      // Out of the board's extent: nothing created
      return;
    }

    setTool('select');
    selection.selectOnly([ref]);
  };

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

  // A new card's fill: its page's folder colour, a folder's colour and a fill sharing their index
  // (docs/specs/page-cards-tile.md, item 8)
  const folderFill = (shown: NotebookPage): number =>
    notebook.sections.find((section) => section.id === shown.section)?.colour ?? 0;

  // Move to new page, Ctrl+Alt+F (docs/specs/notebook.md, item 6): the bricks selected (or what a
  // plain frame selected alone holds) moved to a new page under this one, and a card of it in
  // their place: the frame itself, else one drawn around them, no larger than a brick may be,
  // its title open for typing. One step with the page made; nothing when something is locked
  const moveToNewPage = (): void => {
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = carried();
    const only =
      selection.selected.size === 1 ? selection.selected.values().next().value : undefined;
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
      contents.bricks.some((brick) => selection.isLocked(brick)) ||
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
            fields: {
              shape: SHAPE_CARD,
              inside: made.region,
              insideScale: 1,
              text: made.title,
              rich: false,
              layout: 0,
              border: BORDER_NONE,
              handSized: true,
              ...(single?.fill === 0 ? { fill: folderFill(made) } : {}),
            },
          } as const)
        : ({
            op: 'create',
            ref,
            brick: {
              ...newBrick({ x: minX, y: minY }, { x: minX + 1, y: minY + 1 }, true, SHAPE_CARD),
              x: minX,
              y: minY,
              width: Math.max(Math.round(width * scale), MIN_BRICK_SIDE),
              height: Math.max(Math.round(height * scale), MIN_BRICK_SIDE),
              text: made.title,
              fill: folderFill(made),
              border: BORDER_NONE,
              handSized: true,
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

    if (!shown || shown.region <= 0 || shown.id === page.id) {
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
            ...newBrick({ x, y }, { x: x + 1, y: y + 1 }, true, SHAPE_CARD),
            x,
            y,
            width: CARD_SIZE.width,
            height: CARD_SIZE.height,
            text: shown.title,
            fill: folderFill(shown),
            border: BORDER_NONE,
            handSized: true,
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
  // frame takes them, with what they hold, in the frame they were all in, and goes just under them
  // (docs/specs/layouts-without-limits.md, item 9). Shift+T, Shift+Y and Shift+R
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
        history.apply([{ op: 'update', id: target(only), fields }]);
      } else if ((single.layout ?? 0) === 0) {
        history.apply([
          { op: 'update', id: target(only), fields: { layout: packLayout(DEFAULT_LAYOUT) } },
        ]);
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
    // Those no other selected holds: what a frame selected holds stays in it
    const roots = keys.filter((key) => {
      for (let at = editor.frameOf(key); at !== undefined; at = editor.frameOf(at)) {
        if (selection.selected.has(at)) {
          return false;
        }
      }

      return true;
    });
    const around = new Set(roots.map((key) => editor.frameOf(key)));
    const holder = around.size === 1 ? [...around][0] : undefined;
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
      ...(holder === undefined ? {} : { parent: editor.idOf(holder) ?? holder }),
    };

    // Its title's editor opened, as for a frame drawn
    history.apply([
      { op: 'create', ref, brick: frame },
      ...roots.map((key) => ({
        op: 'update' as const,
        id: target(key),
        fields: { parent: ref, absolute: false },
      })),
    ]);
    selection.openNew(ref);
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
    const copy = {
      ...copyOf(fields, fields.x + (column ? 0 : step), fields.y + (column ? step : 0)),
      parent: fields.parent ?? null,
    };
    selection.close();
    history.begin();

    try {
      history.apply([{ op: 'create', ref, brick: copy }]);
    } catch (error) {
      history.end();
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
    const copy = {
      ...copyOf(fields, fields.x + (alongX ? step : 0), fields.y + (alongX ? 0 : step)),
      parent: fields.parent ?? null,
    };
    const startSide = right ? SIDE_E : SIDE_S;
    const endSide = right ? SIDE_W : SIDE_N;
    selection.close();
    history.begin();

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

    // A formula Escape just gave up comes back first
    if (way === 'undo' && blocks.takeBack()) {
      return;
    }

    const reverted = way === 'undo' ? history.undo(nextRef) : history.redo(nextRef);

    if (!reverted) {
      return;
    }

    // A change to a locked object, other than its lock or its order, is skipped: the server would
    // refuse it (docs/specs/lock.md)
    const allowed = reverted.changes.filter((change) => !lockedOut(change));

    // The inspector is read once for both the change and the selection: reading 1 000 bricks for each took a
    // millisecond more of the frame
    reverting = true;

    try {
      if (allowed.length > 0) {
        editor.apply(allowed);
      }
    } catch {
      // Refused (out of the board's extent): nothing changed
      return;
    } finally {
      reverting = false;
    }

    const back = reverted.keys.filter((key) => editor.fieldsOf(key) ?? editor.arrowOf(key));
    selection.selectOnly(tables?.reverted(back) ?? back);
  };

  // Whether a change would touch a locked object, or one a locked frame holds: anything but its
  // lock, its order, its name (a frame's is its title) and being hidden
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

    if (!now || !selection.isLocked(key)) {
      return false;
    }

    if (change.op === 'delete') {
      return true;
    }

    // A change may carry fields whole: only those whose value differs count
    const fields = now as unknown as Record<string, unknown>;

    return Object.entries(change.fields).some(
      ([name, value]) =>
        name !== 'locked' &&
        name !== 'order' &&
        name !== 'hidden' &&
        name !== 'name' &&
        !(name === 'text' && 'shape' in now && now.shape === SHAPE_FRAME) &&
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

  // Ctrl+Shift+H: the selection hidden, or shown again (docs/specs/layers-and-modes.md, item 27)
  const toggleHide = (): void => {
    if (shell.get().tool !== 'select' || selection.busy) {
      return;
    }

    selection.toggleHide();
    countHidden();
    refreshInspector();
  };

  // "Show all": every object of the page hidden on its own shown again, one step; those whose chunk
  // is still to come are left out
  const showHidden = (): void => {
    const { bricks, arrows } = hiddenOnPage();
    const changes: EditChange[] = [
      ...bricks
        .filter((key) => editor.fieldsOf(key)?.hidden === true)
        .map((key): EditChange => ({ op: 'update', id: target(key), fields: { hidden: false } })),
      ...arrows.map((key): EditChange => ({
        op: 'update',
        kind: 'arrow',
        id: arrowTarget(key),
        fields: { hidden: false },
      })),
    ];

    if (changes.length > 0 && !selection.busy) {
      history.apply(changes);
      countHidden();
    }
  };

  const reach = async (key: string, box: Rect): Promise<boolean> => {
    const asked = page.id;
    const until = performance.now() + REACH_MS;

    while (editor.fieldsOf(key) === undefined) {
      if (page.id !== asked || performance.now() > until) {
        return false;
      }

      // Again each time: a card hovered meanwhile takes its place
      renderer.prefetch = [box];
      renderer.requestFrame();
      await new Promise((resolve) => setTimeout(resolve, REACH_EVERY_MS));
    }

    renderer.prefetch = [];
    return page.id === asked;
  };

  // The bricks and arrows selected as the clipboard's text; nothing during a gesture or with none
  // selected
  const copy = (): string | undefined => {
    if (creation.busy || selection.busy) {
      return undefined;
    }

    const keys = carried();
    const bricks = picked(keys);
    const arrows = wholeRelations(pickedArrows(keys), new Set(keys));

    if (bricks.length + arrows.length === 0) {
      return undefined;
    }

    // The prefabs' copies and originals copied are pasted as copies
    const sources = copySources(
      bricks.map((brick) => brick.key),
      (key) => editor.idOf(key),
      (key) => editor.frameOf(key),
      editor.prefabs,
    );
    const text = toClipboard(
      bricks,
      arrows,
      (key) => editor.frameOf(key),
      (key) => sources.get(key),
    );
    // The keys in the clipboard's order, for a paste to know which each copy is of
    const ordered = [...bricks].sort(drawingOrder).map((brick) => brick.key);
    copiedLast = {
      text,
      keys: ordered,
      arrows: arrows.map((arrow) => arrow.key),
    };
    return text;
  };

  // A copy, then the bricks deleted, one step
  const cut = (): string | undefined => {
    const text = copy();

    if (text !== undefined) {
      selection.deleteSelected();
    }

    return text;
  };

  // The bricks of the clipboard (or a text from elsewhere, as one brick) created under the
  // pointer, or at the view's centre; selected alone, one step
  const paste = (text: string): boolean => {
    if (creation.busy || selection.busy) {
      return false;
    }

    const at =
      writing?.at ??
      (pointer
        ? screenToBoard(view, renderer.viewport, pointer.point)
        : { x: view.centerX, y: view.centerY });
    const clipped = readClipboard(text);

    // The cells of a spreadsheet: a small table (item 21)
    if (!clipped && grids?.paste(text, at)) {
      return true;
    }

    // Several short lines: an object each (docs/specs/one-simple-app.md, item 12)
    if (!clipped && writing?.paste(text, at)) {
      return true;
    }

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
    // The bricks pasted from a prefab's original or copy are a copy's
    if (made && clipped?.parts) {
      made.bricks.forEach((brick, i) => {
        const source = clipped.parts?.get(i);

        if (source !== undefined) {
          // With the links of the one it is a copy of, while the page still holds it
          const from = copiedLast?.text === text ? copiedLast.keys[i] : undefined;
          editor.prefabs.expect(brick.ref, source, from === undefined ? from : editor.idOf(from));
        }
      });
    }

    if (made && copiedLast?.text === text) {
      const { keys } = copiedLast;
      made.bricks.forEach((brick, i) => {
        const from = keys[i];

        if (from !== undefined && clipped?.parts?.get(i) === undefined) {
          calculatesToo(from, brick.ref);
        }
      });

      // And the arrows with what they carried of their own, none refused, so that each is the one copied
      if (made.arrows.length === copiedLast.arrows.length) {
        const from = copiedLast.arrows;
        made.arrows.forEach((arrow, i) => {
          editor.carryArrow(editor.arrowIdOf(from[i] ?? ''), arrow.ref);
        });
      }
    }

    let landing = false;
    const changes: (EditChange & { op: 'create' })[] = made
      ? freshGroups<EditChange & { op: 'create' }>([...made.bricks, ...made.arrows])
      : [pastedText(text, at, nextRef, renderer.measure)].flatMap((one) => (one ? [one] : []));

    if (changes.length === 0) {
      return false;
    }

    const land = (landed: (EditChange & { op: 'create' })[]): boolean => {
      // Tables are named apart from the page's own, which must be known first
      if (!landing && landed.some((one) => 'brick' in one && one.brick.definition)) {
        landing = true;
        void databaseCode
          .ask()
          .then(() => tables?.ready)
          .then(() => land(landed));
        return true;
      }

      // An open text closed first: its step ends, the paste makes its own
      selection.close();

      try {
        history.apply(tables?.land(landed) ?? landed);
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

  // Boxes filled with a picture (docs/specs/shadow-and-image-fill.md): its file sent first, its
  // progress over the first of them, then one step; the boxes' own colour, size and text kept
  const fillBoxes = (keys: readonly string[], file: File): void => {
    const [first] = bricksOfKeys(keys);

    if (!first) {
      return;
    }

    const { x, y, width, height } = first.fields;
    const shown = renderer.uploads.add({ x, y, width, height });

    const send = (): void => {
      uploadImage(file, (share) => {
        shown.progress(share);
      })
        .then((uploaded) => {
          editor.imageAverages.set(uploaded.hash, uploaded.average);
          const changes = fillPictureEdits(bricksOfKeys(keys), uploaded.hash);
          shown.remove();

          if (changes.length > 0) {
            history.apply(changes);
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
  };

  // The box a picture dropped at a point of the board fills: the topmost brick there, when it is
  // one and is not locked
  const boxUnder = (at: Point): string | undefined => {
    const key = renderer.bricksNear(at.x, at.y, 0, undefined)?.key;
    const fields = key === undefined ? undefined : editor.fieldsOf(key);

    return key !== undefined && fields && hasImageFill(fields.shape) && !selection.isLocked(key)
      ? key
      : undefined;
  };

  // The boxes selected filled with a picture chosen from the inspector's Fill
  const fillWithPicture = (file: File): void => {
    if (!isImageFile(file)) {
      renderer.uploads.notice('Only images can be added');
    } else if (file.size > MAX_IMAGE_BYTES) {
      renderer.uploads.notice('An image can be 20 MB at most');
    } else {
      fillBoxes(
        picked()
          .filter(({ key, fields }) => hasImageFill(fields.shape) && !selection.isLocked(key))
          .map(({ key }) => key),
        file,
      );
    }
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
    const [only] = fitting;
    const box = point && files.length === 1 ? boxUnder(at) : undefined;

    // One picture dropped on a box fills it; a paste, and several, land as pictures
    if (only && box !== undefined) {
      fillBoxes([box], only);
      return true;
    }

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

  // The look copied by Ctrl+Alt+C, kept for Ctrl+Alt+V (docs/specs/variables-and-prefabs.md, item
  // 7): of the object selected alone; pasted on every brick selected, one step of the history
  let copiedLook: CopiedLook | undefined;
  const copyLookOf = (): boolean => {
    const [one, ...others] = picked();

    if (!one || others.length > 0 || shell.get().tool !== 'select') {
      return false;
    }

    copiedLook = copyLook(one.fields);
    return true;
  };
  const pasteLook = (): void => {
    if (!copiedLook || shell.get().tool !== 'select' || selection.busy) {
      return;
    }

    const changes = pasteLookEdits(picked(), copiedLook, renderer.measure);

    if (changes.length > 0) {
      history.apply(changes);
    }

    refreshInspector();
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
    if (desk?.key(pressed)) {
      return true;
    }

    const tool = shell.get().tool;
    const letter = pressed.key.toLowerCase();

    if (pressed.ctrl) {
      // Ctrl+Alt+K: the selection made a prefab (docs/specs/variables-and-prefabs.md, item 22)
      if (pressed.alt && !pressed.shift && (letter === 'k' || pressed.code === 'KeyK')) {
        void prefabs.make();
        return true;
      }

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

      // Ctrl+Shift+H: the selection hidden or shown (docs/specs/layers-and-modes.md, item 27)
      if (pressed.shift && (letter === 'h' || pressed.code === 'KeyH')) {
        toggleHide();
        return true;
      }

      // Ctrl+Alt+P: the chosen screen played where it is (docs/specs/one-simple-app.md, item 20)
      if (pressed.alt && (letter === 'p' || pressed.code === 'KeyP')) {
        play.start();
        return true;
      }

      // Ctrl+Alt+C and Ctrl+Alt+V: a look copied and pasted; Ctrl+Alt+R: the rulers shown or hidden
      // (docs/specs/variables-and-prefabs.md, items 7 and 8). By the key's code too: Ctrl+Alt is
      // AltGr, which gives another character on some keyboards
      if (pressed.alt && !pressed.shift && (letter === 'c' || pressed.code === 'KeyC')) {
        copyLookOf();
        return true;
      }

      if (pressed.alt && !pressed.shift && (letter === 'v' || pressed.code === 'KeyV')) {
        pasteLook();
        return true;
      }

      if (pressed.alt && !pressed.shift && (letter === 'r' || pressed.code === 'KeyR')) {
        toggleRulers();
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
        // Its panel is slow to come the first time
        if (!shell.get().uiHidden) {
          keepKeys('.insert-search input', closeLibrary);
        }

        openLibrary('add');
      } else {
        closeLibrary();
      }

      return true;
    }

    // Escape ends the placing of a prefab (docs/specs/variables-and-prefabs.md, item 23)
    if (pressed.key === 'Escape' && prefabs.placing) {
      prefabs.startPlacing(undefined);
      return true;
    }

    // And the placing of a calculation (docs/specs/formulas.md, item 28)
    if (pressed.key === 'Escape' && (blocks.placing || blocks.taking)) {
      blocks.startPlacing(undefined);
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

    // "=" on the object selected starts its formula, F2 changes what it holds, as in a spreadsheet
    // (docs/specs/formulas-for-people.md, item 8)
    if (tool === 'select' && !selection.busy && selection.editing === undefined) {
      const alone = blocks.selected();

      if (pressed.key === '=' && alone !== undefined && blocks.start(alone)) {
        return true;
      }

      if (pressed.key === 'F2' && alone !== undefined) {
        return selectionKey({ ...pressed, key: 'Enter' });
      }
    }

    const keys = page.kind === 'database' ? DATABASE_KEYS : TOOL_KEYS;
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

    // Tab on an object of the page writes the next one, linked (docs/specs/one-simple-app.md, item 11)
    return (
      selectionKey(pressed) ||
      (pressed.key === 'Tab' && !pressed.shift && !selection.busy && nextLine())
    );
  };

  const nextLine = (): boolean => {
    if (writing || selection.alone === undefined) {
      return writing?.next() === true;
    }

    lineAwaited.ask((line) => line.next());
    return true;
  };

  // A key the selection takes
  const aloneIsTable = (): boolean =>
    selection.alone !== undefined && editor.fieldsOf(selection.alone)?.shape === SHAPE_GRID;

  const selectionKey = (pressed: KeyInput): boolean => {
    if (!grids && (pressed.key === 'Enter' || pressed.key === 'F2') && aloneIsTable()) {
      cellAwaited.ask((cells) => cells.key('Enter'));
      return true;
    }

    return grids?.key(pressed.key) === true || selection.key(pressed.key, pressed.shift);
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

  // The box of an arrow's line
  const routeBox = (
    key: string,
  ): { x: number; y: number; width: number; height: number } | undefined => {
    const drawn = editor.arrowRoute(key);

    if (!drawn || drawn.count === 0) {
      return undefined;
    }

    const points = Array.from(drawn.route.slice(0, drawn.count * 2));
    const across = points.filter((_, i) => i % 2 === 0);
    const down = points.filter((_, i) => i % 2 === 1);
    const [x, y] = [Math.min(...across), Math.min(...down)];
    return { x, y, width: Math.max(...across) - x, height: Math.max(...down) - y };
  };

  const zoomToSelection = (): void => {
    let frame: { minX: number; minY: number; maxX: number; maxY: number } | undefined;

    // At most MAX_SELECTED bricks, read once when asked
    for (const key of selection.selected) {
      const fields = isArrowKey(key) ? routeBox(key) : editor.fieldsOf(key);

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

  const setUiHidden = (hidden: boolean): void => {
    shell.set({ uiHidden: hidden });
  };

  // The portal of the level under a screen point, its box anywhere, or its badge's corner alone
  const portalAt = (point: Point): InsideEntry | undefined => {
    const at = screenToBoard(view, renderer.viewport, point);

    return renderer.insides
      .within(level)
      .find(
        (entry) =>
          at.x >= entry.x &&
          at.x <= entry.x + entry.width &&
          at.y >= entry.y &&
          at.y <= entry.y + entry.height,
      );
  };

  // Whether a point lies on the words of a card's name (docs/specs/page-cards-names.md, item 7): a double click there renames it, anywhere else opens its page
  const onCardName = (entry: InsideEntry, point: Point): boolean => {
    const at = screenToBoard(view, renderer.viewport, point);
    return renderer.portals.onName(entry, at.x, at.y);
  };

  showLooks();

  // Play and the links (docs/specs/variables-and-prefabs.md, step 5)
  const followers = new Set<() => void>();
  const screensHost: RemarksHost = {
    host,
    follow: (drawn) => {
      followers.add(drawn);
      renderer.requestFrame();

      return () => {
        followers.delete(drawn);
      };
    },
    clips: renderer.clips,
    hitSource: renderer.hitSource,
    viewport: () => renderer.viewport,
    view: () => view,
    setView,
    picture: (box, width, around) => renderer.picture(box, width, around),
    revision: () => renderer.revision,
    chunks: () => renderer.chunksRevision,
    editing: () => selection.editing,
    closeText: () => {
      selection.close();
    },
    pageLoaded: () => {
      const bounds = pageBounds();
      return !bounds || renderer.loadedWithin(bounds);
    },
    fonts: () => renderer.whenMeasure(),
    ground: () => (renderer.stats.textsMode === 'gpu' ? renderer.ground : undefined),
    keyNow: (key) => editor.keyNow(key),
    notice: (text) => {
      renderer.uploads.notice(text);
    },
    addressOf: (id) => {
      const url = new URL(addressOf(), window.location.href);
      url.searchParams.set('object', String(id));
      return url.href;
    },
    duplicate: (key) => {
      setTool('select');
      selection.selectOnly([editor.keyNow(key)]);
      duplicate();
    },
    fieldsOf: (key) => editor.fieldsOf(key),
    childrenOf: (frame) => editor.childrenOf(frame),
    frameOf: (key) => editor.frameOf(key),
    idOf: (key) => editor.idOf(key),
    selected: () => [...selection.selected],
    select: (keys) => {
      selection.selectOnly(keys);
    },
    page: () => ({ id: page.id, region: page.region }),
    pages: () => notebook.pages.map(({ id, title, region }) => ({ id, title, region })),
    openPage: (id) => {
      notebookActions.openPage(id);
    },
    record: (done) => {
      history.record(done);
    },
    apply: (changes) => {
      history.apply(changes);
    },
    lay: (bricks) => {
      editor.lay(bricks);
    },
    anyPrefab: () => editor.prefabs.any,
    focusBoard,
    onObjects,
    isDeleted: (key) => editor.isDeleted(key),
    saved: () => editor.seq,
    go: goTo,
  };
  const play = new LatePlay(screensHost);
  renderer.onDrawn = () => {
    play.drawn();

    for (const follower of followers) {
      follower();
    }
  };
  // An address that names an object opens on it (its copied link)
  const linked = Number(new URLSearchParams(window.location.search).get('object'));

  if (linked > 0) {
    void import('./open-on-object.js').then(({ openOnObject }) => {
      openOnObject(linked, screensHost, (box, key) => {
        // Said once: the address is the page's again
        window.history.replaceState(window.history.state, '', addressOf());
        notebookActions.find(page.id, box, key);
      });
    });
  }

  // A link set on an original is its copies' too: the links read again with the prefabs
  prefabs.subscribe(() => {
    play.prefabsMoved(prefabs.state.list?.rev);
  });

  // A double click on the object selected alone that holds a plot, or is about to: its plot is entered, its formula being
  // in the inspector and under Enter (docs/specs/plots-and-algebra.md, item 14). One not answered yet, or whose drawing's
  // code is on its way, is waited for: the double click then does what it does on any plot, unless something else was
  // done meanwhile
  let doubleClicks = 0;
  const onPlot = ({ x, y }: { x: number; y: number }): boolean => {
    const mine = (doubleClicks += 1);
    const key = shell.get().tool === 'select' ? blocks.selected() : undefined;
    const shown = key && !isArrowKey(key) ? editor.fieldsOf(key) : undefined;

    if (!key || !shown || selection.isLocked(key)) {
      return false;
    }

    const again = (waited: Promise<unknown>): true => {
      void waited.then(() => {
        const now = blocks.selected();

        if (
          mine === doubleClicks &&
          now &&
          editor.keyNow(now) === editor.keyNow(key) &&
          selection.editing === undefined &&
          !selection.busy &&
          blocks.entered === undefined &&
          brickAt(renderer.hitSource, x, y)?.key === now &&
          !onPlot({ x, y })
        ) {
          selection.doubleClick(input(boardToScreen(view, renderer.viewport, { x, y }), false));
        }
      });
      return true;
    };
    const drawn = blocks.drawn(key);

    if (drawn) {
      return again(drawn);
    }

    if (!shown.rich || !holdsPlot(shown.text) || !blocks.of(key)) {
      return false;
    }

    const code = codeOf(shown.text);

    if (!code.now) {
      return again(code.ask());
    }

    if (!code.now.overPlot(shown, x, y)) {
      return false;
    }

    blocks.enter(key);
    return true;
  };

  // The checkboxes and the links of the texts (docs/specs/one-simple-app.md, items 23 to 25)
  const textParts = new TextParts({
    canvas: renderer.canvas,
    view: () => view,
    viewport: () => renderer.viewport,
    hitSource: renderer.hitSource,
    chooses: () => shell.get().tool === 'select' && selection.editing === undefined,
    // One chosen is not hovered
    hovered: () => selection.hovered ?? [...selection.selected][0],
    fieldsOf: (key) => editor.fieldsOf(key),
    isLocked: (key) => selection.isLocked(key),
    measure: () => renderer.measure,
    write: (key, text) => {
      history.apply([{ op: 'update', id: editor.idOf(key) ?? key, fields: { text } }]);
    },
    go: goTo,
    notice: (text) => {
      renderer.uploads.notice(text);
    },
  });

  // Before the text field's code can come, which is not in this turn
  renderer.linkPages = {
    page: () => page.id,
    pages: () => notebook.pages,
    written: () => (selection.editing === undefined ? undefined : editor.idOf(selection.editing)),
  };

  const detach = attachControls(renderer.canvas, {
    pan: (dx, dy) => {
      setView(pan(view, dx, dy));
      moved();
    },
    zoom: zoomed,
    leftPans: () => shell.get().tool === 'hand',
    press: (point, shift, ink, ctrl = false) => {
      if (shell.get().tool === 'remark') {
        remarkAsks.pressed();
        return;
      }

      if (desk?.press(input(point, shift, false, ctrl))) {
        return;
      }

      if (shell.get().tool === 'eraser') {
        eraser?.press(input(point, shift).board, view.scale);
      } else if (shell.get().tool === 'pencil') {
        pencil.press(inkOf(ink ?? { ...point, pressure: undefined, time: performance.now() }));
      } else if (drawsBricks(shell.get().tool)) {
        const drawing = shell.get().tool;
        creation.press(
          input(point, shift),
          shapeOf(drawing),
          brickStyleOf(drawing, toolSettings.get()),
        );
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.press(input(point, shift));
      } else if (prefabs.placing) {
        // A prefab picked in Insert: a copy at each click, until Escape
        prefabs.placeAt(point);
      } else if (blocks.placing || blocks.taking) {
        blocks.placeAt(point);
      } else {
        const at = input(point, shift, false, ctrl);
        writing?.press(at);
        pressedEarly =
          !writing && selection.selected.size === 0 && selection.editing === undefined
            ? at
            : undefined;
        selection.press(at);
      }
    },
    move: (point, shift, alt, trail, ctrl = false) => {
      pointer = { point, shift };

      if (desk?.move(input(point, shift, alt, ctrl))) {
        return;
      }

      if (shell.get().tool === 'eraser') {
        eraser?.move(input(point, shift).board, view.scale);
      } else if (shell.get().tool === 'pencil') {
        if (pencil.busy) {
          pencil.add(
            (trail ?? [{ ...point, pressure: undefined, time: performance.now() }]).map(inkOf),
          );
        }
      } else if (drawsBricks(shell.get().tool)) {
        creation.move(input(point, shift, alt, ctrl));
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.move(input(point, shift));
      } else {
        const at = input(point, shift, alt, ctrl);
        selection.move(at);
      }
    },
    release: (point, shift, alt, ctrl = false) => {
      // A remark goes where the press ends, on the object there (docs/specs/one-simple-app.md, item 27)
      if (shell.get().tool === 'remark') {
        const at = input(point, shift).board;
        setTool('select');
        remarkAsks.ask({ place: { ...at, key: brickAt(renderer.hitSource, at.x, at.y)?.key } });
        return;
      }

      if (desk?.release(input(point, shift, alt, ctrl))) {
        return;
      }

      if (shell.get().tool === 'eraser') {
        eraser?.release();
      } else if (shell.get().tool === 'pencil') {
        draw();
      } else if (drawsBricks(shell.get().tool)) {
        create(input(point, shift, alt, ctrl));
      } else if (drawsArrows(shell.get().tool)) {
        createArrow(input(point, shift));
      } else {
        const at = input(point, shift, alt, ctrl);
        selection.release(at);
        writing?.release(at);
        const from = pressedEarly;
        pressedEarly = undefined;

        if (
          from &&
          !writing &&
          selection.selected.size === 0 &&
          selection.hovered === undefined &&
          Math.hypot(at.screen.x - from.screen.x, at.screen.y - from.screen.y) <= DRAG_THRESHOLD_PX
        ) {
          lineAwaited.ask((line) => {
            line.press(from);
            line.release(at);
          });
        }
      }
    },
    doubleClick: (point) => {
      // A double click on a card opens its page (docs/specs/portals.md, item 5); on its name it edits
      // the name (docs/specs/page-cards-names.md, item 7)
      const into = shell.get().tool === 'select' ? portalAt(point) : undefined;

      if (into && onCardName(into, point)) {
        selection.openNew(into.key === '' ? into.card : into.key);
        return;
      }

      if (into) {
        openThrough(into);
        return;
      }

      if (desk?.doubleClick(input(point, false)) || onPlot(input(point, false).board)) {
        return;
      }

      selection.doubleClick(input(point, false));

      const { board } = input(point, false);

      if (!grids && aloneIsTable()) {
        cellAwaited.ask((cells) => cells.open(board));
        return;
      }

      if (grids?.open(board)) {
        return;
      }

      // A picture is cropped where a box's text is written, and a box it fills that has no text yet;
      // Enter writes there still (docs/specs/inspector-looks.md, item 5)
      const [under] = picked();

      if (
        under &&
        selection.selected.size === 1 &&
        lookStateOf([under.fields]).crop === 'yes' &&
        (under.fields.shape === SHAPE_IMAGE || under.fields.text === '')
      ) {
        selection.close();
        cropPicture();
      }
    },
    leave: () => {
      pointer = undefined;
      desk?.leave();
      selection.leave();

      if (!arrowCreation.busy) {
        arrowCreation.cancel();
      }
    },
    key,
    cursor: () =>
      desk?.cursor ?? textParts.cursor() ?? cursorOf(shell.get().tool, selection.cursor),
    copy,
    cut,
    paste,
    files: addFiles,
    dragging: (count) => {
      renderer.uploads.dropping(count);
    },
    icon: (name, point) => {
      // A prefab dragged from Insert's "Prefabs" (docs/specs/variables-and-prefabs.md, item 23)
      if (name.startsWith('prefab:')) {
        void prefabs.place(Number(name.slice('prefab:'.length)), point);
      } else {
        placeIcon(name, point);
      }

      renderer.canvas.focus({ preventScroll: true });
    },
    page: (id, point) => {
      addCard(id, point);
    },
  });

  // After the controls: an object pressed is chosen first
  textParts.listen();
  const lines = lineActions({
    record: (step) => {
      history.record(step);
    },
    forget: (step) => {
      history.forget(step);
    },
    notice: (message) => {
      renderer.uploads.notice(message);
    },
  });
  // Bricks drawn without a step of their own, for an action that keeps its step whole
  const drawOutside = (made: readonly BrickFields[], select = true): string[] | undefined => {
    const refs = made.map(() => nextRef());

    try {
      editor.apply(
        made.flatMap((brick, at) => {
          const ref = refs[at];
          return ref === undefined ? [] : [{ op: 'create' as const, ref, brick }];
        }),
      );
    } catch {
      // Out of the board's extent: nothing drawn
      return undefined;
    }

    if (select) {
      selection.selectOnly(refs);
    }

    return refs;
  };
  // The view as it was left on a block made beside another
  let besideView: View | undefined;
  // A brick seen whole, with its handles and what stands under it: the view moves by what is missing, and keeps its zoom.
  // One larger than the board's window is seen from its top left corner
  const seeWhole = (key: string): void => {
    const fields = editor.fieldsOf(editor.keyNow(key));

    if (!fields) {
      return;
    }

    const { width, height } = renderer.viewport;
    const corner = boardToScreen(view, renderer.viewport, fields);
    const missing = (from: number, size: number, room: number): number =>
      Math.min(
        from - SELECTION_MARGIN_PX,
        Math.max(from + size * view.scale + BESIDE_ROOM - room, 0),
      ) / view.scale;

    setView({
      ...view,
      centerX: view.centerX + missing(corner.x, fields.width, width),
      centerY: view.centerY + missing(corner.y, fields.height, height),
    });
  };
  const blocks = new BlockDesk({
    page: () => page.id,
    fieldsOf: (key) => editor.fieldsOf(editor.keyNow(key)),
    idOf: (key) => (isArrowKey(key) ? editor.arrowIdOf(key) : editor.idOf(key)),
    pending: () => editor.pending,
    keep: (key) => editor.keep(key),
    resolve: (key) => history.resolve(key),
    show: (key, fields, seq) => {
      // Undone or deleted while the server wrote it: kept for the turn that makes it again. Made again already,
      // the server has its text, and its size as it was before
      if (seq && !editor.fieldsOf(editor.keyNow(key))) {
        const now = history.written(editor.heldAs(key), fields);
        const { width, height, align } = fields;

        if (now !== undefined && width !== undefined && height !== undefined) {
          const size = { width, height, ...(align === undefined ? {} : { align }) };
          editor.apply([{ op: 'update', id: editor.idOf(now) ?? now, fields: size }]);
        }
      }

      editor.show(key, fields, seq);
    },
    record: (step) => {
      history.record(step);
    },
    forget: (step) => {
      history.forget(step);
    },
    madeLast: (key) => history.madeLast(key),
    remove: (key) => {
      const brick = editor.idOf(key) ?? key;
      history.apply([{ op: 'delete', id: brick }]);
    },
    write: (key, text, rich) => {
      const fields = { text, ...(rich === undefined ? {} : { rich }) };
      history.apply([{ op: 'update', id: editor.idOf(key) ?? key, fields }]);
    },
    arriving: (key) => {
      const to = editor.keyNow(key);
      return editor.arrowsAnchoredTo(to).flatMap((arrow) => {
        const ends = editor.arrowOf(arrow);
        const [from, at] = [ends?.start.brick, ends?.end.brick].map((brick) =>
          brick === undefined || brick === null
            ? undefined
            : editor.keyNow(typeof brick === 'number' ? keyOf(brick) : brick),
        );
        return at === to && from !== undefined && from !== to ? [from] : [];
      });
    },
    inView: () => {
      const { width, height } = renderer.viewport;
      const top = screenToBoard(view, renderer.viewport, { x: 0, y: 0 });
      const bottom = screenToBoard(view, renderer.viewport, { x: width, y: height });
      return renderer
        .bricksIn({ minX: top.x, minY: top.y, maxX: bottom.x, maxY: bottom.y })
        .map(({ key }) => key);
    },
    labelOf: (key) => editor.arrowOf(editor.keyNow(key))?.text,
    label: (key, text, seq) => {
      editor.label(editor.keyNow(key), text, seq);
    },
    draw: (point) => {
      const at = screenToBoard(view, renderer.viewport, point);
      const ref = nextRef();

      try {
        history.apply([{ op: 'create', ref, brick: newBrick(at, at, false) }]);
      } catch {
        // Out of the board's extent: nothing drawn
        return undefined;
      }

      selection.selectOnly([ref]);
      return ref;
    },
    beside: (key, least = { width: 0, height: 0 }) => {
      const from = editor.keyNow(key);
      const fields = editor.fieldsOf(from);

      if (!fields) {
        return undefined;
      }

      const width = Math.max(fields.width, least.width);
      const height = Math.max(fields.height, least.height);
      // Its place is looked for as a copy's, from a box of its own size at the same right side
      const box = {
        ...fields,
        x: fields.x + fields.width - width,
        y: fields.y + (fields.height - height) / 2,
        width,
        height,
      };
      const { changes, brick } = quickConnectChanges(
        from,
        fields,
        SIDE_E,
        renderer.quickPlaceOf(from, box, SIDE_E, { x: 0, y: 0, side: 0 }),
        nextRef,
        arrowCreation.route,
        box,
      );

      try {
        history.apply(changes);
      } catch {
        // Out of the board's extent: nothing made
        return undefined;
      }

      selection.selectOnly([brick]);
      seeWhole(brick);
      besideView = view;
      // The button pressed goes with the selection: the keys are the board's again
      focusBoard();
      return brick;
    },
    reveal: (key) => {
      // Not when the person moved the view, or went on elsewhere
      const now = blocks.selected();

      if (view === besideView && now && editor.keyNow(now) === editor.keyNow(key)) {
        seeWhole(key);
      }
    },
    drawBoxes: (point, places) => {
      const at = screenToBoard(view, renderer.viewport, point);
      const first = newBrick(at, at, false);
      return drawOutside(places.map(({ x, y }) => ({ ...first, x: first.x + x, y: first.y + y })));
    },
    drawAt: (places) =>
      drawOutside(
        places.map(({ x, y }) => ({ ...newBrick({ x, y }, { x, y }, false), x, y })),
        false,
      ),
    erase: (keys) => {
      const there = keys
        .map((key) => editor.keyNow(key))
        .filter((key) => editor.fieldsOf(key) !== undefined);
      selection.selectOnly([]);
      editor.apply(there.map((key) => ({ op: 'delete', id: editor.idOf(key) ?? key })));
    },
    redraw: (made, was) => {
      const keys = drawOutside(made);
      keys?.forEach((key, at) => {
        history.renew(was[at] ?? key, key);
      });
      return keys;
    },
    constantsPage: async () => {
      const kept = lastVariablesPage(notebook, keptVariablesPage(shell.get().title));

      if (kept) {
        return kept;
      }

      const made = await createPage({
        section: notebook.sections[0]?.id ?? 0,
        title: 'Variables',
        kind: 'variables',
        first: true,
      });
      setNotebook(withPage(notebook, made));
      return made;
    },
    hold: (key) => {
      editor.hold(key);
    },
    release: (key) => {
      editor.release(key);
    },
    refresh: () => {
      refreshInspector();
      renderer.requestFrame();
    },
    at: (clientX, clientY) => {
      const box = host.getBoundingClientRect();
      const { x, y } = screenToBoard(view, renderer.viewport, {
        x: clientX - box.left,
        y: clientY - box.top,
      });
      return brickAt(renderer.hitSource, x, y)?.key;
    },
    selected: () => [...selection.selected],
    select: (key) => {
      selection.selectOnly([editor.keyNow(key)]);
    },
    endsOf: (key) => {
      const arrow = editor.arrowOf(editor.keyNow(key));
      const idOf = (end: { brick: number | string | null } | undefined): number | undefined =>
        typeof end?.brick === 'string' ? editor.idOf(end.brick) : (end?.brick ?? undefined);
      return arrow && { from: idOf(arrow.start), to: idOf(arrow.end) };
    },
    go: (line) => {
      // A copy's line is shown by the copy's block
      const copy = line.section === undefined ? undefined : boardSections.byId(line.section);
      const shownBy = copy?.brick === undefined ? (line.blocks ?? []) : [{ brick: copy.brick }];
      const here = shownBy.find(({ brick }) => editor.fieldsOf(editor.keyNow(keyOf(brick))));

      if (here) {
        showBrick(editor.keyNow(keyOf(here.brick)));
      } else if (line.home !== undefined) {
        const [block] = shownBy;

        if (block && !isVariablesPage(notebook.pages.find(({ id }) => id === line.home) ?? page)) {
          openPage(line.home);
          // Once its chunks are read
          setTimeout(() => {
            showBrick(editor.keyNow(keyOf(block.brick)));
          }, 800);
        } else {
          askLine(line.id);
          openPage(line.home);
        }
      }
    },
    saveLine: async (change) => {
      await lines.save({ lines: [change] });
    },
    notice: (message) => {
      renderer.uploads.notice(message);
    },
    close: () => {
      selection.close();
      focusBoard();
    },
    open: (key) => {
      selection.openNew(editor.keyNow(key));
    },
    remake: (fields) => {
      const ref = nextRef();

      try {
        history.apply([{ op: 'create', ref, brick: fields }]);
      } catch {
        return undefined;
      }

      return ref;
    },
    lastStep: () => history.last,
  });
  renderer.blocks = blocks;
  void untilLoaded(() => import('./writing-line.js'), lineAwaited.forget).then((code) => {
    if (stopped) {
      return;
    }

    writing = new code.WritingLine({
      element: host,
      view: () => view,
      viewport: () => renderer.viewport,
      setView,
      page: () =>
        isVariablesPage(page) || viewedVersion() !== undefined || play.get().playing
          ? undefined
          : (page.kind ?? 'whiteboard') === 'database'
            ? 'database'
            : 'whiteboard',
      selection,
      fieldsOf: (key) => editor.fieldsOf(key),
      keyNow: (key) => editor.keyNow(key),
      apply: (changes) => {
        history.apply(changes);
      },
      ref: nextRef,
      route: () => arrowCreation.route,
      measure: () => renderer.measure,
      tables: () => tables,
      blocks,
      select: (keys) => {
        setTool('select');
        selection.selectOnly(keys);
      },
      focus: focusBoard,
      notice: (message) => {
        renderer.uploads.notice(message);
      },
    });
    lineAwaited.come(writing);
  });
  void untilLoaded(() => import('./grid-desk.js'), cellAwaited.forget).then((code) => {
    // The board gone meanwhile
    if (stopped) {
      return;
    }

    grids = new code.GridDesk({
      element: host,
      canvas: renderer.canvas,
      view: () => view,
      viewport: () => renderer.viewport,
      writes: () =>
        shell.get().tool === 'select' &&
        (page.kind ?? 'whiteboard') === 'whiteboard' &&
        viewedVersion() === undefined &&
        !play.get().playing,
      selection,
      fieldsOf: (key) => editor.fieldsOf(key),
      keyNow: (key) => editor.keyNow(key),
      apply: (changes) => {
        history.apply(changes);
      },
      begin: () => {
        history.begin();
      },
      end: () => {
        history.end();
      },
      undo: () => {
        revert('undo');
      },
      redo: () => {
        revert('redo');
      },
      ref: nextRef,
      measure: () => renderer.measure,
      measured: () => renderer.whenMeasure(),
      settle: (changes) => {
        editor.apply(changes);
      },
      select: (keys) => {
        setTool('select');
        selection.selectOnly(keys);
      },
      focus: focusBoard,
      shown: refreshInspector,
      notice: (message) => {
        renderer.uploads.notice(message);
      },
    });
    cellAwaited.come(grids);
  });
  void blocks.spell(board.variableComma === true);

  const variableActionsOf = variableActions({
    page: () => page.id,
    selected: () => [...selection.selected],
    carried,
    fieldsOf: (key) => editor.fieldsOf(key),
    arrowColor: (key) => (isArrowKey(key) ? editor.arrowOf(key)?.color : undefined),
    idOf: (key) => editor.idOf(key),
    apply: (changes) => {
      history.apply(changes);
    },
    begin: () => {
      history.begin();
    },
    end: () => {
      history.end();
    },
    record: (step) => {
      history.record(step);
    },
    attach: (step) => {
      history.attach(step);
    },
    pageMade: (id) => {
      // A variables page the server made for a variable (docs/specs/variables-pages.md, item 16):
      // taken away with its lines, and given back, as a page deleted from the tree is, each answered
      // once the API took it so that the variable's step goes on after it
      let deleted: DeletedPage | undefined;
      let place = 0;
      const sent = <T>(request: () => Promise<T>): Promise<T> => {
        const asked = request();
        sending(() => asked);
        return asked;
      };

      return {
        undo: async () => {
          place = Math.max(0, placeOf(notebook, id));
          leaveFor(undefined, (candidate) => candidate.id !== id);
          const shown = notebook.pages.find((candidate) => candidate.id === id);

          if (shown) {
            setNotebook(withoutPage(notebook, shown));
          }

          deleted = await sent(() => deletePage(id));
        },
        redo: async () => {
          const back = deleted;

          if (!back) {
            return;
          }

          const restored = restoredPage(notebook, back, place);
          setNotebook(restored);
          await sent(
            inTurn(
              () => createPage(back),
              () => writeOrder(orderOf(restored)),
            ),
          );
        },
      };
    },
    select: (keys) => {
      setTool('select');
      selection.selectOnly(keys);
    },
    refresh: refreshInspector,
    notice: (message) => {
      renderer.uploads.notice(message);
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
    tryColour,
    editEach,
    copyLook: copyLookOf,
    objectLink: () => {
      const [key, ...others] = [...selection.selected];
      const id = key === undefined || isArrowKey(key) ? undefined : editor.idOf(key);
      return others.length > 0 || id === undefined ? undefined : objectAddress(addressOf(), id);
    },
    pasteLook,
    lookHeld: () => copiedLook !== undefined,
    toggleRulers,
    restyle,
    cropPicture,
    editPainted,
    applyTextStyle,
    duplicate,
    showBlock: showBrick,
    prefabs,
    stack,
    stackable,
    group,
    ungroup,
    toggleLock,
    toggleHide,
    selectLayer: (key: string) => {
      if (shell.get().tool === 'select' && !selection.busy) {
        selection.selectLayer(key);
      }
    },
    showHidden,
    lockedOut,
    reach,
    onObjects,
    pageBounds: levelBounds,
    align: tools.align,
    distribute: tools.distribute,
    tidy: tools.tidy,
    selectAll: tools.selectAll,
    openContextMenu: tools.openMenu,
    closeContextMenu: tools.closeMenu,
    removeSelected: () => {
      selection.deleteSelected();
    },
    undo: () => {
      revert('undo');
    },
    redo: () => {
      revert('redo');
    },
    get cells() {
      return grids?.chosen;
    },
    addTable: () => {
      setTool('select');
      const middle = { x: view.centerX, y: view.centerY };

      if (grids) {
        grids.add(middle);
      } else {
        cellAwaited.ask((cells) => {
          cells.add(middle);
        });
      }
    },
    addImages: (files) => {
      addFiles(files);
    },
    fillWithPicture,
    copy,
    cut,
    paste,
    originalProportions,
    openLibrary,
    closeLibrary,
    placeIcon,
    replaceIcon,
    portalAction,
    notebook: notebookActions,
    variables: variableActionsOf,
    // The variables pages' changes (docs/specs/variables-pages.md), steps of the same history
    lines,
    blocks,
    get database() {
      return tables;
    },
    play,
    screens: screensHost,
    focus: focusBoard,
    stop: () => {
      writing?.end();
      stopped = true;
      lineAwaited.forget();
      cellAwaited.forget();
      giveTextKeys?.();
      grids?.destroy();
      play.dispose();
      desk?.destroy();
      keepPageView();
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onAsk);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('pageshow', onShown);
      host.removeEventListener('pointerdown', onPress, { capture: true });
      detach();
      textParts.destroy();
      tools.detach();
      rulersOn = false;
      rulerLayer?.destroy();
      setPipetteBoard(undefined);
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
function pageAsked(notebook: Notebook): NotebookPage {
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
function historyDepth(state: unknown = window.history.state): number {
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
function cursorOf(tool: Tool, selecting: string): string {
  return tool === 'hand' ? 'grab' : tool === 'select' ? selecting : 'crosshair';
}
