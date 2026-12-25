// The frames of a page and which of them are screens (docs/specs/one-simple-app.md, C), read from what
// the board holds and followed by the bars above them (ui/screens/screen-bars.tsx): which screens are in
// sight, whose bar shows everything, and where each stands. Read again only after a frame of the board,
// which is drawn only when something changed, and only for what did.
import { FRAME_TITLE_GAP } from '@applied/contracts/brick';
import type { BoardPlay, PlayHost } from './board-play.js';
import { firstLine } from './first-line.js';
import { FRAME_LINE_PX, lineWidth } from './overlay-geometry.js';
import type { LinkIndex } from './play.js';
import type { Rect } from './rect.js';
import {
  barPlace,
  barred,
  isDeviceSize,
  leadsOn,
  nearest,
  screenUnder,
  type BarPlace,
  type BarRoom,
} from './screens.js';
import { textSizeOf, titleGrowth } from './text-layout.js';

/**
 * ScreensHost
 *
 * Usage:  what the bars and their menus ask of the engine, besides what Play does.
 */
export interface ScreensHost extends PlayHost {
  /** The object whose text is being written, and that text closed. */
  editing: () => string | undefined;
  closeText: () => void;
  /** Whether every brick of the page shown is there. */
  pageLoaded: () => boolean;
  /** Every font loaded. */
  fonts: () => Promise<unknown>;
  /** The colour behind the board while the graphics card draws the texts, the frames' titles with
   * them: a bar's name then hides its own by it. Undefined while the browser does, which hides them. */
  ground: () => number | undefined;
  /** The key the board holds an object by now. */
  keyNow: (key: string) => string;
  /** Called after each frame of the board drawn, from the next one on; gives what stops it. */
  follow: (drawn: () => void) => () => void;
  /** A message under the board. */
  notice: (text: string) => void;
  /** The page's address with an object to open it on. */
  addressOf: (id: number) => string;
  /** A frame selected, and copied beside itself. */
  duplicate: (key: string) => void;
}

/** A screen of the page: its frame's key, its name and its box. */
export interface PageScreen {
  key: string;
  name: string;
  box: Rect;
  /** The frame's title as the board draws it, and its size, an index in TEXT_SIZES. */
  title: string;
  titleSize: number;
}

/**
 * ScreenBar
 *
 * Usage:  a bar to show: its screen, what it has room for, whether everything shows (its screen under
 *         the pointer, chosen or playing), whether it is chosen and whether it plays.
 */
export interface ScreenBar {
  key: string;
  name: string;
  /** The frame's title, which the bar hides where the graphics card draws it. */
  title: string;
  room: BarRoom;
  open: boolean;
  chosen: boolean;
  playing: boolean;
}

// A bar's place, and its frame's height on the screen
interface Placed {
  key: string;
  place: BarPlace;
  height: number;
  title: string;
  titleSize: number;
}

const NO_BARS: readonly ScreenBar[] = [];

/**
 * ScreenList
 *
 * Usage:  made with the bars, outside the first script: it follows each frame of the board drawn; the bars
 *         read `get` (subscribe) and give their elements to attach(), placed here; dispose() with them.
 */
export class ScreenList {
  private bars = NO_BARS;
  private shown = '';
  private readonly listeners = new Set<() => void>();
  private readonly elements = new Map<string, HTMLElement>();
  private placed: Placed[] = [];
  private screens: readonly PageScreen[] = [];
  // What the bars were last made from
  private revision = -1;
  private region = -1;
  private links: LinkIndex | undefined;
  private view = { centerX: NaN, centerY: NaN, scale: NaN, width: 0, height: 0 };
  private chosen: string | undefined;
  private home: string | undefined;
  private edited: string | undefined;
  private ground: number | undefined;
  private hovered: string | undefined;
  private held: string | undefined;
  // The titles the bars stand for, hidden while they do
  private readonly titles = new CSSStyleSheet();
  private readonly area: HTMLElement;
  private readonly stopPlay: () => void;
  private readonly stopDrawn: () => void;

  constructor(
    readonly board: ScreensHost,
    readonly play: BoardPlay,
  ) {
    this.area = board.host.parentElement ?? board.host;
    this.area.addEventListener('pointermove', this.moved, { passive: true });
    this.area.addEventListener('pointerleave', this.left);
    document.adoptedStyleSheets.push(this.titles);
    this.stopPlay = play.subscribe(() => {
      this.drawn();
    });
    void play.ready();
    this.stopDrawn = board.follow(() => {
      this.drawn();
    });
  }

  readonly get = (): readonly ScreenBar[] => this.bars;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Every screen of the page, from the top left. */
  get all(): readonly PageScreen[] {
    this.read();
    return this.screens;
  }

  /**
   * attach
   *
   * Args:    key: a bar's screen; element: the bar, null once it goes
   * Purpose: it is moved with its frame from now on
   */
  attach(key: string, element: HTMLElement | null): void {
    if (element) {
      this.elements.set(key, element);
      this.put();
    } else {
      this.elements.delete(key);
    }
  }

  /**
   * hold
   *
   * Args:    key: the screen whose bar stays whole wherever the pointer goes: its menu is open;
   *          undefined for none
   */
  hold(key: string | undefined): void {
    this.held = key;
    this.tell();
  }

