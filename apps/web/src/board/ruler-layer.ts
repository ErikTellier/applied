// The rulers and the guides on the screen (docs/specs/variables-and-prefabs.md, item 8): two canvases
// along the top and the left of the board, numbered in the page's units, and a thin line for each of
// the page's guides, laid over the board in its host. A press on a ruler pulls a new guide out of it,
// a press on a guide moves it, and letting one go on its ruler takes it away; the page's guides are
// then given whole to `onGuides`, which keeps them with the page as one step of the history. Made
// when the rulers are shown and removed when they are hidden: with the rulers off nothing of it is
// in the page and nothing is drawn or computed. Drawn again at most once a frame, when the view, the
// size or the guides change, never on a frame where none did.
import type { PageGuide } from '../api/notebook.js';
import type { Point, View, Viewport } from './camera.js';
import {
  GUIDE_REACH,
  guideAt,
  guideScreen,
  onRuler,
  RULER_SIZE,
  rulerLabel,
  rulerMarks,
  rulerStep,
} from './rulers.js';
import { GUIDE_COLOR } from './snap.js';

// What the rulers are drawn with: the panels' surface, their lines and muted text
const SURFACE = '#ffffff';
const LINE = '#d5d9df';
const TEXT = '#5b6270';
const GUIDE = `#${GUIDE_COLOR.toString(16).padStart(6, '0')}`;

/**
 * RulerScene
 *
 * Usage:  what the rulers show: the view, the board's size, the page's origin on the plane and its
 *         guides.
 */
export interface RulerScene {
  view: View;
  viewport: Viewport;
  origin: Point;
  guides: readonly PageGuide[];
}

// A guide being dragged: its index among the page's (-1 for a new one), its axis and where it is
type Dragged = { index: number; axis: 'x' | 'y'; at: number; pointer: number };

/**
 * RulerLayer
 *
 * Usage:  made on the board's host when the rulers are shown; `show(scene)` at each change of what
 *         they show; `destroy()` when they are hidden. `onGuides` is called with the page's guides
 *         once a drag changed them.
 */
export class RulerLayer {
  private readonly root: HTMLDivElement;
  private readonly top: HTMLCanvasElement;
  private readonly left: HTMLCanvasElement;
  private readonly lines: HTMLDivElement;
  private scene: RulerScene | undefined;
  private frame = 0;
  private dragged: Dragged | undefined;

