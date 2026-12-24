// Play and the links on the board (docs/specs/variables-and-prefabs.md, step 5): the same engine
// with its view held on a frame. Play hides the interface, fits the screen in the window and lays a
// canvas of its own over the board: dark around the screen, a hole where the board shows through,
// what the screen before looked like while the next comes, the screen under a frame opened over it,
// and for a moment where the links are when a press meets none. That canvas takes every press, wheel
// and key, so nothing reaches the editor: a Play changes nothing of the board, and what it changes
// (the screen shown, the frames opened, the scrolls) is kept here in memory and forgotten at Close. A
// variant switched too: the server answers what the board would be with it (GET /v1/play/variants),
// and the page draws those bricks over its own (BoardEditor.lay) until it closes or starts again.
//
// Outside Play, the object selected with a link shows a line to where it leads, and a handle at its
// right edge, dragged onto a frame, makes its press lead there. Links are written through the API
// (api/play.ts), each change a step of the history.
import { firstLine } from './first-line.js';
import { linkPath } from './link-line.js';
import { SHAPE_FRAME, insideAt } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { formatMore, parseMore, type ScrollAxes, type Stay } from '@applied/contracts/layout-more';
import type { EditChange } from './board-editor.js';
import {
  fetchChoices,
  fetchPlay,
  fetchVariants,
  putLinks,
  putPlayStart,
  type VariantChoice,
} from '../api/play.js';
import { mode, onMode } from '../ui/shell/mode.js';
import './play.css';
import { boardToScreen, screenToBoard, type View, type Viewport } from './camera.js';
import { seenThrough, type ClipTable } from './clips.js';
import type { Undoable } from './history.js';
import { brickAt, frameInsideAt, type HitSource } from './hit-test.js';
import {
  clampScroll,
  fitScale,
  isPlayable,
  laidOver,
  LinkIndex,
  linkAt,
  momentOf,
  NO_PLAY,
  overlayPlace,
  PlaySession,
  scrollRange,
  type Link,
  type Linked,
  type PlayEvent,
  type PlayLink,
  type Transition,
} from './play.js';
import { shapeAt } from './gpu-layout.js';
import type { Rect } from './rect.js';

// How long the links are shown after a press that meets none, in ms
const FLASH_MS = 700;
// How far a press moves before it scrolls rather than presses, in CSS pixels
const DRAG_PX = 5;
// The most frames below a screen read for those that scroll, and the deepest a link is looked for
const MOST_FRAMES = 2_000;
const MOST_DEPTH = 32;
// Around the screen, and over the screen under a frame opened over it
const SURROUND = '#16161a';
const DIMMED = 'rgba(0, 0, 0, 0.45)';
const FLASH = 'rgba(56, 132, 255, 0.28)';
const FLASH_EDGE = 'rgba(56, 132, 255, 0.9)';
// How far right of the object selected its link's handle sits, in screen pixels: past the east
// side's resize handle, the rotation's reach and the quick connection's handle (24 px out, kept within
// 40), which it would otherwise cover
const LINK_HANDLE_GAP_PX = 52;

/**
 * PlayHost
 *
 * Usage:  what Play and the links ask of the engine.
 */
export interface PlayHost {
  /** The board's element: the layers go in it. */
  readonly host: HTMLElement;
  readonly clips: ClipTable;
  readonly hitSource: HitSource;
  viewport: () => Viewport;
  view: () => View;
  setView: (view: View) => void;
  requestFrame: () => void;
  snapshot: (rect: Rect) => HTMLCanvasElement | undefined;
  fieldsOf: (key: string) => BrickFields | undefined;
  childrenOf: (frame: string) => string[];
  frameOf: (key: string) => string | undefined;
  idOf: (key: string) => number | undefined;
  selected: () => readonly string[];
  select: (keys: string[]) => void;
  uiHidden: () => boolean;
  setUiHidden: (hidden: boolean) => void;
  /** The page shown, its region, and the notebook's pages. */
  page: () => { id: number; region: number };
  pages: () => readonly { id: number; title: string; region: number }[];
  openPage: (id: number) => void;
  record: (done: Undoable) => void;
  /** Changes of the bricks applied, as one step of the history. */
  apply: (changes: EditChange[]) => void;
  /** Bricks drawn otherwise than the board has them, nothing sent; an empty map takes them away. */
  lay: (bricks: ReadonlyMap<string, BrickFields | null>) => void;
  /** Whether the page holds a prefab's copy or original. */
  anyPrefab: () => boolean;
  focusBoard: () => void;
  /** Told of each change of the selection and the objects; gives what stops it. */
  onObjects: (listener: () => void) => () => void;
}

/**
 * PlayState
 *
 * Usage:  what the shell shows of Play: whether it runs, the screen's size, whether Back leads
 *         somewhere; the links of the object selected for the inspector (`links`, undefined when no
 *         one saved object is selected), and the page's screens it may lead to.
 */
export interface PlayState {
  playing: boolean;
  size: 'fit' | 'actual';
  canBack: boolean;
  selected?: SelectedLinks | undefined;
}

/**
 * SelectedLinks
 *
 * Usage:  the object selected alone and its links, for the inspector's Link section: its id, its
 *         links by event, the frames of the page it may lead to (with their names), whether it is a
 *         frame that may be the page's first screen and whether it is.
 */
export interface SelectedLinks {
  id: number;
  press?: PlayLink | undefined;
  hover?: PlayLink | undefined;
  /** The frames of the page it may lead to, read when asked: a list opened. */
  frames: () => readonly { id: number; name: string }[];
  pages: readonly { id: number; title: string }[];
  frame: boolean;
  first: boolean;
  /** A frame's scroll (none: 'none') and where it starts; left out for what is no frame. */
  scroll?: ScrollAxes | 'none' | undefined;
  scrollX?: number | undefined;
  scrollY?: number | undefined;
  /** What a child of a frame does while it scrolls (none: 'none'); left out for one in no frame. */
  stay?: Stay | 'none' | undefined;
  /** The prefabs that hold it and have variants, the nearest first: those a link may change. */
  variants: readonly VariantChoice[];
}

const NO_CHOICES: readonly VariantChoice[] = [];
const NO_BRICKS: ReadonlyMap<string, BrickFields | null> = new Map();

