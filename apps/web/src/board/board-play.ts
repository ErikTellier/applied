// Play and the links on the board (docs/specs/variables-and-prefabs.md, step 5, and
// docs/specs/one-simple-app.md, C). A Play shows its screens where it was started, in that frame's own
// box or on the whole display (play-stage.ts), and takes every press, wheel and key there, so nothing
// reaches the editor: it changes nothing of the board, and what it changes (the screen shown, the
// frames opened, the scrolls, the variants switched) is kept here in memory and forgotten as it stops.
// The scrolls and the variants, which the server tells (GET /v1/play/variants), are laid over the
// board only while a picture of a screen is drawn aside, so the rest of the board stays as it is.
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
import { frameCorners, seenThrough, type ClipTable } from './clips.js';
import type { Undoable } from './history.js';
import { brickAt, frameInsideAt, type HitSource } from './hit-test.js';
import {
  clampScroll,
  DEFAULT_DURATION,
  isPlayable,
  laidOver,
  LinkIndex,
  linkAt,
  NO_PLAY,
  PlaySession,
  scrollRange,
  type Link,
  type Linked,
  type PlayEvent,
  type PlayLink,
  type Transition,
} from './play.js';
import type { PlayStage, Shot } from './play-stage.js';
import { topFrames } from './top-frames.js';
import type { Rect } from './rect.js';

// How far a press moves before it scrolls rather than presses, in CSS pixels
const DRAG_PX = 5;
// The most frames below a screen read for those that scroll, and the deepest a link is looked for
const MOST_FRAMES = 2_000;
const MOST_DEPTH = 32;
// How long Escape is left alone once the display was given back: the key that gave it back is not to
// stop the Play as well
const LEFT_FULL_MS = 400;
// Narrower on the screen, a frame is too small to be pressed: its bar has no Play either (screens.ts)
const SMALLEST_PX = 90;
// Room kept around a screen brought into sight to be played, in CSS pixels
const SHOWN_MARGIN = 48;
const NO_CORNERS: readonly number[] = [0, 0, 0, 0];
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
  /** A part of the plane drawn aside, `width` pixels wide, `around` what lays a Play's own over it
   * (BoardRenderer.picture). */
  picture: (
    box: Rect,
    width: number,
    around?: (draw: () => void) => void,
  ) => { canvas: HTMLCanvasElement; settled: boolean } | undefined;
  /** Numbers that change with what the board holds, and with the chunks loaded. */
  revision: () => number;
  chunks: () => number;
  fieldsOf: (key: string) => BrickFields | undefined;
  childrenOf: (frame: string) => string[];
  frameOf: (key: string) => string | undefined;
  idOf: (key: string) => number | undefined;
  selected: () => readonly string[];
  select: (keys: string[]) => void;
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
 * Usage:  what the shell shows of Play: whether it runs, the frame it was started from, whether the
 *         whole display shows it, whether something was pressed since it started, whether Back leads
 *         somewhere; and the links of the object selected for the inspector (`selected`, undefined
 *         when no one saved object is selected).
 */
