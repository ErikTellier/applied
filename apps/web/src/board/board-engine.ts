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
  insideOrigin,
  isIconName,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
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
import {
  fitRect,
  MAX_SCALE,
  fitView,
  openingView,
  pan,
  screenToBoard,
  visibleRect,
  zoomAt,
  zoomLimits,
  type Point,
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
  levelRect,
  openView,
  pathTo,
  portalUnder,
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
import type { Rect } from './rect.js';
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
import { saveStateOf, ShellStore, zoomPercent, type Crumb, type Tool } from './shell-store.js';
import type { Pencil } from './pencil.js';
import type { RawPoint } from './stroke-shape.js';
import { reserveGroups, saveTitle, type BoardDescription } from '../api/client.js';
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
} from '../api/notebook.js';
import {
  arranged,
  boardNotebook,
  boardPage,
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

/** How much − and + zoom, a press. */
export const ZOOM_STEP = 1.25;

// "Zoom sur la sélection": the screen pixels kept around the selection, and the largest zoom
const SELECTION_MARGIN_PX = 48;
const SELECTION_MAX_SCALE = 4;

// The room left around the selection by a frame drawn around it, in board units
const FRAME_AROUND_MARGIN = 40;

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

// How long Unpack waits for a portal's contents to load (docs/specs/portal-zoom.md, item 9)
const UNPACK_WAIT_MS = 10_000;

// How long a flight into a portal or out of it takes, in ms (docs/specs/portals.md, item 5)
const FLIGHT_MS = 250;

// The badge's corner of a portal, in screen pixels: a click there opens it (docs/specs/portals.md)
const BADGE_PX = { width: 48, height: 22 };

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
  /**
   * The view taken to a level (docs/specs/portals.md): into a portal opened from the level the
   * view is in, out to a level above, or straight to any other; the board is 0.
   */
  goTo: (space: number) => void;
  /** The level the view is in: 0 for the board, else the inside of the portal opened. */
  readonly level: number;
  readonly stats: RenderStats;
  readonly editor: BoardEditor;
  readonly selection: Selection;
  readonly pencil: Pencil;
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
  stack: (command: StackCommand) => void;
  stackable: () => Record<StackCommand, boolean>;
  /** Ctrl+G and Ctrl+Shift+G (docs/specs/groups.md). */
  group: () => void;
  ungroup: () => void;
  /** Ctrl+Shift+L and the inspector's padlock (docs/specs/lock.md). */
  toggleLock: () => void;
  removeSelected: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => string | undefined;
  cut: () => string | undefined;
  paste: (text: string) => boolean;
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
  /** The inspector's Make diagram, Open and Unpack (docs/specs/portal-zoom.md, items 7 to 9). */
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
 *     a section, or under a page (after its subpages), opened
 *   - renameSection, recolourSection, renamePage: their names; deleteSection, deletePage: gone
 *     (a section with its pages), the last one refused
 *   - arrange: the notebook arranged so (a drag in the lists)
 */
export interface NotebookActions {
  openPage: (id: number) => void;
  back: () => void;
  forward: () => void;
  addSection: () => void;
  addPage: (section: number, parent?: number) => void;
  renameSection: (id: number, name: string) => void;
  recolourSection: (id: number, colour: number) => void;
  deleteSection: (id: number) => void;
  renamePage: (id: number, title: string) => Promise<void>;
  deletePage: (id: number) => void;
  arrange: (order: NotebookOrder) => void;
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
    path: [],
    notebook: board.notebook ?? boardNotebook(board.title),
    page: 0,
    canBack: false,
  });
  // The title's revision last shown from the description, the title the API last gave, and
  // whether one is being saved (the description's title then waits for its new revision)
  let titleRev = board.titleRev;
  let savedTitle = board.title;
  let renaming = false;
  const inspector = new InspectorStore();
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
    return [...selection.selected, ...contents.bricks, ...contents.arrows];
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
        ...('portal' in shown && shown.portal > 0
          ? { unpackRefused: unpackRefusal(shown.portal) }
          : {}),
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
  let pathKey = '';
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
  let notebookPending = 0;
  let notebookSeen = board.notebook;
  // How many entries of the window's history this board pushed before the one shown: Back
  // leads somewhere of the board while there are some
  let depth = historyDepth();
  shell.set({ page: page.id, canBack: depth > 0 });
  history.usePage(String(page.id));
  // The level the view is in (docs/specs/portals.md): the page's own (pageLevel), else the
  // inside of a portal opened on it. The view never leaves it but by goTo
  let level = pageLevel;
  // The last view of each level left in this session, where coming back to it lands
  const lastViews = new Map<number, View>();

  // The view set, kept within its level, the zoom and the path shown
  const setView = (next: View): void => {
    view = keepInLevel(next, level);
    renderer.setView(view);
    shell.set({ zoom: zoomPercent(view.scale) });
    const path: Crumb[] = pathTo(level, renderer.insides).map((entry) => ({
      id: entry.id,
      title: entry.title,
    }));
    const key = JSON.stringify(path);

    if (key !== pathKey) {
      pathKey = key;
      shell.set({ path });
    }
  };

  // What the page shown holds: the board's bounds for the board's page, else its region's
  const pageBounds = (): Rect | undefined =>
    page.region === 0 ? boundsOf(renderer.description) : (page.bounds ?? undefined);

  // The view a page opens on: its contents whole (at 100 % at most), or for an empty page of a
  // region its origin at the screen's top left
  const openingPage = (): View => {
    const bounds = pageBounds();

    if (bounds || page.region === 0) {
      return openingView(bounds, renderer.viewport);
    }

    const origin = insideOrigin(page.region);
    return {
      centerX: origin.x + renderer.viewport.width / 2,
      centerY: origin.y + renderer.viewport.height / 2,
      scale: 1,
    };
  };

  // What the level holds: the page's bounds, or the contents of the portal opened
  const levelBounds = (): Rect | undefined => {
    if (level === pageLevel) {
      return pageBounds();
    }

    const entry = renderer.insides.get(level);
    return entry ? contentsOf(entry) : undefined;
  };

  // The zoom's range: from the level's own bounds, as the board's from its own
  const limitsOf = (): ZoomLimits => limits;

  // The view showing a level whole
  const fitLevel = (space: number): View => {
    const entry = space === pageLevel ? undefined : renderer.insides.get(space);

    if (entry) {
      return fitInside(entry, renderer.viewport, SELECTION_MARGIN_PX);
    }

    const bounds = pageBounds();
    return bounds ? fitView(bounds, renderer.viewport) : openingPage();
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

  // The address of a level: `?page=<id>` for the page shown (docs/specs/notebook.md), and
  // `?in=<id>` for an inside of it (docs/specs/portals.md, item 8)
  const addressOf = (space: number): string => {
    const url = new URL(window.location.href);
    url.searchParams.set('page', String(page.id));

    if (space === pageLevel) {
      url.searchParams.delete('in');
    } else {
      url.searchParams.set('in', String(space));
    }

    return url.pathname + url.search + url.hash;
  };

  // The level's address pushed in the browser's history, unless the page is there already (a
  // second double click during the flight pushes no second entry)
  const pushAddress = (space: number): void => {
    const here = window.location.pathname + window.location.search + window.location.hash;

    if (addressOf(space) !== here) {
      depth += 1;
      window.history.pushState({ in: space, page: page.id, depth }, '', addressOf(space));
      shell.set({ canBack: true });
    }
  };

  // The view taken to a level (docs/specs/portals.md, items 5 and 7). Into a portal of the level
  // the view is in: a flight until its thumbnail fills the screen, then the swap to its inside,
  // its contents where the thumbnail was, and on to the last view had in it. Out to a level above:
  // the swap first, the view mapped out level by level, then a flight to the view had there.
  // Anywhere else (a link, Back across branches): straight there. `address` pushes the level in
  // the browser's history, so Back and Forward go through the levels
  const goTo = (space: number, address = true): void => {
    const entry = space === pageLevel ? undefined : renderer.insides.get(space);

    if (space !== pageLevel && !entry) {
      return;
    }

    if (space === level) {
      fly(fitLevel(space));
      return;
    }

    if (address) {
      pushAddress(space);
    }

    const above = pathTo(level, renderer.insides);

    if (entry?.parent === level) {
      const inside = fitInside(entry, renderer.viewport, 0);
      // Its contents asked for now, so that they are there at the swap
      renderer.prefetch = [visibleRect(inside, renderer.viewport)];
      renderer.portals.prefetch(entry, renderer.description.version);
      const before = view;
      fly(fitBox(entry, renderer.viewport), () => {
        renderer.prefetch = [];
        enter(space, openView(view, entry), before);
        const last = lastViews.get(space);

        if (last) {
          fly(last);
        }
      });
      return;
    }

    if (space === pageLevel || above.some((step) => step.id === space)) {
      let out = view;
      let at = level;
      let left: InsideEntry | undefined;

      for (let guard = 0; at !== space && guard < 256; guard += 1) {
        left = renderer.insides.get(at);

        if (!left) {
          break;
        }

        out = closeView(out, left);
        at = left.parent;
      }

      enter(space, out);
      const box = left;
      fly(
        lastViews.get(space) ??
          (box
            ? fitRect(
                {
                  minX: box.x - box.width,
                  minY: box.y - box.height,
                  maxX: box.x + 2 * box.width,
                  maxY: box.y + 2 * box.height,
                },
                renderer.viewport,
                SELECTION_MARGIN_PX,
                MAX_SCALE,
              )
            : fitLevel(space)),
      );
      return;
    }

    if (flight !== undefined) {
      cancelAnimationFrame(flight);
      flight = undefined;
    }

    enter(space, lastViews.get(space) ?? fitLevel(space));
  };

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

      if (crossing?.kind === 'enter') {
        const entry = crossing.entry;
        // The level left remembers a view where the portal is small enough not to be entered
        // again at once: Escape back up lands near it (item 6)
        const fill = fillOf(thumbRect(entry, contentsOf(entry)), view, viewport);
        const back = { ...view, scale: (view.scale * LEAVE_FILL) / Math.max(fill, LEAVE_FILL) };
        pushAddress(entry.id);
        renderer.prefetch = [];
        enter(entry.id, openView(view, entry), back);
        renderer.fadeIn();
      } else if (crossing?.kind === 'leave') {
        const entry = crossing.entry;
        pushAddress(entry.parent);
        enter(entry.parent, closeView(view, entry));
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
  // A link or a reload in an inside opens there (docs/specs/portals.md, item 8); an inside no
  // longer there opens the board
  const linked = Number(new URLSearchParams(window.location.search).get('in') ?? 0);

  if (linked > 0 && renderer.insides.get(linked)) {
    level = linked;
    limits = zoomLimits(levelBounds(), renderer.viewport);
    setView(fitLevel(linked));
  } else {
    if (linked !== 0) {
      window.history.replaceState(window.history.state, '', addressOf(pageLevel));
    }

    limits = zoomLimits(levelBounds(), renderer.viewport);
    setView(openingPage());
  }

  // Back and Forward go through the pages and the levels (docs/specs/notebook.md)
  const onPop = (event: PopStateEvent): void => {
    const params = new URLSearchParams(window.location.search);
    depth = historyDepth(event.state);
    shell.set({ canBack: depth > 0 });
    const asked = notebook.pages.find((candidate) => candidate.id === Number(params.get('page')));
    showPage(asked ?? notebook.pages[0] ?? page);
    const space = Number(params.get('in') ?? pageLevel);
    const wanted = Number.isFinite(space) && space > 0 ? space : pageLevel;

    if (wanted !== level) {
      goTo(wanted, false);
    }
  };
  window.addEventListener('popstate', onPop);

  // The view kept on the page left, in the file: it opens there next time it is opened from
  // another page
  const keepPageView = (): void => {
    if (level !== pageLevel) {
      return;
    }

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
  const showPage = (next: NotebookPage): void => {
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
    pageLevel = next.region;
    history.usePage(String(next.id));
    shell.set({ page: next.id });
    const kept = next.view
      ? { centerX: next.view.x, centerY: next.view.y, scale: next.view.zoom }
      : undefined;
    const last = lastViews.get(next.region) ?? kept;
    enter(next.region, last ?? openingPage());

    // The page's view kept from another visit lies where its region is: one kept elsewhere is
    // not used
    if (last && !sameLevel(last, next.region)) {
      setView(openingPage());
    }
  };

  // A page opened by the user: shown, and pushed in the window's history
  const openPage = (id: number): void => {
    const next = notebook.pages.find((candidate) => candidate.id === id);

    if (!next || next.id === page.id) {
      return;
    }

    showPage(next);
    pushAddress(pageLevel);
    focusBoard();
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
        window.history.replaceState(
          { in: pageLevel, page: shown.id, depth },
          '',
          addressOf(pageLevel),
        );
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

  const notebookActions: NotebookActions = {
    openPage,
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
    addPage: (section, parent) => {
      const from = page.id;
      notebookPending += 1;
      void (async () => {
        try {
          const made = await createPage(parent ? { section, parent } : { section });
          setNotebook(withPage(notebook, made));
          openPage(made.id);
          let deleted: DeletedPage | undefined = { ...made, children: [] };
          let place = placeOf(notebook, made.id);
          recordStep(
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
              openPage(back.id);
            },
          );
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

      const children = notebook.pages
        .filter((candidate) => candidate.parent === id)
        .map((candidate) => candidate.id);
      let deleted: DeletedPage = { ...doomed, children };
      let place = placeOf(notebook, id);
      const remove = (): void => {
        place = placeOf(notebook, id);
        leaveFor(undefined, (candidate) => candidate.id !== id);
        setNotebook(withoutPage(notebook, deleted));
        sending(async () => {
          deleted = await deletePage(id);
        });
      };
      remove();
      recordStep(() => {
        const restored = restoredPage(notebook, deleted, place);
        setNotebook(restored);
        const back = deleted;
        sending(
          inTurn(
            () => createPage(back),
            () => writeOrder(orderOf(restored)),
          ),
        );
        openPage(back.id);
      }, remove);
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
  };
  renderer.onSelection = () => {
    shell.set({ hasSelection: selection.selected.size > 0 });
    refreshInspector();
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
    pencil.cancel();
    arrowCreation.endHead = tool === 'line' ? HEAD_NONE : HEAD_ARROW;
    selection.connectable = tool === 'select';
    selection.leave();
    shell.set({ tool });
    renderer.canvas.style.cursor = cursorOf(tool, selection.cursor);
    refreshInspector();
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
      refreshInspector();
      return;
    }

    // The route chosen is the one the A and L tools draw next on this page
    // (docs/specs/arrow-heads-and-curves.md, Key functionality 5)
    if (property === 'route') {
      arrowCreation.route = Number(value);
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
      history.apply(freshGroups<EditChange & { op: 'create' }>([...copies, ...arrows]));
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

    setTool('select');
    selection.openNew(ref);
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
    const arrow = arrowCreation.release(released);

    if (!arrow) {
      return;
    }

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

  // A plain frame made a portal (docs/specs/portals.md, item 2): what lies in it moved into its
  // region, in one step. False when no id is reserved yet, or when something it holds is locked
  const packFrame = (key: string): boolean => {
    const fields = editor.fieldsOf(key);

    if (fields?.shape !== SHAPE_FRAME || (fields.inside ?? 0) > 0) {
      return false;
    }

    const contents = selection.contentsOf([key]);

    if (contents.bricks.some((brick) => editor.fieldsOf(brick)?.locked)) {
      return false;
    }

    const id = groupIds.take();

    if (id === undefined) {
      return false;
    }

    try {
      history.apply([
        ...packed(contents.bricks, contents.arrows, { x: fields.x, y: fields.y }, id),
        { op: 'update', id: target(key), fields: { inside: id, insideScale: 1 } },
      ]);
    } catch {
      return false;
    }

    return true;
  };

  // Ctrl+Alt+F (docs/specs/portals.md, item 2): a single plain frame selected is made a portal;
  // anything else gets a portal drawn around it, what it holds moved into its inside, the portal
  // no larger than a brick may be (its thumbnail shows the rest), its title opened. One step.
  // Waits for an id when none is reserved yet
  const frameAround = (): void => {
    if (shell.get().tool !== 'select' || selection.busy || selection.locked) {
      return;
    }

    const keys = carried();
    const bricks = keys.filter((key) => !isArrowKey(key));
    const only = selection.selected.size === 1 ? [...selection.selected][0] : undefined;
    const single = only === undefined ? undefined : editor.fieldsOf(only);

    if (only !== undefined && single?.shape === SHAPE_FRAME && (single.inside ?? 0) === 0) {
      if (!packFrame(only)) {
        void groupIds.ready().then(
          () => packFrame(only),
          () => undefined,
        );
      }

      return;
    }

    const rects = bricks.flatMap((key) => {
      const fields = editor.fieldsOf(key);
      return fields ? [fields] : [];
    });

    if (rects.length === 0) {
      return;
    }

    const id = groupIds.take();

    if (id === undefined) {
      void groupIds.ready().then(frameAround, () => undefined);
      return;
    }

    const minX = Math.min(...rects.map((r) => r.x)) - FRAME_AROUND_MARGIN;
    const minY = Math.min(...rects.map((r) => r.y)) - FRAME_AROUND_MARGIN;
    const width = Math.max(...rects.map((r) => r.x + r.width)) + FRAME_AROUND_MARGIN - minX;
    const height = Math.max(...rects.map((r) => r.y + r.height)) + FRAME_AROUND_MARGIN - minY;
    const scale = Math.min(1, MAX_BRICK_SIDE / Math.max(width, height));
    const frame = {
      ...newBrick({ x: minX, y: minY }, { x: minX + 1, y: minY + 1 }, true, SHAPE_FRAME),
      x: minX,
      y: minY,
      width: Math.max(Math.round(width * scale), MIN_BRICK_SIDE),
      height: Math.max(Math.round(height * scale), MIN_BRICK_SIDE),
      inside: id,
      insideScale: 1,
    };
    const ref = nextRef();
    selection.close();

    try {
      history.apply([
        ...packed(
          bricks,
          keys.filter((key) => isArrowKey(key)),
          { x: minX, y: minY },
          id,
        ),
        { op: 'create', ref, brick: frame },
      ]);
    } catch {
      return;
    }

    selection.openNew(ref);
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

  // Why a portal cannot be unpacked: its contents, with Ctrl+Alt+F's margin, larger than a frame
  // may be (docs/specs/portal-zoom.md, item 9); undefined when it can
  const unpackRefusal = (id: number): string | undefined => {
    const entry = renderer.insides.get(id);

    if (!entry?.bounds) {
      return undefined;
    }

    const side = Math.max(
      entry.bounds.maxX - entry.bounds.minX,
      entry.bounds.maxY - entry.bounds.minY,
    );

    return side + 2 * FRAME_AROUND_MARGIN > MAX_BRICK_SIDE * 1.1
      ? 'Too large to unpack: its contents would not fit in a frame'
      : undefined;
  };

  // A portal unpacked (docs/specs/portal-zoom.md, item 9): once its inside's chunks are loaded
  // (asked for at once, for UNPACK_WAIT_MS at most), its bricks and arrows moved back next to
  // the frame, its top-left corner kept, the frame grown to hold them and made a plain frame
  // again, in one step. Refused when they would not fit in a frame
  const unpack = (key: string, id: number): void => {
    const entry = renderer.insides.get(id);

    if (!entry) {
      return;
    }

    const region = levelRect(id);
    const started = performance.now();
    renderer.prefetch = [entry.bounds ?? contentsOf(entry)];
    moved();

    const attempt = (): void => {
      if (!renderer.loadedWithin(entry.bounds ?? contentsOf(entry))) {
        if (performance.now() - started < UNPACK_WAIT_MS) {
          requestAnimationFrame(attempt);
        } else {
          renderer.prefetch = [];
        }

        return;
      }

      renderer.prefetch = [];
      const frame = editor.fieldsOf(key);

      if ((frame?.inside ?? 0) !== id) {
        return;
      }

      const bricks = renderer.bricksIn(region).map((hit) => hit.key);
      const rects = bricks.flatMap((brick) => {
        const fields = editor.fieldsOf(brick);
        return fields ? [fields] : [];
      });
      const changes: EditChange[] = [];
      let width = frame?.width ?? MIN_BRICK_SIDE;
      let height = frame?.height ?? MIN_BRICK_SIDE;

      if (rects.length > 0 && frame) {
        const minX = Math.min(...rects.map((r) => r.x));
        const minY = Math.min(...rects.map((r) => r.y));
        width = Math.max(...rects.map((r) => r.x + r.width)) - minX + 2 * FRAME_AROUND_MARGIN;
        height = Math.max(...rects.map((r) => r.y + r.height)) - minY + 2 * FRAME_AROUND_MARGIN;

        if (Math.max(width, height) > MAX_BRICK_SIDE) {
          return;
        }

        const dx = frame.x + FRAME_AROUND_MARGIN - minX;
        const dy = frame.y + FRAME_AROUND_MARGIN - minY;
        const moving = new Set(bricks);

        for (const brick of rects.keys()) {
          const fields = rects[brick];
          const at = bricks[brick];

          if (fields && at !== undefined) {
            changes.push({
              op: 'update',
              id: target(at),
              fields: { x: fields.x + dx, y: fields.y + dy },
            });
          }
        }

        for (const arrow of editor.arrowsWithin(region)) {
          const fields = editor.arrowOf(arrow);
          const next = fields
            ? movedArrow({ fields }, dx, dy, (brick) => moving.has(brick))
            : undefined;

          if (next) {
            changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(arrow), fields: next });
          }
        }
      }

      try {
        history.apply([
          ...changes,
          {
            op: 'update',
            id: target(key),
            fields: {
              inside: 0,
              width: Math.round(Math.max(width, MIN_BRICK_SIDE)),
              height: Math.round(Math.max(height, MIN_BRICK_SIDE)),
            },
          },
        ]);
      } catch {
        // Refused by the editor (a locked brick, a change the server would refuse): nothing moved
      }
    };

    attempt();
  };

  // Make diagram, Open and Unpack, from the inspector
  const portalAction = (action: PortalAction): void => {
    if (action === 'make') {
      frameAround();
      return;
    }

    const only = selection.selected.size === 1 ? [...selection.selected][0] : undefined;
    const id = only === undefined ? 0 : (editor.fieldsOf(only)?.inside ?? 0);

    if (only === undefined || id === 0) {
      return;
    }

    if (action === 'open') {
      goTo(id);
    } else {
      unpack(only, id);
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
      ? freshGroups<EditChange & { op: 'create' }>([...made.bricks, ...made.arrows])
      : [pastedText(text, at, nextRef, renderer.measure)].flatMap((one) => (one ? [one] : []));

    if (changes.length === 0) {
      return false;
    }

    const land = (landed: (EditChange & { op: 'create' })[]): boolean => {
      // An open text closed first: its step ends, the paste makes its own
      selection.close();

      try {
        history.apply(landed);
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
    const tool = shell.get().tool;
    const letter = pressed.key.toLowerCase();

    if (pressed.ctrl) {
      if (letter === 'd' && !pressed.shift) {
        duplicate();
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
        frameAround();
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

    const chosen = pressed.shift ? undefined : TOOL_KEYS[letter];

    if (chosen && !creation.busy && !arrowCreation.busy && !selection.busy && !pencil.busy) {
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

    // Escape with nothing selected goes up a level (docs/specs/portals.md, item 7)
    if (
      pressed.key === 'Escape' &&
      selection.selected.size === 0 &&
      !selection.busy &&
      level !== pageLevel
    ) {
      goTo(renderer.insides.get(level)?.parent ?? pageLevel);
      return true;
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
  };

  const fitAll = (): void => {
    setView(fitLevel(level));
    moved();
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
      if (shell.get().tool === 'pencil') {
        pencil.press(inkOf(ink ?? { ...point, pressure: undefined, time: performance.now() }));
      } else if (drawsBricks(shell.get().tool)) {
        creation.press(input(point, shift), shapeOf(shell.get().tool));
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.press(input(point, shift));
      } else {
        // A click on a portal's badge opens it (docs/specs/portals.md, item 5)
        const badged = shell.get().tool === 'select' ? portalAt(point, true) : undefined;

        if (badged) {
          goTo(badged.id);
          return;
        }

        selection.press(input(point, shift));
      }
    },
    move: (point, shift, alt, trail) => {
      pointer = { point, shift };

      if (shell.get().tool === 'pencil') {
        if (pencil.busy) {
          pencil.add(
            (trail ?? [{ ...point, pressure: undefined, time: performance.now() }]).map(inkOf),
          );
        }
      } else if (drawsBricks(shell.get().tool)) {
        creation.move(input(point, shift));
      } else if (drawsArrows(shell.get().tool)) {
        arrowCreation.move(input(point, shift));
      } else {
        refusing(() => {
          selection.move(input(point, shift, alt));
        });
      }
    },
    release: (point, shift) => {
      if (shell.get().tool === 'pencil') {
        draw();
      } else if (drawsBricks(shell.get().tool)) {
        create(input(point, shift));
      } else if (drawsArrows(shell.get().tool)) {
        createArrow(input(point, shift));
      } else {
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
        goTo(into.id);
        return;
      }

      selection.doubleClick(input(point, false));
    },
    leave: () => {
      pointer = undefined;
      selection.leave();

      if (!arrowCreation.busy) {
        arrowCreation.cancel();
      }
    },
    key,
    cursor: () => cursorOf(shell.get().tool, selection.cursor),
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
  });

  return {
    get view() {
      return view;
    },
    goTo,
    get level() {
      return level;
    },
    stats: renderer.stats,
    editor,
    selection,
    pencil,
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
    stack,
    stackable,
    group,
    ungroup,
    toggleLock,
    removeSelected: () => {
      selection.deleteSelected();
    },
    undo: () => {
      revert('undo');
    },
    redo: () => {
      revert('redo');
    },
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
    focus: focusBoard,
    stop: () => {
      keepPageView();
      window.removeEventListener('popstate', onPop);
      detach();
      renderer.destroy();
    },
  };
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
