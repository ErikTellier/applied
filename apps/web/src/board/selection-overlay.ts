// The selection drawn (docs/specs/selection.md, Key functionality 1 and 3, the design's "États"):
// the hovered brick's halo, each selected brick's frame, the four corner handles and the size of a
// brick selected alone, the common frame of several, the selection rectangle; the border of a
// brick whose text is open (docs/specs/text-editing.md); the brick being drawn with the Rectangle
// tool, as it will be (docs/specs/interface-shell.md); under them, the guides of a move or a
// resize snapped (docs/specs/snap-guides.md); a disc at each end of the arrows selected (filled
// when anchored; the arrow itself drawn in blue by its mesh) and a thin box around their labels
// (docs/specs/arrow-text.md), and the anchors the A and L tools show on the brick under
// the pointer (docs/specs/arrows.md); the quick-connect handles of the brick hovered or selected
// alone, and the ghost of the copy a click on the one under the pointer makes
// (docs/specs/quick-connect.md); on a Database page, the hover band on the two rows of the
// relations hovered or selected (docs/specs/database-tables.md, item 9). In screen pixels over the board, the same at any
// zoom, drawn by the overlay's shader (docs/specs/overlay-lines.md): smooth, each line a whole
// number of device pixels on the pixel grid, the frame square cornered (selection-frame.md). Three
// instanced meshes (the guides, the frames, the rest over them), written again only when the
// selection, the bricks or the view changed; the size label a Text in Inter.
import {
  BADGE_RADIUS,
  BADGE_SIZE,
  BLOCK_COLUMN,
  BLOCK_ENUM_VALUE,
  CARD_LINE,
  CARD_RADIUS,
  MUTED,
  PILL_HEIGHT,
  UNIQUE_BADGE,
} from './table-blocks.js';
import { BLOCK_FONTS, FOOTER_ROW, ROW_PADDING } from '../diagrams/database-layout.js';
import { Container, Text } from 'pixi.js';
import { PLUS_PX, type DatabaseDecor, type DatabaseSheet } from './database-interaction.js';
import {
  BORDER_WIDTHS,
  BRICK_COLORS,
  BRICK_FILLS,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
} from '@applied/contracts/brick';
import {
  LAYOUT_COLUMN,
  LAYOUT_GAPS,
  unpackLayout,
  type LayoutBox,
} from '@applied/contracts/layout';
import type { BrickFields } from '@applied/contracts/change';
import {
  ROUTE_CURVED,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import type { ToolTarget } from './arrow-creation.js';
import {
  anchorEnd,
  curveMiddle,
  curveTangent,
  PILL_LABEL_CLEAR_PX,
  PILL_MIN_SEGMENT_PX,
  gripClearOf,
  routeEnd,
  segmentGrip,
  type SegmentGrip,
} from './arrow-route.js';
import {
  arrowKeyOf,
  isArrowKey,
  LABEL_GAP,
  labelBox,
  type Label,
  type PageArrow,
} from './arrows.js';
import { keyOf } from './live-layer.js';
import type { RowHandles } from './relation-links.js';
import { BLOCK_BORDER, BODY_PADDING_X, ROW_HEIGHT, rowTop } from '../diagrams/database-layout.js';
import { boardToScreen, type View, type Viewport } from './camera.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import { ROLE_RELATION } from '../diagrams/database.js';
import {
  brickRadius,
  crossSegments,
  exactBox,
  FRAME_LINE_PX,
  frameOutline,
  guideBox,
  handleBoxes,
  haloOutline,
  type Outline,
  lineWidth,
  snappedBox,
  THIN_LINE_PX,
  type CssRect,
} from './overlay-geometry.js';
import { createOverlayProgram, NONE, OverlayShapes, type Rgba } from './overlay-shapes.js';
import { HANDLE_SIZE_PX, handleCentre, SIDES, showsHandles } from './quick-connect.js';
import { turnedBox, turnPoint } from './rotation.js';
import { isBlock, TURN_HANDLE_PX, type Selection } from './selection.js';
import { GUIDE_COLOR, type Guide } from './snap.js';
import { pairsOf } from '../diagrams/database-model.js';
import { relationOfText, tableOfText } from '../diagrams/database-relations.js';
import { rowMiddles } from '../diagrams/relation-ends.js';

// The design's colours
const SELECTED: Rgba = { color: 0x2563eb, alpha: 1 };
const HALO: Rgba = { color: 0xbfd3fb, alpha: 1 };
// A locked object's frame and its padlock (docs/specs/lock.md): grey, as nothing can be done to it
const LOCKED: Rgba = { color: 0x9ca3af, alpha: 1 };
// The padlock shown at a locked object's top-right corner while the pointer is over it: its
// body's width and height and its shackle's height, in CSS pixels
const PADLOCK_W_PX = 10;
const PADLOCK_H_PX = 8;
const SHACKLE_PX = 4;
// A group's outline (docs/specs/groups.md): dashed, in the accent; lighter while inside it
const GROUP_LINE: Rgba = { color: SELECTED.color, alpha: 0.9 };
const GROUP_INSIDE: Rgba = { color: SELECTED.color, alpha: 0.35 };
// Its gap outside its members' frame, and its dashes and their gaps, in CSS pixels
const GROUP_GAP_PX = 6;
const DASH_PX = 4;
const WHITE = 0xffffff;
const WHITE_FILL: Rgba = { color: WHITE, alpha: 1 };
const GUIDE: Rgba = { color: GUIDE_COLOR, alpha: 1 };

// The selection rectangle's fill
const RECT_FILL: Rgba = { color: SELECTED.color, alpha: 0.08 };

// The size label: its least size, corners, its gap under the brick, its font
const LABEL_WIDTH_PX = 72;
const LABEL_HEIGHT_PX = 20;
const LABEL_RADIUS_PX = 4;
// Clear of the quick-connect handle under the brick (docs/specs/quick-connect.md)
const LABEL_GAP_PX = 44;
const LABEL_PADDING_PX = 8;
const LABEL_FONT_PX = 11;

// A layout frame's badge: how far above the frame (clear of its title's line), and its modes' names
// (docs/specs/container-layout.md, item 10); the drag's slot line's width
const BADGE_GAP_PX = 6;
const LAYOUT_NAMES = ['Free', 'Column', 'Row', 'Grid', 'Tree', 'Layers', 'Radial'];
const SLOT_LINE_PX = 2;
// The angle's label during a rotation: right of and under the pointer, in CSS pixels
const TURN_LABEL_PX = 16;

/**
 * OverlayBricks
 *
 * Usage:  how the overlay reads the bricks (BoardEditor implements it), and a count that grows
 * whenever one changes.
 */
export interface OverlayBricks {
  fieldsOf: (key: string) => BrickFields | undefined;
  readonly edits: number;
  arrowRoute?: (
    key: string,
  ) => { route: Float64Array; count: number; fields: PageArrow } | undefined;
  readonly arrowEdits?: number;
  labelOf?: (key: string) => Label | undefined;
  /** A group's members (docs/specs/groups.md), for its outline. */
  inGroup?: (group: number) => string[];
  /** The slot a drag would land in (docs/specs/container-layout.md, item 6), for its line. */
  layoutTarget?: () => { box: LayoutBox; mode: number } | undefined;
  /** The key a saved brick goes by on the page (a reference while it is live), for its marks. */
  keyOfId?: (id: number) => string;
  /** Whether the page is a Database page: its relations light their rows. */
  readonly database?: boolean;
}

/**
 * ProblemMarks
 *
 * Usage:  the bricks and arrows a diagram page's rules found a problem on, by id, each with its
 *         worst severity (MARK_ERROR or MARK_WARNING) (docs/specs/diagram-pages.md, items 6 and
 *         9). A diagram's container (a frame with a role: a table, an enum, a group) also gets a
 *         disc at its top right. A new object each time the problems change: the overlay draws
 *         again when it is another one.
 */
export interface ProblemMarks {
  bricks: ReadonlyMap<number, number>;
  arrows: ReadonlyMap<number, number>;
}

/** A problem's severities, as marks: an error is red, a warning amber. */
export const MARK_WARNING = 1;
export const MARK_ERROR = 2;

// The marks' colours (the board's red, the warning's amber), the outline's width and its gap
// outside the brick, the table's disc's diameter, in CSS pixels (docs/specs/diagram-pages.md,
// item 9)
const MARK_RED: Rgba = { color: 0xe5484d, alpha: 1 };
const MARK_AMBER: Rgba = { color: 0xf5a524, alpha: 1 };
const MARK_WHITE: Rgba = { color: 0xffffff, alpha: 1 };
const MARK_LINE_PX = 2;
const MARK_GAP_PX = 2;
const MARK_DISC_PX = 12;
const MARK_ARROW_PX = 3;
const MARK_ARROW: Rgba[] = [
  { color: 0xf5a524, alpha: 0.7 },
  { color: 0xe5484d, alpha: 0.7 },
];

// A row's hover band (docs/specs/database-tables.md, items 4 and 9): #F4F4F5 on the white card,
// drawn over the row as the ink faint enough to give that colour; its corners, in board units
const ROW_BAND: Rgba = { color: 0x18181b, alpha: 0.048 };
const ROW_BAND_RADIUS = 6;
// A selected column's row: the accent, faint (database-interaction.ts)
const COLUMN_SELECTED: Rgba = { color: 0x2563eb, alpha: 0.1 };
// A row's relation handle (docs/specs/database-editor.md, item 17): a disc on the card's edge, in
// CSS pixels, white ringed with the accent, filled with it under the pointer
const ROW_HANDLE_PX = 9;
const ROW_HANDLE_FILL: Rgba = { color: 0xffffff, alpha: 1 };
const ROW_HANDLE_SIDES = [SIDE_W, SIDE_E] as const;

// A table's unfolded footer (docs/specs/database-indexes.md, item 12): the card's white and line,
// its badges' grey (the key's ink for a unique index), its pills' grey, its texts' inks
const SHEET_FILL: Rgba = { color: 0xffffff, alpha: 1 };
const SHEET_LINE: Rgba = { color: CARD_LINE, alpha: 1 };
const SHEET_BADGE: Rgba = { color: UNIQUE_BADGE, alpha: 1 };
const SHEET_KEY: Rgba = { color: 0x18181b, alpha: 1 };
const SHEET_PILL: Rgba = { color: MUTED, alpha: 1 };
const SHEET_INK = 0x18181b;
const SHEET_MUTED = 0x71717a;

// An anchor's disc, and an arrow's end's, in CSS pixels
const ANCHOR_PX = 8;

// A segment's pill, along it and across it, in CSS pixels
const PILL_LONG_PX = 14;
const PILL_SHORT_PX = 6;

/**
 * SelectionOverlay
 *
 * Usage:  add `layer` over the board; update() before each frame.
 */
export class SelectionOverlay {
  readonly layer = new Container();
  private readonly guides: OverlayShapes;
  // The segment read while the pills are drawn, kept
  private readonly grip: SegmentGrip = { x: 0, y: 0, length: 0, vertical: false };
  // A curve's point, written in place
  private readonly curveAt = { x: 0, y: 0 };
  // A quick-connect handle's centre, and a stroke of its chevron, written in place
  private readonly handleAt = { x: 0, y: 0 };
  private readonly stroke = [0, 0, 0, 0];
  private readonly frames: OverlayShapes;
  private readonly shapes: OverlayShapes;
  // Under the frames: the problems' marks of a diagram page
  private readonly marks: OverlayShapes;
  private problems: ProblemMarks | undefined;
  // A Database page's columns selected, row hovered, "+" and reorder line
  private decor: DatabaseDecor | undefined;
  // The unfolded footer's texts, a pool over the marks: shown as many as its lines need
  private readonly sheetTexts = new Container();
  // Which problems' marks were drawn: a count bumped each time they change
  private problemsVersion = 0;
  private readonly labelText = new Text({
    text: '',
    style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: WHITE },
  });
  private readonly badgeText = new Text({
    text: '',
    style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: SELECTED.color },
  });
  private drawn = '';
  /** On a Database page, the handles of the row hovered (relation-links.ts), drawn when set. */
  rowHandles: RowHandles | undefined;

  /**
   * constructor
   *
   * Args:    onFont: called once Inter is loaded, the label to be drawn again; ratio: device
   *          pixels per CSS pixel, the renderer's resolution
   */
  constructor(
    onFont: () => void,
    private ratio: number,
  ) {
    const { program, corners, triangles } = createOverlayProgram();
    this.guides = new OverlayShapes(program, corners, triangles, ratio);
    this.frames = new OverlayShapes(program, corners, triangles, ratio);
    this.shapes = new OverlayShapes(program, corners, triangles, ratio);
    this.marks = new OverlayShapes(program, corners, triangles, ratio);
    this.layer.addChild(
      this.marks.mesh,
      this.sheetTexts,
      this.guides.mesh,
      this.frames.mesh,
      this.shapes.mesh,
      this.labelText,
    );
    this.labelText.resolution = ratio;
    this.labelText.visible = false;
    this.badgeText.resolution = ratio;
    this.badgeText.visible = false;
    // The badge's text joins the layer when first shown: a board without layouts never draws it
    // The label in Inter once loaded (the bricks load it too)
    void document.fonts.load(`${String(LABEL_FONT_PX)}px Inter`).then(() => {
      this.drawn = '';
      this.labelText.text = '';
      this.badgeText.text = '';
      onFont();
    });
  }

  /**
   * setRatio
   *
   * Args:    ratio: device pixels per CSS pixel, the renderer's new resolution
   * Purpose: the outlines and the label drawn at the screen's density once it changed
   */
  setRatio(ratio: number): void {
    this.ratio = ratio;
    this.guides.setRatio(ratio);
    this.frames.setRatio(ratio);
    this.shapes.setRatio(ratio);
    this.marks.setRatio(ratio);
    this.labelText.resolution = ratio;
    this.badgeText.resolution = ratio;

    for (const text of this.sheetTexts.children) {
      (text as Text).resolution = ratio;
    }

    this.drawn = '';
  }

  /**
   * setMarks
   *
   * Args:    marks: a diagram page's problems, as marks; undefined on another page
   * Purpose: the marks drawn at the next update, over the bricks and arrows they are about
   */
  setMarks(marks: ProblemMarks | undefined): void {
    if (marks !== this.problems) {
      this.problems = marks;
      this.problemsVersion += 1;
    }
  }

  /**
   * setDecor
   *
   * Args:    decor: a Database page's interaction drawn over its tables (database-interaction.ts):
   *          the selected columns' rows, the row hovered, the "+" and the reorder line; undefined
   *          on another page
   * Purpose: drawn at the next update, with the marks
   */
  setDecor(decor: DatabaseDecor | undefined): void {
    this.decor = decor;
    this.problemsVersion += 1;
  }
  /**
   * update
   *
   * Args:    selection, bricks: what to draw; view, viewport: where; drawing: the brick being
   *          drawn with the Rectangle tool, if any
   * Returns: whether it drew anything; written again only when one of them changed
   */
  update(
    selection: Selection,
    bricks: OverlayBricks,
    view: View,
    viewport: Viewport,
    drawing?: BrickFields,
    target?: ToolTarget,
    ghost?: BrickFields,
    host?: { key: string; x: number; y: number },
  ): boolean {
    const state = [
      host ? [host.key, host.x, host.y].join(',') : '',
      drawing ? [drawing.x, drawing.y, drawing.width, drawing.height].join(',') : '',
      selection.busy ? 'busy' : '',
      target
        ? [target.brick.key, target.anchor.side, target.anchor.at, target.ending].join(',')
        : '',
      ghost ? [ghost.x, ghost.y].join(',') : '',
      this.rowHandles?.version ?? 0,
      selection.version,
      this.problemsVersion,
      bricks.edits,
      bricks.arrowEdits ?? 0,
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
    const ratio = this.ratio;
    const shapes = this.shapes;
    shapes.begin();
    this.labelText.visible = false;

    if (this.badgeText.visible) {
      this.badgeText.visible = false;
    }
    const detailed = view.scale >= SQUARES_MIN_SCALE;
    const screenRect = (fields: BrickFields): CssRect => {
      const topLeft = boardToScreen(view, viewport, fields);
      return {
        x: topLeft.x,
        y: topLeft.y,
        width: fields.width * view.scale,
        height: fields.height * view.scale,
      };
    };

    // The guides, under the frames, over the problems' marks
    this.drawMarks(bricks, view, viewport, screenRect, selection);
    this.drawGuides(selection.guides, view, viewport);

    // The brick whose text is open (text-editing.md): its border in the selection's colour, at
    // least 1.5 px, over its own and where it is; no frame, handles nor size
    const edited = selection.editing === undefined ? undefined : bricks.fieldsOf(selection.editing);

    if (edited) {
      const rect = screenRect(edited);
      const width = Math.max(FRAME_LINE_PX, (BORDER_WIDTHS[edited.border] ?? 0) * view.scale);
      shapes.rounded(
        exactBox(rect, ratio),
        brickRadius(rect, view.scale, edited.shape) * ratio,
        width * ratio,
        SELECTED,
        NONE,
        edited.angle,
      );
    }

    // Each brick's frame, and the frame holding them all; grey for a locked selection
    const frames = this.frames;
    const frameColor = selection.locked ? LOCKED : SELECTED;
    frames.begin();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let alone: CssRect | undefined;

    for (const key of edited ? [] : selection.selected) {
      const fields = bricks.fieldsOf(key);

      if (!fields) {
        continue;
      }

      // Its frame turned with it (docs/specs/rotation.md); the common one holds the turned boxes
      const rect = screenRect(fields);
      const frame = frameOutline(rect, ratio);
      frames.rounded(frame.box, frame.radius, frame.line, frameColor, NONE, fields.angle);
      alone = rect;
      const turned = turnedBox(fields);
      const topLeft = boardToScreen(view, viewport, { x: turned.minX, y: turned.minY });
      minX = Math.min(minX, topLeft.x);
      minY = Math.min(minY, topLeft.y);
      maxX = Math.max(maxX, topLeft.x + (turned.maxX - turned.minX) * view.scale);
      maxY = Math.max(maxY, topLeft.y + (turned.maxY - turned.minY) * view.scale);
    }

    if (frames.size > 1) {
      const rect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
      const frame = frameOutline(rect, ratio);
      frames.rounded(frame.box, frame.radius, frame.line, frameColor, NONE);

      // A group selected alone: the handles of its frame (docs/specs/groups.md, functionality 4)
      if (detailed && selection.group !== undefined && !selection.busy && !selection.locked) {
        this.drawHandles(rect);
      }
    }

    frames.end();

    // The group under the pointer, and the one the selection is inside: dashed outlines
    if (detailed) {
      const inner = selection.scope[selection.scope.length - 1];

      if (inner !== undefined && bricks.inGroup) {
        this.groupOutline(bricks.inGroup(inner), bricks, view, viewport, GROUP_INSIDE);
      }

      if (!selection.busy && selection.hoverGroup.length > 0) {
        this.groupOutline(selection.hoverGroup, bricks, view, viewport, GROUP_LINE);
      }
    }

    // The halo: HALO_PX around the hovered brick, over its frame, under its handles
    const hovered =
      selection.hovered === undefined ? undefined : bricks.fieldsOf(selection.hovered);

    // A Database page's row shows its hover band instead (board-blocks.ts)
    if (
      hovered &&
      detailed &&
      !selection.busy &&
      hovered.role !== BLOCK_COLUMN &&
      hovered.role !== BLOCK_ENUM_VALUE
    ) {
      const rect = screenRect(hovered);
      const halo = haloOutline(rect, brickRadius(rect, view.scale, hovered.shape), ratio);
      haloShape(shapes, halo, hovered.shape, hovered.angle);

      // A locked brick: a padlock at its top-right corner (docs/specs/lock.md)
      if (hovered.locked) {
        const turned = turnedBox(hovered);
        this.padlock(boardToScreen(view, viewport, { x: turned.maxX, y: turned.minY }));
      }
    }

    // A brick selected alone: its handles and its size, under the box that holds it turned
    const single = selection.alone === undefined ? undefined : bricks.fieldsOf(selection.alone);

    if (single && frames.size === 1 && alone && detailed) {
      // A locked one has neither (docs/specs/lock.md), nor a Database page's table, sized by its
      // definition (docs/specs/database-editor.md, item 1)
      if (!single.locked && !isBlock(single)) {
        this.drawHandles(alone, single.angle);
        const bottom = boardToScreen(view, viewport, { x: 0, y: turnedBox(single).maxY }).y;
        this.sizeLabel(single, alone.x + alone.width / 2, bottom);
      }

      // A layout frame: its mode and gap at its top-right, above it (docs/specs/container-layout.md,
      // item 10)
      if (single.shape === SHAPE_FRAME && (single.layout ?? 0) !== 0) {
        const layout = unpackLayout(single.layout ?? 0);
        const name = LAYOUT_NAMES[layout.mode] ?? 'Layout';
        this.badge(
          `${name} · ${String(LAYOUT_GAPS[layout.gap] ?? 0)}`,
          alone.x + alone.width,
          alone.y - BADGE_GAP_PX,
        );
      }
    }

    // The slot a drag would land in: an accent line across its middle (item 6)
    const slot = detailed ? bricks.layoutTarget?.() : undefined;

    if (slot) {
      const row = slot.mode !== LAYOUT_COLUMN;
      const { box } = slot;
      const from = boardToScreen(
        view,
        viewport,
        row ? { x: box.x + box.width / 2, y: box.y } : { x: box.x, y: box.y + box.height / 2 },
      );
      const to = boardToScreen(
        view,
        viewport,
        row
          ? { x: box.x + box.width / 2, y: box.y + box.height }
          : { x: box.x + box.width, y: box.y + box.height / 2 },
      );
      const stroke = this.stroke;
      stroke[0] = from.x * ratio;
      stroke[1] = from.y * ratio;
      stroke[2] = to.x * ratio;
      stroke[3] = to.y * ratio;
      shapes.segment(stroke, lineWidth(SLOT_LINE_PX, ratio), SELECTED);
    }

    // The arrow an end is dropped on (docs/specs/free-anchors.md, item 2): its line in the
    // selection's colour, and the point the end sits on
    const hosted = host ? bricks.arrowRoute?.(host.key) : undefined;

    if (host && hosted) {
      const stroke = this.stroke;
      const line = lineWidth(SLOT_LINE_PX, ratio);

      for (let i = 0; i < hosted.count - 1; i += 1) {
        const from = boardToScreen(view, viewport, {
          x: hosted.route[i * 2] ?? 0,
          y: hosted.route[i * 2 + 1] ?? 0,
        });
        const to = boardToScreen(view, viewport, {
          x: hosted.route[i * 2 + 2] ?? 0,
          y: hosted.route[i * 2 + 3] ?? 0,
        });
        stroke[0] = from.x * ratio;
        stroke[1] = from.y * ratio;
        stroke[2] = to.x * ratio;
        stroke[3] = to.y * ratio;
        shapes.segment(stroke, line, SELECTED);
      }

      this.disc(boardToScreen(view, viewport, host), true);
    }

    // The rotation handle (docs/specs/rotation.md): a disc above the frame's top middle, a line
    // to it; while it is dragged, the angle beside the pointer
    const turn = detailed && !edited ? selection.turnHandle(view.scale) : undefined;

    if (turn) {
      const base = boardToScreen(view, viewport, turn.base);
      const handle = boardToScreen(view, viewport, turn.handle);
      const line = lineWidth(FRAME_LINE_PX, ratio);
      const half = (TURN_HANDLE_PX * ratio) / 2;
      const cx = handle.x * ratio;
      const cy = handle.y * ratio;
      const toward = Math.hypot(cx - base.x * ratio, cy - base.y * ratio) || 1;
      const stroke = this.stroke;
      stroke[0] = base.x * ratio;
      stroke[1] = base.y * ratio;
      stroke[2] = cx + ((base.x * ratio - cx) * half) / toward;
      stroke[3] = cy + ((base.y * ratio - cy) * half) / toward;
      shapes.segment(stroke, line, SELECTED);
      shapes.rounded(
        { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half },
        half,
        line,
        SELECTED,
        WHITE_FILL,
      );
    }

    const turning = selection.turning;

    if (turning && detailed) {
      const at = boardToScreen(view, viewport, turning.at);
      const degrees = Math.round(turning.angle * 360) % 360;
      this.sizeLabel(`${String(degrees)}°`, at.x + TURN_LABEL_PX, at.y + TURN_LABEL_PX);
    }

    // The quick-connect handles (docs/specs/quick-connect.md, Key functionality 1): of the brick
    // hovered, or selected alone; none during a gesture, with a text open or a brick being drawn
    const connecting = connectingOf(selection);
    const connected = connecting === undefined ? undefined : bricks.fieldsOf(connecting);

    if (
      connected &&
      detailed &&
      !selection.busy &&
      !edited &&
      !drawing &&
      showsHandles(connected, view.scale)
    ) {
      if (ghost && selection.connectSide >= 0) {
        // The copy a click makes: its outline in the halo's colour, its own shape
        const rect = screenRect(ghost);
        const box = exactBox(rect, ratio);
        const line = lineWidth(FRAME_LINE_PX, ratio);

        if (ghost.shape === SHAPE_DIAMOND) {
          shapes.diamond(box, brickRadius(rect, view.scale, ghost.shape) * ratio, line, HALO, NONE);
        } else if (ghost.shape === SHAPE_ELLIPSE) {
          shapes.ellipse(box, line, HALO, NONE);
        } else {
          shapes.rounded(box, brickRadius(rect, view.scale, ghost.shape) * ratio, line, HALO, NONE);
        }
      }

      for (const side of SIDES) {
        handleCentre(connected, side, view.scale, this.handleAt);
        this.connectHandle(
          boardToScreen(view, viewport, this.handleAt),
          side,
          side === selection.connectSide,
        );
      }
    }

    // The brick being drawn, as it will be: its fill, its border in its colour, its corners (a
    // diamond's outline its own)
    if (drawing) {
      const rect = screenRect(drawing);
      const box = exactBox(rect, ratio);
      const radius = brickRadius(rect, view.scale, drawing.shape) * ratio;
      const line = (BORDER_WIDTHS[drawing.border] ?? 0) * view.scale * ratio;
      const stroke = { color: BRICK_COLORS[drawing.color] ?? BRICK_COLORS[0], alpha: 1 };
      const fill = { color: BRICK_FILLS[drawing.fill] ?? WHITE, alpha: 1 };

      if (drawing.shape === SHAPE_DIAMOND) {
        // Its border drawn inside its outline, as the bricks' shader does: a diamond that size
        // with no line, under the line's diamond shrunk by it
        shapes.diamond(box, radius, 0, stroke, stroke);
        shapes.diamond(
          { x0: box.x0 + line, y0: box.y0 + line, x1: box.x1 - line, y1: box.y1 - line },
          radius,
          0,
          fill,
          fill,
        );
      } else {
        shapes.rounded(box, radius, line, stroke, fill);
      }
    }

    // The arrows selected (drawn in blue by their own mesh): a disc at each end
    if (detailed && bricks.arrowRoute) {
      for (const key of selection.selected) {
        const arrow = bricks.arrowRoute(key);

        if (arrow) {
          const label = bricks.labelOf?.(key);

          // A locked arrow shows no grip (docs/specs/lock.md)
          if (!arrow.fields.locked) {
            this.drawArrow(arrow.route, arrow.count, arrow.fields, view, viewport, label);
          }

          this.drawLabelBox(label, view, viewport);
        }
      }
    }

    // The relation handles of the row hovered on a Database page
    if (detailed && !selection.busy) {
      this.drawRowHandles(view, viewport);
    }

    // The A and L tools: the brick's side middles, the anchor under the pointer, the halo of the
    // brick an end being drawn snaps to
    if (target && detailed) {
      this.drawAnchors(target, view, viewport, screenRect);
    }

    // The selection rectangle: a thin line on the pixel grid, a faint fill
    const dragged = selection.rect;

    if (dragged) {
      const topLeft = boardToScreen(view, viewport, { x: dragged.minX, y: dragged.minY });
      const rect = {
        x: topLeft.x,
        y: topLeft.y,
        width: (dragged.maxX - dragged.minX) * view.scale,
        height: (dragged.maxY - dragged.minY) * view.scale,
      };
      shapes.rounded(
        snappedBox(rect, ratio),
        0,
        lineWidth(THIN_LINE_PX, ratio),
        SELECTED,
        RECT_FILL,
      );
    }

    shapes.end();
    const any = shapes.size + frames.size + this.guides.size + this.marks.size > 0;
    this.layer.visible = any;
    return any;
  }

  // The problems' marks (docs/specs/diagram-pages.md, items 6 and 9): each brick with a problem
  // outlined outside, red or amber; a table's disc with "!" at its top right; each arrow with a
  // problem drawn over in the colour. Only those on the screen, and only when something changed.
  private drawMarks(
    bricks: OverlayBricks,
    view: View,
    viewport: Viewport,
    screenRect: (fields: BrickFields) => CssRect,
    selection: Selection,
  ): void {
    const marks = this.marks;
    const problems = this.problems;
    marks.begin();
    this.drawRelationRows(selection, bricks, view, screenRect);
    this.drawDecor(view, viewport);

    if (!problems || view.scale < SQUARES_MIN_SCALE) {
      marks.end();
      return;
    }

    const ratio = this.ratio;
    const line = lineWidth(MARK_LINE_PX, ratio);
    const gap = MARK_GAP_PX + MARK_LINE_PX / 2;
    const keyOfId = (id: number): string => bricks.keyOfId?.(id) ?? keyOf(id);
    const onScreen = (rect: CssRect): boolean =>
      rect.x + rect.width >= -MARK_DISC_PX &&
      rect.y + rect.height >= -MARK_DISC_PX &&
      rect.x <= viewport.width + MARK_DISC_PX &&
      rect.y <= viewport.height + MARK_DISC_PX;

    for (const [id, severity] of problems.bricks) {
      const fields = bricks.fieldsOf(keyOfId(id));

      if (!fields) {
        continue;
      }

      const rect = screenRect(fields);

      if (!onScreen(rect)) {
        continue;
      }

      const color = severity >= MARK_ERROR ? MARK_RED : MARK_AMBER;
      const outer = {
        x: rect.x - gap,
        y: rect.y - gap,
        width: rect.width + gap * 2,
        height: rect.height + gap * 2,
      };
      marks.rounded(
        exactBox(outer, ratio),
        (brickRadius(rect, view.scale, fields.shape) + gap) * ratio,
        line,
        color,
        NONE,
        fields.angle,
      );

      if (fields.shape === SHAPE_FRAME && fields.role !== 0) {
        this.drawMarkDisc(rect.x + rect.width, rect.y, color);
      }
    }

    if (bricks.arrowRoute) {
      const width = lineWidth(MARK_ARROW_PX, ratio);

      for (const [id, severity] of problems.arrows) {
        const arrow = bricks.arrowRoute(arrowKeyOf(id));

        if (!arrow) {
          continue;
        }

        const color = MARK_ARROW[severity >= MARK_ERROR ? 1 : 0] ?? MARK_RED;
        const { route, count } = arrow;

        for (let i = 0; i + 1 < count; i += 1) {
          const from = boardToScreen(view, viewport, {
            x: route[i * 2] ?? 0,
            y: route[i * 2 + 1] ?? 0,
          });
          const to = boardToScreen(view, viewport, {
            x: route[i * 2 + 2] ?? 0,
            y: route[i * 2 + 3] ?? 0,
          });
          marks.segment([from.x * ratio, from.y * ratio, to.x * ratio, to.y * ratio], width, color);
        }
      }
    }

    marks.end();
  }

  // The rows of the relations hovered and selected on a Database page, under the marks: the hover
  // band on each (docs/specs/database-tables.md, item 9)
  private drawRelationRows(
    selection: Selection,
    bricks: OverlayBricks,
    view: View,
    screenRect: (fields: BrickFields) => CssRect,
  ): void {
    if (bricks.database !== true || !bricks.arrowRoute || view.scale < SQUARES_MIN_SCALE) {
      return;
    }

    const ratio = this.ratio;
    const marks = this.marks;
    // The band of an end's row: across the table's body, at the end's `at` (its row's middle); a
    // composite end's on each of its rows (docs/specs/database-relations-plus.md, item 2)
    const band = (end: PageArrow['start'], columns: readonly number[]): void => {
      const fields = end.brick === null ? undefined : bricks.fieldsOf(end.brick);
      const table = columns.length > 1 && fields ? tableOfText(fields.text) : undefined;

      if (fields && table) {
        for (const at of rowMiddles(table, columns, fields.height)) {
          band({ ...end, at }, []);
        }
      } else if (fields) {
        const inset = BLOCK_BORDER + BODY_PADDING_X;
        const rect = screenRect({
          ...fields,
          x: fields.x + inset,
          y: fields.y + end.at * fields.height - ROW_HEIGHT / 2,
          width: fields.width - inset * 2,
          height: ROW_HEIGHT,
        });
        marks.rounded(
          exactBox(rect, ratio),
          ROW_BAND_RADIUS * view.scale * ratio,
          0,
          NONE,
          ROW_BAND,
        );
      }
    };
    const light = (key: string): void => {
      const arrow = isArrowKey(key) ? bricks.arrowRoute?.(key) : undefined;

      if (arrow?.fields.role === ROLE_RELATION) {
        const pairs = pairsOf(relationOfText(arrow.fields.text));
        band(
          arrow.fields.start,
          pairs.map(([from]) => from),
        );
        band(
          arrow.fields.end,
          pairs.map(([, to]) => to),
        );
      }
    };

    if (selection.hovered !== undefined) {
      light(selection.hovered);
    }

    for (const key of selection.selected) {
      light(key);
    }
  }

  // A Database page's interaction (database-interaction.ts): the selected columns' rows tinted in
  // the accent, the row hovered in the hover band, the "+" under a table (a disc with a cross),
  // the line where a row dragged goes
  private drawDecor(view: View, viewport: Viewport): void {
    const decor = this.decor;

    for (const text of this.sheetTexts.children) {
      text.visible = false;
    }

    if (!decor || view.scale < SQUARES_MIN_SCALE) {
      return;
    }

    const ratio = this.ratio;
    const marks = this.marks;
    const box = (rect: { x: number; y: number; width: number; height: number }): CssRect => {
      const topLeft = boardToScreen(view, viewport, rect);
      return {
        x: topLeft.x,
        y: topLeft.y,
        width: rect.width * view.scale,
        height: rect.height * view.scale,
      };
    };

    if (decor.sheet) {
      this.drawSheet(decor.sheet, view, box);
    }

    if (decor.hovered) {
      marks.rounded(
        exactBox(box(decor.hovered), ratio),
        ROW_BAND_RADIUS * view.scale * ratio,
        0,
        NONE,
        ROW_BAND,
      );
    }

    for (const row of decor.selected) {
      marks.rounded(
        exactBox(box(row), ratio),
        ROW_BAND_RADIUS * view.scale * ratio,
        lineWidth(1, ratio),
        SELECTED,
        COLUMN_SELECTED,
      );
    }

    if (decor.line) {
      const from = boardToScreen(view, viewport, { x: decor.line.x0, y: decor.line.y });
      const to = boardToScreen(view, viewport, { x: decor.line.x1, y: decor.line.y });
      marks.segment(
        [from.x * ratio, from.y * ratio, to.x * ratio, to.y * ratio],
        lineWidth(2, ratio),
        SELECTED,
      );
    }

    if (decor.plus) {
      const centre = boardToScreen(view, viewport, decor.plus);
      const half = PLUS_PX / 2;
      marks.rounded(
        {
          x0: (centre.x - half) * ratio,
          y0: (centre.y - half) * ratio,
          x1: (centre.x + half) * ratio,
          y1: (centre.y + half) * ratio,
        },
        half * ratio,
        lineWidth(1, ratio),
        SELECTED,
        SELECTED,
      );
      const arm = 4.5 * ratio;
      const stem = lineWidth(1.6, ratio);
      const cx = centre.x * ratio;
      const cy = centre.y * ratio;
      marks.segment([cx - arm, cy, cx + arm, cy], stem, MARK_WHITE);
      marks.segment([cx, cy - arm, cx, cy + arm], stem, MARK_WHITE);
    }
  }

  // A table's unfolded footer: a sheet in the card's white and line from its footer's line down,
  // a line per index and check (its band when hovered, the accent when selected, its badge and
  // glyph, its name, pills and text). Drawn only while a table shows it, so it costs no frame.
  private drawSheet(
    sheet: DatabaseSheet,
    view: View,
    box: (rect: { x: number; y: number; width: number; height: number }) => CssRect,
  ): void {
    const ratio = this.ratio;
    const marks = this.marks;
    const scale = view.scale;
    const card = box(sheet);
    marks.rounded(
      exactBox(card, ratio),
      CARD_RADIUS * scale * ratio,
      lineWidth(Math.max(1, scale), ratio),
      SHEET_LINE,
      SHEET_FILL,
    );
    // The texts drawn at a power of two of their size, so a zoom rasterizes them again only when
    // it crosses one
    const level = 2 ** Math.ceil(Math.log2(Math.max(scale, 0.5)));
    let used = 0;
    const text = (
      shown: string,
      font: 'name' | 'type' | 'flag',
      fill: number,
      x: number,
      middle: number,
    ): Text | undefined => {
      if (shown === '') {
        return undefined;
      }

      let item = this.sheetTexts.children[used] as Text | undefined;

      if (!item) {
        item = new Text({ text: '', style: { fontFamily: 'Inter', fontSize: 12, fill } });
        item.resolution = ratio;
        this.sheetTexts.addChild(item);
      }

      used += 1;
      const size = BLOCK_FONTS[font].size * level;
      const weight = font === 'flag' ? '600' : '400';

      if (item.style.fontSize !== size) {
        item.style.fontSize = size;
      }

      if (item.style.fontWeight !== weight) {
        item.style.fontWeight = weight;
      }

      if (item.style.fill !== fill) {
        item.style.fill = fill;
      }

      if (item.text !== shown) {
        item.text = shown;
      }

      item.scale.set(scale / level);
      item.position.set(x, middle - item.height / 2);
      item.visible = true;
      return item;
    };

    sheet.lines.forEach((line, index) => {
      const row = {
        x: sheet.x + sheet.rowX,
        y: sheet.lineTop + index * FOOTER_ROW,
        width: sheet.width - 2 * sheet.rowX,
        height: FOOTER_ROW,
      };

      if (index === sheet.selected) {
        marks.rounded(
          exactBox(box(row), ratio),
          ROW_BAND_RADIUS * scale * ratio,
          lineWidth(1, ratio),
          SELECTED,
          COLUMN_SELECTED,
        );
      } else if (index === sheet.hovered) {
        marks.rounded(
          exactBox(box(row), ratio),
          ROW_BAND_RADIUS * scale * ratio,
          0,
          NONE,
          ROW_BAND,
        );
      }

      const middle = row.y + FOOTER_ROW / 2;
      const badge = box({
        x: row.x + ROW_PADDING,
        y: middle - BADGE_SIZE / 2,
        width: BADGE_SIZE,
        height: BADGE_SIZE,
      });
      marks.rounded(
        exactBox(badge, ratio),
        BADGE_RADIUS * scale * ratio,
        0,
        NONE,
        line.kind === 'index' && line.pills.some((pill) => pill.label === 'UQ')
          ? SHEET_KEY
          : SHEET_BADGE,
      );
      // Its glyph: three bars narrowing for an index, a check mark for a check
      const cx = (badge.x + badge.width / 2) * ratio;
      const cy = (badge.y + badge.height / 2) * ratio;
      const unit = badge.width * ratio;
      const stroke = lineWidth(Math.max(1, 1.6 * scale), ratio);

      if (line.kind === 'check') {
        marks.segment(
          [cx - unit * 0.24, cy, cx - unit * 0.06, cy + unit * 0.18],
          stroke,
          MARK_WHITE,
        );
        marks.segment(
          [cx - unit * 0.06, cy + unit * 0.18, cx + unit * 0.26, cy - unit * 0.18],
          stroke,
          MARK_WHITE,
        );
      } else {
        [0.5, 0.36, 0.22].forEach((width, bar) => {
          const y = cy + (bar - 1) * unit * 0.2;
          const left = cx - unit * 0.25;
          marks.segment([left, y, left + unit * width, y], stroke, MARK_WHITE);
        });
      }

      const left = card.x + sheet.rowX * scale;
      const centre = box({ x: 0, y: middle, width: 0, height: 0 }).y;
      text(
        line.name,
        'name',
        line.auto ? SHEET_MUTED : SHEET_INK,
        left + line.nameX * scale,
        centre,
      );

      for (const pill of line.pills) {
        const rect = box({
          x: row.x + pill.x,
          y: middle - PILL_HEIGHT / 2,
          width: pill.width,
          height: PILL_HEIGHT,
        });
        marks.rounded(exactBox(rect, ratio), 4 * scale * ratio, 0, NONE, SHEET_PILL);
        // Its label centred on it
        const label = text(pill.label, 'flag', WHITE, rect.x, centre);

        if (label) {
          label.x = rect.x + (rect.width - label.width) / 2;
        }
      }

      text(line.text, 'type', SHEET_MUTED, left + line.textX * scale, centre);
    });
  }

  // The handles of the row hovered: a disc on each side of the card at the row's middle, the one
  // under the pointer filled
  private drawRowHandles(view: View, viewport: Viewport): void {
    const handles = this.rowHandles;

    if (!handles || handles.index < 0) {
      return;
    }

    const ratio = this.ratio;
    const half = ROW_HANDLE_PX / 2;
    const y = handles.y + rowTop(handles.index) + ROW_HEIGHT / 2;

    for (const side of ROW_HANDLE_SIDES) {
      const at = boardToScreen(view, viewport, {
        x: side === SIDE_E ? handles.x + handles.width : handles.x,
        y,
      });
      this.shapes.rounded(
        {
          x0: (at.x - half) * ratio,
          y0: (at.y - half) * ratio,
          x1: (at.x + half) * ratio,
          y1: (at.y + half) * ratio,
        },
        half * ratio,
        lineWidth(1.5, ratio),
        SELECTED,
        side === handles.side ? SELECTED : ROW_HANDLE_FILL,
      );
    }
  }

  // A table's mark: a disc of the colour centred on its top right corner, a white "!" in it
  private drawMarkDisc(x: number, y: number, color: Rgba): void {
    const ratio = this.ratio;
    const marks = this.marks;
    const half = MARK_DISC_PX / 2;
    marks.rounded(
      {
        x0: (x - half) * ratio,
        y0: (y - half) * ratio,
        x1: (x + half) * ratio,
        y1: (y + half) * ratio,
      },
      half * ratio,
      lineWidth(1, ratio),
      color,
      color,
    );
    const stem = lineWidth(1.6, ratio);
    marks.segment([x * ratio, (y - 3.5) * ratio, x * ratio, (y + 1) * ratio], stem, MARK_WHITE);
    marks.segment([x * ratio, (y + 2.6) * ratio, x * ratio, (y + 3.4) * ratio], stem, MARK_WHITE);
  }

  // Each guide: a thin line on the pixel grid along the line shared, a cross at each end of
  // every brick on it
  private drawGuides(guides: readonly Guide[], view: View, viewport: Viewport): void {
    const ratio = this.ratio;
    const g = this.guides;
    const line = lineWidth(THIN_LINE_PX, ratio);
    g.begin();

    for (const guide of guides) {
      const vertical = guide.axis === 'x';
      const screen = (along: number) =>
        boardToScreen(
          view,
          viewport,
          vertical ? { x: guide.at, y: along } : { x: along, y: guide.at },
        );
      const from = screen(guide.from);
      const to = screen(guide.to);
      const box = guideBox(
        guide.axis,
        vertical ? from.x : from.y,
        vertical ? from.y : from.x,
        vertical ? to.y : to.x,
        ratio,
      );
      g.rounded(box, 0, 0, NONE, GUIDE);
      // The line's centre across, where the crosses sit
      const across = vertical ? (box.x0 + box.x1) / 2 : (box.y0 + box.y1) / 2;

      for (const mark of guide.marks) {
        const at = screen(mark);
        const [a, b] = vertical
          ? crossSegments(across, at.y * ratio, ratio)
          : crossSegments(at.x * ratio, across, ratio);
        g.segment(a, line, GUIDE);
        g.segment(b, line, GUIDE);
      }
    }

    g.end();
  }

  // A group's outline: dashes along the frame around its bricks, GROUP_GAP_PX outside it
  private groupOutline(
    keys: readonly string[],
    bricks: OverlayBricks,
    view: View,
    viewport: Viewport,
    stroke: Rgba,
  ): void {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const key of keys) {
      const fields = isArrowKey(key) ? undefined : bricks.fieldsOf(key);

      if (fields) {
        minX = Math.min(minX, fields.x);
        minY = Math.min(minY, fields.y);
        maxX = Math.max(maxX, fields.x + fields.width);
        maxY = Math.max(maxY, fields.y + fields.height);
      }
    }

    if (minX > maxX) {
      return;
    }

    const ratio = this.ratio;
    const topLeft = boardToScreen(view, viewport, { x: minX, y: minY });
    const x0 = (topLeft.x - GROUP_GAP_PX) * ratio;
    const y0 = (topLeft.y - GROUP_GAP_PX) * ratio;
    const x1 = (topLeft.x + (maxX - minX) * view.scale + GROUP_GAP_PX) * ratio;
    const y1 = (topLeft.y + (maxY - minY) * view.scale + GROUP_GAP_PX) * ratio;
    const line = lineWidth(THIN_LINE_PX, ratio);
    const dash = DASH_PX * ratio;
    const sides = [
      [x0, y0, x1, y0],
      [x1, y0, x1, y1],
      [x1, y1, x0, y1],
      [x0, y1, x0, y0],
    ];

    // Only the dashes on the screen, from a whole dash and gap so they stay put as the view pans
    const width = viewport.width * ratio + dash;
    const height = viewport.height * ratio + dash;

    for (const [ax = 0, ay = 0, bx = 0, by = 0] of sides) {
      const length = Math.hypot(bx - ax, by - ay);
      const ux = Math.sign(bx - ax);
      const uy = Math.sign(by - ay);
      const across = ux === 0 ? ax : ay;
      const along = ux === 0 ? ay : ax;
      const step = ux === 0 ? uy : ux;
      const end = ux === 0 ? height : width;

      if (length === 0 || across < -dash || across > (ux === 0 ? width : height)) {
        continue;
      }

      const first = step > 0 ? -dash - along : along - end;
      const last = Math.min(length, step > 0 ? end - along : along + dash);

      for (
        let at = Math.max(0, Math.floor(first / (dash * 2)) * dash * 2);
        at < last;
        at += dash * 2
      ) {
        const to = Math.min(at + dash, length);
        this.shapes.segment([ax + ux * at, ay + uy * at, ax + ux * to, ay + uy * to], line, stroke);
      }
    }
  }

  // An arrow selected: a disc at each end, filled when anchored, white when free
  // A padlock whose body's top-right corner is at a point of the screen, a little inside it
  private padlock(corner: { x: number; y: number }): void {
    const ratio = this.ratio;
    const x1 = (corner.x - 4) * ratio;
    const y0 = (corner.y + 4) * ratio;
    const x0 = x1 - PADLOCK_W_PX * ratio;
    const top = y0 + SHACKLE_PX * ratio;
    const line = lineWidth(FRAME_LINE_PX, ratio);
    const inset = 2.5 * ratio;
    const stroke = this.stroke;
    // The shackle: two posts and their top, as segments
    const sides: [number, number, number, number][] = [
      [x0 + inset, top, x0 + inset, y0],
      [x0 + inset, y0, x1 - inset, y0],
      [x1 - inset, y0, x1 - inset, top],
    ];

    for (const [ax, ay, bx, by] of sides) {
      stroke[0] = ax;
      stroke[1] = ay;
      stroke[2] = bx;
      stroke[3] = by;
      this.shapes.segment(stroke, line, LOCKED);
    }

    this.shapes.rounded(
      { x0, y0: top, x1, y1: top + PADLOCK_H_PX * ratio },
      1.5 * ratio,
      line,
      LOCKED,
      LOCKED,
    );
  }

  private drawArrow(
    route: Float64Array,
    count: number,
    fields: PageArrow,
    view: View,
    viewport: Viewport,
    label: Label | undefined,
  ): void {
    const at = (i: number) =>
      boardToScreen(view, viewport, { x: route[i * 2] ?? 0, y: route[i * 2 + 1] ?? 0 });

    if (count < 2) {
      return;
    }

    if (fields.route === ROUTE_CURVED && count >= 4) {
      this.drawCurve(route, count, view, viewport, label);
    }

    // A pill along each segment long enough on the screen, at its middle (dragged across it,
    // docs/specs/arrow-shaping.md, Key functionality 1), or beside the label it would cover
    const grip = this.grip;
    const box = labelBox(label);

    for (
      let i = 0;
      i < count - 1 && fields.route !== ROUTE_STRAIGHT && fields.route !== ROUTE_CURVED;
      i += 1
    ) {
      if (
        segmentGrip(grip, route, count, i) &&
        grip.length * view.scale >= PILL_MIN_SEGMENT_PX &&
        (!box || gripClearOf(grip, route, i, box, PILL_LABEL_CLEAR_PX / view.scale))
      ) {
        this.pill(boardToScreen(view, viewport, grip), grip.vertical);
      }
    }

    this.disc(at(0), fields.start.brick !== null || (fields.start.arrow ?? null) !== null);
    this.disc(at(count - 1), fields.end.brick !== null || (fields.end.arrow ?? null) !== null);
  }

  // A selected curve's grips (docs/specs/arrow-heads-and-curves.md, Key functionality 3): a pill at
  // the middle of each piece long enough on the screen and clear of the label, along the curve
  // there; a disc on each point shaped by hand
  private drawCurve(
    route: Float64Array,
    count: number,
    view: View,
    viewport: Viewport,
    label: Label | undefined,
  ): void {
    const pieces = (count - 1) / 3;
    const box = labelBox(label);
    const point = this.curveAt;

    for (let piece = 0; piece < pieces; piece += 1) {
      const chord = Math.hypot(
        (route[piece * 6 + 6] ?? 0) - (route[piece * 6] ?? 0),
        (route[piece * 6 + 7] ?? 0) - (route[piece * 6 + 1] ?? 0),
      );
      curveMiddle(route, 0, piece, point);
      const clear =
        !box ||
        point.x < box.minX - PILL_LABEL_CLEAR_PX / view.scale ||
        point.x > box.maxX + PILL_LABEL_CLEAR_PX / view.scale ||
        point.y < box.minY - PILL_LABEL_CLEAR_PX / view.scale ||
        point.y > box.maxY + PILL_LABEL_CLEAR_PX / view.scale;

      if (chord * view.scale >= PILL_MIN_SEGMENT_PX && clear) {
        const screen = boardToScreen(view, viewport, point);
        curveTangent(route, 0, piece, 0.5, point);
        this.pill(screen, Math.abs(point.y) > Math.abs(point.x));
      }
    }

    for (let piece = 1; piece < pieces; piece += 1) {
      this.disc(
        boardToScreen(view, viewport, { x: route[piece * 6] ?? 0, y: route[piece * 6 + 1] ?? 0 }),
        false,
      );
    }
  }

  // A selected arrow's label: a thin blue box on the gap the line is cut around
  private drawLabelBox(label: Label | undefined, view: View, viewport: Viewport): void {
    if (!label) {
      return;
    }

    const ratio = this.ratio;
    const halfWidth = label.layout.width / 2 + LABEL_GAP;
    const halfHeight = label.layout.height / 2 + LABEL_GAP;
    const from = boardToScreen(view, viewport, { x: label.x - halfWidth, y: label.y - halfHeight });
    const to = boardToScreen(view, viewport, { x: label.x + halfWidth, y: label.y + halfHeight });
    this.shapes.rounded(
      {
        x0: Math.round(from.x * ratio),
        y0: Math.round(from.y * ratio),
        x1: Math.round(to.x * ratio),
        y1: Math.round(to.y * ratio),
      },
      0,
      lineWidth(FRAME_LINE_PX, ratio),
      SELECTED,
      NONE,
    );
  }

  // A pill of PILL_LONG_PX by PILL_SHORT_PX centred on a screen point, along a segment: white,
  // ringed in blue
  private pill(point: { x: number; y: number }, vertical: boolean): void {
    const ratio = this.ratio;
    const long = (PILL_LONG_PX * ratio) / 2;
    const short = (PILL_SHORT_PX * ratio) / 2;
    const cx = Math.round(point.x * ratio);
    const cy = Math.round(point.y * ratio);
    const hx = vertical ? short : long;
    const hy = vertical ? long : short;
    this.shapes.rounded(
      { x0: cx - hx, y0: cy - hy, x1: cx + hx, y1: cy + hy },
      short,
      lineWidth(FRAME_LINE_PX, ratio),
      SELECTED,
      { color: WHITE, alpha: 1 },
    );
  }

  // The anchors of the brick the tool meets
  private drawAnchors(
    target: ToolTarget,
    view: View,
    viewport: Viewport,
    screenRect: (fields: BrickFields) => CssRect,
  ): void {
    const { x, y, width, height, shape, angle = 0, look = 0 } = target.brick.box;

    if (target.ending) {
      const rect = screenRect({ ...target.brick.box } as BrickFields);
      const halo = haloOutline(rect, brickRadius(rect, view.scale, shape), this.ratio);
      haloShape(this.shapes, halo, shape ?? 0, angle);
    }

    const end = routeEnd();

    for (const side of [SIDE_N, SIDE_E, SIDE_S, SIDE_W]) {
      anchorEnd(end, x, y, width, height, side, 0.5, shape, angle, look);
      this.disc(boardToScreen(view, viewport, end), false);
    }

    anchorEnd(end, x, y, width, height, target.anchor.side, target.anchor.at, shape, angle, look);
    this.disc(boardToScreen(view, viewport, end), true);
  }

  // A disc of ANCHOR_PX centred on a screen point, ringed in blue: filled blue or white
  private disc(point: { x: number; y: number }, filled: boolean): void {
    const ratio = this.ratio;
    const half = (ANCHOR_PX * ratio) / 2;
    const cx = Math.round(point.x * ratio);
    const cy = Math.round(point.y * ratio);
    this.shapes.rounded(
      { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half },
      half,
      lineWidth(FRAME_LINE_PX, ratio),
      SELECTED,
      filled ? SELECTED : { color: WHITE, alpha: 1 },
    );
  }

  // A quick-connect handle: a disc of HANDLE_SIZE_PX ringed in blue, white (filled blue under the
  // pointer), a chevron inside it pointing away from the brick
  private connectHandle(point: { x: number; y: number }, side: number, hot: boolean): void {
    const ratio = this.ratio;
    const half = (HANDLE_SIZE_PX * ratio) / 2;
    const cx = Math.round(point.x * ratio);
    const cy = Math.round(point.y * ratio);
    const line = lineWidth(FRAME_LINE_PX, ratio);
    this.shapes.rounded(
      { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half },
      half,
      line,
      SELECTED,
      hot ? SELECTED : WHITE_FILL,
    );
    // The chevron: its tip 1.5 CSS px out of the centre, its arms 3 px across, 1.5 px back
    const dx = side === SIDE_E ? 1 : side === SIDE_W ? -1 : 0;
    const dy = side === SIDE_S ? 1 : side === SIDE_N ? -1 : 0;
    const tipX = cx + 1.5 * dx * ratio;
    const tipY = cy + 1.5 * dy * ratio;
    const stroke = this.stroke;

    for (let arm = -1; arm <= 1; arm += 2) {
      stroke[0] = cx - 1.5 * dx * ratio - 3 * dy * arm * ratio;
      stroke[1] = cy - 1.5 * dy * ratio + 3 * dx * arm * ratio;
      stroke[2] = tipX;
      stroke[3] = tipY;
      this.shapes.segment(stroke, line, hot ? WHITE_FILL : SELECTED);
    }
  }

  // The four handles, discs centred on the frame's corners, over it; turned with it about its
  // centre
  private drawHandles(rect: CssRect, angle = 0): void {
    const ratio = this.ratio;
    const frame = frameOutline(rect, ratio);
    const cx = (frame.box.x0 + frame.box.x1) / 2;
    const cy = (frame.box.y0 + frame.box.y1) / 2;

    for (const box of handleBoxes(frame, ratio)) {
      if (angle !== 0) {
        const half = (box.x1 - box.x0) / 2;
        const at = turnPoint(box.x0 + half, box.y0 + half, cx, cy, angle);
        box.x0 = at.x - half;
        box.y0 = at.y - half;
        box.x1 = at.x + half;
        box.y1 = at.y + half;
      }

      this.shapes.rounded(box, (box.x1 - box.x0) / 2, frame.line, SELECTED, {
        color: WHITE,
        alpha: 1,
      });
    }
  }

  // A label in the selection's colour, centred on x, LABEL_GAP_PX under `bottom` (CSS pixels), on
  // whole device pixels: "160 × 64" under a brick (its own width and height), or the text given
  // with its top-left at (x, bottom)
  // A layout frame's badge: its text in the selection's colour on a white pill ringed in it, its
  // right side at `right`, its bottom at `bottom`, in CSS pixels
  private badge(text: string, right: number, bottom: number): void {
    if (this.badgeText.text !== text) {
      this.badgeText.text = text;
    }

    const ratio = this.ratio;
    const onGrid = (css: number): number => Math.round(css * ratio) / ratio;
    const width = Math.ceil(this.badgeText.width) + 2 * LABEL_PADDING_PX;
    const left = onGrid(right - width);
    const top = onGrid(bottom - LABEL_HEIGHT_PX);
    this.shapes.rounded(
      snappedBox({ x: left, y: top, width, height: LABEL_HEIGHT_PX }, ratio),
      LABEL_RADIUS_PX * ratio,
      lineWidth(THIN_LINE_PX, ratio),
      SELECTED,
      WHITE_FILL,
    );
    this.badgeText.position.set(
      onGrid(left + (width - this.badgeText.width) / 2),
      onGrid(top + (LABEL_HEIGHT_PX - this.badgeText.height) / 2),
    );
    if (!this.badgeText.parent) {
      this.layer.addChild(this.badgeText);
    }

    this.badgeText.visible = true;
  }

  private sizeLabel(of: BrickFields | string, x: number, bottom: number): void {
    const text =
      typeof of === 'string'
        ? of
        : `${String(Math.round(of.width))} × ${String(Math.round(of.height))}`;

    if (this.labelText.text !== text) {
      this.labelText.text = text;
    }

    // Its back a shape of the overlay's, smooth; its text over it, on the same pixel grid
    const ratio = this.ratio;
    const onGrid = (css: number): number => Math.round(css * ratio) / ratio;
    const width =
      typeof of === 'string'
        ? Math.ceil(this.labelText.width) + 2 * LABEL_PADDING_PX
        : Math.max(LABEL_WIDTH_PX, Math.ceil(this.labelText.width) + 2 * LABEL_PADDING_PX);
    const left = onGrid(typeof of === 'string' ? x : x - width / 2);
    const top = onGrid(typeof of === 'string' ? bottom : bottom + LABEL_GAP_PX);
    this.shapes.rounded(
      snappedBox({ x: left, y: top, width, height: LABEL_HEIGHT_PX }, ratio),
      LABEL_RADIUS_PX * ratio,
      0,
      NONE,
      SELECTED,
    );
    this.labelText.position.set(
      onGrid(left + (width - this.labelText.width) / 2),
      onGrid(top + (LABEL_HEIGHT_PX - this.labelText.height) / 2),
    );
    this.labelText.visible = true;
  }
}

// The brick whose quick-connect handles are shown: the one the selection names, while it is the
// brick hovered or selected alone; otherwise the brick selected alone (an arrow shows none)
function connectingOf(selection: Selection): string | undefined {
  if (!selection.connectable || !selection.connector) {
    return undefined;
  }

  const alone = selection.alone;
  const key = selection.connecting;

  if (
    key !== undefined &&
    !isArrowKey(key) &&
    (key === alone || (key === selection.hovered && !selection.selected.has(key)))
  ) {
    return key;
  }

  return alone !== undefined && !isArrowKey(alone) ? alone : undefined;
}

// A halo drawn around its brick's outline: a rounded rectangle, or an ellipse around an ellipse, a
// diamond around a diamond
function haloShape(shapes: OverlayShapes, halo: Outline, shape: number, angle = 0): void {
  if (shape === SHAPE_DIAMOND) {
    shapes.diamond(halo.box, halo.radius, halo.line, HALO, NONE, angle);
  } else if (shape === SHAPE_ELLIPSE) {
    shapes.ellipse(halo.box, halo.line, HALO, NONE, angle);
  } else {
    shapes.rounded(halo.box, halo.radius, halo.line, HALO, NONE, angle);
  }
}