export interface PlayState {
  playing: boolean;
  home?: string | undefined;
  /** The element that covers the display, while one does: its buttons go in it. */
  full?: HTMLElement | undefined;
  moved: boolean;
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

// A frame of a screen that scrolls: its key, its box as it is drawn, how and how far, how deep it lies
interface Scroller {
  key: string;
  box: Rect;
  axes: ScrollAxes;
  range: { x: number; y: number };
  depth: number;
}

const NO_SCROLLERS: readonly Scroller[] = [];

/**
 * BoardPlay
 *
 * Usage:  made once by the engine; start(), restart(), setFull() and stop() Play; the shell reads
 *         `state` (subscribe, get); setLink() and setFirst() from the inspector; drawn() at each frame
 *         of the board; dispose() with the engine.
 */
export class BoardPlay {
  private state: PlayState = { playing: false, moved: false, canBack: false };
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
  private stage: PlayStage | undefined;
  // What draws it, fetched with the bars, outside the first script
  private Stage: typeof PlayStage | undefined;
  private before: { selected: string[]; page: number } | undefined;
  // The variants switched, laid over the board while a screen is drawn; undefined for none
  private laid: ReadonlyMap<string, BrickFields | null> | undefined;
  // How far each frame shown is scrolled: where it starts, or where the person left it
  private readonly scrolls = new Map<string, { x: number; y: number }>();
  // The frames that scroll on each screen drawn, and where they are, the deepest first
  private readonly scrollers = new Map<string, readonly Scroller[]>();
  // The same as the board says them, kept until it changes: a frame of 10 000 objects scrolled is
  // measured once, not at every turn of the wheel
  private readonly measured = new Map<string, readonly Scroller[]>();
  // What the board held when the screens were last drawn
  private revision = -1;
  // When the display was last given back
  private leftFullAt = Number.NEGATIVE_INFINITY;
  // The page's frames, and the chunks they were read from
  private frames = { chunks: -1, keys: [] as readonly string[] };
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
      // Which frames are screens may have changed with them
      this.set({});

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
   * Args:    screen: the frame to play; the one selected (the outermost holding the object selected)
   *          when left out, else the page's first screen, else its first frame
   * Purpose: it plays in its own box, brought into sight when it is not; nothing on a page without a
   *          frame
   */
  start(screen = this.selectedScreen()): void {
    if (!this.Stage) {
      this.ready().then(
        () => {
          this.start(screen);
        },
        () => undefined,
      );
      return;
    }

    if (this.state.playing) {
      if (screen === undefined || screen === this.state.home) {
        return;
      }

      this.stop();
    }

    if (screen !== undefined) {
      this.begin(screen);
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

  /** What draws a Play fetched, so that the next start is at once. */
  async ready(): Promise<void> {
    this.Stage ??= (await import('./play-stage.js')).PlayStage;
  }

  private begin(home: string): void {
    const box = this.boxOf(home);
    const { Stage } = this;

    if (!box || !Stage) {
      return;
    }

    this.before = { selected: [...this.board.selected()], page: this.board.page().id };
    this.board.select([]);
    this.bring(box);
    this.session = new PlaySession(home);
    this.scrolls.clear();
    this.scrollers.clear();
    this.revision = this.board.revision();
    this.measured.clear();
    this.stage = new Stage(
      {
        host: this.board.host,
        view: this.board.view,
        viewport: this.board.viewport,
        shown: () => ({
          screen: this.session?.screen ?? home,
          overlays: this.session?.overlays ?? [],
        }),
        boxOf: (key) => this.boxOf(key),
        cornersOf: (key) => {
          const fields = this.board.fieldsOf(key);
          return fields ? frameCorners(fields) : NO_CORNERS;
        },
        shoot: (key, width) => this.shoot(key, width),
      },
      home,
    );
    this.listen(this.stage.canvas);
    window.addEventListener('pointerdown', this.pressedOutside, { capture: true });
    document.addEventListener('fullscreenchange', this.displayChanged);
    window.addEventListener('resize', this.resized);
    this.lines.replaceChildren();
    this.linesShown = '';
    this.set({ playing: true, home, moved: false, canBack: false, selected: undefined });
    this.stage.follow();
    this.stage.canvas.focus({ preventScroll: true });
  }

  // A frame out of sight, or too small there to be pressed (its bar has no Play either, the key plays
  // it), put in the view's middle, whole
  private bring({ minX, minY, maxX, maxY }: Rect): void {
    const viewport = this.board.viewport();
    const view = this.board.view();
    const a = boardToScreen(view, viewport, { x: minX, y: minY });
    const b = boardToScreen(view, viewport, { x: maxX, y: maxY });

    // One as large as the window is played where it is: it was zoomed in on
    if (
      a.x < viewport.width &&
      a.y < viewport.height &&
      b.x > 0 &&
      b.y > 0 &&
      b.x - a.x >= SMALLEST_PX
    ) {
      return;
    }

    this.board.setView({
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      scale: Math.min(
        1,
        (viewport.width - 2 * SHOWN_MARGIN) / (maxX - minX),
        (viewport.height - 2 * SHOWN_MARGIN) / (maxY - minY),
      ),
    });
  }

  /**
   * stop
   *
   * Purpose: Play closed: its scrolls and its variants forgotten, the drawing seen again, the selection
   *          as it was
   */
  stop(): void {
    const { before, stage } = this;

    if (!this.state.playing || !before) {
      return;
    }

    window.removeEventListener('pointerdown', this.pressedOutside, { capture: true });
    document.removeEventListener('fullscreenchange', this.displayChanged);
    window.removeEventListener('resize', this.resized);
    stage?.dispose();
    this.stage = undefined;
    this.session = undefined;
    this.forgetVariants();
    this.scrolls.clear();
    this.set({ playing: false, home: undefined, full: undefined, moved: false, canBack: false });

    if (this.board.page().id === before.page) {
      this.board.select(before.selected);
    }

    this.selectionChanged();
    this.board.focusBoard();
  }

  /** Start again: the screen as it is drawn, nothing opened over it, its scrolls where they start. */
  restart(): void {
    const { session, stage } = this;

    if (!session || !stage) {
      return;
    }

    this.forgetVariants();
    this.scrolls.clear();
    session.restart();
    stage.change('instant', 0);
    stage.stale();
    this.set({ canBack: false, moved: false });
  }

  /** Back: the frame opened last closed, else the screen before. */
  back(transition: Transition = 'instant', duration = 0): void {
    const session = this.session;

    if (session?.canBack) {
      this.stage?.change(transition, duration);
      session.back();
      this.set({ canBack: session.canBack });
    }
  }

  /**
   * setFull
   *
   * Args:    full: whether the whole display shows the Play, or its frame on the board
   * Purpose: the Play goes on from where it is
   */
  setFull(full: boolean): void {
    const { stage } = this;

    if (!stage || full === (stage.full !== undefined)) {
      return;
    }

    if (!full) {
      this.leftFullAt = performance.now();
    }

    stage.setFull(full);
    this.set({ full: stage.full });
  }

  /** The keyboard given back to the screen, after a menu had it. */
  focus(): void {
    this.stage?.canvas.focus({ preventScroll: true });
  }

  /**
   * drawn
   *
   * Purpose: a frame of the board was drawn: the Play follows the view, and its screens are drawn again
   *          when the board changed under them (an agent's edit, a chunk loaded)
   */
  drawn(): void {
    const { stage } = this;

    if (!stage) {
      return;
    }

    const revision = this.board.revision();

    if (revision !== this.revision) {
      this.revision = revision;
      this.measured.clear();
      stage.stale();
    }

    stage.follow();
  }

  // The display given back by the browser itself (Escape, F11)
  private readonly displayChanged = (): void => {
    if (!document.fullscreenElement) {
      this.setFull(false);
    }

    this.stage?.request();
  };

  private readonly resized = (): void => {
    this.stage?.request();
  };

  // A press on the board, outside the screen: the drawing is back. The buttons and the panels are not
  // the board
  private readonly pressedOutside = (event: PointerEvent): void => {
    const { target } = event;

    if (
      event.button === 0 &&
      target instanceof Node &&
      target !== this.stage?.canvas &&
      this.board.host.contains(target)
    ) {
      this.stop();
    }
  };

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

  /**
   * pageFrames
   *
   * Args:    region: a page's
   * Returns: its frames in no frame that are not hidden, by key, from the top left
   */
  pageFrames(region = this.board.page().region): { key: string; fields: BrickFields }[] {
    const chunks = this.board.chunks();

    if (chunks !== this.frames.chunks) {
      this.frames = { chunks, keys: topFrames(this.board.hitSource.loadedChunks) };
    }

    const found = new Map<string, BrickFields>();
    const add = (key: string): void => {
      const fields = this.board.fieldsOf(key);

      if (
        isFrame(fields) &&
        fields.hidden !== true &&
        (fields.parent ?? null) === null &&
        insideAt(fields.x, fields.y) === region
      ) {
        const id = this.board.idOf(key);
        found.set(id === undefined ? key : `#${String(id)}`, fields);
      }
    };
    this.frames.keys.forEach(add);

    for (const brick of this.board.hitSource.all) {
      if (brick.fields?.shape === SHAPE_FRAME) {
        add(brick.key);
      }
    }

    return [...found]
      .map(([key, fields]) => ({ key, fields }))
      .sort((a, b) => a.fields.y - b.fields.y || a.fields.x - b.fields.x);
  }

  /** The links as they were last read: another object once read again. */
  get currentLinks(): LinkIndex {
    return this.links;
  }

  /** The links as the board has them, read once the first is asked for. */
  get boardLinks(): LinkIndex {
    void this.load();
    return this.links;
  }

  /**
   * screenOf
   *
   * Args:    key: an object's
   * Returns: the outermost frame that holds it, by its id when it has one; undefined for none
   */
  screenOf(key: string): string | undefined {
    let screen: string | undefined;

    for (let at = this.board.frameOf(key), depth = 0; at && depth < MOST_DEPTH; depth += 1) {
      screen = at;
      at = this.board.frameOf(at);
    }

    const id = screen === undefined ? undefined : this.board.idOf(screen);
    return id === undefined ? screen : `#${String(id)}`;
  }

  /**
   * boxOf
   *
   * Args:    key: a frame's
   * Returns: its box: where the board holds it, else where a link says it is, its chunk not read yet
   */
  boxOf(key: string): Rect | undefined {
    const fields = this.board.fieldsOf(key);

    if (fields) {
      return rectOf(fields);
    }

    const id = Number(key.slice(1));
    const box = this.links.data.links.find((one) => one.target === id && one.box)?.box;

    return box && { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
  }

  /**
   * drawing
   *
   * Args:    key: a frame's; scale: pixels a board unit
   * Returns: it as the board draws it, whatever a Play shows, with its links where they are; undefined
   *          before the board is shown, or for a frame nothing knows
   */
  drawing(key: string, scale: number): (Shot & { box: Rect }) | undefined {
    const box = this.boxOf(key);
    const picture = box && this.board.picture(box, Math.round((box.maxX - box.minX) * scale));

    return (
      picture && {
        ...picture,
        box,
        settled: picture.settled && this.board.fieldsOf(key) !== undefined,
        press: this.linkedOn(this.links, key, 'press'),
        hover: this.linkedOn(this.links, key, 'hover'),
      }
    );
  }

  // A screen of the Play drawn aside, its scrolls and its variants laid over the board for that long
  private shoot(key: string, width: number): Shot | undefined {
    const box = this.boxOf(key);

    if (!box) {
      return undefined;
    }

    if (this.board.revision() !== this.revision) {
      this.measured.clear();
    }

    const { clips } = this.board;
    let press: readonly Linked[] = [];
    let hover: readonly Linked[] = [];
    const picture = this.board.picture(box, width, (draw) => {
      if (this.laid) {
        this.board.lay(this.laid);
      }

      try {
        const scrollers = this.measured.get(key) ?? this.scrollersOf(key);
        this.measured.set(key, scrollers);

        for (const { key: frame, range } of scrollers) {
          const more = parseMore(this.board.fieldsOf(frame)?.layoutMore);
          const wanted = this.scrolls.get(frame) ?? { x: more.scrollX ?? 0, y: more.scrollY ?? 0 };
          const { x, y } = clampScroll(wanted, range);
          clips.scroll(frame, x, y);
        }

        // Where each is drawn, once every scroll is set: one within another moves with it
        this.scrollers.set(
          key,
          scrollers.map((scroller) => ({ ...scroller, box: this.drawnBox(scroller.key) })),
        );
        draw();
        press = this.linkedOn(this.index, key, 'press');
        hover = this.linkedOn(this.index, key, 'hover');
      } finally {
        clips.unscroll();

        if (this.laid) {
          this.board.lay(NO_BRICKS);
        }
      }
    });
    // What was laid and taken away is no change of the board
    this.revision = this.board.revision();

    return picture && { ...picture, press, hover };
  }

  // Where a brick is drawn: its box, moved by the frames that scroll
  private drawnBox(key: string): Rect {
    const fields = this.board.fieldsOf(key);

    if (!fields) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }

    const { clips } = this.board;
    const shift = clips.shiftOf(clips.slotFor(key, fields));
    const box = rectOf(fields);

    return {
      minX: box.minX + shift.x,
      minY: box.minY + shift.y,
      maxX: box.maxX + shift.x,
      maxY: box.maxY + shift.y,
    };
  }

  // ---- Links taken -----------------------------------------------------------------------------

  // A link taken
  private take(link: PlayLink): void {
    const { session, stage } = this;

    if (!session || !stage || !isPlayable(link)) {
      return;
    }

    const transition = link.transition ?? 'instant';
    const duration = link.duration ?? DEFAULT_DURATION;
    const target = link.target === undefined ? undefined : `#${String(link.target)}`;

    switch (link.action) {
      case 'screen':
        if (target !== undefined && (target !== session.screen || session.overlays.length > 0)) {
          stage.change(transition, duration);
          session.go(target);
        }
        break;
      case 'overlay':
        if (target !== undefined && target !== session.top) {
          stage.change(transition, duration);
          session.open(target);
        }
        break;
      case 'close':
        if (session.overlays.length > 0) {
          stage.change(transition, duration);
          session.close();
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
          return;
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

    this.set({ canBack: session.canBack, moved: true });
  }

  // The links as they are shown: those of the variants switched, else the board's
  private get index(): LinkIndex {
    return this.shownLinks ?? this.links;
  }

  // The variants switched shown on the screens, once the server says what they are; what is shown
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
      this.laid = bricks;
      this.measured.clear();
      this.stage?.stale();
    });
  }

  // The variants as the board has them again
  private forgetVariants(): void {
    this.asked += 1;
    this.shownLinks = undefined;
    this.laid = undefined;
  }

  // The objects of a frame with a link of an event, where they are drawn, the topmost last
  private linkedOn(index: LinkIndex, frame: string, event: PlayEvent): Linked[] {
    const linked: Linked[] = [];
    const clips = this.board.clips;

    for (const key of index.keys) {
      if (!isPlayable(index.at(key)?.[event])) {
        continue;
      }

      const fields = this.board.fieldsOf(key);

      if (!fields || fields.hidden === true || !this.holds(frame, key)) {
        continue;
      }

      const cut = [...clips.clipsOf(clips.slotFor(key, fields))];
      linked.push({
        key,
        box: this.drawnBox(key),
        seen: (x, y) => seenThrough(cut, x, y),
        rank: fields.order,
      });
    }

    return linked.sort((a, b) => a.rank - b.rank);
  }

  // Whether a frame holds an object, at any depth, or is it
  private holds(frame: string, key: string): boolean {
    const id = this.board.idOf(frame);
    let at: string | undefined = key;

    for (let depth = 0; at !== undefined && depth < MOST_DEPTH; depth += 1) {
      if (at === frame || (id !== undefined && this.board.idOf(at) === id)) {
        return true;
      }

      at = this.board.frameOf(at);
    }

    return false;
  }

  // The frames of a frame that scroll, itself included, the deepest first
  private scrollersOf(frame: string): readonly Scroller[] {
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
        const box = rectOf(fields);
        found.push({
          key,
          box,
          axes,
          range: scrollRange(axes, box, this.contentsOf(children)),
          depth,
        });
      }

      for (const child of children) {
        if (isFrame(this.board.fieldsOf(child))) {
          queue.push({ key: child, depth: depth + 1 });
        }
      }
    }

