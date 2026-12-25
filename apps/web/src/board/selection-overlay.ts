// The selection drawn (docs/specs/selection.md, Key functionality 1 and 3, the design's "États"):
// the hovered brick's halo, each selected brick's frame, the four corner handles and the size of a
// brick selected alone, the common frame of several, the selection rectangle; the border of a
// brick whose text is open (docs/specs/text-editing.md); under them, the guides of a move or a
// resize snapped (docs/specs/snap-guides.md); a disc at each end of the arrows selected (filled
// when anchored; the arrow itself drawn in blue by its mesh) and a thin box around their labels
// (docs/specs/arrow-text.md), and the anchors the A and L tools show on the brick under
// the pointer (docs/specs/arrows.md); the quick-connect handles of the brick hovered or selected
// alone, and the ghost of the copy a click on the one under the pointer makes
// (docs/specs/quick-connect.md). In screen pixels over the board, the same at any
// zoom, drawn by the overlay's shader (docs/specs/overlay-lines.md): smooth, each line a whole
// number of device pixels on the pixel grid, the frame square cornered (selection-frame.md). Three
// instanced meshes (the guides, the frames, the rest over them), written again only when the
// selection, the bricks or the view changed; the size label a Text in Inter.
import { Container, Text } from 'pixi.js';
import {
  borderHalves,
  isDatabaseBlock,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import { FIGURE_NONE, figureOf } from '@applied/contracts/look';
import { parseStyle } from '@applied/contracts/style-more';
import { gapOf, LAYOUT_COLUMN, unpackLayout, type LayoutBox } from '@applied/contracts/layout';
import { parseMore } from '@applied/contracts/layout-more';
import type { BrickFields } from '@applied/contracts/change';
import {
  ROUTE_CURVED,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import { frameRadius, freeLookOf, NO_LOOK } from '@applied/contracts/look';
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
import { isArrowKey, LABEL_GAP, labelBox, type Label, type PageArrow } from './arrows.js';
import { boardToScreen, type View, type Viewport } from './camera.js';
import { strays } from './containers.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import {
  brickRadius,
  crossSegments,
  exactBox,
  FRAME_LINE_PX,
  frameOutline,
  guideBox,
  handleBoxes,
  figureHalo,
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
import { TURN_HANDLE_PX, type Selection } from './selection.js';
import { clearOfBars } from './screens.js';
import { GUIDE_COLOR, type Guide } from './snap.js';
import type { Distance } from './measure.js';

// The design's colours
const SELECTED: Rgba = { color: 0x2563eb, alpha: 1 };
const HALO: Rgba = { color: 0xbfd3fb, alpha: 1 };
// A prefab's original or copy, and a copy's parts (docs/specs/variables-and-prefabs.md): violet, as
// its mark in the layers, so that what follows something else is seen at once
const PREFAB: Rgba = { color: 0x7c5cff, alpha: 1 };
const PREFAB_HALO: Rgba = { color: 0xd3c9ff, alpha: 1 };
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
// How many bricks selected together show the frame they are in
const MOST_STRAYS = 100;
// The angle's label during a rotation: right of and under the pointer, in CSS pixels
const TURN_LABEL_PX = 16;
// A distance's length beside its line, in CSS pixels (docs/specs/variables-and-prefabs.md, item 6)
const DISTANCE_LABEL_GAP_PX = 6;
// The bar across each end of a distance, in CSS pixels
const GUIDE_BAR_PX = 8;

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
  /** What a brick is of a prefab, and its prefab's name, for its violet and its label. */
  prefabMark?: (key: string) => 'original' | 'copy' | 'part' | undefined;
  prefabName?: (key: string) => string | undefined;
  /** A group's members (docs/specs/groups.md), for its outline. */
  inGroup?: (group: number) => string[];
  /** The slot a drag would land in (docs/specs/container-layout.md, item 6), for its line. */
  layoutTarget?: () => { box: LayoutBox; mode: number } | undefined;
  /** The frame a brick is in, and the one a drag would put the bricks moved in
   * (docs/specs/layouts-without-limits.md, step 2), for their outlines. */
  frameOf?: (key: string) => string | undefined;
  dropFrame?: (keys: ReadonlySet<string>) => string | undefined;
}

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
  private readonly labelText = new Text({
    text: '',
    style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: WHITE },
  });
  private readonly badgeText = new Text({
    text: '',
    style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: SELECTED.color },
  });
  private badgeInk = SELECTED.color;
  // The lengths of the distances Alt shows, one per line, made when first needed
  private readonly distanceTexts: Text[] = [];
  private drawn = '';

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
    this.layer.addChild(this.guides.mesh, this.frames.mesh, this.shapes.mesh, this.labelText);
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
    this.labelText.resolution = ratio;
    this.badgeText.resolution = ratio;

    for (const text of this.distanceTexts) {
      text.resolution = ratio;
    }
    this.drawn = '';
  }

  /** The frame of a brick that has its own, a table's around its card: set with what draws it. */
  ringOf: ((fields: BrickFields, rect: CssRect) => Outline | undefined) | undefined;

  /** Drawn again at the next update: the bricks came anew from the server, where none was edited. */
  again(): void {
    this.drawn = '';
  }

  /**
   * update
   *
   * Args:    selection, bricks: what to draw; view, viewport: where; drawing: the brick being
   *          drawn with a shape's tool, if any (drawn by the bricks' shader, board-renderer.ts;
   *          the handles hidden meanwhile)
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
    // The prefab labelled: the one under the pointer, else the one selected alone
    const marked = selection.busy
      ? undefined
      : [selection.hovered, selection.alone].find((key) => {
          const mark = key === undefined ? undefined : bricks.prefabMark?.(key);
          return mark === 'original' || mark === 'copy';
        });
    const mark = marked === undefined ? undefined : bricks.prefabMark?.(marked);
    const name = marked === undefined ? undefined : (bricks.prefabName?.(marked) ?? 'Prefab');

    const state = [
      marked ?? '',
      mark ?? '',
      name ?? '',
      host ? [host.key, host.x, host.y].join(',') : '',
      drawing ? [drawing.x, drawing.y, drawing.width, drawing.height].join(',') : '',
      selection.busy ? 'busy' : '',
      target
        ? [target.brick.key, target.anchor.side, target.anchor.at, target.ending].join(',')
        : '',
      ghost ? [ghost.x, ghost.y].join(',') : '',
      selection.version,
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

    // The frame a drag would drop its bricks in, lit under the rest
    const lit = detailed && selection.moving ? bricks.dropFrame?.(selection.selected) : undefined;
    const receiving = lit === undefined ? undefined : bricks.fieldsOf(lit);

    if (receiving) {
      const rect = screenRect(receiving);
      shapes.rounded(
        exactBox(rect, ratio),
        Math.min(
          frameRadius(freeLookOf(receiving.look ?? NO_LOOK).radius) * view.scale,
          rect.width / 2,
          rect.height / 2,
        ) * ratio,
        lineWidth(SLOT_LINE_PX, ratio),
        SELECTED,
        RECT_FILL,
      );
    }

    // The guides and the distances Alt shows, under the frames
    this.drawGuides(selection.guides, view, viewport, detailed ? selection.distances : []);

    // The brick whose text is open (text-editing.md): its border in the selection's colour, at
    // least 1.5 px, over its own and where it is; no frame, handles nor size
    const edited = selection.editing === undefined ? undefined : bricks.fieldsOf(selection.editing);

    if (edited) {
      const rect = screenRect(edited);
      const width = Math.max(
        FRAME_LINE_PX,
        (borderHalves(edited.border, edited.borderWidth) / 2) * view.scale,
      );
      shapes.rounded(
        exactBox(rect, ratio),
        brickRadius(rect, view.scale, edited.shape) * ratio,
        width * ratio,
        SELECTED,
        NONE,
        edited.angle,
      );
    }

    // Each brick's frame, and the frame holding them all; grey for a locked selection, and for one
    // hidden, selected in the layers (docs/specs/layers-and-modes.md, item 27)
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
      const frame = this.ringOf?.(fields, rect) ?? frameOutline(rect, ratio);
      const color =
        selection.isHidden(key) || selection.locked ? LOCKED : toneOf(bricks, key, SELECTED);
      frames.rounded(frame.box, frame.radius, frame.line, color, NONE, fields.angle);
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
      const fixed = selection.fixed;
      frames.rounded(frame.box, frame.radius, frame.line, fixed ? LOCKED : frameColor, NONE);

      // A group selected alone: the handles of its frame (docs/specs/groups.md, functionality 4)
      if (detailed && selection.group !== undefined && !selection.busy && !fixed) {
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

    // The frame of a selected brick that does not show it: absolute, or past its edge
    // (docs/specs/layouts-without-limits.md, step 2)
    const held =
      detailed && !selection.busy ? this.strayFrame(selection.selected, bricks) : undefined;

    if (held !== undefined) {
      this.groupOutline([held], bricks, view, viewport, SELECTED, FRAME_LINE_PX);
    }

    // The halo: HALO_PX around the hovered brick, over its frame, under its handles
    const hovered =
      selection.hovered === undefined ? undefined : bricks.fieldsOf(selection.hovered);

    // A table answers by itself (docs/specs/database-diagram.md, item 4)
    if (hovered && detailed && !selection.busy && !isDatabaseBlock(hovered.shape)) {
      const rect = screenRect(hovered);
      const halo = haloOutline(rect, brickRadius(rect, view.scale, hovered.shape), ratio);
      haloShape(
        shapes,
        halo,
        hovered,
        rect,
        ratio,
        selection.hovered !== undefined && bricks.prefabMark?.(selection.hovered)
          ? PREFAB_HALO
          : HALO,
      );

      // A locked brick: a padlock at its top-right corner (docs/specs/lock.md)
      if (selection.hovered !== undefined && selection.isLocked(selection.hovered)) {
        const turned = turnedBox(hovered);
        this.padlock(boardToScreen(view, viewport, { x: turned.maxX, y: turned.minY }));
      }
    }

    // A brick selected alone: its handles and its size, under the box that holds it turned
    const single = selection.alone === undefined ? undefined : bricks.fieldsOf(selection.alone);

    if (single && frames.size === 1 && alone && detailed) {
      // A locked one has neither (docs/specs/lock.md), nor a hidden one
      if (!selection.fixed && !isDatabaseBlock(single.shape)) {
        const tone =
          selection.alone === undefined ? SELECTED : toneOf(bricks, selection.alone, SELECTED);
        this.drawHandles(alone, single.angle, tone);
        const bottom = boardToScreen(view, viewport, { x: 0, y: turnedBox(single).maxY }).y;
        this.sizeLabel(single, alone.x + alone.width / 2, bottom, tone);
      }

      // A layout frame: its mode and gap at its top-right, above it (docs/specs/container-layout.md,
      // item 10)
      if (marked === undefined && single.shape === SHAPE_FRAME && (single.layout ?? 0) !== 0) {
        const layout = unpackLayout(single.layout ?? 0);
        const name = LAYOUT_NAMES[layout.mode] ?? 'Layout';
        this.badge(
          `${name} · ${String(gapOf(layout, parseMore(single.layoutMore)))}`,
          alone.x + alone.width,
          alone.y - BADGE_GAP_PX,
          view,
          viewport,
        );
      }
    }

    // A prefab's name at its top-right, above it: an original's on violet with a full diamond, a
    // copy's on white with a hollow one
    const named = marked === undefined ? undefined : bricks.fieldsOf(marked);

    if (named && detailed) {
      const turned = turnedBox(named);
      const corner = boardToScreen(view, viewport, { x: turned.maxX, y: turned.minY });
      this.badge(
        `${mark === 'original' ? '◆' : '◇'} ${name ?? ''}`,
        corner.x,
        corner.y - BADGE_GAP_PX,
        view,
        viewport,
        PREFAB,
        mark === 'original',
      );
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

    // The arrows selected (drawn in blue by their own mesh): a disc at each end
    if (detailed && bricks.arrowRoute) {
      for (const key of selection.selected) {
        const arrow = bricks.arrowRoute(key);

        if (arrow) {
          const label = bricks.labelOf?.(key);

          // A locked arrow shows no grip (docs/specs/lock.md)
          if (!arrow.fields.locked && !selection.isHidden(key)) {
            this.drawArrow(arrow.route, arrow.count, arrow.fields, view, viewport, label);
          }

          this.drawLabelBox(label, view, viewport);
        }
      }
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
    const any = shapes.size + frames.size + this.guides.size > 0;
    this.layer.visible = any;
    return any;
  }

  // Each guide: a thin line on the pixel grid along the line shared, a cross at each end of
  // every brick on it
  private drawGuides(
    guides: readonly Guide[],
    view: View,
    viewport: Viewport,
    distances: readonly Distance[],
  ): void {
    const ratio = this.ratio;
    const g = this.guides;
    const line = lineWidth(THIN_LINE_PX, ratio);
    g.begin();
    this.drawDistances(distances, view, viewport);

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

  // Each distance (docs/specs/variables-and-prefabs.md, item 6): a thin line in the guides' colour
  // between its ends, a short bar across each end, its length in board units on a label beside its
  // middle. Called between the guides' begin() and end().
  private drawDistances(distances: readonly Distance[], view: View, viewport: Viewport): void {
    const ratio = this.ratio;
    const g = this.guides;
    const line = lineWidth(THIN_LINE_PX, ratio);
    const onGrid = (css: number): number => Math.round(css * ratio) / ratio;

    distances.forEach((distance, i) => {
      const across = distance.axis === 'x';
      const screen = (along: number) =>
        boardToScreen(
          view,
          viewport,
          across ? { x: along, y: distance.at } : { x: distance.at, y: along },
        );
      const from = screen(distance.from);
      const to = screen(distance.to);
      // A line across x is a guide along y in the guides' terms, and the other way round
      const box = guideBox(
        across ? 'y' : 'x',
        across ? from.y : from.x,
        across ? from.x : from.y,
        across ? to.x : to.y,
        ratio,
      );
      g.rounded(box, 0, 0, NONE, GUIDE);
      const half = (GUIDE_BAR_PX * ratio) / 2;

      for (const end of [from, to]) {
        const [x, y] = [end.x * ratio, end.y * ratio];
        g.segment(across ? [x, y - half, x, y + half] : [x - half, y, x + half, y], line, GUIDE);
      }

      const text = this.distanceText(i);
      const value = String(Math.round(distance.to - distance.from));

      if (text.text !== value) {
        text.text = value;
      }

      const width = Math.ceil(text.width) + 2 * LABEL_PADDING_PX;
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const left = onGrid(across ? middle.x - width / 2 : middle.x + DISTANCE_LABEL_GAP_PX);
      const top = onGrid(
        across ? middle.y + DISTANCE_LABEL_GAP_PX : middle.y - LABEL_HEIGHT_PX / 2,
      );
      g.rounded(
        snappedBox({ x: left, y: top, width, height: LABEL_HEIGHT_PX }, ratio),
        LABEL_RADIUS_PX * ratio,
        0,
        NONE,
        GUIDE,
      );
      text.position.set(
        onGrid(left + (width - text.width) / 2),
        onGrid(top + (LABEL_HEIGHT_PX - text.height) / 2),
      );
      text.visible = true;
    });

    for (let i = distances.length; i < this.distanceTexts.length; i += 1) {
      const text = this.distanceTexts[i];

      if (text) {
        text.visible = false;
      }
    }
  }

  // The label of the i-th distance, made and added over the overlay's shapes when first needed
  private distanceText(i: number): Text {
    let text = this.distanceTexts[i];

    if (!text) {
      text = new Text({
        text: '',
        style: { fontFamily: 'Inter', fontSize: LABEL_FONT_PX, fill: WHITE },
      });
      text.resolution = this.ratio;
      this.distanceTexts.push(text);
      this.layer.addChild(text);
    }

    return text;
  }

  // The frame of the bricks selected when one of them is absolute in it or overflows it, all of
  // them being in that one
  private strayFrame(keys: ReadonlySet<string>, bricks: OverlayBricks): string | undefined {
    let found: string | undefined;
    let stray = false;

    if (!bricks.frameOf || keys.size > MOST_STRAYS) {
      return undefined;
    }

    for (const key of keys) {
      const fields = isArrowKey(key) ? undefined : bricks.fieldsOf(key);
      const frame = fields && bricks.frameOf(key);
      const own = frame === undefined ? undefined : bricks.fieldsOf(frame);

      if (!fields || !own || (found !== undefined && found !== frame)) {
        return undefined;
      }

      found = frame;
      stray ||= strays(fields, own);
    }

    return stray ? found : undefined;
  }

  // A group's outline: dashes along the frame around its bricks, GROUP_GAP_PX outside it
  private groupOutline(
    keys: readonly string[],
    bricks: OverlayBricks,
    view: View,
    viewport: Viewport,
    stroke: Rgba,
    thickness = THIN_LINE_PX,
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
    const line = lineWidth(thickness, ratio);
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
      haloShape(
        this.shapes,
        halo,
        { x, y, width, height, shape, angle, look },
        rect,
        this.ratio,
        HALO,
      );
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
  private drawHandles(rect: CssRect, angle = 0, tone = SELECTED): void {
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

      this.shapes.rounded(box, (box.x1 - box.x0) / 2, frame.line, tone, {
        color: WHITE,
        alpha: 1,
      });
    }
  }

  // A label in the selection's colour, centred on x, LABEL_GAP_PX under `bottom` (CSS pixels), on
  // whole device pixels: "160 × 64" under a brick (its own width and height), or the text given
  // with its top-left at (x, bottom)
  // A frame's badge (its layout, its prefab's name): its text in `tone` on a white pill ringed in it,
  // or in white on `tone` when `full`, its right side at `right`, its bottom at `bottom`, in CSS
  // pixels, clear of the screens' bars
  private badge(
    text: string,
    right: number,
    bottom: number,
    view: View,
    viewport: Viewport,
    tone = SELECTED,
    full = false,
  ): void {
    const ink = full ? WHITE : tone.color;

    if (this.badgeInk !== ink) {
      this.badgeInk = ink;
      this.badgeText.style.fill = ink;
    }

    if (this.badgeText.text !== text) {
      this.badgeText.text = text;
    }

    const ratio = this.ratio;
    const onGrid = (css: number): number => Math.round(css * ratio) / ratio;
    const width = Math.ceil(this.badgeText.width) + 2 * LABEL_PADDING_PX;
    const left = onGrid(right - width);
    const box = { x: left, y: bottom - LABEL_HEIGHT_PX, width, height: LABEL_HEIGHT_PX };
    const top = onGrid(clearOfBars(box, view, viewport));
    this.shapes.rounded(
      snappedBox({ ...box, y: top }, ratio),
      LABEL_RADIUS_PX * ratio,
      lineWidth(THIN_LINE_PX, ratio),
      tone,
      full ? tone : WHITE_FILL,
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

  private sizeLabel(of: BrickFields | string, x: number, bottom: number, tone = SELECTED): void {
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
      tone,
    );
    this.labelText.position.set(
      onGrid(left + (width - this.labelText.width) / 2),
      onGrid(top + (LABEL_HEIGHT_PX - this.labelText.height) / 2),
    );
    this.labelText.visible = true;
  }
}

// The colour of a selected brick's frame and handles: violet for a prefab's, else the one given
const toneOf = (bricks: OverlayBricks, key: string, other: Rgba): Rgba =>
  bricks.prefabMark?.(key) === undefined ? other : PREFAB;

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

// The fields of a brick its halo follows
interface HaloBrick {
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: number | undefined;
  angle?: number | undefined;
  look?: number | undefined;
  styleMore?: string | undefined;
}

// A halo drawn around its brick's outline: a rounded rectangle, or an ellipse around an ellipse, a
// diamond around a diamond, a figure's own outline around a figure (docs/specs/more-shapes.md)
function haloShape(
  shapes: OverlayShapes,
  halo: Outline,
  brick: HaloBrick,
  rect: CssRect,
  ratio: number,
  color: Rgba,
): void {
  const { shape = SHAPE_RECTANGLE, angle = 0, look = 0 } = brick;

  if (shape === SHAPE_RECTANGLE && figureOf(look) !== FIGURE_NONE) {
    const { flip } = parseStyle(brick.styleMore);

    for (const ends of figureHalo(brick, look, rect, ratio, angle, flip)) {
      shapes.segment(ends, halo.line, color);
    }
  } else if (shape === SHAPE_DIAMOND) {
    shapes.diamond(halo.box, halo.radius, halo.line, color, NONE, angle);
  } else if (shape === SHAPE_ELLIPSE) {
    shapes.ellipse(halo.box, halo.line, color, NONE, angle);
  } else {
    shapes.rounded(halo.box, halo.radius, halo.line, color, NONE, angle);
  }
}
