// A note's ink drawn and handled in its editor (docs/specs/ribbon-unified.md, items 14 to 17): an
// SVG laid over the editor draws each stroke where its line is now (its anchor's line block, so it
// moves with the text), and takes the pointer while the Pencil or the Eraser is the tool: a line
// drawn is smoothed as on a board (keepStroke) and kept on the line it starts on, a drag of the
// Eraser (or of a pen's eraser end) deletes the strokes it passes over, whole, as one step. With
// Select, a press on a stroke selects it, Delete deletes it, Escape lets it go. Each stroke's
// outline is built once; a change of the text only moves them.
import { BRICK_COLORS } from '@applied/contracts/brick';
import { STROKE_HIGHLIGHTER, toBase64 } from '@applied/contracts/stroke';
import { Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import {
  keepStroke,
  pointsOf,
  strokeDistance,
  strokeHalf,
  strokeOutline,
  type RawPoint,
} from '../board/stroke-shape.js';
import { addInk, inkField, inkStep, inkStrokes, removeInk, type InkStroke } from './ink.js';

/**
 * InkTool
 *
 * Usage:  what a press on the note does, and the Pencil's settings: its colour's index, its
 *         width's index and its kind (pen or highlighter).
 */
export interface InkTool {
  tool: 'select' | 'pencil' | 'eraser';
  color: number;
  width: number;
  kind: number;
}

const SELECT: InkTool = { tool: 'select', color: 0, width: 1, kind: 0 };

/** The tool given to the note's editor, as the ribbon chose it. */
export const setInkTool = StateEffect.define<InkTool>();

const inkToolField = StateField.define<InkTool>({
  create: () => SELECT,
  update: (value, transaction) =>
    transaction.effects.reduce(
      (tool, effect) => (effect.is(setInkTool) ? effect.value : tool),
      value,
    ),
});

// How near a stroke a press or the Eraser must be to reach it, in CSS pixels
const REACH_PX = 4;
// A highlighter's line seen through, as on a board (board-strokes.ts)
const HIGHLIGHTER_ALPHA = 0.35;
const SVG = 'http://www.w3.org/2000/svg';

// A colour's index as CSS
const cssColor = (index: number): string =>
  `#${(BRICK_COLORS[index] ?? BRICK_COLORS[0]).toString(16).padStart(6, '0')}`;

// A stroke's drawing: its outline, built once, and its bytes, for the hit test
interface Drawn {
  path: SVGPathElement;
  bytes: Uint8Array;
}

class InkView {
  private readonly svg: SVGSVGElement;
  private readonly live: SVGPathElement;
  private readonly frame: SVGRectElement;
  private readonly drawn = new Map<number, Drawn>();
  // Where the column's left and the text's top are, from the editor's own top-left
  private offset = { x: 0, y: 0 };
  // The line under way, in the text's coordinates; the strokes the Eraser has passed over
  private drawing: RawPoint[] | undefined;
  private erasing: Set<number> | undefined;
  private erasedFrom: { clientX: number; clientY: number } | undefined;
  private pointer: number | undefined;
  selected: number | undefined;

  constructor(private readonly view: EditorView) {
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.classList.add('cm-ink');
    this.svg.setAttribute('aria-hidden', 'true');
    this.frame = document.createElementNS(SVG, 'rect');
    this.frame.classList.add('cm-ink-selected');
    this.live = document.createElementNS(SVG, 'path');
    this.live.classList.add('cm-ink-live');
    this.svg.append(this.frame, this.live);
    view.dom.append(this.svg);
    this.svg.addEventListener('pointerdown', this.down);
    this.svg.addEventListener('pointermove', this.move);
    this.svg.addEventListener('pointerup', this.up);
    this.svg.addEventListener('pointercancel', this.up);
    this.sync();
    this.measure();
  }

  update(update: ViewUpdate): void {
    const inkChanged = update.startState.field(inkField) !== update.state.field(inkField);
    const toolChanged = update.startState.field(inkToolField) !== update.state.field(inkToolField);

    if (update.docChanged || (toolChanged && this.tool().tool !== 'select')) {
      this.selected = undefined;
    }

    if (toolChanged) {
      this.sync();
    }

    if (
      inkChanged ||
      toolChanged ||
      update.docChanged ||
      update.geometryChanged ||
      update.viewportChanged
    ) {
      this.measure();
    }
  }

  destroy(): void {
    this.svg.remove();
  }

  private tool(): InkTool {
    return this.view.state.field(inkToolField);
  }

  // The SVG takes the pointer while the Pencil or the Eraser is the tool, and lets it through
  // to the text otherwise
  private sync(): void {
    const tool = this.tool().tool;
    this.svg.classList.toggle('cm-ink-drawing', tool === 'pencil');
    this.svg.classList.toggle('cm-ink-erasing', tool === 'eraser');
  }

  /** The strokes drawn again once the editor's layout is read. */
  measure(): void {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const dom = view.dom.getBoundingClientRect();
        const content = view.contentDOM.getBoundingClientRect();
        return { x: content.left - dom.left, y: view.documentTop - dom.top };
      },
      write: (offset) => {
        this.offset = offset;
        this.draw();
      },
    });
  }

  // A stroke's box in the text's coordinates: x from the column's left, y from the text's top
  private boxOf(stroke: InkStroke): { x: number; y: number; width: number; height: number } {
    const top = this.view.lineBlockAt(stroke.anchor).top;
    return { x: stroke.x, y: top + stroke.y, width: stroke.width, height: stroke.height };
  }

  private draw(): void {
    const strokes = this.view.state.field(inkField);
    const kept = new Set<number>();
    let frame: { x: number; y: number; width: number; height: number } | undefined;

    for (const stroke of strokes) {
      kept.add(stroke.id);
      let drawn = this.drawn.get(stroke.id);

      if (!drawn) {
        const bytes = pointsOf(stroke.points);
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute(
          'd',
          strokeOutline({ x: 0, y: 0, width: stroke.width, height: stroke.height }, bytes),
        );
        path.dataset['stroke'] = String(stroke.id);
        this.svg.insertBefore(path, this.frame);
        drawn = { path, bytes };
        this.drawn.set(stroke.id, drawn);
      }

      const box = this.boxOf(stroke);
      const highlighter = drawn.bytes[2] === STROKE_HIGHLIGHTER;
      drawn.path.setAttribute(
        'transform',
        `translate(${String(this.offset.x + box.x)} ${String(this.offset.y + box.y)})`,
      );
      drawn.path.setAttribute('fill', cssColor(stroke.color));
      drawn.path.setAttribute('fill-opacity', highlighter ? String(HIGHLIGHTER_ALPHA) : '1');
      drawn.path.classList.toggle('cm-ink-erased', this.erasing?.has(stroke.id) === true);

      if (stroke.id === this.selected) {
        frame = box;
      }
    }

    for (const [id, drawn] of this.drawn) {
      if (!kept.has(id)) {
        drawn.path.remove();
        this.drawn.delete(id);
      }
    }

    if (this.selected !== undefined && !kept.has(this.selected)) {
      this.selected = undefined;
    }

    this.frame.style.display = frame ? '' : 'none';

    if (frame) {
      const pad = REACH_PX;
      this.frame.setAttribute('x', String(this.offset.x + frame.x - pad));
      this.frame.setAttribute('y', String(this.offset.y + frame.y - pad));
      this.frame.setAttribute('width', String(frame.width + 2 * pad));
      this.frame.setAttribute('height', String(frame.height + 2 * pad));
    }
  }

  // A point of the screen in the text's coordinates
  private at(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const content = this.view.contentDOM.getBoundingClientRect();
    return { x: event.clientX - content.left, y: event.clientY - this.view.documentTop };
  }

  /**
   * strokeAt
   *
   * Args:    event: a point of the screen
   * Returns: the topmost stroke within reach of it, if any
   */
  strokeAt(event: { clientX: number; clientY: number }): number | undefined {
    const { x, y } = this.at(event);
    const strokes = this.view.state.field(inkField);

    for (let i = strokes.length - 1; i >= 0; i--) {
      const stroke = strokes[i];

      if (!stroke) {
        continue;
      }

      const box = this.boxOf(stroke);

      if (
        x < box.x - REACH_PX * 4 ||
        x > box.x + box.width + REACH_PX * 4 ||
        y < box.y - REACH_PX * 4 ||
        y > box.y + box.height + REACH_PX * 4
      ) {
        continue;
      }

      if (strokeDistance(x, y, box, pointsOf(stroke.points)) <= REACH_PX) {
        return stroke.id;
      }
    }

    return undefined;
  }

  /**
   * select
   *
   * Args:    id: a stroke's, undefined for none
   * Purpose: the stroke framed as selected, for Delete
   */
  select(id: number | undefined): void {
    this.selected = id;
    this.draw();
  }

  /**
   * deleteSelected
   *
   * Returns: whether a stroke was selected: deleted, as one step of the history
   */
  deleteSelected(): boolean {
    const id = this.selected;

    if (id === undefined) {
      return false;
    }

    this.selected = undefined;
    this.view.dispatch(inkStep(removeInk.of([id])));
    return true;
  }

  // A raw point of the pointer, its pressure a pen's alone
  private rawOf(event: PointerEvent): RawPoint {
    const { x, y } = this.at(event);
    return {
      x,
      y,
      pressure: event.pointerType === 'pen' ? event.pressure : undefined,
      time: event.timeStamp,
    };
  }

  // The strokes within reach of a point marked for the Eraser, and of the way from the last
  // point to it, every few pixels, so a quick drag does not jump over a line
  private erase(event: PointerEvent): void {
    const last = this.erasedFrom ?? event;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(event.clientX - last.clientX, event.clientY - last.clientY) / REACH_PX),
    );
    let found = false;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const id = this.strokeAt({
        clientX: last.clientX + (event.clientX - last.clientX) * t,
        clientY: last.clientY + (event.clientY - last.clientY) * t,
      });

      if (id !== undefined && this.erasing && !this.erasing.has(id)) {
        this.erasing.add(id);
        found = true;
      }
    }

    this.erasedFrom = { clientX: event.clientX, clientY: event.clientY };

    if (found) {
      this.draw();
    }
  }

  private readonly down = (event: PointerEvent): void => {
    if (this.pointer !== undefined || (event.button !== 0 && event.button !== 5)) {
      return;
    }

    event.preventDefault();
    this.svg.setPointerCapture(event.pointerId);
    this.pointer = event.pointerId;
    this.selected = undefined;

    // The Eraser, or a pen's eraser end (button 5) whatever the tool
    if (this.tool().tool === 'eraser' || event.button === 5) {
      this.erasing = new Set();
      this.erasedFrom = undefined;
      this.erase(event);
    } else {
      this.drawing = [this.rawOf(event)];
      const settings = this.tool();
      this.live.setAttribute('stroke', cssColor(settings.color));
      this.live.setAttribute('stroke-width', String(2 * strokeHalf(settings.width, settings.kind)));
      this.live.setAttribute(
        'stroke-opacity',
        settings.kind === STROKE_HIGHLIGHTER ? String(HIGHLIGHTER_ALPHA) : '1',
      );
      this.drawLive();
    }
  };

  private readonly move = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) {
      return;
    }

    const events = event.getCoalescedEvents().length > 0 ? event.getCoalescedEvents() : [event];

    if (this.erasing) {
      events.forEach((one) => {
        this.erase(one);
      });
    } else if (this.drawing) {
      this.drawing.push(...events.map((one) => this.rawOf(one)));
      this.drawLive();
    }
  };

  private readonly up = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) {
      return;
    }

    this.pointer = undefined;
    const erased = this.erasing;
    const drawn = this.drawing;
    this.erasing = undefined;
    this.drawing = undefined;
    this.live.removeAttribute('d');

    if (erased && erased.size > 0) {
      this.view.dispatch(inkStep(removeInk.of([...erased])));
    } else if (erased) {
      this.draw();
    }

    if (drawn && drawn.length > 0) {
      this.keep(drawn);
    }
  };

  private drawLive(): void {
    const points = this.drawing ?? [];
    const first = points[0];

    if (!first) {
      return;
    }

    const path = points
      .map(
        (point, i) =>
          `${i === 0 ? 'M' : 'L'}${String(this.offset.x + point.x)} ${String(this.offset.y + point.y)}`,
      )
      .join('');
    // A dot is a line of no length, drawn by its round cap
    this.live.setAttribute('d', points.length === 1 ? `${path}l0 0.01` : path);
  }

  // The line drawn kept as strokes on the line it starts on, as one step of the history
  private keep(raw: RawPoint[]): void {
    const settings = this.tool();
    const first = raw[0];

    if (!first) {
      return;
    }

    const block = this.view.lineBlockAtHeight(Math.max(0, first.y));
    const anchor = this.view.state.doc.lineAt(block.from).from;
    const kept = keepStroke(raw, settings.width, settings.kind, 1);

    if (kept.length === 0) {
      return;
    }

    this.view.dispatch(
      inkStep(
        addInk.of(
          inkStrokes(
            kept.map((stroke) => ({
              anchor,
              x: stroke.x,
              y: stroke.y - block.top,
              width: stroke.width,
              height: stroke.height,
              color: settings.color,
              points: toBase64(stroke.points),
            })),
          ),
        ),
      ),
    );
  }
}

const inkPlugin = ViewPlugin.fromClass(InkView);

/**
 * inkView
 *
 * Returns: the note's ink drawn over its text, the tool's field, and the presses and keys of
 *          Select on a stroke
 */
export function inkView(): Extension {
  return [
    inkToolField,
    inkPlugin,
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        const ink = view.plugin(inkPlugin);

        if (!ink || event.button !== 0 || view.state.field(inkToolField).tool !== 'select') {
          return false;
        }

        const id = ink.strokeAt(event);
        ink.select(id);

        if (id === undefined) {
          return false;
        }

        // The stroke selected rather than a caret placed under it; the keys go to the editor
        event.preventDefault();
        view.focus();
        return true;
      },
    }),
    Prec.high(
      keymap.of([
        { key: 'Delete', run: (view) => view.plugin(inkPlugin)?.deleteSelected() ?? false },
        { key: 'Backspace', run: (view) => view.plugin(inkPlugin)?.deleteSelected() ?? false },
        {
          key: 'Escape',
          run: (view) => {
            const ink = view.plugin(inkPlugin);

            if (ink?.selected === undefined) {
              return false;
            }

            ink.select(undefined);
            return true;
          },
        },
      ]),
    ),
  ];
}