    return found.length === 0 ? NO_SCROLLERS : found.sort((a, b) => b.depth - a.depth);
  }

  /**
   * nameOf
   *
   * Args:    key: a frame's
   * Returns: the name it is called by: its own, else its title's first line
   */
  nameOf(key: string): string {
    const fields = this.board.fieldsOf(key);
    return fields?.name ?? (firstLine(fields?.text ?? '') || 'Screen');
  }

  /**
   * lost
   *
   * Args:    key: a screen's
   * Returns: what it uses that a downloaded page does not carry: a frame that scrolls, an object that
   *          changes a variant
   */
  lost(key: string): { scroll: boolean; variant: boolean } {
    return {
      scroll: this.scrollersOf(key).some(({ range }) => range.x > 0 || range.y > 0),
      variant: [...this.links.keys].some(
        (one) =>
          (this.links.at(one)?.press?.action === 'variant' ||
            this.links.at(one)?.hover?.action === 'variant') &&
          this.holds(key, one),
      ),
    };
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
    const top = this.session?.top;

    return (top === undefined ? NO_SCROLLERS : (this.scrollers.get(top) ?? NO_SCROLLERS)).find(
      ({ box, range }) =>
        (along === 'x' ? range.x > 0 : along === 'y' ? range.y > 0 : range.x > 0 || range.y > 0) &&
        inside(box, { x, y }),
    );
  }

