// How a database page looks and answers to the pointer (docs/specs/database-diagram.md, step DB2): the
// blocks drawn (block-picture.ts), what is under the pointer (hover.ts), what it is tied to lit up and the
// rest dimmed (focus.ts), the marks over the tables (hover-picture.ts) and the card that says in full what
// something is for (purpose-card.ts). board-database.ts holds one, and gives it each frame. What edits the
// tables asks it what is under the pointer (`pointed`, partAtPoint()) and tells it the column selected
// (selectColumn()).
import type { ImageSource, Container as PixiContainer, GlProgram } from 'pixi.js';
import { Container } from 'pixi.js';
import { isDatabaseBlock } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { BARE, HEADER } from '@applied/contracts/database-layout';
import type { BoardEditor } from '../board/board-editor.js';
import { boardToScreen, screenToBoard, type View, type Viewport } from '../board/camera.js';
import { topRankAt } from '../board/hit-test.js';
import type { LiveLayer } from '../board/live-layer.js';
import { exactBox, lineWidth, type CssRect, type Outline } from '../board/overlay-geometry.js';
import { isDark } from '../board/page-look.js';
import type { Rect } from '../board/rect.js';
import type { Selection } from '../board/selection.js';
import { readsOf } from './access.js';
import { BlockLayer, type PictureFrame } from './block-picture.js';
import { eachBlock, type SeenBlock } from './blocks.js';
import { FarTitles } from './far-titles.js';
import {
  focusOf,
  keptLit,
  lightingKept,
  lightingOf,
  typesOf,
  type Focus,
  type Lighting,
  type Target,
  type TypeOf,
} from './focus.js';
import {
  columnOf,
  HANDLES_FROM,
  pointedAt,
  samePointed,
  targetOf,
  type Ground,
  type Held,
  type Placed,
  type Pointed,
} from './hover.js';
import { HoverLayer, type Marked } from './hover-picture.js';
import type { DatabaseModel } from './model.js';
import { cardOf, PurposeCard } from './purpose-card.js';
import type { Slips } from './slips.js';
import { ViewLines } from './view-lines.js';
import { inState, type Shown } from './states.js';
import { cornerAt, detailAt } from './table-paint.js';

// How long the pointer rests before the rest is dimmed, and before it is lit again once it left: crossing a
// table on the way to another makes nothing blink
const LIGHT_MS = 120;
const LEAVE_MS = 90;
// And before the card is shown
const CARD_MS = 380;
// How far from a relation's line the pointer still is on it, in CSS pixels
const REACH_PX = 6;
// The selection's ring around a card, in CSS pixels
const RING_PX = 1.5;

/** What the renderer gives of the board: its canvas, its selection, and what it is drawing. */
export interface DatabaseStage {
  canvas: HTMLCanvasElement;
  selection: Selection;
  view: () => View;
  viewport: () => Viewport;
  upload: (source: ImageSource) => void;
}

/** A block's box on the board. */
type Rectangle = Readonly<Record<'x' | 'y' | 'width' | 'height', number>>;

/** What the view needs of the page's database. */
export interface ViewHost {
  editor: BoardEditor;
  live: LiveLayer;
  redraw: () => void;
  model: () => DatabaseModel;
  stable: (key: string) => string;
  linked: () => ReadonlyMap<string, ReadonlySet<number>>;
  /** The page's slips, the words they underline by block. */
  slips: () => ReadonlyMap<string, Slips>;
}

/**
 * DatabaseView
 *
 * Usage:  attach() once with the renderer's stage, `layer` in it; draw() at each frame; changed() when the
 *         model did. `pointed` is what is under the pointer, onPoint() tells of each change of it.
 */