// A frame of a screen that scrolls: its key, how and how far, and how deep it lies
interface Scroller {
  key: string;
  axes: ScrollAxes;
  range: { x: number; y: number };
  depth: number;
}

// A screen coming: what was shown before it and where, how it comes, since when and for how long
interface Coming {
  from: HTMLCanvasElement | undefined;
  rect: Rect;
  transition: Transition;
  start: number;
  duration: number;
  // Whether what was shown stays under (a frame opened over it): then it is not drawn moving
  under: boolean;
  // A frame closed: what was shown leaves toward the transition's side
  leaving: boolean;
}

const NO_SCROLLERS: readonly Scroller[] = [];

/**
 * BoardPlay
 *
 * Usage:  made once by the engine; start() and stop() Play; the shell reads `state` (subscribe,
 *         get); setLink() and setFirst() from the inspector; dispose() with the engine.
 */
export class BoardPlay {
  private state: PlayState = { playing: false, size: 'fit', canBack: false };
  private readonly listeners = new Set<() => void>();
  private links = new LinkIndex(NO_PLAY);
  // The links while variants are switched: those of the bricks shown
  private shownLinks: LinkIndex | undefined;
  // How many times the variants were asked for: an answer that comes late is left
  private asked = 0;
  // The prefabs' revision the links were read at
  private prefabRev: number | undefined;
  // The variants the object selected may change, and whose they are
  private choices: { id: number; list: readonly VariantChoice[] } | undefined;
  private loaded: Promise<void> | undefined;
  private session: PlaySession | undefined;
  private layer: HTMLCanvasElement | undefined;
  private before: { view: View; uiHidden: boolean; selected: string[]; page: number } | undefined;
  private coming: Coming | undefined;
  // The screen under the frames opened over it, as it was drawn, and where
  private under: { canvas: HTMLCanvasElement; rect: Rect } | undefined;
  private flashUntil = 0;
  private loop: number | undefined;
  private scrollers = new Map<string, readonly Scroller[]>();
  // The chunks loaded when `scrollers` was filled (chunksHeld)
  private scrollersHeld = 0;
  // The frames the person scrolled: the others stand where their scroll starts
  private readonly scrolled = new Set<string>();
  // The frame whose scrolls were set at their starts, and the chunks loaded then
  private started: string | undefined;
  private startedHeld = 0;
  // Where each frame shown was, and its page: what Back needs when its page is no longer loaded
  private readonly places = new Map<string, { box: Rect; page: number }>();
  private pressed:
    { x: number; y: number; scroller?: Scroller | undefined; dragging: boolean } | undefined;
  private hovered: string | undefined;
  // The line to where the object selected leads, and its handle
  private readonly lines: SVGSVGElement;
  private linesShown = '';
  // What the inspector was last told of the object selected
  private selectedShown = '';
  private linesLoop: number | undefined;
  private dragging: { from: string; x: number; y: number } | undefined;
  private readonly stopObjects: () => void;
  private readonly stopMode: () => void;

  constructor(private readonly board: PlayHost) {
    this.lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.lines.classList.add('play-lines');
    this.lines.setAttribute('aria-hidden', 'true');
    board.host.append(this.lines);
    this.stopObjects = board.onObjects(() => {
      this.selectionChanged();
    });
    this.stopMode = onMode(() => {
      this.showLines();
    });
  }

  readonly get = (): PlayState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(values: Partial<PlayState>): void {
    this.state = { ...this.state, ...values };

    for (const listener of this.listeners) {
      listener();
    }
  }

  /** The links, read once and again after each change. */
  private load(): Promise<void> {
    this.loaded ??= fetchPlay().then((data) => {
      this.links = new LinkIndex(data);
      this.selectionChanged();

      // Read again while variants are switched: what they show with it
      if (this.shownLinks) {
        this.showVariants();
      }
    });

    return this.loaded;
  }

  private reload(): Promise<void> {
    this.loaded = undefined;
    return this.load();
  }

  /**
   * prefabsMoved
   *
   * Args:    rev: the prefabs' revision, undefined before it is known
   * Purpose: the links read again once it moved: a copy made, a link carried to the copies
   */
  prefabsMoved(rev: number | undefined): void {
    if (rev === undefined || rev === this.prefabRev) {
      return;
    }

    this.prefabRev = rev;
    this.choices = undefined;

    if (this.loaded) {
      void this.reload();
    } else {
      this.selectionChanged();
    }
  }

  // ---- Play ------------------------------------------------------------------------------------

  /**
   * start
   *
   * Purpose: Play from the frame selected (the outermost holding the object selected), else from the
   *          page's first screen, else from its first frame; nothing on a page without a frame
   */
  start(): void {
    if (this.state.playing) {
      return;
    }

    const selected = this.selectedScreen();

    if (selected !== undefined) {
      this.begin(selected);
      void this.reload();
      return;
    }

    // The page's first screen is known once the links are read; read again at each start, as an
    // agent may have changed them
    const page = this.board.page();
    const begin = (): void => {
      const first = this.board.page().id === page.id ? this.firstScreen(page) : undefined;

      if (first !== undefined && !this.state.playing) {
        this.begin(first);
      }
    };
    void this.reload().then(begin, begin);
  }

  private begin(screen: string): void {
    this.before = {
      view: this.board.view(),
      uiHidden: this.board.uiHidden(),
      selected: [...this.board.selected()],
      page: this.board.page().id,
    };
    this.board.select([]);
    this.board.setUiHidden(true);
    this.session = new PlaySession(screen);
    this.scrolled.clear();
    this.started = undefined;
    this.places.clear();
    this.scrollers.clear();
    this.coming = undefined;
    this.under = undefined;
    this.hovered = undefined;
    this.layer = this.makeLayer();
    this.board.host.append(this.layer);
    this.lines.replaceChildren();
    this.linesShown = '';
    this.set({ playing: true, canBack: false, selected: undefined });
    this.enter(screen);
    this.layer.focus();
    this.tick();
  }

