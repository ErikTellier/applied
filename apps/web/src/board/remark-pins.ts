// The remarks of the page shown (docs/specs/one-simple-app.md, items 27 to 29), apart from React: which pins are in
// sight and where each stands, the thread open and the remark being written. A pin stands on the top right corner of its
// object as the board has it now, so that it follows a drag, or at its place on the empty board. Looked at after a frame
// of the board, which is drawn only when something changed, and only when the view, the board or the list did: a view
// that moves only moves the elements given to attach(). A page without an open remark follows no frame at all. Fetched
// with the first remark.
import { SHAPE_FRAME, SHAPE_GRID } from '@applied/contracts/brick';
import {
  answerRemark,
  deleteRemarkText,
  editRemarkText,
  hearRemarks,
  pinRemark,
  readRemarks,
  settleRemark,
  type Remark,
  type RemarkList,
} from '../api/remarks.js';
import type { LinkPlace } from '../api/links.js';
import type { LatePlay } from './late-play.js';
import { boardToScreen, type Point } from './camera.js';
import { type RemarkAsk, remarkAsks, type RemarkPlace } from './remark-asks.js';
import { type Box, turnPoint } from './rotation.js';
import type { ScreensHost } from './screen-list.js';
import { BAR_GAP, BAR_HEIGHT } from './screens.js';

/** The number of the pin of the remark being written, which has none yet. */
export const NEW_PIN = 0;
/** A pin's side on the screen, in pixels, at any zoom. */
export const PIN_PX = 28;
// How far a pin lies over its object, from its corner
const OVER_PX = 10;
// Right of a small table rather than over it: half a grip of its last column, at its narrowest (grid-desk.css)
const GRIP_PX = 12;
// The thread's width, and the room between it and its pin
const THREAD_PX = 320;
const GAP_PX = 12;
// The least room left around a thread
const EDGE_PX = 12;
// How long an object just drawn is waited for to be saved, before a remark is pinned on it, and how often it is looked at
const SAVED_MS = 15_000;
const SAVED_EVERY_MS = 50;

/**
 * RemarksHost
 *
 * Usage:  what the remarks ask of the engine, besides what the screens do.
 */
export interface RemarksHost extends ScreensHost {
  /** Whether an object of the page was deleted here, saved or not. */
  isDeleted: (key: string) => boolean;
  /** The last change of the board saved. */
  saved: () => number;
  /** Goes where a link leads. */
  go: (to: LinkPlace) => void;
}

/** A pin to show: its remark and whether its thread is open. */
export interface ShownPin {
  remark: Remark;
  open: boolean;
}

/** What the page shows: the pins in sight; the remark whose thread is open, or the one being written. */
export interface ShownRemarks {
  pins: readonly ShownPin[];
  open: Remark | undefined;
  writing: RemarkPlace | undefined;
}

const NOTHING: ShownRemarks = { pins: [], open: undefined, writing: undefined };

/**
 * pinCorner
 *
 * Args:    box: an object's, with its angle
 * Returns: its corner a pin stands on, in board units: the highest of those at its right, however it is turned
 */
export function pinCorner(box: Box): Point {
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  if (box.angle === 0) {
    return { x: box.x + box.width, y: box.y };
  }

  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ].map(([x = 0, y = 0]) => turnPoint(x, y, middle.x, middle.y, box.angle));

  return corners.reduce((best, one) => (one.x - one.y > best.x - best.y ? one : best));
}

/**
 * clearOfBar
 *
 * Args:    y: where a pin would stand on the screen; top: the top of the frame its object is, or is in
 * Returns: where it stands: under the frame's top edge when it would cover the buttons of the bar above it
 */
export function clearOfBar(y: number, top: number): number {
  const covers = y - PIN_PX + OVER_PX < top - BAR_GAP && y + OVER_PX > top - BAR_GAP - BAR_HEIGHT;
  return covers ? top + PIN_PX - OVER_PX : y;
}

