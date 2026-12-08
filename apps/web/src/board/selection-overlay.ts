// The selection drawn (docs/specs/selection.md, Key functionality 1 and 3, the design's "États"):
// the hovered brick's halo, each selected brick's frame, the eight handles and the size of a
// brick selected alone, the common frame of several, the selection rectangle; the border of a
// brick whose text is open (docs/specs/text-editing.md); the brick being drawn with the Rectangle
// tool, as it will be (docs/specs/interface-shell.md). In screen pixels
// over the board, the same at any zoom: two PixiJS Graphics, built again only when the
// selection, the bricks or the view changed; the size label a Text in Inter. The selected
// bricks' frames have their own Graphics, which a drag or a pan only moves: PixiJS lays a
// stroke's triangles out again whenever its Graphics changes, and the thousand frames of a drag
// cost 7 ms a frame laid out again (docs/specs/selection.md, As built). Under them, the guides
// of a move or a resize snapped (docs/specs/snap-guides.md): their own Graphics, drawn again
// with the gesture.
import { Container, Graphics, Text } from 'pixi.js';
import { BORDER_WIDTHS, BRICK_BORDER_COLOR, BRICK_FILLS } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { boardToScreen, type Point, type View, type Viewport } from './camera.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import { FRAME_OFFSET_PX, HANDLES, type Selection } from './selection.js';
import { GUIDE_COLOR, type Guide } from './snap.js';

// The design's colours
const SELECTED = 0x2563eb;
const HALO = 0xbfd3fb;
const WHITE = 0xffffff;

// The halo's width; the frame's line; its corners at zoom 100 %
const HALO_PX = 3;
const FRAME_LINE_PX = 1.5;
const FRAME_RADIUS_PX = 10;

// A brick's corners, in board units (the shader's RADIUS)
const BRICK_RADIUS = 8;

// The handles: their side, line and corners
const HANDLE_PX = 8;
const HANDLE_RADIUS_PX = 2;

// The size label: its least size, corners, its gap under the brick, its font
const LABEL_WIDTH_PX = 72;
const LABEL_HEIGHT_PX = 20;
const LABEL_RADIUS_PX = 4;
const LABEL_GAP_PX = 20;
const LABEL_PADDING_PX = 8;
const LABEL_FONT_PX = 11;

// The selection rectangle's fill opacity
const RECT_ALPHA = 0.08;

// The size of a guide's crosses, in pixels
const GUIDE_MARK_PX = 5;

// Two places closer than this, in pixels, are the same: a frame moved with the others
const SAME_PX = 1e-6;

/**
 * OverlayBricks
 *
 * Usage:  how the overlay reads the bricks (BoardEditor implements it), and a count that grows
 * whenever one changes.
 */
export interface OverlayBricks {
  fieldsOf: (key: string) => BrickFields | undefined;
  readonly edits: number;
}

/**
 * SelectionOverlay
 *
 * Usage:  add `layer` over the board; update() before each frame.
 */