  /**
   * stop
   *
   * Purpose: Play closed: the scrolls forgotten, the view, the page, the interface and the selection
   *          as they were before it
   */
  stop(): void {
    const before = this.before;

    if (!this.state.playing || !before) {
      return;
    }

    if (this.loop !== undefined) {
      cancelAnimationFrame(this.loop);
      this.loop = undefined;
    }

    this.layer?.remove();
    this.layer = undefined;
    this.session = undefined;
    this.coming = undefined;
    this.under = undefined;
    this.forgetVariants();
    this.board.clips.unscroll();

    if (this.board.page().id !== before.page) {
      this.board.openPage(before.page);
    }

    this.board.setUiHidden(before.uiHidden);
    this.board.setView(before.view);
    this.board.select(before.selected);
    this.board.requestFrame();
    this.set({ playing: false, canBack: false });
    this.selectionChanged();
    this.board.focusBoard();
  }

  /** Start again: the first screen, nothing opened over it, its scrolls where they start. */
  restart(): void {
    const session = this.session;

    if (!session) {
      return;
    }

    this.forgetVariants();
    this.board.clips.unscroll();
    this.scrolled.clear();
    this.started = undefined;
    this.under = undefined;
    session.restart();
    this.enter(session.screen);
    this.set({ canBack: false });
  }

  /** Back: the frame opened last closed, else the screen before. */
  back(transition: Transition = 'instant', duration = 0): void {
    const session = this.session;

    if (!session?.canBack) {
      return;
    }

    const closing = session.overlays.length > 0;
    this.comeFrom(transition, duration, { leaving: closing });
    session.back();

    if (!closing || session.overlays.length === 0) {
      this.under = undefined;
    }

    this.enter(session.top);
    this.set({ canBack: session.canBack });
  }

  /** The screen at its own size, or fitted to the window. */
  setSize(size: 'fit' | 'actual'): void {
    this.set({ size });
    this.hold();
  }

  // The screen selected: the outermost frame holding the object selected
  private selectedScreen(): string | undefined {
    const [one, ...others] = this.board.selected();

    if (one === undefined || others.length > 0) {
      return undefined;
    }

    let screen = isFrame(this.board.fieldsOf(one)) ? one : undefined;

    for (let at = this.board.frameOf(one), depth = 0; at && depth < MOST_DEPTH; depth += 1) {
      screen = at;
      at = this.board.frameOf(at);
    }

    return screen;
  }

  // The page's first screen: the one marked, else its first frame, else the one marked even so, its
  // chunk not read yet
  private firstScreen(page: { id: number; region: number }): string | undefined {
    const start = this.links.startOf(page.id);
    const marked = start === undefined ? undefined : `#${String(start)}`;

    if (marked !== undefined && this.board.fieldsOf(marked)) {
      return marked;
    }

    return this.pageFrames(page.region)[0]?.key ?? marked;
  }

  // The frames of the page in no frame, from the top left, as the page holds them: their shapes read
  // in the chunks' bytes, a frame's fields alone made
  private pageFrames(region: number): { key: string; fields: BrickFields }[] {
    const frames: { key: string; fields: BrickFields }[] = [];
    const source = this.board.hitSource;
    const seen = new Set<string>();

    for (const chunk of source.loadedChunks) {
      const inFrame = new Set<number>();
      const { parents } = chunk;

      for (let n = 0; n < (parents?.index.length ?? 0); n += 1) {
        if ((parents?.id[n] ?? 0) !== 0) {
          inFrame.add(parents?.index[n] ?? 0);
        }
      }

      const bytes = new Uint8Array(chunk.instances);

      for (let i = 0; i < chunk.ids.length; i += 1) {
        if (shapeAt(bytes, i) !== SHAPE_FRAME || inFrame.has(i)) {
          continue;
        }

        const key = `#${String(chunk.ids[i] ?? 0)}`;
        const fields = this.board.fieldsOf(key);

        if (fields && isFrame(fields) && !seen.has(key) && fields.hidden !== true) {
          seen.add(key);
          frames.push({ key, fields });
        }
      }
    }

    for (const brick of source.all) {
      const fields = brick.fields;

      if (fields && isFrame(fields) && !seen.has(brick.key) && (fields.parent ?? null) === null) {
        seen.add(brick.key);
        frames.push({ key: brick.key, fields });
      }
    }

    return frames
      .filter(
        ({ fields }) => insideAt(fields.x, fields.y) === region && (fields.parent ?? null) === null,
      )
      .sort((a, b) => a.fields.y - b.fields.y || a.fields.x - b.fields.x);
  }

  // A frame shown: its scrolls where they start unless the person moved them, the view held on it
  private enter(frame: string): void {
    this.startScrolls(frame);
    this.hold();
  }

  // The scrolls of a frame the person has not moved put where they start: when it is shown, and again
  // as each chunk that holds it arrives, since a screen of another page is shown before its bricks
  // are loaded, and how far it scrolls is known only with them
  private startScrolls(frame: string): void {
    const held = this.chunksHeld();

    if (frame === this.started && held === this.startedHeld) {
      return;
    }

    this.started = frame;
    this.startedHeld = held;

    for (const scroller of this.scrollersOf(frame)) {
      if (!this.scrolled.has(scroller.key)) {
        this.startScroll(scroller);
      }
    }
  }

  private startScroll(scroller: Scroller): void {
    const more = parseMore(this.board.fieldsOf(scroller.key)?.layoutMore);
    const start = clampScroll({ x: more.scrollX ?? 0, y: more.scrollY ?? 0 }, scroller.range);
    const was = this.board.clips.scrollOf(scroller.key);

    if (start.x !== was.x || start.y !== was.y) {
      this.board.clips.scroll(scroller.key, start.x, start.y);
      this.board.requestFrame();
    }
  }

  // The box of a frame: where the page holds it, else where its link said it was, else where it was
  // last shown
  private boxOf(key: string): Rect | undefined {
    const fields = this.board.fieldsOf(key);

    if (fields) {
      return {
        minX: fields.x,
        minY: fields.y,
        maxX: fields.x + fields.width,
        maxY: fields.y + fields.height,
      };
    }

    const id = Number(key.slice(1));
    const link = this.links.data.links.find((one) => one.target === id && one.box);

    return link?.box
      ? {
          minX: link.box.x,
          minY: link.box.y,
          maxX: link.box.x + link.box.width,
          maxY: link.box.y + link.box.height,
        }
      : this.places.get(key)?.box;
  }

