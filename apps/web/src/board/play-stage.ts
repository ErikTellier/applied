// Where a Play is drawn (docs/specs/one-simple-app.md, items 15 and 17): a canvas over the frame it was
// started from, clipped to it, the rest of the board staying as it is; or the same canvas on the whole
// display. What it shows are pictures of the screens drawn aside by the board's own renderer
// (BoardRenderer.picture), one a screen, kept until something of it changes: a transition moves two
// pictures and draws nothing of the board, and a Play at rest draws nothing at all. board-play.ts holds
// the Play itself: the links taken, the scrolls, the variants.
import { boardToScreen, type View, type Viewport } from './camera.js';
import { momentOf, overlayPlace, fitScale, type Linked, type Transition } from './play.js';
import type { Rect } from './rect.js';

/** Around a screen that has not the shape of the frame or of the display it plays in. */
const SURROUND = '#e9ebee';
const DIMMED = 'rgba(0, 0, 0, 0.45)';
const FLASH = 'rgba(56, 132, 255, 0.28)';
const FLASH_EDGE = 'rgba(56, 132, 255, 0.9)';
// How long the links are shown after a press that meets none, in ms
const FLASH_MS = 700;
// The longest side of a screen's picture, in pixels: larger on the display, it is drawn from it
const MOST_SIDE = 4_096;
// How long the zoom rests before the pictures are drawn again at its size, in ms
const ZOOM_REST_MS = 140;
// Between two tries of a picture whose contents were not all there, and the most tries
const AGAIN_MS = 120;
const MOST_TRIES = 100;

/**
 * Shot
 *
 * Usage:  a screen as it is now: its picture, whether all it holds was there, and its objects with a
 *         link where they are drawn, the topmost last.
 */
export interface Shot {
  canvas: HTMLCanvasElement;
  settled: boolean;
  press: readonly Linked[];
  hover: readonly Linked[];
}

/** The screen shown and the frames opened over it, by their keys. */
export interface Shown {
  screen: string;
  overlays: readonly string[];
}

/**
 * StageHost
 *
 * Usage:  what the stage asks of the Play and of the board.
 */
export interface StageHost {
  readonly host: HTMLElement;
  view: () => View;
  viewport: () => Viewport;
  shown: () => Shown;
  /** A frame's box on the plane, undefined while nothing says it. */
  boxOf: (key: string) => Rect | undefined;
  /** A frame's corners' radii, in board units. */
  cornersOf: (key: string) => readonly number[];
  /** A screen drawn aside, that many pixels wide. */
  shoot: (key: string, width: number) => Shot | undefined;
}

// A change of what is shown, under way
interface Coming {
  from: Shown;
  transition: Transition;
  start: number;
  duration: number;
}

// Where things are, in the canvas's own pixels: the screen, the frames over it, and pixels a unit
interface Placed {
  screen: Rect;
  overlays: Rect[];
  scale: number;
}

/**
 * PlayStage
 *
 * Usage:  new PlayStage(host, home) as a Play starts on the frame `home`; change() before what is shown
 *         does; stale() when a screen's picture no longer says it; follow() at each frame of the board;
 *         setFull(); boardPoint() for a press; dispose() as the Play stops.
 */
export class PlayStage {
  readonly canvas = document.createElement('canvas');
  /** The element the whole display shows, while it does. */
  full: HTMLDivElement | undefined;
  private readonly shots = new Map<string, Shot & { width: number; tries: number; at: number }>();
  private coming: Coming | undefined;
  private flashUntil = 0;
  private frame: number | undefined;
  private timer: number | undefined;
  // The view last followed, and when its zoom last changed
  private seen: View | undefined;
  private zoomedAt = 0;
  // The canvas's place over the board, as it was written
  private place = '';