  constructor(
    private readonly host: HTMLElement,
    private readonly onGuides: (guides: PageGuide[]) => void,
  ) {
    this.root = document.createElement('div');
    this.root.dataset['testid'] = 'rulers';
    Object.assign(this.root.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      // Over the board's canvas and its HTML texts, under the panels laid over the board
      zIndex: '1',
    });
    this.lines = document.createElement('div');
    Object.assign(this.lines.style, { position: 'absolute', inset: '0' });
    this.top = this.ruler('top', 'Top ruler: drag down to add a guide');
    this.left = this.ruler('left', 'Left ruler: drag right to add a guide');
    const corner = document.createElement('div');
    Object.assign(corner.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${String(RULER_SIZE)}px`,
      height: `${String(RULER_SIZE)}px`,
      background: SURFACE,
      borderRight: `1px solid ${LINE}`,
      borderBottom: `1px solid ${LINE}`,
      boxSizing: 'border-box',
      pointerEvents: 'auto',
    });
    this.root.append(this.lines, this.top, this.left, corner);
    host.append(this.root);
  }

  /**
   * show
   *
   * Args:    scene: what the rulers show now
   * Purpose: drawn again at the next frame, once however many times it is called before it
   */
  show(scene: RulerScene): void {
    this.scene = scene;

    if (this.frame === 0) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
    }
  }

  /** The rulers and the guides taken out of the page. */
  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.root.remove();
  }

  // A ruler's canvas, a press on it pulling a guide out
  private ruler(side: 'top' | 'left', label: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.dataset['testid'] = `ruler-${side}`;
    canvas.title = label;
    canvas.setAttribute('aria-label', label);
    Object.assign(canvas.style, {
      position: 'absolute',
      left: side === 'top' ? `${String(RULER_SIZE)}px` : '0',
      top: side === 'top' ? '0' : `${String(RULER_SIZE)}px`,
      pointerEvents: 'auto',
      cursor: side === 'top' ? 'row-resize' : 'col-resize',
    });
    canvas.addEventListener('pointerdown', (event) => {
      // A guide across comes out of the top ruler, one down out of the left
      this.press(event, -1, side === 'top' ? 'y' : 'x');
    });
    return canvas;
  }

  // A press on a ruler or a guide: the guide follows the pointer until it is let go
  private press(event: PointerEvent, index: number, axis: 'x' | 'y'): void {
    const scene = this.scene;

    if (!scene || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const point = this.pointOf(event);
    this.dragged = {
      index,
      axis,
      at: guideAt(axis, point, scene.view, scene.viewport, scene.origin),
      pointer: event.pointerId,
    };
    this.draw();

    const move = (next: PointerEvent): void => {
      const now = this.scene;

      if (!now || !this.dragged || next.pointerId !== this.dragged.pointer) {
        return;
      }

      this.dragged.at = guideAt(axis, this.pointOf(next), now.view, now.viewport, now.origin);
      this.draw();
    };
    const release = (last: PointerEvent): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', release);
      target.removeEventListener('pointercancel', release);
      const dragged = this.dragged;
      this.dragged = undefined;
      const now = this.scene;

      if (!dragged || !now) {
        return;
      }

      const gone = last.type === 'pointercancel' || onRuler(axis, this.pointOf(last));
      const guides = now.guides.filter((_, i) => i !== dragged.index);

      if (!gone) {
        guides.splice(dragged.index < 0 ? guides.length : dragged.index, 0, {
          axis,
          at: dragged.at,
        });
      }

      // A new guide let go on its ruler again changes nothing
      if (gone && dragged.index < 0) {
        this.draw();
        return;
      }

      this.scene = { ...now, guides };
      this.draw();
      this.onGuides(guides);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', release);
    target.addEventListener('pointercancel', release);
  }

  // A pointer's place in the board's CSS pixels
  private pointOf(event: PointerEvent): Point {
    const box = this.host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private draw(): void {
    const scene = this.scene;

    if (!scene) {
      return;
    }

    const { view, viewport, origin } = scene;
    const length = { x: viewport.width - RULER_SIZE, y: viewport.height - RULER_SIZE };
    this.drawRuler(this.top, 'x', length.x, view.centerX - origin.x, viewport.width, view.scale);
    this.drawRuler(this.left, 'y', length.y, view.centerY - origin.y, viewport.height, view.scale);
    this.drawGuides(scene);
  }

  // One ruler: its marks and numbers in the page's units, the guide dragged on it shown by its number
  private drawRuler(
    canvas: HTMLCanvasElement,
    axis: 'x' | 'y',
    length: number,
    centre: number,
    across: number,
    scale: number,
  ): void {
    const ratio = window.devicePixelRatio || 1;
    const width = axis === 'x' ? length : RULER_SIZE;
    const height = axis === 'x' ? RULER_SIZE : length;

    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${String(Math.max(0, width))}px`;
      canvas.style.height = `${String(Math.max(0, height))}px`;
    }

    const context = canvas.getContext('2d');