export class DatabaseView {
  readonly layer: PixiContainer = new Container();
  private readonly blocks = new BlockLayer();
  private readonly marks = new HoverLayer();
  private readonly titles = new FarTitles();
  private readonly listeners = new Set<() => void>();
  private stage: DatabaseStage | undefined;
  private card: PurposeCard | undefined;
  private lines: ViewLines | undefined;
  /** The one state shown, undefined for the whole page, and how many things there are of each. */
  only: Shown | undefined;
  states: Readonly<Record<Shown, number>> = { planned: 0, remove: 0 };
  /** The role or the function whose tables are lit, undefined for none. */
  lighting: Lighting | undefined;
  /** The selection's version when it was asked: one made since ends it (editing/desk.ts). */
  lightingSince = -1;
  // What that lights, undefined too for a function that no trigger calls
  private lights: Focus | undefined;
  // The page's own part as last seen, to follow a role by its number when it is called otherwise
  private pageSeen: DatabaseModel['page'] | undefined;
  private readonly abort = new AbortController();
  // Where the pointer is on the canvas, in CSS pixels, undefined away from it; whether a button is held
  private pointer: { x: number; y: number } | undefined;
  private pressed = false;
  // Whether the hand is busy (quiet)
  private hushed = false;
  private under: Pointed | undefined;
  // The table pointed at, whose handles are shown, those of the row pointed at when there is one
  private held: Held | undefined;
  // What is lit now, by the pointer or the selection
  private hoverTarget: Target | undefined;
  private focus: Focus | undefined;
  private lightTimer: ReturnType<typeof setTimeout> | undefined;
  private cardTimer: ReturnType<typeof setTimeout> | undefined;
  private column: { key: string; column: number } | undefined;
  private selectionSeen = -1;
  private typeOf: TypeOf = () => undefined;
  private typesSeen: readonly unknown[] = [];
  private viewSeen = { x: 0, y: 0, scale: 0 };
  private readonly frame: PictureFrame = { scale: 1, ratio: 1, minY: 0, maxY: 0 };

  constructor(private readonly host: ViewHost) {
    this.layer.addChild(this.blocks.layer, this.marks.layer, this.titles.layer);
  }

  /** What is under the pointer now: a part of a block, or a relation. */
  get pointed(): Pointed | undefined {
    return this.under;
  }

