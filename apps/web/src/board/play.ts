// Playing the screens (docs/specs/variables-and-prefabs.md, step 5), apart from PixiJS and the DOM so
// it is unit tested without a GPU: the links as the server gives them, the session of a Play (the
// screen shown, the screens before it for Back, the frames opened over it), how far a frame may
// scroll, where a frame opened over another lies, what a transition shows at each moment, which link a
// press meets, and the variants switched with what they lay over the page. Nothing here is sent
// anywhere: a Play changes nothing of the board.
import type { BrickFields } from '@applied/contracts/change';
import type { ScrollAxes } from '@applied/contracts/layout-more';
import type { Rect } from './rect.js';

/** What a link does (the server's `brick_action`): "variant" changes the prefab's copy holding it. */
export type PlayAction = 'screen' | 'overlay' | 'close' | 'back' | 'variant' | 'page';

/** The actions, in the order the inspector lists them. */
export const PLAY_ACTIONS: readonly PlayAction[] = [
  'screen',
  'overlay',
  'close',
  'back',
  'variant',
  'page',
];

/** How a screen comes: at once, by a fade, or by a slide from a side (the side it comes from). */
export type Transition = 'instant' | 'fade' | 'left' | 'right' | 'up' | 'down';

/** The transitions, at once first. */
export const TRANSITIONS: readonly Transition[] = [
  'instant',
  'fade',
  'left',
  'right',
  'up',
  'down',
];

/** How long a screen takes to come by default, in ms. */
export const DEFAULT_DURATION = 200;

/** On what a link is taken: a press, or the mouse coming over its object. */
export type PlayEvent = 'press' | 'hover';

/**
 * Link
 *
 * Usage:  a link as it is written: what it does, its target (a frame's id for a screen or a frame
 *         opened over, a page's id for a page), how its screen comes and in how long; for "change a
 *         variant", the values the prefab's properties take, those left out kept as they are.
 */
export interface Link {
  action: PlayAction;
  target?: number | undefined;
  transition?: Transition | undefined;
  duration?: number | undefined;
  variant?: Record<string, string> | undefined;
}

/**
 * PlayLink
 *
 * Usage:  a link as GET /v1/play reads it: its object, its event, the page the object is on, and
 *         for a frame's target its box and page; for a variant, the copy or the original it changes
 *         (`instance`) and the original that is then shown; `broken` once its target is deleted, or
 *         no prefab holding the object has the variant.
 */
export interface PlayLink extends Link {
  brick: number;
  event: PlayEvent;
  page?: number | undefined;
  box?: { x: number; y: number; width: number; height: number } | undefined;
  targetPage?: number | undefined;
  instance?: number | undefined;
  original?: number | undefined;
  broken?: boolean | undefined;
}

/**
 * PlayData
 *
 * Usage:  what GET /v1/play gives: the links, and the screen each page's Play starts from by its id.
 */
export interface PlayData {
  links: PlayLink[];
  starts: Record<string, number>;
}

/** No link, no start: a board that uses none of it. */
export const NO_PLAY: PlayData = { links: [], starts: {} };

const NO_NAMES: ReadonlyMap<number, string> = new Map();

/**
 * LinkIndex
 *
 * Usage:  the links by their object: new LinkIndex(data), then of(id) or at(key). `names` are the
 *         keys of the objects that only Play shows, by the ids the links give them.
 */
export class LinkIndex {
  readonly data: PlayData;
  private readonly byKey = new Map<string, { press?: PlayLink; hover?: PlayLink }>();

  constructor(
    data: PlayData,
    private readonly names: ReadonlyMap<number, string> = NO_NAMES,
  ) {
    this.data = data;

    for (const link of data.links) {
      const key = this.keyOf(link.brick);
      const entry = this.byKey.get(key) ?? {};
      entry[link.event] = link;
      this.byKey.set(key, entry);
    }
  }

  /** An object's key on the page, by the id its links give it. */
  keyOf(brick: number): string {
    return this.names.get(brick) ?? `#${String(brick)}`;
  }

  /**
   * of
   *
   * Args:    brick: an object's id
   * Returns: its links by event, none for most
   */
  of(brick: number): { press?: PlayLink; hover?: PlayLink } | undefined {
    return this.at(this.keyOf(brick));
  }

  /** The links of the object of a key, as of() gives them. */
  at(key: string): { press?: PlayLink; hover?: PlayLink } | undefined {
    return this.byKey.get(key);
  }

  /** The keys of the objects that have a link. */
  get keys(): IterableIterator<string> {
    return this.byKey.keys();
  }

  /**
   * startOf
   *
   * Args:    page: a page's id
   * Returns: the screen its Play starts from when none is selected, undefined for none set
   */
  startOf(page: number): number | undefined {
    return this.data.starts[String(page)];
  }
}

/**
 * isPlayable
 *
 * Args:    link: one
 * Returns: whether Play takes it: it leads somewhere
 */
