// How a database page looks and answers to the pointer (docs/specs/database-diagram.md, step DB2): the
// blocks drawn (block-picture.ts), what is under the pointer (hover.ts), what it is tied to lit up and the
// rest dimmed (focus.ts), the marks over the tables (hover-picture.ts) and the card that says in full what
// something is for (purpose-card.ts). board-database.ts holds one, and gives it each frame. What edits the
// tables asks it what is under the pointer (`pointed`, partAtPoint()) and tells it the column selected
// (selectColumn()).
import type { Level } from '@applied/contracts/database';
import type { ImageSource, Container as PixiContainer, GlProgram } from 'pixi.js';
import { Container } from 'pixi.js';
import type { BoardEditor } from '../board/board-editor.js';
import { boardToScreen, screenToBoard, type View, type Viewport } from '../board/camera.js';
import { topRankAt } from '../board/hit-test.js';
import type { LiveLayer } from '../board/live-layer.js';
import { isDark } from '../board/page-look.js';
import { boardPaints, COLOR_ROW } from '../board/palette-glsl.js';
import type { Rect } from '../board/rect.js';
import type { Selection } from '../board/selection.js';
import { BlockLayer, type PictureFrame } from './block-picture.js';
import { eachBlock, type SeenBlock } from './blocks.js';
import { PageCorner } from './corner.js';
import { focusOf, keptLit, typesOf, type Focus, type Target, type TypeOf } from './focus.js';
import {
  HANDLES_FROM,
  pointedAt,
  samePointed,
  targetOf,
  type Ground,
  type Placed,
  type Pointed,
} from './hover.js';
import { HoverLayer, type Marked } from './hover-picture.js';
import type { DatabaseModel } from './model.js';
import { LevelSwitch } from './levels.js';
import { cardOf, PurposeCard } from './purpose-card.js';
import type { PageMark } from '../api/database.js';
import type { Slips } from './slips.js';
import { inState, type Shown } from './states.js';
import { detailAt } from './table-paint.js';

// How long the pointer rests before the rest is dimmed, and before it is lit again once it left: crossing a
// table on the way to another makes nothing blink
const LIGHT_MS = 120;
const LEAVE_MS = 90;
// And before the card is shown
const CARD_MS = 380;
// How far from a relation's line the pointer still is on it, in CSS pixels
const REACH_PX = 6;

/** What the renderer gives of the board: its canvas, its selection, and what it is drawing. */
export interface DatabaseStage {
  canvas: HTMLCanvasElement;
  selection: Selection;
  view: () => View;
  viewport: () => Viewport;
  upload: (source: ImageSource) => void;
}

/** What the view needs of the page's database. */
export interface ViewHost {
  editor: BoardEditor;
  live: LiveLayer;
  redraw: () => void;
  model: () => DatabaseModel;
  stable: (key: string) => string;
  linked: () => ReadonlyMap<string, ReadonlySet<number>>;
  /** The page's level of detail, and some tables' own, null for the page's. */
  setLevel: (level: Level) => void;
  setTablesLevel: (keys: readonly string[], level: Level | null) => void;
  /** The page's slips, the words they underline by block, and what a press on one does. */
  marks: () => readonly PageMark[];
  slips: () => ReadonlyMap<string, Slips>;
  go: (mark: PageMark) => void;
  arrange: () => Promise<unknown>;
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
  private readonly listeners = new Set<() => void>();
  private stage: DatabaseStage | undefined;
  private card: PurposeCard | undefined;
  private levels: LevelSwitch | undefined;
  private corner: PageCorner | undefined;
  private controls: HTMLElement | undefined;
  // The one state shown, if one is, and how many things there are of each
  private only: Shown | undefined;
  private states: Record<Shown, number> = { planned: 0, remove: 0 };
  private readonly abort = new AbortController();
  // Where the pointer is on the canvas, in CSS pixels, undefined away from it; whether a button is held
  private pointer: { x: number; y: number } | undefined;
  private pressed = false;
  // Whether the hand is busy (quiet)
  private hushed = false;
  private under: Pointed | undefined;
  // The table whose handles are shown
  private held: string | undefined;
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
  private readonly frame: PictureFrame = {
    scale: 1,
    ratio: 1,
    minY: 0,
    maxY: 0,
    background: 0xffffff,
    dark: false,
  };