  // Where the screen and the frame on top are on the window, and the view that shows them, the
  // screen that comes moved by `come` (shares of its sides)
  private placed(
    come = { x: 0, y: 0 },
  ): { view: View; screen: Rect; top: Rect; scale: number } | undefined {
    const session = this.session;
    const box = session && this.boxOf(session.screen);

    if (!session || !box) {
      return undefined;
    }

    const viewport = this.board.viewport();
    const scale = fitScale(box, viewport, this.state.size);
    const width = (box.maxX - box.minX) * scale;
    const height = (box.maxY - box.minY) * scale;
    const screen = {
      minX: (viewport.width - width) / 2,
      minY: (viewport.height - height) / 2,
      maxX: (viewport.width + width) / 2,
      maxY: (viewport.height + height) / 2,
    };
    const topKey = session.top;
    const topBox = topKey === session.screen ? box : this.boxOf(topKey);

    if (!topBox) {
      return undefined;
    }

    const top =
      topKey === session.screen
        ? screen
        : overlayPlace(screen, {
            minX: 0,
            minY: 0,
            maxX: (topBox.maxX - topBox.minX) * scale,
            maxY: (topBox.maxY - topBox.minY) * scale,
          });
    const dx = come.x * (top.maxX - top.minX);
    const dy = come.y * (top.maxY - top.minY);
    const shown = {
      minX: top.minX + dx,
      minY: top.minY + dy,
      maxX: top.maxX + dx,
      maxY: top.maxY + dy,
    };
    const view = {
      centerX: topBox.minX - (shown.minX - viewport.width / 2) / scale,
      centerY: topBox.minY - (shown.minY - viewport.height / 2) / scale,
      scale,
    };

    return { view, screen, top: shown, scale };
  }

  // The view held on the frame on top, the page it is on opened first
  private hold(): void {
    const session = this.session;

    if (!session) {
      return;
    }

    const page = this.pageOf(session.top);

    if (page !== undefined && page !== this.board.page().id) {
      this.board.openPage(page);
      // A page opened gives the board the keyboard: Play takes it back, for its own keys to work and
      // the board's to do nothing under it
      this.layer?.focus({ preventScroll: true });
    }

    const box = this.boxOf(session.top);

    if (box) {
      this.places.set(session.top, { box, page: page ?? this.board.page().id });
    }

    this.draw();
  }

  // The page a frame is on: where it lies when its bricks are loaded, whichever page is shown, else
  // what its link says, else where it was when it was last shown
  private pageOf(key: string): number | undefined {
    const fields = this.board.fieldsOf(key);

    if (fields) {
      const region = insideAt(fields.x, fields.y);
      return this.board.pages().find((page) => page.region === region)?.id;
    }

    return this.linkTo(key)?.targetPage ?? this.places.get(key)?.page;
  }

  private linkTo(key: string): PlayLink | undefined {
    const id = Number(key.slice(1));
    return this.links.data.links.find((one) => one.target === id && one.box);
  }

  // At each animation frame while Play runs: the view held, the layer drawn
  private tick(): void {
    this.loop = requestAnimationFrame(() => {
      this.loop = undefined;

      if (this.state.playing) {
        if (this.session) {
          this.startScrolls(this.session.top);
        }

        this.draw();
        this.tick();
      }
    });
  }

  private draw(): void {
    const layer = this.layer;
    const coming = this.coming;
    const now = performance.now();
    const t = coming ? (coming.duration > 0 ? (now - coming.start) / coming.duration : 1) : 1;
    const moment = coming ? momentOf(coming.transition, t) : momentOf('instant', 1);

    if (coming && t >= 1) {
      this.coming = undefined;
    }

    const still = coming?.under === true || coming?.leaving === true ? { x: 0, y: 0 } : undefined;
    const placed = this.placed(still ?? { x: moment.comeX, y: moment.comeY });

    if (!layer || !placed) {
      return;
    }

    const view = this.board.view();

    if (
      view.centerX !== placed.view.centerX ||
      view.centerY !== placed.view.centerY ||
      view.scale !== placed.view.scale
    ) {
      this.board.setView(placed.view);
    }

    const viewport = this.board.viewport();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewport.width * ratio);
    const height = Math.round(viewport.height * ratio);

    if (layer.width !== width || layer.height !== height) {
      layer.width = width;
      layer.height = height;
    }

    const context = layer.getContext('2d');

    if (!context) {
      return;
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = SURROUND;
    context.fillRect(0, 0, viewport.width, viewport.height);

    // The screen under a frame opened over it, dimmed
    if (this.under && this.session && this.session.overlays.length > 0) {
      const { canvas, rect } = this.under;
      context.drawImage(canvas, rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY);
      context.fillStyle = DIMMED;
      context.fillRect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY);
    }

    const { top } = placed;
    context.clearRect(top.minX, top.minY, top.maxX - top.minX, top.maxY - top.minY);

    // What was shown before, going
    if (coming?.from && this.coming) {
      const { rect } = coming;
      const w = rect.maxX - rect.minX;
      const h = rect.maxY - rect.minY;
      const leaving = coming.leaving ? momentOf(coming.transition, t) : moment;
      const goX = coming.leaving ? -leaving.goX : leaving.goX;
      const goY = coming.leaving ? -leaving.goY : leaving.goY;
      const alpha = coming.transition === 'fade' ? leaving.goAlpha : coming.under ? 0 : 1;

      if (alpha > 0) {
        context.globalAlpha = alpha;
        context.drawImage(coming.from, rect.minX + goX * w, rect.minY + goY * h, w, h);
        context.globalAlpha = 1;
      }
    }