  /** Told each time what is under the pointer changes; gives what stops it. */
  onPoint(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * partAtPoint
   *
   * Args:    x, y: a point of the board; handles: false for what is dropped or written there, which the
   *          handles, the grip and the button of the table pointed at are not in the way of
   * Returns: what is there, as the pointer would find it: for a press, or for a drag under way
   */
  partAtPoint(x: number, y: number, handles = true): Pointed | undefined {
    const scale = handles ? (this.stage?.view().scale ?? 1) : 0;
    return pointedAt(this.ground, x, y, scale, handles ? this.shown() : []);
  }

  // The handles shown: the table's pointed at, then those of one selected alone
  private shown(): Held[] {
    const { held } = this;
    const alone = this.stage?.selection.alone;
    const key = alone === undefined ? undefined : this.host.stable(alone);

    return [
      ...(held ? [held] : []),
      ...(key !== undefined && key !== held?.key && !this.hushed && this.isOpen(key)
        ? [{ key, column: null }]
        : []),
    ];
  }

  // Whether a table is one that can be changed
  private isOpen(key: string): boolean {
    return this.host.model().tables.get(key)?.locked === false;
  }

  /**
   * quiet
   *
   * Args:    on: whether a text is being written, or something dragged
   * Purpose: nothing is lit nor dimmed, and no handle nor card is shown over it, until it ends
   */
  quiet(on: boolean): void {
    this.hushed = on;

    if (on) {
      clearTimeout(this.lightTimer);
      this.hideCard();
      this.under = undefined;
      this.held = undefined;
      this.hoverTarget = undefined;
    } else {
      this.point();
    }

    this.refocus();
    this.host.redraw();
  }

  /** The boxes of a block's parts as drawn, by its key, undefined out of the view. */
  placed(key: string): Placed | undefined {
    return this.ground.block(key);
  }

  /**
   * ringOf
   *
   * Args:    fields: a brick selected; rect: where it is on the screen, in CSS pixels
   * Returns: the selection's ring around a block's card, in the device's pixels: around all of it from
   *          afar, where its name is in it; undefined for any other brick
   */
  readonly ringOf = ({ shape, height }: BrickFields, rect: CssRect): Outline | undefined => {
    if (!isDatabaseBlock(shape)) {
      return undefined;
    }

    const scale = rect.height / height;
    const top = detailAt(scale) === 'full' && height > BARE ? HEADER * scale : 0;
    const { ratio } = this.frame;
    const line = lineWidth(RING_PX, ratio);
    const inner = exactBox({ ...rect, y: rect.y + top, height: rect.height - top }, ratio);

    return {
      box: {
        x0: Math.round(inner.x0) - line,
        y0: Math.round(inner.y0) - line,
        x1: Math.round(inner.x1) + line,
        y1: Math.round(inner.y1) + line,
      },
      radius: cornerAt(scale) * scale * ratio + line,
      line,
    };
  };

  /**
   * selectColumn
   *
   * Args:    key: a table's; column: the one selected in it, null for none
   * Purpose: the column's own ties are lit rather than its whole table's, until another is told
   */
  selectColumn(key: string, column: number | null): void {
    this.column = column === null ? undefined : { key, column };
    this.selectionSeen = -1;
    this.host.redraw();
  }

  /** Lights a relation, a block or a column from elsewhere (a list, a search); undefined to stop. */
  light(target: Target | undefined): void {
    this.hoverTarget = target;
    this.refocus();
  }

  get programs(): GlProgram[] {
    return this.blocks.programs;
  }

  /** The bytes its textures take on the GPU. */
  get bytes(): number {
    return this.blocks.bytes;
  }

  /** What is lit, for the tests: undefined when nothing is dimmed. */
  get lit(): Focus | undefined {
    return this.focus;
  }

  attach(stage: DatabaseStage): void {
    this.stage = stage;
    this.blocks.attach({ upload: stage.upload, redraw: this.host.redraw });
    const { canvas } = stage;
    this.lines = new ViewLines(canvas);
    const options = { signal: this.abort.signal, passive: true };

    if (canvas.parentElement) {
      this.card = new PurposeCard(canvas.parentElement);
    }

    canvas.addEventListener(
      'pointermove',
      (event) => {
        this.pointer ??= { x: 0, y: 0 };
        this.pointer.x = event.offsetX;
        this.pointer.y = event.offsetY;
        this.pressed = event.buttons !== 0;
        this.point();
      },
      options,
    );
    canvas.addEventListener(
      'pointerdown',
      () => {
        this.pressed = true;
        this.marksStale = true;
        this.hideCard();
        this.host.redraw();
      },
      options,
    );
    window.addEventListener(
      'pointerup',
      () => {
        if (this.pressed) {
          this.pressed = false;
          this.marksStale = true;
          this.point();
          this.host.redraw();
        }
      },
      options,
    );
    canvas.addEventListener(
      'pointerleave',
      () => {
        this.pointer = undefined;
        this.point();
      },
      options,
    );
  }

  /** The model changed: its types, and what is tied to what is lit, are worked out again. */
  changed(): void {
    const types = this.host.model().types;
    const seen: unknown[] = [];

    for (const { def } of types.values()) {
      seen.push(def);
    }

    if (seen.length !== this.typesSeen.length || seen.some((one, i) => one !== this.typesSeen[i])) {
      this.typesSeen = seen;
      this.typeOf = typesOf(types);
      const typeOf = this.typeOf;
      this.blocks.repaint((word) => typeOf(word)?.def.kind);
    }

    this.blocks.slips = this.host.slips();
    const planned = inState(this.host.model(), 'planned').count;
    this.states = { planned, remove: inState(this.host.model(), 'remove').count };

    // Nothing of it is left: the page is whole again
    if (this.only !== undefined && this.states[this.only] === 0) {
      this.only = undefined;
    }

    const { page } = this.host.model();

    if (this.lighting && this.pageSeen && this.pageSeen !== page) {
      this.lighting = lightingKept(this.lighting, this.pageSeen, page);
    }

    this.pageSeen = page;
    this.refocus();
  }

  /** What a role may touch, or the tables whose triggers call a function, lit alone; undefined for neither. */
  lightUp(lighting: Lighting | undefined): void {
    this.lighting = lighting;
    this.lightingSince = this.stage?.selection.version ?? -1;
    this.refocus();
  }

  /** What is of one state shown alone, the rest left faint; undefined for the whole page. */
  showOnly(state: Shown | undefined): void {
    this.only = state;
    this.refocus();
  }

  /**
   * draw
   *
   * Args:    squares, rect: as eachBlock's; ratio: the device's pixels a CSS pixel; background: the page's
   * Returns: how many blocks were drawn
   */
  draw(
    squares: readonly { cx: number; cy: number }[] | undefined,
    rect: Rect,
    ratio: number,
    background: number,
  ): number {
    const { host, frame, stage } = this;
    const { live } = host;
    const view = stage?.view();
    frame.scale = view?.scale ?? 1;
    frame.ratio = ratio;
    frame.minY = rect.minY;
    frame.maxY = rect.maxY;

    if (stage && stage.selection.version !== this.selectionSeen) {
      this.selectionSeen = stage.selection.version;
      this.refocus();
    }

    this.blocks.lit = this.focus?.blocks;
    this.blocks.begin(frame, live.origin);
    const { level } = host.model();
    const linked = host.linked();
    this.level = level;
    this.linkedNow = linked;
    this.onDark = isDark(background);
    eachBlock(squares, live, rect, this.show);
    const count = this.blocks.end();

    // The view moved under the pointer
    const { viewSeen } = this;

    if (
      view &&
      (view.centerX !== viewSeen.x || view.centerY !== viewSeen.y || view.scale !== viewSeen.scale)
    ) {
      viewSeen.x = view.centerX;
      viewSeen.y = view.centerY;
      viewSeen.scale = view.scale;
      this.hideCard();
      this.point();
    }

    this.mark();

    if (stage && view && this.lines?.none === false) {
      this.lines.draw(view, stage.viewport(), this.boxOf);
    }

    this.titles.draw(host.model(), live.origin, frame.scale, ratio, this.pressed);

    return count;
  }

  destroy(): void {
    this.abort.abort();
    clearTimeout(this.lightTimer);
    clearTimeout(this.cardTimer);
    this.card?.destroy();
    this.lines?.destroy();
    this.listeners.clear();
    this.blocks.destroy();
    this.marks.destroy();
    this.titles.destroy();
    this.layer.destroy({ children: true });
  }

  // A block as it is drawn, else as the model has it: one end of a line may be out of view
  private readonly boxOf = (key: string): Rectangle | undefined => {
    const { tables, views } = this.host.model();
    return this.blocks.placedAt(key)?.block ?? tables.get(key) ?? views.get(key);
  };

  // The views whose lines are shown: those selected, and the one pointed at
  private linesOf(model: DatabaseModel, selected: readonly Target[]): [string, string][] {
    const { hoverTarget: hovered } = this;
    const alone = this.lights !== undefined || this.only !== undefined;
    const views = new Set(
      [...selected, ...(hovered && !alone && !this.hushed ? [hovered] : [])].flatMap(({ key }) =>
        model.views.has(key) ? [key] : [],
      ),
    );

    return [...views].flatMap((view) =>
      [...new Set(readsOf(model, view).map(({ block }) => block?.key))].flatMap(
        (read): [string, string][] => (read === undefined || read === view ? [] : [[view, read]]),
      ),
    );
  }

  private marked: { key: string; marked: Marked }[] = [];
  // The views whose lines are shown
  private joined: ReadonlySet<string> = new Set();
  private marksStale = false;
  private markNear = false;
  private level: DatabaseModel['level'] = 'all';
  private onDark = false;
  private linkedNow: ReadonlyMap<string, ReadonlySet<number>> = new Map();

  // One block in view, given to the layer: made once, so that a frame makes no function
  private readonly show = (block: SeenBlock): void => {
    const key = block.key.startsWith('#') ? block.key : this.host.stable(block.key);
    this.blocks.show(
      block,
      key,
      this.level,
      this.linkedNow.get(key),
      this.onDark && this.free(key),
    );
  };

  // Whether a block is in no group, its name on the page's own background: a group's ground is always pale
  private free(key: string): boolean {
    const { tables, types, views, groups } = this.host.model();
    const parent = (tables.get(key) ?? types.get(key) ?? views.get(key))?.parent;
    return parent === undefined || !groups.has(parent);
  }

  private readonly ground: Ground = {
    blocks: () => this.blocks.placed(),
    block: (key) => this.blocks.placedAt(key),
    topAt: (x, y) => topRankAt(this.host.live, x, y),
    relationAt: (x, y) => {
      const key = this.host.editor.arrowAt(x, y, REACH_PX / (this.stage?.view().scale ?? 1));
      return key !== undefined && this.host.model().relations.has(key) ? key : undefined;
    },
  };

  // What is under the pointer looked for again
  private point(): void {
    const { stage, pointer } = this;

    // A drag keeps what it started on; its own code says what it shows
    if (!stage || this.hushed || (this.pressed && pointer)) {
      return;
    }

    const board =
      pointer && stage.selection.connectable && stage.selection.editing === undefined
        ? screenToBoard(stage.view(), stage.viewport(), pointer)
        : undefined;
    const now = board && this.partAtPoint(board.x, board.y);

    if (samePointed(now, this.under)) {
      return;
    }

    this.under = now;
    this.marksStale = true;
    this.held =
      now?.kind === 'block' && this.isOpen(now.key)
        ? { key: now.key, column: columnOf(now.part) }
        : undefined;
    this.lightSoon();
    this.cardSoon();
    this.refocus();
    this.host.redraw();

    for (const listener of this.listeners) {
      listener();
    }
  }

  private lightSoon(): void {
    clearTimeout(this.lightTimer);
    const target = this.under && targetOf(this.under);

    if (target && this.hoverTarget) {
      this.light(target);
      return;
    }

    this.lightTimer = setTimeout(
      () => {
        this.light(target);
      },
      target ? LIGHT_MS : LEAVE_MS,
    );
  }

  // What is lit: by the pointer, else by the selection
  private refocus(): void {
    this.marksStale = true;
    const model = this.host.model();
    const hovered = this.hoverTarget;
    const selected = this.selectedTargets(model);
    const { only, lighting } = this;
    const lights = lighting && lightingOf(lighting, model);
    this.lights = lights;
    const pairs = this.linesOf(model, selected);
    this.joined = new Set(pairs.map(([view]) => view));

    if (this.lines) {
      this.lines.pairs = pairs;
    }

    this.blocks.faint = only !== undefined && lights === undefined;
    const next = this.hushed
      ? undefined
      : (lights ??
        (only !== undefined
          ? keptLit(inState(model, only), selected)
          : (keptLit(hovered && focusOf([hovered], model, this.typeOf), selected) ??
            focusOf(selected, model, this.typeOf))));

    if (next === undefined && this.focus === undefined) {
      return;
    }

    this.focus = next;
    this.blocks.may = next?.may;
    this.host.editor.arrows.light(next?.relations);
    this.host.redraw();
  }

  private selectedTargets(model: DatabaseModel): Target[] {
    const targets: Target[] = [];

    for (const selected of this.stage?.selection.selected ?? []) {
      const key = this.host.stable(selected);

      if (model.relations.has(selected)) {
        targets.push({ kind: 'relation', key: selected });
      } else if (model.tables.has(key) || model.types.has(key) || model.views.has(key)) {
        const column = this.column?.key === key ? this.column.column : null;
        targets.push({ kind: 'block', key, column });
      }
    }

    return targets;
  }

  // The marks over the blocks, at each frame: what they are is worked out again only when it changed, and
  // only their places are read
  private mark(): void {
    const { marks, frame } = this;
    const { origin } = this.host.live;
    const near = frame.scale >= HANDLES_FROM;

    if (this.marksStale || near !== this.markNear) {
      this.marksStale = false;
      this.markNear = near;
      this.gatherMarks();
    }

    marks.begin(frame.scale * frame.ratio);

    for (const one of this.marked) {
      const placed = this.blocks.placedAt(one.key);

      if (placed) {
        if (one.marked.layout !== placed.layout) {
          one.marked = { ...one.marked, layout: placed.layout };
        }

        marks.show(one.key, placed.block.x - origin.x, placed.block.y - origin.y, one.marked);
      }
    }

    marks.end();
  }

  // The rows lit, by their block, and the handles of the table under the pointer and of the one selected;
  // from afar there is no row
  private gatherMarks(): void {
    const { focus, under, pressed, linkedNow, column: selected } = this;
    const pointed = under?.kind === 'block' ? under : undefined;
    const rows = new Map<string, number[]>();
    this.marked = [];

    if (!this.markNear) {
      return;
    }

    // The column selected is lit whether or not it is tied to anything
    for (const { key, column } of [...(focus?.rows ?? []), ...(selected ? [selected] : [])]) {
      const columns = rows.get(key);

      if (columns) {
        columns.push(column);
      } else {
        rows.set(key, [column]);
      }
    }

    const shown = pressed || this.hushed ? [] : this.shown();

    for (const key of this.joined) {
      rows.set(key, []);
    }

    for (const { key } of pointed ? [pointed, ...shown] : shown) {
      if (!rows.has(key)) {
        rows.set(key, []);
      }
    }

    const tables = this.host.model().tables;

    for (const [key, columns] of rows) {
      const def = tables.get(key)?.def;
      const linked = linkedNow.get(key);
      this.marked.push({
        key,
        marked: {
          layout: undefined,
          columns,
          // The columns whose icon is a link: joined, and no key
          links:
            linked &&
            new Set([...linked].filter((id) => !def?.columns.find((one) => one.id === id)?.key)),
          part: pointed?.key === key ? pointed.part : undefined,
          reads: this.joined.has(key),
          handles: shown.find((one) => one.key === key),
        },
      });
    }
  }

  private hideCard(): void {
    clearTimeout(this.cardTimer);
    this.card?.hide();
  }

  private cardSoon(): void {
    this.hideCard();

    if (this.under) {
      this.cardTimer = setTimeout(() => {
        this.showCard();
      }, CARD_MS);
    }
  }

  private showCard(): void {
    const { stage, under, pointer } = this;

    if (!stage || !under || !pointer || this.pressed) {
      return;
    }

    const placed = under.kind === 'block' ? this.blocks.placedAt(under.key) : undefined;
    const view = stage.view();
    const near = detailAt(view.scale) === 'full';
    const may = under.kind === 'block' ? this.focus?.may?.get(under.key) : undefined;
    const role = this.lighting?.kind === 'role' ? this.lighting.role : '';
    const card = cardOf(under, this.host.model(), near, may && { role, may });

    if (!card) {
      return;
    }

    if (!placed) {
      this.card?.show(card, { x: pointer.x, y: pointer.y, width: 0, height: 12 });
      return;
    }

    const corner = boardToScreen(view, stage.viewport(), placed.block);
    this.card?.show(card, {
      x: corner.x,
      y: Math.max(corner.y, pointer.y - 20),
      width: placed.layout.width * view.scale,
      height: 40,
    });
  }
}