/**
 * RemarkPins
 *
 * Usage:  made with the pins' component; get (subscribe) says what to show, attach() and attachThread() give the elements
 *         placed here; the thread's actions; dispose() with the component.
 */
export class RemarkPins {
  private list: readonly Remark[] = [];
  // The revision the list was read at, and whether it changed since the pins were last placed
  private rev = 0;
  private fresh = false;
  private shown = NOTHING;
  private openId: number | undefined;
  private writing: RemarkPlace | undefined;
  // What was asked last, which is served once
  private served: RemarkAsk | undefined;
  // Whether an object of a pin was deleted here: the list is then read after each save, so that an undo that gives the
  // object back shows its pin at once, not at the next description
  private lost = false;
  private savedAt = 0;
  private readonly listeners = new Set<() => void>();
  private readonly elements = new Map<number, HTMLElement>();
  private thread: HTMLElement | null = null;
  private readonly places = new Map<number, Point>();
  private view = { centerX: NaN, centerY: NaN, scale: NaN, width: 0, height: 0 };
  private revision = -1;
  private page = -1;
  private readonly stops: (() => void)[];
  // Stops following the frames and the server's news, undefined while the page has nothing to place
  private stopFollowing: (() => void) | undefined;

  constructor(
    readonly board: RemarksHost,
    private readonly play: LatePlay,
  ) {
    this.stops = [
      play.subscribe(() => {
        this.changed();
      }),
      board.onObjects(() => {
        if (this.lost && board.saved() !== this.savedAt) {
          this.savedAt = board.saved();
          void this.read();
        }
      }),
      remarkAsks.subscribe(() => {
        this.asked();
      }),
    ];
    this.asked();
  }

  readonly get = (): ShownRemarks => this.shown;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A pin's element, null once it goes: it is moved with its object from now on. */
  attach(id: number, element: HTMLElement | null): void {
    if (element) {
      this.elements.set(id, element);
      this.put();
    } else {
      this.elements.delete(id);
    }
  }

  /** The thread's element, null once it is closed. */
  attachThread(element: HTMLElement | null): void {
    this.thread = element;
    this.putThread();
  }

  /** A remark's thread opened, or the one open closed. */
  open(id: number | undefined): void {
    this.openId = id;
    this.writing = undefined;
    remarkAsks.done();
    this.changed();
  }

  /** Nothing open any more, and the keyboard back to the board when asked. */
  close(focus = true): void {
    this.open(undefined);

    if (focus) {
      this.board.focusBoard();
    }
  }

  /**
   * say
   *
   * Args:    text: what is typed at the end of the thread open, or for the remark being written
   * Returns: once it is saved; it throws when it was not, the text then staying where it is typed
   */
  async say(text: string): Promise<void> {
    const { openId, writing } = this;

    if (openId !== undefined) {
      this.take(await answerRemark(openId, text));
      return;
    }

    if (!writing) {
      return;
    }

    const page = this.board.page().id;
    const on = writing.key === undefined ? { x: writing.x, y: writing.y } : undefined;
    const list = await pinRemark(
      page,
      on ?? { brick: await this.savedId(writing.key ?? '') },
      text,
    );

    // Unless something else was opened meanwhile, the thread goes on with it
    if (this.writing === writing) {
      this.writing = undefined;
      this.openId = Math.max(...list.remarks.map(({ id }) => id));
      remarkAsks.done();
    }

    this.take(list);
  }

  async settle(id: number, settled: boolean): Promise<void> {
    this.take(await settleRemark(id, settled));

    if (settled && this.openId === id) {
      this.close();
    }
  }

  async edit(text: number, said: string): Promise<void> {
    this.take(await editRemarkText(text, said));
  }

  async remove(text: number): Promise<void> {
    this.take(await deleteRemarkText(text));
  }

  /** Another page is shown: one that had nothing to place followed no frame, which would have said it. */
  turned(): void {
    this.changed();
  }