export function isPlayable(link: PlayLink | undefined): link is PlayLink {
  return (
    link !== undefined &&
    link.broken !== true &&
    (link.action !== 'variant' || (link.instance !== undefined && link.original !== undefined))
  );
}

// What the key of a brick that only Play shows starts with
const SHOWN = 'play:';

/**
 * VariantsShown
 *
 * Usage:  what GET /v1/play/variants gives for the variants switched: the bricks that differ from the
 *         board's (null for one no longer there; `path` for one the board has not, which stays the
 *         same however often it is asked, as its id may not), and every link as it then is.
 */
export interface VariantsShown {
  bricks: { id: number; brick: Partial<BrickFields> | null; path?: number[] | undefined }[];
  links: PlayLink[];
}

/**
 * laidOver
 *
 * Args:    shown: the variants switched, as the server gives them
 * Returns: the bricks to lay over the page, by key (`#id`, or a key of Play's own for one the board
 *          has not), null for one hidden; and those keys by the ids the links name them by
 */
export function laidOver(shown: VariantsShown): {
  bricks: Map<string, BrickFields | null>;
  names: Map<number, string>;
} {
  const names = new Map<number, string>();

  for (const { id, path } of shown.bricks) {
    if (path) {
      names.set(id, `${SHOWN}${path.join('.')}`);
    }
  }

  const bricks = new Map<string, BrickFields | null>();

  for (const { id, brick } of shown.bricks) {
    const parent = typeof brick?.parent === 'number' ? names.get(brick.parent) : undefined;
    bricks.set(
      names.get(id) ?? `#${String(id)}`,
      brick &&
        // What the server leaves out when it is empty (agents/journal.rs, brick_json)
        ({
          points: '',
          image: '',
          ...brick,
          ...(parent === undefined ? {} : { parent }),
        } as BrickFields),
    );
  }

  return { bricks, names };
}

/**
 * PlaySession
 *
 * Usage:  the screens of one Play: new PlaySession(start), then go(), open(), close(), back(),
 *         show() and restart() as links are taken; `screen`, `overlays` and `switches` say what is
 *         shown. Back closes the frame opened last, else goes to the screen before; the variants
 *         switched stay so until restart().
 */
export class PlaySession {
  readonly start: string;
  screen: string;
  /** The frames opened over the screen, the last on top. */
  readonly overlays: string[] = [];
  private readonly before: string[] = [];
  // The copies and originals switched, as the server names them, each with the original it shows
  private readonly variants = new Map<string, number>();

  constructor(start: string) {
    this.start = start;
    this.screen = start;
  }

  /** The frame on top: the last opened over the screen, else the screen. */
  get top(): string {
    return this.overlays.at(-1) ?? this.screen;
  }

  /** Whether Back leads somewhere. */
  get canBack(): boolean {
    return this.overlays.length > 0 || this.before.length > 0;
  }

  /**
   * go
   *
   * Args:    screen: a frame's key
   * Purpose: it shown, the frames opened over the one before closed; Back leads to the one before
   */
  go(screen: string): void {
    if (screen === this.screen && this.overlays.length === 0) {
      return;
    }

    this.before.push(this.screen);
    this.screen = screen;
    this.overlays.length = 0;
  }

  /**
   * open
   *
   * Args:    frame: a frame's key
   * Purpose: it opened over what is shown; nothing when it is already shown
   */
  open(frame: string): void {
    if (frame !== this.screen && !this.overlays.includes(frame)) {
      this.overlays.push(frame);
    }
  }

  /**
   * close
   *
   * Returns: whether a frame opened over the screen was closed: the last one
   */
  close(): boolean {
    return this.overlays.pop() !== undefined;
  }

  /**
   * back
   *
   * Returns: what Back did: closed the frame opened last, went to the screen before, or nothing
   */
  back(): 'closed' | 'went' | 'none' {
    if (this.close()) {
      return 'closed';
    }

    const screen = this.before.pop();

    if (screen === undefined) {
      return 'none';
    }

    this.screen = screen;
    return 'went';
  }

  /** The variants switched, as GET /v1/play/variants takes them; empty for none. */
  get switches(): string {
    return [...this.variants]
      .map(([instance, original]) => `${instance}:${String(original)}`)
      .join(',');
  }

  /**
   * show
   *
   * Args:    instance: a copy's or an original's frame, by its key; original: the variant it shows
   * Purpose: it shows that variant from now on
   */
  show(instance: string, original: number): void {
    const name = instance.startsWith(SHOWN) ? instance.slice(SHOWN.length) : instance.slice(1);
    this.variants.set(name, original);
  }

  /**
   * restart
   *
   * Purpose: back to the first screen, nothing opened over it, nothing to go back to, no variant
   *          switched
   */
  restart(): void {
    this.screen = this.start;
    this.overlays.length = 0;
    this.before.length = 0;
    this.variants.clear();
  }
}