    if (!context) {
      return;
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = SURFACE;
    context.fillRect(0, 0, width, height);
    context.fillStyle = LINE;
    context.fillRect(
      axis === 'x' ? 0 : RULER_SIZE - 1,
      axis === 'x' ? RULER_SIZE - 1 : 0,
      axis === 'x' ? width : 1,
      axis === 'x' ? 1 : height,
    );

    // The ruler's own pixel `p` is the board's RULER_SIZE + p along its axis
    const placeOf = (unit: number): number => (unit - centre) * scale + across / 2 - RULER_SIZE;
    const from = centre + (RULER_SIZE - across / 2) / scale;
    const to = centre + across / 2 / scale;
    const step = rulerStep(scale);
    const { major, minor } = rulerMarks(from, to, step);
    context.fillStyle = TEXT;
    context.font = '10px inter, system-ui, sans-serif';
    context.textBaseline = 'top';

    for (const unit of minor) {
      this.mark(context, axis, Math.round(placeOf(unit)) + 0.5, 4);
    }

    for (const unit of major) {
      const place = Math.round(placeOf(unit)) + 0.5;
      this.mark(context, axis, place, 8);
      this.label(context, axis, place, rulerLabel(unit));
    }

    const dragged = this.dragged;

    if (dragged && dragged.axis === axis) {
      const place = Math.round(placeOf(dragged.at)) + 0.5;
      context.fillStyle = GUIDE;
      this.mark(context, axis, place, RULER_SIZE);
      this.label(context, axis, place, rulerLabel(dragged.at));
    }
  }

  private mark(context: CanvasRenderingContext2D, axis: 'x' | 'y', place: number, size: number) {
    if (axis === 'x') {
      context.fillRect(place - 0.5, RULER_SIZE - size, 1, size);
    } else {
      context.fillRect(RULER_SIZE - size, place - 0.5, size, 1);
    }
  }

  private label(context: CanvasRenderingContext2D, axis: 'x' | 'y', place: number, text: string) {
    if (axis === 'x') {
      context.fillText(text, place + 3, 2);
      return;
    }

    // Written upwards along the left ruler
    context.save();
    context.translate(2, place - 3);
    context.rotate(-Math.PI / 2);
    context.fillText(text, 0, 0);
    context.restore();
  }

  // The guides across the board, each a line with a reach on both sides that a press takes
  private drawGuides(scene: RulerScene): void {
    const { view, viewport, origin } = scene;
    const shown = scene.guides.map((guide, index) =>
      this.dragged?.index === index ? { ...guide, at: this.dragged.at } : guide,
    );

    if (this.dragged?.index === -1) {
      shown.push({ axis: this.dragged.axis, at: this.dragged.at });
    }

    while (this.lines.children.length > shown.length) {
      this.lines.lastElementChild?.remove();
    }

    shown.forEach((guide, index) => {
      const line = (this.lines.children[index] as HTMLDivElement | undefined) ?? this.newLine();
      const place = guideScreen(guide, view, viewport, origin);
      const down = guide.axis === 'x';
      const reach = GUIDE_REACH;
      line.dataset['axis'] = guide.axis;
      line.dataset['at'] = String(guide.at);
      line.dataset['index'] = String(index);
      line.title = `Guide at ${down ? 'X' : 'Y'} ${rulerLabel(guide.at)}: drag onto its ruler to remove`;
      Object.assign(line.style, {
        left: down ? `${String(place - reach)}px` : '0',
        top: down ? '0' : `${String(place - reach)}px`,
        width: down ? `${String(reach * 2 + 1)}px` : '100%',
        height: down ? '100%' : `${String(reach * 2 + 1)}px`,
        cursor: down ? 'col-resize' : 'row-resize',
        background: down
          ? `linear-gradient(to right, transparent ${String(reach)}px, ${GUIDE} ${String(reach)}px, ${GUIDE} ${String(reach + 1)}px, transparent ${String(reach + 1)}px)`
          : `linear-gradient(to bottom, transparent ${String(reach)}px, ${GUIDE} ${String(reach)}px, ${GUIDE} ${String(reach + 1)}px, transparent ${String(reach + 1)}px)`,
      });
    });
  }

  private newLine(): HTMLDivElement {
    const line = document.createElement('div');
    line.dataset['testid'] = 'guide';
    Object.assign(line.style, { position: 'absolute', pointerEvents: 'auto' });
    line.addEventListener('pointerdown', (event) => {
      const index = Number(line.dataset['index']);
      const guide = this.scene?.guides[index];

      if (guide) {
        this.press(event, index, guide.axis);
      }
    });
    this.lines.append(line);
    return line;
  }
}