  /** The listeners taken away, with the pins. */
  dispose(): void {
    this.stopFollowing?.();
    this.stops.forEach((stop) => {
      stop();
    });
  }

  // The id of an object, waited for when it was just drawn
  private async savedId(key: string): Promise<number> {
    const until = performance.now() + SAVED_MS;

    for (;;) {
      const id = this.board.idOf(key);

      if (id !== undefined) {
        return id;
      }

      if (performance.now() > until) {
        throw new Error('The object is not saved.');
      }

      await new Promise((resolve) => setTimeout(resolve, SAVED_EVERY_MS));
    }
  }

  // The description or the page asks for something
  private asked(): void {
    const { rev, ask } = remarkAsks.get();

    if (rev !== this.rev) {
      void this.read();
    }

    if (ask && ask !== this.served) {
      this.served = ask;
      this.openId = 'open' in ask ? ask.open : undefined;
      this.writing = 'place' in ask ? ask.place : undefined;
      this.changed();
    }
  }

  // A failure is let go: the next description asks again
  private async read(): Promise<void> {
    const list = await readRemarks().catch(() => undefined);

    if (list) {
      this.take(list);
    }
  }

  private take({ rev, remarks }: RemarkList): void {
    // Not an answer overtaken by a later one; 0 is a project that has none any more
    if (rev === 0 || rev >= this.rev) {
      this.rev = rev;
      this.list = remarks;
    }

    this.changed();
  }

  private changed(): void {
    this.fresh = true;
    this.drawn();
  }

  // Where a pin stands on the board, undefined for one that is not to be seen
  private cornerOf(brick: number, box: Box | undefined): Point | undefined {
    const key = `#${String(brick)}`;
    const fields = this.board.fieldsOf(key);

    if (fields) {
      return fields.hidden ? undefined : pinCorner(fields);
    }

    if (this.board.isDeleted(key)) {
      this.lost = true;
      return undefined;
    }

    // Its bricks are not loaded: seen from afar, or on their way
    return box && pinCorner(box);
  }

  // A place on the screen for the pin of an object, off the bar of the screen it is, or is in
  private onScreen(corner: Point, key: string | undefined): Point {
    const { board, view } = this;
    const place = boardToScreen(view, view, corner);
    const fields = key === undefined ? undefined : board.fieldsOf(key);

    if (key === undefined || !fields) {
      return place;
    }

    if (fields.shape === SHAPE_GRID) {
      place.x += OVER_PX + GRIP_PX;
    }

    const around = fields.shape === SHAPE_FRAME ? key : board.frameOf(key);
    const frame = around === undefined ? undefined : board.fieldsOf(around);

    return frame
      ? { x: place.x, y: clearOfBar(place.y, boardToScreen(view, view, frame).y) }
      : place;
  }