  private scrollBy({ key, range }: Scroller, dx: number, dy: number): void {
    const more = parseMore(this.board.fieldsOf(key)?.layoutMore);
    const was = clampScroll(
      this.scrolls.get(key) ?? { x: more.scrollX ?? 0, y: more.scrollY ?? 0 },
      range,
    );
    const next = clampScroll({ x: was.x + dx, y: was.y + dy }, range);

    if (next.x !== was.x || next.y !== was.y) {
      this.scrolls.set(key, next);
      this.stage?.stale(this.session?.top);
      this.set({ moved: true });
    }
  }

  // ---- The input on the screen -----------------------------------------------------------------

  private listen(layer: HTMLCanvasElement): void {
    layer.addEventListener('keydown', (event) => {
      // None for the window's shortcuts either: Alt+Left would go to the page before as well
      event.stopPropagation();

      if (event.key === 'Escape') {
        event.preventDefault();

        if (this.stage?.full) {
          this.setFull(false);
        } else if (performance.now() - this.leftFullAt > LEFT_FULL_MS) {
          this.stop();
        }
      } else if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowLeft')) {
        event.preventDefault();
        this.back();
      } else if (event.ctrlKey && event.altKey && event.code === 'KeyP') {
        event.preventDefault();
        this.stop();
      }
    });
    layer.addEventListener('pointerdown', (event) => {
      // The other buttons move the board, as beside the screen
      if (event.button !== 0) {
        this.passOn(event);
        return;
      }

      const at = this.stage?.boardPoint(event.clientX, event.clientY);
      layer.setPointerCapture(event.pointerId);
      this.pressed = {
        x: event.clientX,
        y: event.clientY,
        scroller: at && this.scrollerAt(at.x, at.y, 'any'),
        dragging: false,
      };
    });
    layer.addEventListener('pointermove', (event) => {
      const { pressed } = this;
      const at = this.stage?.boardPoint(event.clientX, event.clientY);

      if (!at) {
        return;
      }

      if (pressed?.scroller) {
        const dx = event.clientX - pressed.x;
        const dy = event.clientY - pressed.y;

        if (pressed.dragging || Math.hypot(dx, dy) > DRAG_PX) {
          pressed.dragging = true;
          this.scrollBy(pressed.scroller, -dx / at.scale, -dy / at.scale);
          pressed.x = event.clientX;
          pressed.y = event.clientY;
        }

        return;
      }

      layer.style.cursor = linkAt(this.stage?.topShot?.press ?? [], at.x, at.y) ? 'pointer' : '';
      this.hover(at);
    });
    layer.addEventListener('pointerup', (event) => {
      const { pressed } = this;
      this.pressed = undefined;

      if (pressed && !pressed.dragging) {
        this.press(this.stage?.boardPoint(event.clientX, event.clientY));
      }
    });
    layer.addEventListener('pointercancel', () => {
      this.pressed = undefined;
    });
    layer.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const at = this.stage?.boardPoint(event.clientX, event.clientY);
        const across = event.shiftKey ? event.deltaY : event.deltaX;
        const down = event.shiftKey ? 0 : event.deltaY;
        const scroller =
          at &&
          !event.ctrlKey &&
          this.scrollerAt(at.x, at.y, Math.abs(across) > Math.abs(down) ? 'x' : 'y');