    // Where the links are, for a moment after a press that met none
    if (now < this.flashUntil) {
      context.fillStyle = FLASH;
      context.strokeStyle = FLASH_EDGE;
      context.lineWidth = 1.5;

      for (const one of this.linkedOn(this.session?.top, 'press')) {
        const a = boardToScreen(placed.view, viewport, { x: one.box.minX, y: one.box.minY });
        const b = boardToScreen(placed.view, viewport, { x: one.box.maxX, y: one.box.maxY });
        context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
  }

  // What is shown in the screen's place now, kept while the next comes
  private captureShown(): { canvas: HTMLCanvasElement | undefined; rect: Rect } | undefined {
    const placed = this.placed();

    if (!placed) {
      return undefined;
    }

    const { screen, top } = placed;
    const live = this.board.snapshot(top);

    if (!this.under || top === screen) {
      return { canvas: live, rect: top };
    }

    // The screen under, dimmed, and the frame over it, in one picture of the screen
    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((screen.maxX - screen.minX) * ratio);
    canvas.height = Math.round((screen.maxY - screen.minY) * ratio);
    const context = canvas.getContext('2d');

    if (context) {
      context.drawImage(this.under.canvas, 0, 0, canvas.width, canvas.height);
      context.fillStyle = DIMMED;
      context.fillRect(0, 0, canvas.width, canvas.height);

      if (live) {
        context.drawImage(
          live,
          (top.minX - screen.minX) * ratio,
          (top.minY - screen.minY) * ratio,
          (top.maxX - top.minX) * ratio,
          (top.maxY - top.minY) * ratio,
        );
      }
    }

    return { canvas, rect: screen };
  }

  private comeFrom(
    transition: Transition,
    duration: number,
    how: { under?: boolean; leaving?: boolean } = {},
  ): void {
    if (transition === 'instant' || duration <= 0) {
      this.coming = undefined;
      return;
    }

    const shown = how.leaving === true ? this.topShown() : this.captureShown();

    this.coming = shown && {
      from: shown.canvas,
      rect: shown.rect,
      transition,
      start: performance.now(),
      duration,
      under: how.under === true,
      leaving: how.leaving === true,
    };
  }

  // The frame on top alone, as it is drawn now
  private topShown(): { canvas: HTMLCanvasElement | undefined; rect: Rect } | undefined {
    const placed = this.placed();
    return placed && { canvas: this.board.snapshot(placed.top), rect: placed.top };
  }

  // ---- Links taken -----------------------------------------------------------------------------

  // A link taken
  private take(link: PlayLink): void {
    const session = this.session;

    if (!session || !isPlayable(link)) {
      return;
    }

    const transition = link.transition ?? 'instant';
    const duration = link.duration ?? 200;
    const target = link.target === undefined ? undefined : `#${String(link.target)}`;

    switch (link.action) {
      case 'screen':
        if (target !== undefined && target !== session.screen) {
          this.comeFrom(transition, duration);
          this.under = undefined;
          session.go(target);
          this.enter(target);
        }
        break;
      case 'overlay':
        if (target !== undefined && target !== session.top) {
          const shown = this.captureShown();
          this.comeFrom(transition, duration, { under: true });

          if (session.overlays.length === 0 && shown?.canvas) {
            this.under = { canvas: shown.canvas, rect: shown.rect };
          }

          session.open(target);
          this.enter(target);
        }
        break;
      case 'close':
        if (session.overlays.length > 0) {
          this.comeFrom(transition, duration, { leaving: true });
          session.close();

          if (session.overlays.length === 0) {
            this.under = undefined;
          }

          this.enter(session.top);
        }
        break;
      case 'back':
        this.back(transition, duration);
        break;
      case 'page':
        // Another page of the project: Play closes on it
        if (link.target !== undefined) {
          const page = link.target;
          this.stop();
          this.board.openPage(page);
        }
        break;
      case 'variant':
        if (link.instance !== undefined && link.original !== undefined) {
          const instance = this.index.keyOf(link.instance);
          // Switched again when the answer failed: the press is not lost for good
          session.show(instance, link.original);
          this.showVariants();
        }
        break;
    }

    this.set({ canBack: session.canBack });
  }

  // The links as they are shown: those of the variants switched, else the board's
  private get index(): LinkIndex {
    return this.shownLinks ?? this.links;
  }

  // The variants switched drawn over the page, once the server says what they show; what is shown
  // stays as it is when it cannot
  private showVariants(): void {
    const session = this.session;

    if (!session) {
      return;
    }

    this.asked += 1;
    const asked = this.asked;

    void fetchVariants(session.switches).then((shown) => {
      if (!shown || asked !== this.asked || session !== this.session) {
        return;
      }

      const { bricks, names } = laidOver(shown);
      this.shownLinks = new LinkIndex(
        { links: shown.links, starts: this.links.data.starts },
        names,
      );
      this.board.lay(bricks);
      this.measureAgain(session.top);
    });
  }

  // The variants as the board has them again
  private forgetVariants(): void {
    this.asked += 1;

    if (this.shownLinks) {
      this.shownLinks = undefined;
      this.scrollers.clear();
      this.board.lay(NO_BRICKS);
    }
  }

  // What scrolls on a frame whose contents changed found again: each where it was, within its new
  // range, and a frame that was not there where its scroll starts
  private measureAgain(frame: string): void {
    const known = new Set([...this.scrollers.values()].flat().map(({ key }) => key));
    this.scrollers.clear();

    for (const scroller of this.scrollersOf(frame)) {
      if (known.has(scroller.key)) {
        this.scrollBy(scroller, 0, 0);
      } else {
        this.startScroll(scroller);
      }
    }
  }

  // The objects with a link of an event on a frame, where they are drawn
  private linkedOn(frame: string | undefined, event: PlayEvent): Linked[] {
    if (frame === undefined) {
      return [];
    }

    const linked: Linked[] = [];
    const clips = this.board.clips;

    for (const key of this.index.keys) {
      const link = this.index.at(key)?.[event];

      if (!isPlayable(link)) {
        continue;
      }

      const fields = this.board.fieldsOf(key);

      if (!fields || fields.hidden === true || !this.holds(frame, key)) {
        continue;
      }

      const slot = clips.slotFor(key, fields);
      const shift = clips.shiftOf(slot);
      const cut = clips.clipsOf(slot);
      linked.push({
        key,
        box: {
          minX: fields.x + shift.x,
          minY: fields.y + shift.y,
          maxX: fields.x + shift.x + fields.width,
          maxY: fields.y + shift.y + fields.height,
        },
        seen: (x, y) => seenThrough(cut, x, y),
        rank: fields.order,
      });
    }

    return linked;
  }

  // Whether a frame holds an object, at any depth, or is it
  private holds(frame: string, key: string): boolean {
    let at: string | undefined = key;

    for (let depth = 0; at !== undefined && depth < MOST_DEPTH; depth += 1) {
      if (at === frame) {
        return true;
      }

      at = this.board.frameOf(at);
    }

    return false;
  }

  // The frames of a frame that scroll, itself included, the deepest first
  private scrollersOf(frame: string): readonly Scroller[] {
    const held = this.chunksHeld();

    // What a frame holds may still be loading when Play shows it: told again with each chunk
    if (held !== this.scrollersHeld) {
      this.scrollers.clear();
      this.scrollersHeld = held;
    }

    const known = this.scrollers.get(frame);

    if (known) {
      return known;
    }

    const found: Scroller[] = [];
    const queue: { key: string; depth: number }[] = [{ key: frame, depth: 0 }];

    for (let read = 0; read < queue.length && read < MOST_FRAMES; read += 1) {
      const { key, depth } = queue[read] ?? { key: frame, depth: 0 };
      const fields = this.board.fieldsOf(key);

      if (!isFrame(fields)) {
        continue;
      }

      const children = this.board.childrenOf(key);
      const axes = parseMore(fields.layoutMore).scroll;

      if (axes !== undefined && fields.clip === true) {
        found.push({
          key,
          axes,
          range: scrollRange(axes, rectOf(fields), this.contentsOf(children)),
          depth,
        });
      }

      for (const child of children) {
        if (isFrame(this.board.fieldsOf(child))) {
          queue.push({ key: child, depth: depth + 1 });
        }
      }
    }

    found.sort((a, b) => b.depth - a.depth);
    const scrollers = found.length === 0 ? NO_SCROLLERS : found;
    this.scrollers.set(frame, scrollers);

    return scrollers;
  }

  // A number that changes with the chunks loaded
  private chunksHeld(): number {
    let held = 0;

    for (const { cx, cy } of this.board.hitSource.loadedChunks) {
      held = (held + Math.imul(cx + 1, 73_856_093) + Math.imul(cy + 1, 19_349_663)) | 0;
    }

    return held;
  }

  // The box of a frame's children, those that stay in place left out
  private contentsOf(children: readonly string[]): Rect | undefined {
    let box: Rect | undefined;

    for (const child of children) {
      const fields = this.board.fieldsOf(child);

      if (!fields || fields.hidden === true || parseMore(fields.layoutMore).stay === 'fixed') {
        continue;
      }

      const rect = rectOf(fields);
      box = box
        ? {
            minX: Math.min(box.minX, rect.minX),
            minY: Math.min(box.minY, rect.minY),
            maxX: Math.max(box.maxX, rect.maxX),
            maxY: Math.max(box.maxY, rect.maxY),
          }
        : rect;
    }

    return box;
  }

  // The frame that scrolls under a board point along an axis, the deepest; undefined for none
  private scrollerAt(x: number, y: number, along: 'x' | 'y' | 'any'): Scroller | undefined {
    const session = this.session;

    if (!session) {
      return undefined;
    }

    const clips = this.board.clips;

    return this.scrollersOf(session.top).find((scroller) => {
      if ((along === 'x' && scroller.range.x === 0) || (along === 'y' && scroller.range.y === 0)) {
        return false;
      }

      if (along === 'any' && scroller.range.x === 0 && scroller.range.y === 0) {
        return false;
      }

      const fields = this.board.fieldsOf(scroller.key);

      if (!fields) {
        return false;
      }

      const shift = clips.shiftOf(clips.slotFor(scroller.key, fields));
      const minX = fields.x + shift.x;
      const minY = fields.y + shift.y;

      return x >= minX && x <= minX + fields.width && y >= minY && y <= minY + fields.height;
    });
  }

  private scrollBy(scroller: Scroller, dx: number, dy: number): void {
    const clips = this.board.clips;
    const was = clips.scrollOf(scroller.key);
    const next = clampScroll({ x: was.x + dx, y: was.y + dy }, scroller.range);

    if (next.x !== was.x || next.y !== was.y) {
      this.scrolled.add(scroller.key);
      clips.scroll(scroller.key, next.x, next.y);
      this.board.requestFrame();
    }
  }

  // ---- The layer's input -----------------------------------------------------------------------

  private makeLayer(): HTMLCanvasElement {
    const layer = document.createElement('canvas');
    layer.className = 'play-layer';
    layer.tabIndex = 0;
    layer.setAttribute('aria-label', 'Play: press the screen; Escape closes');
    const boardPoint = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
      const bounds = layer.getBoundingClientRect();
      return screenToBoard(this.board.view(), this.board.viewport(), {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
    };

    layer.addEventListener('keydown', (event) => {
      // None for the window's shortcuts either: Alt+Left would go to the page before as well
      event.stopPropagation();

      if (event.key === 'Escape') {
        event.preventDefault();
        this.stop();
      } else if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowLeft')) {
        event.preventDefault();
        this.back();
      }
    });
    layer.addEventListener('pointerdown', (event) => {
      layer.setPointerCapture(event.pointerId);
      const at = boardPoint(event);
      this.pressed = {
        x: event.clientX,
        y: event.clientY,
        scroller: this.scrollerAt(at.x, at.y, 'any'),
        dragging: false,
      };
    });
    layer.addEventListener('pointermove', (event) => {
      const pressed = this.pressed;

      if (pressed?.scroller) {
        const dx = event.clientX - pressed.x;
        const dy = event.clientY - pressed.y;

        if (pressed.dragging || Math.hypot(dx, dy) > DRAG_PX) {
          pressed.dragging = true;
          const scale = this.board.view().scale;
          this.scrollBy(pressed.scroller, -dx / scale, -dy / scale);
          pressed.x = event.clientX;
          pressed.y = event.clientY;
        }

        return;
      }

      this.hover(boardPoint(event));
    });
    layer.addEventListener('pointerup', (event) => {
      const pressed = this.pressed;
      this.pressed = undefined;

      if (pressed?.dragging !== true) {
        this.press(boardPoint(event));
      }
    });
    layer.addEventListener('pointercancel', () => {
      this.pressed = undefined;
    });
    layer.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const at = boardPoint(event);
        const scale = this.board.view().scale;
        const across = event.shiftKey ? event.deltaY : event.deltaX;
        const down = event.shiftKey ? 0 : event.deltaY;
        const scroller = this.scrollerAt(at.x, at.y, Math.abs(across) > Math.abs(down) ? 'x' : 'y');

        if (scroller) {
          const lines = event.deltaMode === 1 ? 16 : 1;
          this.scrollBy(scroller, (across * lines) / scale, (down * lines) / scale);
        }
      },
      { passive: false },
    );