  constructor(
    private readonly host: StageHost,
    private readonly home: string,
  ) {
    this.canvas.className = 'play-layer';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'Play: press the screen; Escape stops');
    host.host.append(this.canvas);
  }

  /** The display's pixels a CSS pixel. */
  private get ratio(): number {
    return window.devicePixelRatio || 1;
  }

  /**
   * change
   *
   * Args:    transition, duration: how what is shown next comes
   * Purpose: called before it changes: what is shown now is kept to leave while the next comes
   */
  change(transition: Transition, duration: number): void {
    const { screen, overlays } = this.host.shown();
    this.coming =
      transition === 'instant' || duration <= 0
        ? undefined
        : {
            from: { screen, overlays: [...overlays] },
            transition,
            start: performance.now(),
            duration,
          };
    this.request();
  }

  /**
   * stale
   *
   * Args:    key: a screen whose picture is to be drawn again; every one when left out
   */
  stale(key?: string): void {
    if (key === undefined) {
      this.shots.clear();
    } else {
      this.shots.delete(key);
    }

    this.request();
  }

  /** The links shown for a moment, after a press that met none. */
  flash(): void {
    this.flashUntil = performance.now() + FLASH_MS;
    this.request();
  }

  /**
   * follow
   *
   * Purpose: a frame of the board was drawn: the canvas put over its frame when the view moved
   */
  follow(): void {
    const view = this.host.view();
    const { seen } = this;

    if (
      this.full ||
      (seen?.centerX === view.centerX && seen.centerY === view.centerY && seen.scale === view.scale)
    ) {
      return;
    }

    if (seen && seen.scale !== view.scale) {
      this.zoomedAt = performance.now();
      this.later(ZOOM_REST_MS + 10);
    }

    this.seen = view;
    this.draw();
  }

  /**
   * setFull
   *
   * Args:    full: whether the whole display shows the screen
   * Purpose: the canvas moved into an element that covers the window, which the browser is asked to
   *          give the whole display; when it refuses, the window is covered all the same
   */
  setFull(full: boolean): void {
    if (full === (this.full !== undefined)) {
      return;
    }

    if (full) {
      const cover = document.createElement('div');
      cover.className = 'play-full';
      cover.setAttribute('aria-label', 'Full screen');
      cover.append(this.canvas);
      document.body.append(cover);
      this.full = cover;

      // Absent from a browser that has no such thing, whatever its types say
      if (document.fullscreenEnabled) {
        cover.requestFullscreen().catch(() => undefined);
      }
    } else {
      const cover = this.full;
      this.full = undefined;

      if (document.fullscreenElement === cover) {
        document.exitFullscreen().catch(() => undefined);
      }

      this.host.host.append(this.canvas);
      cover?.remove();
    }

    this.place = '';
    this.canvas.focus({ preventScroll: true });
    this.draw();
  }

  /**
   * boardPoint
   *
   * Args:    x, y: a point of the window
   * Returns: the point of the plane drawn there on the frame on top, whether it lies on that frame, and
   *          the CSS pixels a board unit; undefined before anything is placed
   */
  boardPoint(
    x: number,
    y: number,
  ): { x: number; y: number; inside: boolean; scale: number } | undefined {
    const shown = this.host.shown();
    const placed = this.placed(shown);
    const key = shown.overlays.at(-1) ?? shown.screen;
    const top = placed?.overlays.at(-1) ?? placed?.screen;
    const box = this.host.boxOf(key);

    if (!placed || !top || !box) {
      return undefined;
    }

    const bounds = this.canvas.getBoundingClientRect();
    const px = (x - bounds.left) * this.ratio;
    const py = (y - bounds.top) * this.ratio;

    return {
      x: box.minX + (px - top.minX) / placed.scale,
      y: box.minY + (py - top.minY) / placed.scale,
      inside: px >= top.minX && px <= top.maxX && py >= top.minY && py <= top.maxY,
      scale: placed.scale / this.ratio,
    };
  }

  /** The picture of the frame on top, as last drawn: its links are met through it. */
  get topShot(): Shot | undefined {
    const { screen, overlays } = this.host.shown();
    return this.shots.get(overlays.at(-1) ?? screen);
  }

  /** The canvas taken away, the display given back. */
  dispose(): void {
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
    }

    window.clearTimeout(this.timer);

    if (this.full) {
      this.setFull(false);
    }

    this.canvas.remove();
  }

  /** What is shown drawn again at the next frame. */
  request(): void {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = undefined;
      this.draw();
    });
  }

  private later(ms: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.request();
    }, ms);
  }

  // The part of the window the canvas takes and, in its pixels, the place the screens play in: the frame
  // it was started from, on whole pixels, or the display. Undefined while that frame is out of sight
  private area():
    { left: number; top: number; width: number; height: number; home: Rect } | undefined {
    const { ratio } = this;

    if (this.full) {
      const width = Math.round(window.innerWidth * ratio);
      const height = Math.round(window.innerHeight * ratio);
      return {
        left: 0,
        top: 0,
        width,
        height,
        home: { minX: 0, minY: 0, maxX: width, maxY: height },
      };
    }

    const box = this.host.boxOf(this.home);

    if (!box) {
      return undefined;
    }

    const viewport = this.host.viewport();
    const from = boardToScreen(this.host.view(), viewport, { x: box.minX, y: box.minY });
    const to = boardToScreen(this.host.view(), viewport, { x: box.maxX, y: box.maxY });
    const [x, y] = [Math.round(from.x * ratio), Math.round(from.y * ratio)];
    const [right, bottom] = [Math.round(to.x * ratio), Math.round(to.y * ratio)];
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const width = Math.min(Math.round(viewport.width * ratio), right) - left;
    const height = Math.min(Math.round(viewport.height * ratio), bottom) - top;

    return width <= 0 || height <= 0
      ? undefined
      : {
          left,
          top,
          width,
          height,
          home: { minX: x - left, minY: y - top, maxX: right - left, maxY: bottom - top },
        };
  }

  private placed(shown: Shown, area = this.area()): Placed | undefined {
    const box = this.host.boxOf(shown.screen);

    if (!area || !box) {
      return undefined;
    }

    const { home } = area;
    const room = { width: home.maxX - home.minX, height: home.maxY - home.minY };
    const scale = fitScale(box, room, 'fit', 0);
    const width = Math.round((box.maxX - box.minX) * scale);
    const height = Math.round((box.maxY - box.minY) * scale);
    const minX = home.minX + Math.round((room.width - width) / 2);
    const minY = home.minY + Math.round((room.height - height) / 2);
    const screen = { minX, minY, maxX: minX + width, maxY: minY + height };

    return {
      screen,
      scale,
      overlays: shown.overlays.map((key) => {
        const over = this.host.boxOf(key) ?? box;
        const { minX: x, minY: y } = overlayPlace(screen, {
          minX: 0,
          minY: 0,
          maxX: (over.maxX - over.minX) * scale,
          maxY: (over.maxY - over.minY) * scale,
        });
        const [left, top] = [Math.round(x), Math.round(y)];
        return {
          minX: left,
          minY: top,
          maxX: left + Math.round((over.maxX - over.minX) * scale),
          maxY: top + Math.round((over.maxY - over.minY) * scale),
        };
      }),
    };
  }

  // A screen's picture, that wide: the one kept, else one drawn now. While the zoom moves the one kept
  // does, whatever its size
  private shot(key: string, wanted: number): HTMLCanvasElement | undefined {
    const box = this.host.boxOf(key);
    const kept = this.shots.get(key);

    if (!box) {
      return kept?.canvas;
    }

    const longest = Math.max(1, (box.maxY - box.minY) / (box.maxX - box.minX));
    const width = Math.max(1, Math.min(wanted, Math.floor(MOST_SIDE / longest)));
    const now = performance.now();
    const zooming = now - this.zoomedAt < ZOOM_REST_MS;
    const holds = kept && (kept.settled || kept.tries < 0 || now - kept.at < AGAIN_MS - 10);

    if (kept && holds && (kept.width === width || zooming)) {
      return kept.canvas;
    }

    const taken = this.host.shoot(key, width);

    if (!taken) {
      return kept?.canvas;
    }

    round(taken.canvas, this.host.cornersOf(key), width / (box.maxX - box.minX));
    // Asked for again until all it holds is there; past the most tries, shown as it is
    const tries = taken.settled ? 0 : (kept?.tries ?? 0) + 1;
    this.shots.set(key, { ...taken, width, tries: tries > MOST_TRIES ? -1 : tries, at: now });

    if (tries > 0 && tries <= MOST_TRIES) {
      this.later(AGAIN_MS);
    }

    return taken.canvas;
  }

  private draw(): void {
    const area = this.area();
    const { canvas, ratio } = this;

    if (!area) {
      this.write('');
      return;
    }

    const now = performance.now();
    const shown = this.host.shown();
    const { coming } = this;
    const t = coming ? (now - coming.start) / coming.duration : 1;
    const placed = this.placed(shown, area);

    if (t >= 1) {
      this.coming = undefined;
    }

    if (canvas.width !== area.width || canvas.height !== area.height) {
      canvas.width = area.width;
      canvas.height = area.height;
    }

    const context = canvas.getContext('2d');

    if (!context || !placed) {
      this.write('');
      return;
    }

    context.clearRect(0, 0, area.width, area.height);
    const { home } = area;
    const { screen } = placed;

    if (
      screen.minX > home.minX ||
      screen.minY > home.minY ||
      screen.maxX < home.maxX ||
      screen.maxY < home.maxY
    ) {
      context.fillStyle = SURROUND;
      context.fillRect(home.minX, home.minY, home.maxX - home.minX, home.maxY - home.minY);
    }

    if (this.coming && coming) {
      this.drawComing(context, coming, t, shown, placed, area);
      this.request();
    } else {
      this.drawShown(context, shown, placed, shown.overlays.length);
    }

    // Where the links are, for a moment after a press that met none
    if (now < this.flashUntil) {
      this.drawLinks(context, shown, placed);
      this.later(this.flashUntil - now + 10);
    }

    this.write(
      [area.left, area.top, area.width, area.height]
        .map((side) => `${String(side / ratio)}px`)
        .join(' '),
    );
    this.tell(shown, placed);
  }

  // A change under way: a frame that opens over the screen or leaves it moves alone; else the screen
  // that comes and the one that goes, one after the other
  private drawComing(
    context: CanvasRenderingContext2D,
    coming: Coming,
    t: number,
    shown: Shown,
    placed: Placed,
    area: NonNullable<ReturnType<PlayStage['area']>>,
  ): void {
    const { from, transition } = coming;
    const moment = momentOf(transition, t);
    const left = this.placed(from, area);
    const same = from.screen === shown.screen;
    const opens = same && shown.overlays.length > from.overlays.length;
    const closes = same && shown.overlays.length < from.overlays.length;
    const { screen } = placed;
    context.save();
    context.beginPath();
    context.rect(screen.minX, screen.minY, screen.maxX - screen.minX, screen.maxY - screen.minY);
    context.clip();

    if (transition === 'fade') {
      this.drawShown(context, shown, placed, shown.overlays.length);
      context.globalAlpha = moment.goAlpha;

      if (left) {
        this.drawShown(context, from, left, from.overlays.length);
      }
    } else if (opens) {
      const last = shown.overlays.length - 1;
      this.drawShown(context, shown, placed, last);
      this.dim(context, shown, placed);
      this.drawOver(
        context,
        shown.overlays[last],
        placed.overlays[last],
        moment.comeX,
        moment.comeY,
      );
    } else if (closes && left) {
      const last = from.overlays.length - 1;
      this.drawShown(context, shown, placed, shown.overlays.length);
      // Toward the side it says, as it would come from it
      this.drawOver(context, from.overlays[last], left.overlays[last], -moment.goX, -moment.goY);
    } else {
      const width = screen.maxX - screen.minX;
      const height = screen.maxY - screen.minY;

      if (left) {
        context.translate(moment.goX * width, moment.goY * height);
        this.drawShown(context, from, left, from.overlays.length);
        context.translate(-moment.goX * width, -moment.goY * height);
      }

      context.translate(moment.comeX * width, moment.comeY * height);
      this.drawShown(context, shown, placed, shown.overlays.length);
    }

    context.restore();
  }

  // The screen and the first `count` frames over it, each dimming what is under it
  private drawShown(
    context: CanvasRenderingContext2D,
    shown: Shown,
    placed: Placed,
    count: number,
  ): void {
    this.drawOver(context, shown.screen, placed.screen, 0, 0);

    for (let i = 0; i < count; i += 1) {
      this.dim(context, shown, placed);
      this.drawOver(context, shown.overlays[i], placed.overlays[i], 0, 0);
    }
  }

  // What is under a frame opened over the screen, dimmed within the screen's own corners
  private dim(context: CanvasRenderingContext2D, shown: Shown, { screen, scale }: Placed): void {
    context.fillStyle = DIMMED;
    context.beginPath();
    context.roundRect(
      screen.minX,
      screen.minY,
      screen.maxX - screen.minX,
      screen.maxY - screen.minY,
      this.host.cornersOf(shown.screen).map((radius) => radius * scale),
    );
    context.fill();
  }

  // A frame's picture at its place, moved by shares of its sides
  private drawOver(
    context: CanvasRenderingContext2D,
    key: string | undefined,
    rect: Rect | undefined,
    dx: number,
    dy: number,
  ): void {
    if (key === undefined || !rect) {
      return;
    }

    const width = rect.maxX - rect.minX;
    const height = rect.maxY - rect.minY;
    const picture = this.shot(key, width);

    if (picture) {
      context.drawImage(picture, rect.minX + dx * width, rect.minY + dy * height, width, height);
    }
  }

  private drawLinks(context: CanvasRenderingContext2D, shown: Shown, placed: Placed): void {
    const top = placed.overlays.at(-1) ?? placed.screen;
    const box = this.host.boxOf(shown.overlays.at(-1) ?? shown.screen);

    if (!box) {
      return;
    }

    context.fillStyle = FLASH;
    context.strokeStyle = FLASH_EDGE;
    context.lineWidth = 1.5 * this.ratio;

    for (const { box: link } of this.topShot?.press ?? []) {
      const at = [
        top.minX + (link.minX - box.minX) * placed.scale,
        top.minY + (link.minY - box.minY) * placed.scale,
        (link.maxX - link.minX) * placed.scale,
        (link.maxY - link.minY) * placed.scale,
      ] as const;
      context.fillRect(...at);
      context.strokeRect(...at);
    }
  }

  // The canvas's place written when it changed; none hides it
  private write(place: string): void {
    if (place === this.place) {
      return;
    }

    this.place = place;
    const [left = '0', top = '0', width = '0', height = '0'] = place.split(' ');
    const { style } = this.canvas;
    style.display = place === '' ? 'none' : 'block';
    style.left = left;
    style.top = top;
    style.width = width;
    style.height = height;
    // The outline follows the frame's corners
    const scale = this.host.view().scale;
    style.borderRadius = this.full
      ? '0'
      : this.host
          .cornersOf(this.home)
          .map((radius) => `${String(radius * scale)}px`)
          .join(' ');
  }

  // What is shown and where, said on the canvas for the tests: the frame on top, whether it is at rest
  // with all it holds, and where its corner is in the window and its pixels a unit
  private tell(shown: Shown, placed: Placed): void {
    const top = placed.overlays.at(-1) ?? placed.screen;
    const { dataset } = this.canvas;
    dataset['screen'] = shown.overlays.at(-1) ?? shown.screen;
    dataset['rest'] = String(!this.coming && this.topShot?.settled === true);
    dataset['place'] = [
      top.minX / this.ratio,
      top.minY / this.ratio,
      placed.scale / this.ratio,
    ].join(' ');
  }
}

/**
 * round
 *
 * Args:    canvas: a frame's picture; corners: its radii in board units; scale: pixels a unit
 * Purpose: what lies past its rounded corners taken away: the board behind the frame is not of it
 */
export function round(canvas: HTMLCanvasElement, corners: readonly number[], scale: number): void {
  const context = canvas.getContext('2d');

  if (!context || corners.every((radius) => radius === 0)) {
    return;
  }

  context.globalCompositeOperation = 'destination-in';
  context.beginPath();
  context.roundRect(
    0,
    0,
    canvas.width,
    canvas.height,
    corners.map((radius) => radius * scale),
  );
  context.fill();
  context.globalCompositeOperation = 'source-over';
}