        if (scroller) {
          const lines = event.deltaMode === 1 ? 16 : 1;
          this.scrollBy(scroller, (across * lines) / at.scale, (down * lines) / at.scale);
        } else if (!this.stage?.full) {
          this.passOn(event);
        }
      },
      { passive: false },
    );
  }

  // An event the screen does not take given to the board under it: its view moves
  private passOn(event: PointerEvent | WheelEvent): void {
    const board = this.board.host.querySelector('canvas:not(.play-layer)');
    board?.dispatchEvent(
      event instanceof WheelEvent
        ? new WheelEvent(event.type, event)
        : new PointerEvent(event.type, event),
    );
  }

  private press(at: { x: number; y: number; inside: boolean } | undefined): void {
    const { session, stage } = this;

    if (!session || !stage || !at) {
      return;
    }

    const met = at.inside ? linkAt(stage.topShot?.press ?? [], at.x, at.y) : undefined;
    const link = met && this.index.at(met.key)?.press;

    if (link) {
      this.take(link);
    } else if (!at.inside && session.overlays.length > 0) {
      // A press beside a frame opened over the screen closes it
      this.take({ brick: 0, event: 'press', action: 'close' });
    } else {
      stage.flash();
    }
  }

  private hover(at: { x: number; y: number; inside: boolean }): void {
    const met = at.inside ? linkAt(this.stage?.topShot?.hover ?? [], at.x, at.y) : undefined;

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
   * Args:    first: whether the frame is its page's first screen; id: a frame's, the one selected when
   *          left out
   * Purpose: written through the API, as one step of the history
   */
  setFirst(first: boolean, id = this.state.selected?.id): void {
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