  constructor(private readonly host: ViewHost) {
    this.layer.addChild(this.blocks.layer, this.marks.layer);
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
    return pointedAt(this.ground, x, y, scale, this.held);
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

  /** Whether the page's background is dark, as last drawn. */
  get dark(): boolean {
    return this.frame.dark;
  }

  /** The boxes of a block's parts as drawn, by its key, undefined out of the view. */
  placed(key: string): Placed | undefined {
    return this.ground.block(key);
  }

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
    const options = { signal: this.abort.signal, passive: true };

    if (canvas.parentElement) {
      this.card = new PurposeCard(canvas.parentElement);
      const controls = document.createElement('div');
      this.controls = controls;
      Object.assign(controls.style, {
        position: 'absolute',
        top: '8px',
        right: '104px',
        zIndex: '2',
        display: 'none',
        gap: '6px',
        alignItems: 'flex-start',
      });
      // A press here is not one on the board under it
      controls.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
      });
      canvas.parentElement.append(controls);
      this.corner = new PageCorner({
        marks: this.host.marks,
        go: this.host.go,
        states: () => this.states,
        shown: () => this.only,
        show: (state) => {
          this.showOnly(state);
        },
        arrange: this.host.arrange,
      });
      controls.append(this.corner.element);
      this.levels = new LevelSwitch(controls, {
        level: () => this.host.model().level,
        setLevel: this.host.setLevel,
        tables: () => this.tablesLevel(),
        setTables: (level) => {
          this.host.setTablesLevel(this.selectedTables(), level);
        },
      });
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

  /** The model changed: the types' colours, and what is tied to what is lit, are worked out again. */
  changed(): void {
    const types = this.host.model().types;
    const seen: unknown[] = [];

    for (const { def, color } of types.values()) {
      seen.push(def, color);
    }

    if (seen.length !== this.typesSeen.length || seen.some((one, i) => one !== this.typesSeen[i])) {
      this.typesSeen = seen;
      this.typeOf = typesOf(types);
      const typeOf = this.typeOf;
      this.blocks.repaint((word) => {
        const type = typeOf(word);
        return type && boardPaints.rgba(COLOR_ROW, type.color) >>> 8;
      });
    }

    this.blocks.slips = this.host.slips();
    const planned = inState(this.host.model(), 'planned').count;
    this.states = { planned, remove: inState(this.host.model(), 'remove').count };

    // Nothing of it is left: the page is whole again
    if (this.only !== undefined && this.states[this.only] === 0) {
      this.only = undefined;
    }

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
    frame.background = background;
    frame.dark = isDark(background);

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

    return count;
  }

  destroy(): void {
    this.abort.abort();
    clearTimeout(this.lightTimer);
    clearTimeout(this.cardTimer);
    this.card?.destroy();
    this.levels?.destroy();
    this.corner?.destroy();
    this.controls?.remove();
    this.listeners.clear();
    this.blocks.destroy();
    this.marks.destroy();
    this.layer.destroy({ children: true });
  }

  private marked: { key: string; marked: Marked }[] = [];
  private marksStale = false;
  private markZoom = 0;
  private markDark = false;
  private level: DatabaseModel['level'] = 'all';
  private linkedNow: ReadonlyMap<string, ReadonlySet<number>> = new Map();

  // One block in view, given to the layer: made once, so that a frame makes no function
  private readonly show = (block: SeenBlock): void => {
    const key = block.key.startsWith('#') ? block.key : this.host.stable(block.key);
    this.blocks.show(block, key, this.level, this.linkedNow.get(key));
  };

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
      now?.kind === 'block' && this.host.model().tables.has(now.key) ? now.key : undefined;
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
    const some = model.tables.size + model.types.size > 0;