  private drawn(): void {
    const { board } = this;
    const view = board.view();
    const viewport = board.viewport();
    const revision = board.revision();
    const page = board.page().id;
    const was = this.view;

    if (
      !this.fresh &&
      was.centerX === view.centerX &&
      was.centerY === view.centerY &&
      was.scale === view.scale &&
      was.width === viewport.width &&
      was.height === viewport.height &&
      revision === this.revision &&
      page === this.page
    ) {
      return;
    }

    if (page !== this.page && this.page !== -1) {
      // A thread goes with its page; one a search asked for waits for its own
      const open = this.list.find(({ id }) => id === this.openId);
      this.openId = open && open.page !== page ? undefined : this.openId;

      if (this.writing) {
        this.writing = undefined;
        remarkAsks.done();
      }

      // A page given back by an undo has its remarks again
      if (this.rev > 0) {
        void this.read();
      }
    }

    this.fresh = false;
    this.view = { ...view, ...viewport };
    this.revision = revision;
    this.page = page;
    this.places.clear();
    const pins: ShownPin[] = [];
    let open: Remark | undefined;

    const { playing } = this.play.get();
    const writing = playing ? undefined : this.writing;

    if (writing) {
      const key = writing.key === undefined ? undefined : board.keyNow(writing.key);
      const fields = key === undefined ? undefined : board.fieldsOf(key);
      this.places.set(NEW_PIN, this.onScreen(fields ? pinCorner(fields) : writing, key));
    }

    if (!playing) {
      for (const remark of this.list) {
        const isOpen = remark.id === this.openId;

        if (remark.page !== page || (remark.settled && !isOpen)) {
          continue;
        }

        const corner =
          remark.brick === undefined ? remark : this.cornerOf(remark.brick, remark.box);

        if (!corner) {
          continue;
        }

        const place = this.onScreen(
          corner,
          remark.brick === undefined ? undefined : `#${String(remark.brick)}`,
        );

        if (
          place.x > -PIN_PX &&
          place.y > 0 &&
          place.x < viewport.width + OVER_PX &&
          place.y < viewport.height + PIN_PX
        ) {
          this.places.set(remark.id, place);
          pins.push({ remark, open: isOpen });
          open = isOpen ? remark : open;
        }
      }
    }

    this.follow(
      this.writing !== undefined ||
        this.list.some((one) => one.page === page && (!one.settled || one.id === this.openId)),
    );
    this.put();
    this.tell({ pins, open, writing });
  }

  // The frames of the board and the server's news followed only while the page has something to place: a page without
  // costs nothing
  private follow(on: boolean): void {
    if (on === (this.stopFollowing !== undefined)) {
      return;
    }

    if (on) {
      const stopFrames = this.board.follow(() => {
        this.drawn();
      });
      const stopNews = hearRemarks(() => {
        void this.heard();
      });
      this.stopFollowing = () => {
        stopFrames();
        stopNews();
      };
    } else {
      this.stopFollowing?.();
      this.stopFollowing = undefined;
    }
  }

  // The pins and the thread put where they stand, on whole pixels, where they are sharp
  private put(): void {
    for (const [id, element] of this.elements) {
      const place = this.places.get(id);

      if (place) {
        element.style.transform = `translate(${String(Math.round(place.x - OVER_PX))}px, ${String(Math.round(place.y - PIN_PX + OVER_PX))}px)`;
      }
    }

    this.putThread();
  }

  private putThread(): void {
    const { thread } = this;
    const place = this.places.get(this.openId ?? NEW_PIN);

    if (!thread || !place) {
      return;
    }

    const viewport = this.board.viewport();

    const right = place.x - OVER_PX + PIN_PX + GAP_PX;
    const fits = right + THREAD_PX + EDGE_PX <= viewport.width;
    const x = fits ? right : place.x - OVER_PX - GAP_PX - THREAD_PX;
    const low = viewport.height - thread.offsetHeight - EDGE_PX;
    const y = Math.max(Math.min(place.y - PIN_PX + OVER_PX, low), EDGE_PX);
    thread.style.transform = `translate(${String(Math.round(Math.max(x, EDGE_PX)))}px, ${String(Math.round(y))}px)`;
  }

  // Told when what is shown differs: a view that moves only moves it
  private tell(next: ShownRemarks): void {
    const { pins, open, writing } = this.shown;
    const same =
      open === next.open &&
      writing === next.writing &&
      pins.length === next.pins.length &&
      pins.every((pin, i) => pin.remark === next.pins[i]?.remark && pin.open === next.pins[i].open);

    if (same) {
      return;
    }

    this.shown = next;

    this.listeners.forEach((listener) => {
      listener();
    });
  }

  // The list as it is now, taken only when it changed: what is typed is not drawn again for nothing
  private async heard(): Promise<void> {
    const list = await readRemarks().catch(() => undefined);

    if (list && list.rev !== this.rev) {
      this.take(list);
    }
  }
}