export class SelectionOverlay {
  readonly layer = new Container();
  private readonly graphics = new Graphics();
  private readonly guides = new Graphics();
  // The frames, and the rectangles and corners they were built with (x, y, width, height each)
  private readonly frames = new Graphics();
  private framesBuilt = new Float64Array(0);
  private framesRadius = Number.NaN;
  private readonly label = new Container();
  private readonly labelBack = new Graphics();
  private readonly labelText = new Text({
    text: '',
    style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: WHITE },
  });
  private drawn = '';

  constructor(onFont: () => void) {
    this.label.addChild(this.labelBack, this.labelText);
    this.layer.addChild(this.guides, this.frames, this.graphics, this.label);
    this.label.visible = false;
    // The label in Inter once loaded (the bricks load it too)
    void document.fonts.load(`${String(LABEL_FONT_PX)}px Inter`).then(() => {
      this.drawn = '';
      this.labelText.text = '';
      onFont();
    });
  }

  /**
   * update
   *
   * Args:    selection, bricks: what to draw; view, viewport: where; drawing: the brick being
   *          drawn with the Rectangle tool, if any
   * Returns: whether it drew anything; built again only when one of them changed
   */
  update(
    selection: Selection,
    bricks: OverlayBricks,
    view: View,
    viewport: Viewport,
    drawing?: BrickFields,
  ): boolean {
    const state = [
      drawing ? [drawing.x, drawing.y, drawing.width, drawing.height].join(',') : '',
      selection.version,
      bricks.edits,
      view.centerX,
      view.centerY,
      view.scale,
      viewport.width,
      viewport.height,
    ].join(' ');

    if (state === this.drawn) {
      return this.layer.visible;
    }

    this.drawn = state;
    const g = this.graphics.clear();
    this.label.visible = false;
    const detailed = view.scale >= SQUARES_MIN_SCALE;
    const screenRect = (fields: BrickFields): ScreenRect => {
      const topLeft = boardToScreen(view, viewport, fields);
      return {
        x: topLeft.x,
        y: topLeft.y,
        width: fields.width * view.scale,
        height: fields.height * view.scale,
      };
    };
    const brickRadius = (rect: ScreenRect): number =>
      Math.min(BRICK_RADIUS * view.scale, rect.width / 2, rect.height / 2);
    const frameRadius = FRAME_RADIUS_PX * Math.min(1, view.scale);
    let any = false;

    // The halo: 3 px around the brick's rounded rectangle, its line centred 1.5 px out
    const hovered =
      selection.hovered === undefined ? undefined : bricks.fieldsOf(selection.hovered);

    if (hovered && detailed && !selection.busy) {
      const rect = screenRect(hovered);
      const out = HALO_PX / 2;
      g.roundRect(
        rect.x - out,
        rect.y - out,
        rect.width + 2 * out,
        rect.height + 2 * out,
        brickRadius(rect) + out,
      ).stroke({ width: HALO_PX, color: HALO });
      any = true;
    }

    // The brick whose text is open (text-editing.md): its border in the selection's colour, at
    // least 1.5 px, over its own; no frame, handles nor size
    const edited = selection.editing === undefined ? undefined : bricks.fieldsOf(selection.editing);

    if (edited) {
      const rect = screenRect(edited);
      const width = Math.max(FRAME_LINE_PX, (BORDER_WIDTHS[edited.border] ?? 0) * view.scale);
      g.roundRect(rect.x, rect.y, rect.width, rect.height, brickRadius(rect)).stroke({
        width,
        color: SELECTED,
        alignment: 1,
      });
      any = true;
    }

    any = this.drawGuides(selection.guides, view, viewport) || any;

    // Each brick's frame, and the rectangle holding them all
    const frames: ScreenRect[] = [];

    for (const key of edited ? [] : selection.selected) {
      const fields = bricks.fieldsOf(key);

      if (fields) {
        frames.push(screenRect(fields));
      }
    }

    this.drawFrames(frames, frameRadius);

    const alone = selection.alone === undefined ? undefined : bricks.fieldsOf(selection.alone);

    if (alone && frames.length === 1 && detailed) {
      const rect = frames[0] ?? screenRect(alone);
      this.handles(g, rect);
      this.sizeLabel(alone, rect);
    }

    any ||= frames.length > 0;

    // The brick being drawn, as it will be: its fill, its border, its corners
    if (drawing) {
      const rect = screenRect(drawing);
      g.roundRect(rect.x, rect.y, rect.width, rect.height, brickRadius(rect))
        .fill({ color: BRICK_FILLS[drawing.fill] ?? WHITE })
        .stroke({
          width: (BORDER_WIDTHS[drawing.border] ?? 0) * view.scale,
          color: BRICK_BORDER_COLOR,
          alignment: 1,
        });
      any = true;
    }

    // The selection rectangle
    const dragged = selection.rect;

    if (dragged) {
      const topLeft = boardToScreen(view, viewport, { x: dragged.minX, y: dragged.minY });
      const width = (dragged.maxX - dragged.minX) * view.scale;
      const height = (dragged.maxY - dragged.minY) * view.scale;
      g.rect(topLeft.x, topLeft.y, width, height)
        .fill({ color: SELECTED, alpha: RECT_ALPHA })
        .stroke({ width: 1, color: SELECTED, alignment: 1 });
      any = true;
    }

    this.layer.visible = any;
    return any;
  }

  // Each frame, and the common frame of several: the Graphics moved when every frame moved by the
  // same offset since it was built, its size and corners the same (a drag, a pan); built again
  // otherwise
  private drawFrames(frames: ScreenRect[], radius: number): void {
    const moved = radius === this.framesRadius ? framesMoved(this.framesBuilt, frames) : undefined;

    if (moved) {
      this.frames.position.set(moved.x, moved.y);
      return;
    }

    const g = this.frames.clear();
    this.frames.position.set(0, 0);
    this.framesRadius = radius;
    this.framesBuilt = new Float64Array(frames.length * 4);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    frames.forEach((rect, i) => {
      this.framesBuilt.set([rect.x, rect.y, rect.width, rect.height], i * 4);
      frame(g, rect, radius);
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x + rect.width);
      maxY = Math.max(maxY, rect.y + rect.height);
    });

    if (frames.length > 1) {
      frame(g, { x: minX, y: minY, width: maxX - minX, height: maxY - minY }, radius);
    }
  }

  // Each guide: a line of 1 pixel along the line shared, a cross at each end of every brick on it
  private drawGuides(guides: readonly Guide[], view: View, viewport: Viewport): boolean {
    const g = this.guides.clear();

    for (const guide of guides) {
      // The line on the middle of a pixel, sharp; the ends along it
      const point = (along: number): Point =>
        boardToScreen(
          view,
          viewport,
          guide.axis === 'x' ? { x: guide.at, y: along } : { x: along, y: guide.at },
        );
      const from = point(guide.from);
      const to = point(guide.to);
      const across = Math.round(guide.axis === 'x' ? from.x : from.y) + 0.5;

      if (guide.axis === 'x') {
        g.moveTo(across, from.y).lineTo(across, to.y);
      } else {
        g.moveTo(from.x, across).lineTo(to.x, across);
      }

      for (const mark of guide.marks) {
        const at = point(mark);
        const x = guide.axis === 'x' ? across : at.x;
        const y = guide.axis === 'x' ? at.y : across;
        const half = GUIDE_MARK_PX / 2;
        g.moveTo(x - half, y - half)
          .lineTo(x + half, y + half)
          .moveTo(x - half, y + half)
          .lineTo(x + half, y - half);
      }
    }

    if (guides.length > 0) {
      g.stroke({ width: 1, color: GUIDE_COLOR });
    }

    return guides.length > 0;
  }

  // The eight handles, centred on the frame's line, its corners and the middles of its sides
  private handles(g: Graphics, rect: ScreenRect): void {
    const out = FRAME_OFFSET_PX + FRAME_LINE_PX / 2;
    const left = rect.x - out;
    const right = rect.x + rect.width + out;
    const top = rect.y - out;
    const bottom = rect.y + rect.height + out;
    const half = HANDLE_PX / 2;

    for (const handle of HANDLES) {
      const hx = handle.includes('w') ? left : handle.includes('e') ? right : (left + right) / 2;
      const hy = handle.includes('n') ? top : handle.includes('s') ? bottom : (top + bottom) / 2;
      g.roundRect(hx - half, hy - half, HANDLE_PX, HANDLE_PX, HANDLE_RADIUS_PX)
        .fill(WHITE)
        .stroke({ width: FRAME_LINE_PX, color: SELECTED, alignment: 1 });
    }
  }

  // "160 × 64" in a label under the brick, centred
  private sizeLabel(fields: BrickFields, rect: ScreenRect): void {
    const text = `${String(Math.round(fields.width))} × ${String(Math.round(fields.height))}`;

    if (this.labelText.text !== text) {
      this.labelText.text = text;
    }

    const width = Math.max(LABEL_WIDTH_PX, Math.ceil(this.labelText.width) + 2 * LABEL_PADDING_PX);
    this.labelBack.clear().roundRect(0, 0, width, LABEL_HEIGHT_PX, LABEL_RADIUS_PX).fill(SELECTED);
    this.labelText.position.set(
      Math.round((width - this.labelText.width) / 2),
      Math.round((LABEL_HEIGHT_PX - this.labelText.height) / 2),
    );
    this.label.position.set(
      Math.round(rect.x + rect.width / 2 - width / 2),
      Math.round(rect.y + rect.height + LABEL_GAP_PX),
    );
    this.label.visible = true;
  }
}