    return layer;
  }

  private press(at: { x: number; y: number }): void {
    const session = this.session;

    if (!session) {
      return;
    }

    const met = linkAt(this.linkedOn(session.top, 'press'), at.x, at.y);
    const link = met && this.index.at(met.key)?.press;

    if (link) {
      this.take(link);
      return;
    }

    // A press beside a frame opened over the screen closes it
    const placed = this.placed();
    const top = placed && this.boxOf(session.top);

    if (top && session.overlays.length > 0 && !inside(top, at)) {
      this.take({ brick: 0, event: 'press', action: 'close' });
      return;
    }

    this.flashUntil = performance.now() + FLASH_MS;
  }

  private hover(at: { x: number; y: number }): void {
    const met = linkAt(this.linkedOn(this.session?.top, 'hover'), at.x, at.y);

    if (met?.key === this.hovered) {
      return;
    }

    this.hovered = met?.key;
    const link = met && this.index.at(met.key)?.hover;

    if (link) {
      this.take(link);
    }
  }

  // ---- The links of the object selected --------------------------------------------------------

  private selectionChanged(): void {
    if (this.state.playing) {
      return;
    }

    const [one, ...others] = this.board.selected();
    const id = one !== undefined && others.length === 0 ? this.board.idOf(one) : undefined;
    const fields = one === undefined ? undefined : this.board.fieldsOf(one);

    if (id === undefined || !fields) {
      if (this.state.selected) {
        this.selectedShown = '';
        this.set({ selected: undefined });
      }

      this.showLines();
      return;
    }

    void this.load();
    const links = this.links.of(id);
    const page = this.board.page();
    const frames = (): { id: number; name: string }[] =>
      this.pageFrames(page.region)
        .map(({ key, fields: frame }) => ({
          id: Number(key.slice(1)),
          name: frame.name ?? firstLine(frame.text),
        }))
        .filter((frame) => frame.id !== id);
    const more = parseMore(fields.layoutMore);
    const inFrame = one !== undefined && this.board.frameOf(one) !== undefined;
    const selected: SelectedLinks = {
      id,
      press: links?.press,
      hover: links?.hover,
      frames,
      pages: this.board.pages(),
      frame: isFrame(fields) && (fields.parent ?? null) === null,
      first: this.links.startOf(page.id) === id,
      ...(isFrame(fields)
        ? { scroll: more.scroll ?? 'none', scrollX: more.scrollX ?? 0, scrollY: more.scrollY ?? 0 }
        : {}),
      ...(inFrame ? { stay: more.stay ?? 'none' } : {}),
      variants: this.choicesOf(id),
    };
    // Told only when what it shows differs: a drag changes the objects at every frame
    // (the frames are a function, which the signature leaves out)
    const signature = JSON.stringify(selected);

    if (signature !== this.selectedShown) {
      this.selectedShown = signature;
      this.set({ selected });
    }

    this.showLines();
  }

  // The variants the object selected may change: asked once for each object selected, on a page that
  // holds prefabs
  private choicesOf(id: number): readonly VariantChoice[] {
    if (this.choices?.id === id) {
      return this.choices.list;
    }

    if (!this.board.anyPrefab()) {
      return NO_CHOICES;
    }

    const asked = { id, list: NO_CHOICES };
    this.choices = asked;

    void fetchChoices(id).then((list) => {
      if (this.choices === asked && list.length > 0) {
        this.choices = { id, list };
        this.selectionChanged();
      }
    });

    return NO_CHOICES;
  }

  /**
   * setLink
   *
   * Args:    event: a press or the mouse over; link: the object selected's link for it, null for none
   * Purpose: written through the API, as one step of the history
   */
  setLink(event: PlayEvent, link: Link | null): void {
    const id = this.state.selected?.id;

    if (id === undefined) {
      return;
    }

    const was = this.links.of(id)?.[event];
    const before: Link | null = was ? linkOf(was) : null;
    const write = (value: Link | null): void => {
      putLinks(id, { [event]: value })
        .then(() => this.reload())
        .catch(() => this.reload());
    };

    write(link);
    this.board.record({
      undo: () => {
        write(before);
      },
      redo: () => {
        write(link);
      },
    });
  }

  /**
   * setFirst
   *
   * Args:    first: whether the frame selected is its page's first screen
   * Purpose: written through the API, as one step of the history
   */
  setFirst(first: boolean): void {
    const id = this.state.selected?.id;

    if (id === undefined) {
      return;
    }

    const page = this.board.page().id;
    const was = this.links.startOf(page) ?? null;
    const write = (brick: number | null): void => {
      putPlayStart(page, brick)
        .then(() => this.reload())
        .catch(() => this.reload());
    };

    write(first ? id : null);
    this.board.record({
      undo: () => {
        write(was);
      },
      redo: () => {
        write(first ? id : null);
      },
    });
  }

  /**
   * setScroll
   *
   * Args:    axes: how the frame selected scrolls in Play, null for not at all
   * Purpose: one step of the history; a frame that scrolls clips what it holds
   */
  setScroll(axes: ScrollAxes | null): void {
    this.reshape((more, fields) => ({
      more: { ...more, scroll: axes ?? undefined },
      clip: axes === null ? undefined : isFrame(fields) ? true : undefined,
    }));
  }

  /**
   * setScrollStart
   *
   * Args:    axis: 'x' or 'y'; value: where the frame selected's scroll starts along it, in board units
   * Purpose: one step of the history
   */
  setScrollStart(axis: 'x' | 'y', value: number): void {
    const start = Math.max(0, Math.min(32_000, Math.round(value)));
    this.reshape((more) => ({
      more: axis === 'x' ? { ...more, scrollX: start } : { ...more, scrollY: start },
    }));
  }

  /**
   * setStay
   *
   * Args:    stay: what the child selected does while its frame scrolls, null for scroll with it
   * Purpose: one step of the history
   */
  setStay(stay: Stay | null): void {
    this.reshape((more) => ({ more: { ...more, stay: stay ?? undefined } }));
  }

  // The object selected's layout settings changed, and its clip if asked, as one step
  private reshape(
    change: (
      more: ReturnType<typeof parseMore>,
      fields: BrickFields,
    ) => { more: ReturnType<typeof parseMore>; clip?: boolean | undefined },
  ): void {
    const [one, ...others] = this.board.selected();
    const fields = one === undefined ? undefined : this.board.fieldsOf(one);

    if (one === undefined || others.length > 0 || !fields || fields.locked) {
      return;
    }

    const next = change(parseMore(fields.layoutMore), fields);
    const layoutMore = formatMore(next.more);
    const clip = next.clip === true && fields.clip !== true;

    if (layoutMore === (fields.layoutMore ?? '') && !clip) {
      return;
    }

    this.board.apply([
      {
        op: 'update',
        id: one.startsWith('#') ? Number(one.slice(1)) : one,
        fields: { layoutMore, ...(clip ? { clip: true } : {}) },
      },
    ]);
  }

  // The line from the object selected to where its press leads, and the handle to drag onto a frame:
  // on nothing of a database, which is of no screen, and in Advanced alone, as Simplified is a plain whiteboard (docs/specs/variables-and-prefabs.md, item 34)
  private showLines(): void {
    const selected =
      this.state.playing || mode() === 'simplified' ? undefined : this.state.selected;
    const key = selected && `#${String(selected.id)}`;
    const fields = key === undefined ? undefined : this.board.fieldsOf(key);

    if (
      !selected ||
      key === undefined ||
      !fields ||
      fields.locked ||
      fields.definition !== undefined
    ) {
      if (this.linesShown !== '') {
        this.lines.replaceChildren();
        this.linesShown = '';
      }

      if (this.linesLoop !== undefined) {
        cancelAnimationFrame(this.linesLoop);
        this.linesLoop = undefined;
      }

      return;
    }

    const view = this.board.view();
    const viewport = this.board.viewport();
    const target = selected.press?.box && !selected.press.broken ? selected.press.box : undefined;
    const drag = this.dragging;
    const edge = boardToScreen(view, viewport, {
      x: fields.x + fields.width,
      y: fields.y + fields.height / 2,
    });
    // Clear of the handles around the east side (LINK_HANDLE_GAP_PX)
    const start = { x: edge.x + LINK_HANDLE_GAP_PX, y: edge.y };
    let end: { x: number; y: number } | undefined;

    if (drag) {
      end = { x: drag.x, y: drag.y };
    } else if (target) {
      end = boardToScreen(view, viewport, {
        x: target.x,
        y: target.y + Math.min(target.height / 2, 40),
      });
    }

    const shown = `${String(start.x)},${String(start.y)},${String(end?.x)},${String(end?.y)}`;

    if (shown !== this.linesShown) {
      this.linesShown = shown;
      const parts: SVGElement[] = [];

      // Cut to the board: a target on another page lies hundreds of millions of pixels away
      const d = end ? linkPath(start, end, viewport) : '';

      if (d !== '') {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        path.classList.add('play-line');
        parts.push(path);
      }

      const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      handle.setAttribute('cx', String(start.x));
      handle.setAttribute('cy', String(start.y));
      handle.setAttribute('r', '6');
      handle.classList.add('play-handle');
      handle.setAttribute('aria-label', 'Link: drag onto a screen');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = 'Drag onto a screen to link it';
      handle.append(title);
      handle.addEventListener('pointerdown', (event) => {
        this.dragHandle(event, key);
      });
      parts.push(handle);
      this.lines.replaceChildren(...parts);
    }

    // Followed as the view moves while it is shown
    this.linesLoop ??= requestAnimationFrame(() => {
      this.linesLoop = undefined;
      this.showLines();
    });
  }

  // The handle dragged: the press leads to the frame it is dropped on
  private dragHandle(event: PointerEvent, from: string): void {
    event.preventDefault();
    event.stopPropagation();
    const bounds = this.board.host.getBoundingClientRect();
    const local = (moved: PointerEvent): { x: number; y: number } => ({
      x: moved.clientX - bounds.left,
      y: moved.clientY - bounds.top,
    });
    this.dragging = { from, ...local(event) };

    const move = (moved: PointerEvent): void => {
      this.dragging = { from, ...local(moved) };
      this.showLines();
    };
    const up = (released: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.dragging = undefined;
      const at = screenToBoard(this.board.view(), this.board.viewport(), local(released));
      const frame = this.frameAt(at.x, at.y, from);
      const id = frame === undefined ? undefined : this.board.idOf(frame);

      if (id !== undefined) {
        this.setLink('press', {
          action: 'screen',
          target: id,
          transition: this.state.selected?.press?.transition,
          duration: this.state.selected?.press?.duration,
        });
      }

      this.linesShown = '';
      this.showLines();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // The outermost frame under a board point, not the one dragged from nor one holding it
  private frameAt(x: number, y: number, from: string): string | undefined {
    const source = this.board.hitSource;
    const met = frameInsideAt(source, x, y) ?? brickAt(source, x, y)?.key;
    let frame: string | undefined;

    for (let at = met, depth = 0; at !== undefined && depth < MOST_DEPTH; depth += 1) {
      if (isFrame(this.board.fieldsOf(at))) {
        frame = at;
      }

      at = this.board.frameOf(at);
    }

    return frame === undefined || frame === from || this.holds(frame, from) ? undefined : frame;
  }

  /** The layers taken away, with the engine. */
  dispose(): void {
    this.stop();
    this.stopObjects();
    this.stopMode();
    this.lines.remove();

    if (this.linesLoop !== undefined) {
      cancelAnimationFrame(this.linesLoop);
    }
  }
}

function isFrame(fields: BrickFields | undefined): fields is BrickFields {
  return fields?.shape === SHAPE_FRAME;
}

function rectOf(fields: BrickFields): Rect {
  return {
    minX: fields.x,
    minY: fields.y,
    maxX: fields.x + fields.width,
    maxY: fields.y + fields.height,
  };
}

function inside(rect: Rect, at: { x: number; y: number }): boolean {
  return at.x >= rect.minX && at.x <= rect.maxX && at.y >= rect.minY && at.y <= rect.maxY;
}

// A link as it is written, from one as it was read
function linkOf(link: PlayLink): Link {
  return {
    action: link.action,
    target: link.target,
    transition: link.transition,
    duration: link.duration,
    variant: link.variant,
  };
}