    if (this.controls) {
      this.controls.style.display = some ? 'flex' : 'none';
    }

    this.levels?.update(some);
    this.corner?.update();
    const hovered = this.hoverTarget;
    const selected = this.selectedTargets(model);
    this.blocks.hinted = this.hushed ? undefined : this.unsaid(model, selected);
    const { only } = this;
    this.blocks.faint = only !== undefined;
    const next = this.hushed
      ? undefined
      : only !== undefined
        ? keptLit(inState(model, only), selected)
        : (keptLit(hovered && focusOf([hovered], model, this.typeOf), selected) ??
          focusOf(selected, model, this.typeOf));

    if (next === undefined && this.focus === undefined) {
      return;
    }

    this.focus = next;
    this.host.editor.arrows.light(next?.relations);
    this.host.redraw();
  }

  // The table pointed at and those selected, which say where what they are for is written when they do not
  // say it; undefined for none
  private unsaid(
    model: DatabaseModel,
    selected: readonly Target[],
  ): ReadonlySet<string> | undefined {
    const keys = selected.map(({ key }) => key);

    if (this.held !== undefined) {
      keys.push(this.held);
    }

    const silent = keys.filter((key) => {
      const table = model.tables.get(key);
      return table?.def.purpose === '' && !table.locked;
    });

    return silent.length > 0 ? new Set(silent) : undefined;
  }

  private selectedTables(): string[] {
    const { tables } = this.host.model();

    return [...(this.stage?.selection.selected ?? [])]
      .map((key) => this.host.stable(key))
      .filter((key) => tables.has(key));
  }

  // The level the tables selected say, for the switch
  private tablesLevel(): Level | null | 'mixed' | undefined {
    const { tables } = this.host.model();
    const said = new Set(this.selectedTables().map((key) => tables.get(key)?.def.level ?? null));
    const [level] = said;

    return said.size > 1 ? 'mixed' : level;
  }

  private selectedTargets(model: DatabaseModel): Target[] {
    const targets: Target[] = [];

    for (const selected of this.stage?.selection.selected ?? []) {
      const key = this.host.stable(selected);

      if (model.relations.has(selected)) {
        targets.push({ kind: 'relation', key: selected });
      } else if (model.tables.has(key) || model.types.has(key)) {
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
    const zoom = frame.scale >= HANDLES_FROM ? 2 : frame.scale >= HANDLES_FROM / 2 ? 1 : 0;

    if (this.marksStale || zoom !== this.markZoom || frame.dark !== this.markDark) {
      this.marksStale = false;
      this.markZoom = zoom;
      this.markDark = frame.dark;
      this.gatherMarks();
    }

    marks.begin();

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

  // The rows lit, by their block, and the handles of the table under the pointer
  private gatherMarks(): void {
    const { focus, under, pressed, markZoom, markDark } = this;
    const pointed = under?.kind === 'block' ? under : undefined;
    const rows = new Map<string, number[]>();
    this.marked = [];

    if (markZoom === 0) {
      return;
    }

    for (const { key, column } of focus?.rows ?? []) {
      const columns = rows.get(key);

      if (columns) {
        columns.push(column);
      } else {
        rows.set(key, [column]);
      }
    }

    if (pointed && !rows.has(pointed.key)) {
      rows.set(pointed.key, []);
    }

    for (const [key, columns] of rows) {
      this.marked.push({
        key,
        marked: {
          layout: undefined,
          columns,
          part: pointed?.key === key ? pointed.part : undefined,
          handles:
            !pressed && markZoom === 2 && this.host.model().tables.get(key)?.locked === false,
          dark: markDark,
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
    const card = cardOf(under, this.host.model(), placed?.layout, near);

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