/**
 * framesMoved
 *
 * Args:    built: the frames' rectangles a Graphics was built with (x, y, width, height each, in
 *          pixels); frames: the rectangles now, in the same order
 * Returns: the offset that moves every built rectangle onto the one now, their sizes the same;
 *          undefined when there is none (a frame resized, added, removed) or no frame
 */
export function framesMoved(
  built: Float64Array,
  frames: readonly ScreenRect[],
): { x: number; y: number } | undefined {
  const first = frames[0];

  if (!first || frames.length * 4 !== built.length) {
    return undefined;
  }

  const dx = first.x - (built[0] ?? 0);
  const dy = first.y - (built[1] ?? 0);
  const same = frames.every((rect, i) => {
    const at = i * 4;
    return (
      Math.abs(rect.x - (built[at] ?? 0) - dx) < SAME_PX &&
      Math.abs(rect.y - (built[at + 1] ?? 0) - dy) < SAME_PX &&
      Math.abs(rect.width - (built[at + 2] ?? 0)) < SAME_PX &&
      Math.abs(rect.height - (built[at + 3] ?? 0)) < SAME_PX
    );
  });

  return same ? { x: dx, y: dy } : undefined;
}

/** A rectangle on the screen, in CSS pixels. */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// A frame 4 px outside the rectangle, its 1.5 px line from there outward
function frame(g: Graphics, rect: ScreenRect, radius: number): void {
  const out = FRAME_OFFSET_PX + FRAME_LINE_PX / 2;
  g.roundRect(
    rect.x - out,
    rect.y - out,
    rect.width + 2 * out,
    rect.height + 2 * out,
    radius + FRAME_LINE_PX / 2,
  ).stroke({ width: FRAME_LINE_PX, color: SELECTED });
}