  /**
   * drawn
   *
   * Purpose: a frame of the board was drawn, or a Play changed: the bars follow what changed, and
   *          nothing is done when nothing did
   */
  drawn(): void {
    const read = this.read();
    const view = this.board.view();
    const viewport = this.board.viewport();
    const was = this.view;
    const [selected, ...others] = this.board.selected();
    const chosen =
      selected === undefined || others.length > 0
        ? undefined
        : (this.play.screenOf(selected) ?? this.named(selected));
    const { home } = this.play.get();
    const edited = this.board.editing();
    const ground = this.board.ground();

    if (ground !== this.ground) {
      this.ground = ground;
      this.area.style.setProperty(
        '--screen-ground',
        ground === undefined ? 'transparent' : `#${ground.toString(16).padStart(6, '0')}`,
      );
    }

    const moved =
      was.centerX !== view.centerX ||
      was.centerY !== view.centerY ||
      was.scale !== view.scale ||
      was.width !== viewport.width ||
      was.height !== viewport.height;

    if (!read && !moved && chosen === this.chosen && home === this.home && edited === this.edited) {
      return;
    }

    this.chosen = chosen;
    this.home = home;
    this.edited = edited;

    if (read || moved) {
      this.view = { ...view, ...viewport };
      const shown = nearest(
        this.screens.filter(({ box }) => barPlace(box, view, viewport) !== undefined),
        view,
      );
      barred.frames = shown.map(({ box }) => box);
      this.placed = shown.flatMap(({ key, box, title, titleSize }) => {
        const place = barPlace(box, view, viewport);
        const height = (box.maxY - box.minY) * view.scale;
        return place ? [{ key, place, height, title, titleSize }] : [];
      });
      this.put();
    }

    this.tell();
  }

  /** The listeners and the style sheet taken away, with the bars. */
  dispose(): void {
    barred.frames = [];
    this.stopDrawn();
    this.stopPlay();
    this.area.removeEventListener('pointermove', this.moved);
    this.area.removeEventListener('pointerleave', this.left);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== this.titles,
    );
  }

  private named(key: string): string {
    const id = this.board.idOf(key);
    return id === undefined ? key : `#${String(id)}`;
  }

  // The page's screens read again when the board, the page or the links changed; whether they were
  private read(): boolean {
    const revision = this.board.revision();
    const { region } = this.board.page();

    if (
      revision === this.revision &&
      region === this.region &&
      this.links !== undefined &&
      this.links === this.play.currentLinks
    ) {
      return false;
    }

    this.revision = revision;
    this.region = region;
    const frames = this.play.pageFrames(region);

    // The links are asked for by the first page that has a frame
    if (frames.length === 0) {
      this.links = this.play.currentLinks;
      const had = this.screens.length > 0;
      this.screens = [];
      return had;
    }

    const links = this.play.boardLinks;
    this.links = links;
    const leading = new Set<string>();

    for (const key of links.keys) {
      const { press, hover } = links.at(key) ?? {};

      if (leadsOn(press) || leadsOn(hover)) {
        leading.add(this.play.screenOf(key) ?? key);
      }
    }

    this.screens = frames
      .filter(({ key, fields }) => isDeviceSize(fields.width, fields.height) || leading.has(key))
      .map(({ key, fields }) => ({
        key,
        name: this.play.nameOf(key),
        title: firstLine(fields.text),
        titleSize: fields.textSize,
        box: {
          minX: fields.x,
          minY: fields.y,
          maxX: fields.x + fields.width,
          maxY: fields.y + fields.height,
        },
      }));

    return true;
  }

  private readonly moved = (event: PointerEvent): void => {
    if (this.placed.length === 0) {
      return;
    }

    const bounds = this.board.host.getBoundingClientRect();
    const under = screenUnder(this.placed, event.clientX - bounds.left, event.clientY - bounds.top);
    this.point(under?.key);
  };

  private readonly left = (): void => {
    this.point(undefined);
  };

  private point(key: string | undefined): void {
    if (key !== this.hovered) {
      this.hovered = key;
      this.tell();
    }
  }

  // The bars put where they stand
  private put(): void {
    const { scale } = this.view;
    const ratio = window.devicePixelRatio;
    const gap = Math.round(FRAME_TITLE_GAP * scale * ratio) / ratio;
    const outline = lineWidth(FRAME_LINE_PX, ratio) / ratio;

    for (const { key, place, titleSize } of this.placed) {
      const element = this.elements.get(key);

      if (element) {
        // On the screen's own pixels, where its words are sharp, as the frame's outline is
        const left = Math.round(place.left * ratio) / ratio;
        const top = Math.round(place.top * ratio) / ratio;
        element.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
        element.style.width = `${String(Math.round(place.width))}px`;
        // Its frame's title, as large as the board draws it now and as far above the frame
        const size = textSizeOf(titleSize) * titleGrowth(titleSize, scale) * scale;
        element.style.setProperty('--title-size', `${String(size)}px`);
        element.style.setProperty('--outline', `${String(outline)}px`);
        element.style.setProperty('--title-gap', `${String(gap)}px`);
      }
    }
  }

  // The bars told when what they show differs: a view that moves only moves them
  private tell(): void {
    const names = new Map(this.screens.map(({ key, name }) => [key, name]));
    const { edited } = this;
    const bars = this.placed
      // Its title is being written, on the board
      .filter(({ key }) => edited === undefined || this.named(edited) !== key)
      .map(({ key, place, title }) => ({
        key,
        title,
        name: names.get(key) ?? '',
        room: place.room,
        open: [this.hovered, this.held, this.chosen, this.home].includes(key),
        chosen: key === this.chosen,
        playing: key === this.home,
      }));
    const shown = JSON.stringify(bars);

    if (shown === this.shown) {
      return;
    }

    this.shown = shown;
    this.bars = bars;
    this.titles.replaceSync(
      bars.length === 0
        ? ''
        : `${bars
            .flatMap(({ key }) => [key, this.board.keyNow(key)])
            .map((key) => `.brick-title[data-key="${CSS.escape(key)}"]`)
            .join()}{visibility:hidden}`,
    );

    for (const listener of this.listeners) {
      listener();
    }
  }
}
