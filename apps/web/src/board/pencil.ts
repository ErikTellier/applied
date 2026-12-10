// The Pencil (docs/specs/pencil.md, Key functionality 1 to 4): the line drawn while the left button
// is held, every point the browser saw (its coalesced events) kept with the pen's pressure and the
// time, shown as it grows; once released, the strokes to create (stroke-shape.ts keeps them
// smoothed and thinned). The tool stays on after a line, until V or Escape; its colour, width and
// kind are its settings, which the inspector's Pencil card sets.
import { COLOR_INK } from '@applied/contracts/brick';
import { STROKE_MEDIUM, STROKE_PEN } from '@applied/contracts/stroke';
import { keepStroke, type KeptStroke, type RawPoint } from './stroke-shape.js';

/**
 * PencilSettings
 *
 * Usage:  what the Pencil's next line takes: its colour's index, its width's index, its kind.
 */
export interface PencilSettings {
  color: number;
  width: number;
  kind: number;
}

/**
 * Pencil
 *
 * Usage:  press() at the button's press, add() at each move with the points seen since, release()
 *         at its release for the strokes to create; `drawing` the line under way (for the
 *         renderer), `version` changing with it and `onChange` told; cancel() forgets it.
 */
export class Pencil {
  /** The settings the next line takes. */
  settings: PencilSettings = { color: COLOR_INK, width: STROKE_MEDIUM, kind: STROKE_PEN };

  /** The line under way, undefined when none is. */
  drawing: RawPoint[] | undefined;

  /** Changes whenever the line under way does, so it is drawn again only then. */
  version = 0;

  /** The version the renderer drew last: `version` once the line under way is on the screen. */
  drawn = 0;

  /** Called when the line under way changed: the renderer draws a frame. */
  onChange: () => void = () => undefined;

  /** Whether a line is under way. */
  get busy(): boolean {
    return this.drawing !== undefined;
  }

  /**
   * press
   *
   * Args:    point: the press, on the board, its pressure and time
   */
  press(point: RawPoint): void {
    this.drawing = [point];
    this.version += 1;
    this.onChange();
  }

  /**
   * add
   *
   * Args:    points: the points seen since the last, on the board, in order
   */
  add(points: readonly RawPoint[]): void {
    if (!this.drawing) {
      return;
    }

    for (const point of points) {
      const last = this.drawing[this.drawing.length - 1];

      // A point where the last one is adds nothing to the line
      if (last?.x !== point.x || last.y !== point.y) {
        this.drawing.push(point);
      }
    }

    this.version += 1;
    this.onChange();
  }

  /**
   * release
   *
   * Args:    zoom: screen pixels a board unit, the line thinned to what is seen at it
   * Returns: the strokes to create from the line, none when no line was under way
   */
  release(zoom: number): KeptStroke[] {
    const drawing = this.drawing;
    this.cancel();

    return drawing ? keepStroke(drawing, this.settings.width, this.settings.kind, zoom) : [];
  }

  /** The line under way forgotten. */
  cancel(): void {
    if (this.drawing) {
      this.drawing = undefined;
      this.version += 1;
      this.onChange();
    }
  }
}