/**
 * scrollRange
 *
 * Args:    axes: how the frame scrolls, undefined for not at all; frame: its box; contents: the box
 *          of what it holds, undefined for nothing
 * Returns: how far it scrolls each way, from 0: what passes its right and bottom edges
 */
export function scrollRange(
  axes: ScrollAxes | undefined,
  frame: Rect,
  contents: Rect | undefined,
): { x: number; y: number } {
  if (axes === undefined || !contents) {
    return { x: 0, y: 0 };
  }

  return {
    x: axes === 'y' ? 0 : Math.max(0, contents.maxX - frame.maxX),
    y: axes === 'x' ? 0 : Math.max(0, contents.maxY - frame.maxY),
  };
}

/**
 * clampScroll
 *
 * Args:    wanted: a scroll; range: how far the frame scrolls
 * Returns: the scroll within it
 */
export function clampScroll(
  wanted: { x: number; y: number },
  range: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(wanted.x, 0), range.x),
    y: Math.min(Math.max(wanted.y, 0), range.y),
  };
}

/**
 * overlayPlace
 *
 * Args:    screen: the box of the screen under it; frame: the box of the frame opened over it
 * Returns: the box the frame is shown in over the screen: at the screen's bottom when it is as
 *          wide (a sheet), else in its middle
 */
export function overlayPlace(screen: Rect, frame: Rect): Rect {
  const width = frame.maxX - frame.minX;
  const height = frame.maxY - frame.minY;
  const across = screen.maxX - screen.minX;
  const sheet = width >= across * 0.9 && height < screen.maxY - screen.minY;
  const minX = screen.minX + (across - width) / 2;
  const minY = sheet
    ? screen.maxY - height
    : screen.minY + (screen.maxY - screen.minY - height) / 2;

  return { minX, minY, maxX: minX + width, maxY: minY + height };
}

/**
 * Moment
 *
 * Usage:  what a transition shows at a moment, in shares of the screen's side: where the screen
 *         that comes is, from its place (`comeX`, `comeY`), where the one that goes is and how much
 *         of it is still seen (`goX`, `goY`, `goAlpha`).
 */
export interface Moment {
  comeX: number;
  comeY: number;
  goX: number;
  goY: number;
  goAlpha: number;
}

const STILL: Moment = { comeX: 0, comeY: 0, goX: 0, goY: 0, goAlpha: 0 };

// The direction a slide comes from, by its side
const FROM: Record<'left' | 'right' | 'up' | 'down', { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

/**
 * momentOf
 *
 * Args:    transition: how the screen comes; t: the share of its duration gone, 0 to 1
 * Returns: what is shown then, eased out: the screen that comes slid from its side or the one that
 *          goes faded; the one that goes pushed out the other way by a slide
 */
export function momentOf(transition: Transition, t: number): Moment {
  const done = Math.min(Math.max(t, 0), 1);

  if (transition === 'instant' || done >= 1) {
    return STILL;
  }

  const eased = 1 - (1 - done) ** 3;

  if (transition === 'fade') {
    return { ...STILL, goAlpha: 1 - eased };
  }

  const from = FROM[transition];

  return {
    comeX: from.x * (1 - eased),
    comeY: from.y * (1 - eased),
    goX: -from.x * eased,
    goY: -from.y * eased,
    goAlpha: 1,
  };
}

/**
 * Linked
 *
 * Usage:  an object with a link, as Play meets it: its key, where it is drawn (its box shifted by
 *         the frames that scroll), whether a point of it is seen (clipped by its frames), and its
 *         rank in the order things are drawn.
 */
export interface Linked {
  key: string;
  box: Rect;
  seen: (x: number, y: number) => boolean;
  rank: number;
}

/**
 * linkAt
 *
 * Args:    linked: the objects with a link on the frame shown; x, y: a board point
 * Returns: the one drawn on top there, undefined for none
 */
export function linkAt(linked: readonly Linked[], x: number, y: number): Linked | undefined {
  let top: Linked | undefined;

  for (const one of linked) {
    const { box } = one;

    if (
      x >= box.minX &&
      x <= box.maxX &&
      y >= box.minY &&
      y <= box.maxY &&
      (!top || one.rank > top.rank) &&
      one.seen(x, y)
    ) {
      top = one;
    }
  }

  return top;
}

/**
 * fitScale
 *
 * Args:    frame: the box of the screen; viewport: the window's size, in CSS pixels; size: 'fit' to
 *          fill the window, 'actual' for the screen's own size; margin: kept around it, in pixels
 * Returns: the zoom the screen is shown at: as large as fits for 'fit', 1 for 'actual'
 */
export function fitScale(
  frame: Rect,
  viewport: { width: number; height: number },
  size: 'fit' | 'actual',
  margin = 24,
): number {
  if (size === 'actual') {
    return 1;
  }

  const width = Math.max(1, frame.maxX - frame.minX);
  const height = Math.max(1, frame.maxY - frame.minY);

  return Math.max(
    0.05,
    Math.min((viewport.width - 2 * margin) / width, (viewport.height - 2 * margin) / height),
  );
}
