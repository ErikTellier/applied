// The database of the page shown, for the board that shows it (docs/specs/database-diagram.md): its
// model kept in step with the bricks (database-store.ts), its blocks drawn each frame, and its edits,
// each one step of the board's own history. The board's engine makes one when this code arrives; what
// points at the tables, edits them in place or lists them asks it and nothing else.
import { insideAt } from '@applied/contracts/brick';
import {
  drawnPair,
  readPageDef,
  writePageDef,
  type Level,
  type PageDef,
} from '@applied/contracts/database';
import { middleOf, tableLayout } from '@applied/contracts/database-layout';
import type { Container } from 'pixi.js';
import {
  readArrangement,
  readPageDatabase,
  writePageDefinition,
  type PageDatabase,
  type PageMark,
} from '../api/database.js';
import { arrowTarget } from '../board/arrows.js';
import type { BoardEditor, EditChange } from '../board/board-editor.js';
import type { History } from '../board/history.js';
import type { LiveLayer } from '../board/live-layer.js';
import type { Rect } from '../board/rect.js';
import { landedCopies, type Made } from './copies.js';
import { DatabaseStore } from './database-store.js';
import { DatabaseDraft } from './draft.js';
import type { Lighting } from './focus.js';
import { Lanes } from './lanes.js';
import { linkedColumns, type DatabaseModel } from './model.js';
import { PageDefinition } from './page-definition.js';
import { placeOfMark, slipsOf, type Slips } from './slips.js';
import type { Shown } from './states.js';
import { DatabaseView } from './view.js';

// How long after a failure the page is asked for again
const RETRY_MS = 3_000;

// How long after an edit the marks are asked for again: once it is saved, and the next is not begun
const MARKS_MS = 350;

/** What the board gives its database: its editor and its live layer, its history, the history's apply (one step), a
 * reference for what is made, a brick far from the view waited for, and a frame asked for. */
export interface DatabaseHost {
  editor: BoardEditor;
  live: LiveLayer;
  history: Pick<History, 'end' | 'recording' | 'last' | 'attach' | 'record'>;
  apply: (changes: EditChange[]) => void;
  ref: () => string;
  reach: (key: string, box: Rect) => Promise<boolean>;
  redraw: () => void;
  /** Sets the page's level of detail, as one step. */
  setLevel: (level: Level) => void;
  /** Settles once every edit made is saved, or given up. */
  saved: () => Promise<void>;
  /** The view moved to a box of the page, then what is there selected, if anything is, with its column. */
  go: (key: string | undefined, box: Box, column?: number) => void;
}

/** A box of the board. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The page shown, as the notebook has it. */
export interface DatabasePage {
  id: number;
  region: number;
  level?: Level;
  databaseRev?: number;
}

/**
 * BoardDatabase
 *
 * Usage:  show() with the page each time the notebook or the page changes, changed() after each change of
 *         the board, update() at each frame; `model` is what the page holds, edit() changes it, land()
 *         makes a paste's copies fit, onChange() tells of each change.
 */
export class BoardDatabase {
  private readonly store: DatabaseStore;
  /** How it is drawn, and what is under the pointer (view.ts). */
  readonly view: DatabaseView;
  private readonly listeners = new Set<() => void>();
  // What each page shown since the start holds that is no block, by the page's id: kept when it is left, for
  // what is being written to it and for the steps of its history
  private readonly definitions = new Map<number, PageDefinition>();
  private page = 0;
  private reading: AbortController | undefined;
  // The board's last change the page was read at, the last baked, and whether a read of it is out
  private readAt = 0;
  private baked = 0;
  private following = false;
  private marksTimer: ReturnType<typeof setTimeout> | undefined;
  private slipsFor:
    | { marks: readonly PageMark[]; model: DatabaseModel; by: ReadonlyMap<string, Slips> }
    | undefined;
  private linkedOf: { of: unknown; by: Map<string, Set<number>> } | undefined;
  /** Settles once the page shown is read whole: what an edit and a paste wait for. */
  ready: Promise<void> = Promise.resolve();
  /** What the server found to be slips when the page was last read (readMarks). */
  marks: readonly PageMark[] = [];

  constructor(private readonly host: DatabaseHost) {
    const { editor, live } = host;
    this.store = new DatabaseStore({
      live: () => live.all,
      fieldsOf: (key) => editor.fieldsOf(key),
      idOf: (key) => editor.idOf(key),
      relationKeys: () => editor.arrows.relationKeys(),
      arrowOf: (key) => editor.arrowOf(key),
      relationEdits: () => editor.arrows.relationEdits,
      regionAt: insideAt,
    });
    editor.arrows.layLanes(new Lanes());
    this.view = new DatabaseView({
      editor,
      live,
      redraw: host.redraw,
      model: () => this.model,
      stable: (key) => this.store.stable(key),
      linked: () => this.linked(),
      slips: () => this.slips(),
    });
  }

  /** The blocks' layer, placed on the board from the live layer's origin. */
  get layer(): Container {
    return this.view.layer;
  }

  /** What the page shown holds now. */
  get model(): DatabaseModel {
    return this.store.model;
  }

  /** The key the model knows an object of the board by, from any key the board gives. */
  keyOf(key: string): string {
    return this.store.stable(key);
  }

  /** Told of each change of the model; gives what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * show
   *
   * Args:    page: the page shown, undefined for one that is no board
   * Purpose: another page is read whole; the same one takes its level of detail
   */
  show({ id, region, level = 'all', databaseRev = 0 }: DatabasePage): void {
    if (id !== this.page) {
      this.page = id;
      this.marks = [];
      this.readAt = 0;
      this.view.lighting = undefined;
      this.store.open(region, level);
      this.store.setPage(this.definition.def);
      this.reading?.abort();
      const reading = new AbortController();
      this.reading = reading;
      this.ready = this.read(id, reading.signal);
      this.tell();
    } else if (this.store.setLevel(level)) {
      this.expectEnds();
      this.tell();
    }

    // An agent, an undo of its own or another window wrote what is no block: no brick says it
    if (!this.reading && databaseRev > this.definition.rev) {
      this.marksSoon();
    }
  }

  // What the page shown holds that is no block
  private get definition(): PageDefinition {
    const { page } = this;
    let definition = this.definitions.get(page);

    if (!definition) {
      const made = new PageDefinition(
        {
          write: (text, rev) => writePageDefinition(page, text, rev),
          read: async () => {
            const read = await readPageDatabase(page);
            return { text: read.page, rev: read.pageRev };
          },
        },
        () => {
          if (page === this.page) {
            this.store.setPage(made.def);
            this.tell();
            this.marksSoon();
          }
        },
      );
      definition = made;
      this.definitions.set(page, definition);
    }

    return definition;
  }

  private told({ page, pageRev }: PageDatabase): void {
    this.definition.told({ text: page, rev: pageRev });
  }

  // The relations on the rows as they show at the level just set: the server's own ends, and the tables'
  // new heights, come with its next bake
  private expectEnds(): void {
    const { level, tables, relations } = this.model;
    const linked = this.linked();
    const share = (key: string, column: number): number => {
      const table = tables.get(key);

      return table
        ? middleOf(tableLayout(table.def, level, linked.get(key) ?? new Set()), column) /
            table.height
        : 0;
    };

    for (const { key, from, to, def } of relations.values()) {
      const [pointing, pointed] = drawnPair(def);
      this.host.editor.arrows.expect(key, share(from, pointing), share(to, pointed));
    }
  }

  /** The board changed: what of it is the database's is read again. */
  changed(): void {
    if (this.store.refresh()) {
      this.tell();
      this.marksSoon();
    }
  }

  // The marks after an edit, once it is saved: the server alone works them out
  private marksSoon(): void {
    clearTimeout(this.marksTimer);
    const { page } = this;
    this.marksTimer = setTimeout(() => {
      void this.host
        .saved()
        .then(() => this.definitions.get(page)?.settled())
        .then(() => (page === this.page && page !== 0 ? this.readMarks() : undefined))
        // Asked again at the next edit
        .catch(() => undefined);
    }, MARKS_MS);
  }

  private readonly arrowId = (key: string): number | undefined => this.host.editor.arrowIdOf(key);

  // The words underlined, worked out again only when the marks or the page changed
  private slips(): ReadonlyMap<string, Slips> {
    const { marks, model } = this;

    if (this.slipsFor?.marks !== marks || this.slipsFor.model !== model) {
      this.slipsFor = { marks, model, by: slipsOf(marks, model, this.arrowId) };
    }

    return this.slipsFor.by;
  }

  /** The page's level of detail set, as one step. */
  setLevel(level: Level): void {
    this.host.setLevel(level);
  }

  /** What is of one state shown alone, the rest left faint; undefined for the whole page. */
  showOnly(state: Shown | undefined): void {
    this.view.showOnly(state);
    this.tell();
  }

  /**
   * light
   *
   * Args:    focus: a role by its name, a function by its number; undefined for neither
   * Purpose: what the role may touch, or the tables whose triggers call the function, lit and the rest
   *          dimmed, over the state shown alone, until another is asked, something is selected on the board,
   *          it leaves the page or the page is left. `view.lighting` is what is lit now, told by onChange()
   */
  light(focus: Lighting | undefined): void {
    this.view.lightUp(focus);
    this.tell();
  }

  /** What a mark is on, as its line says it: `orders`, `orders.site_id`, `orders touch` for what has no place of
   * its own there, `touch` for what is the page's; '' once it is gone. */
  nameOfMark(mark: PageMark): string {
    const { tables, types, views, relations } = this.model;
    const place = placeOfMark(mark, this.model, this.arrowId);
    const relation = place && relations.get(place.key);
    const table = place && tables.get(relation?.from ?? place.key)?.def;
    const column = relation?.def.pairs[0]?.[0] ?? place?.column;
    const name = table?.columns.find(({ id }) => id === column)?.name;
    const said = mark.name ?? '';
    const block =
      table ?? (place && (views.get(place.key) ?? types.get(place.key))?.def) ?? undefined;

    return block
      ? block.name + (name === undefined ? '' : `.${name}`) + (said === '' ? '' : ` ${said}`)
      : mark.brick === undefined && mark.arrow === undefined
        ? said
        : '';
  }

  /** The view moved to a mark, what it is on selected. */
  goTo(mark: PageMark): void {
    const { model } = this;
    const place = placeOfMark(mark, model, this.arrowId);
    const relation = place && model.relations.get(place.key);
    const boxes = (relation ? [relation.from, relation.to] : [place?.key ?? '']).flatMap((key) => {
      const block = model.tables.get(key) ?? model.views.get(key) ?? model.types.get(key);
      return block ? [block] : [];
    });

    if (place && boxes.length > 0) {
      this.host.go(place.key, around(boxes), place.column);
    }
  }

  /**
   * arrange
   *
   * Returns: whether the page changed
   * Purpose: item 15: the blocks placed again by their relations, one step of the history, and the page
   *          seen whole. The places come from the server, which places what an agent adds the same way
   */
  async arrange(): Promise<boolean> {
    const { page } = this;
    await this.ready;
    await this.host.saved();
    const to = await readArrangement(page).catch(() => undefined);
    const done =
      to !== undefined &&
      page === this.page &&
      (await this.edit((draft) => {
        draft.arrange(to);
        return true;
      }));

    if (done && page === this.page) {
      // The database's own box: the page's is the server's, and comes with its next description
      const { tables, types, views, groups } = this.model;
      const blocks = [tables, types, views, groups].flatMap((some): Box[] => [...some.values()]);
      this.host.go(undefined, around(blocks));
    }

    return done;
  }

  /**
   * described
   *
   * Args:    baked: the last change the board's chunks hold, from its description
   * Purpose: what another page or an agent made may be baked before this page hears of it, and so never
   *          be live here: the page is read again when changes were baked since it was read
   */
  described(baked: number): void {
    this.baked = baked;

    if (baked > this.readAt && !this.reading && !this.following) {
      this.following = true;
      // A paste waits for it, to be named apart from what came
      this.ready = this.follow().finally(() => {
        this.following = false;
      });
    }
  }

  private async follow(): Promise<void> {
    const { page } = this;

    try {
      const read = await readPageDatabase(page);

      // Older than what was baked meanwhile, it could take back an edit of this page: asked again at
      // the next description
      if (page === this.page && !this.reading && read.seq >= this.baked) {
        this.readAt = read.seq;
        this.marks = read.marks;
        this.told(read);
        this.store.load(read);
        this.tell();
      }
    } catch {
      // Asked again at the next description
    }
  }

  /**
   * edit
   *
   * Args:    make: changes the draft it is given; false gives the edit up
   * Returns: whether the page changed, or was already so; false when it is refused (a locked block, a
   *          definition too long) or when the page was left meanwhile
   * Purpose: one edit, one step of the history, what it changes of the page itself (draft.setPage) with what it
   *          changes of the blocks. Made at once, before edit() returns, when the page is
   *          read and holds the bricks it changes, as those in view are; else once they are
   */
  async edit(make: (draft: DatabaseDraft) => boolean | undefined): Promise<boolean> {
    const { page } = this;

    if (this.reading) {
      await this.ready;
    }

    const held: string[] = [];

    try {
      for (;;) {
        if (page !== this.page) {
          return false;
        }

        const draft = new DatabaseDraft(this.model, this.host.ref);
        const changes = make(draft) === false ? undefined : draft.changes();

        if (!changes) {
          return false;
        }

        const away = this.away(changes, draft);

        if (away.length === 0) {
          return this.make(changes, draft.page);
        }

        // Far from the view, their chunks are not there: each is held as it comes, and the draft made
        // again on what the page is by then
        const reached = await Promise.all(
          away.map(async ([key, box]) => {
            const there = (await this.host.reach(key, box)) && this.host.editor.hold(key);

            if (there) {
              held.push(key);
            }

            return there;
          }),
        );

        if (reached.includes(false)) {
          return false;
        }
      }
    } finally {
      for (const key of held) {
        this.host.editor.release(key);
      }
    }
  }

  /**
   * land
   *
   * Args:    made: the changes a paste or a duplicate is about to make
   * Returns: the same, the tables and the enums among them with names of their own (copies.ts)
   */
  land(made: Made[]): Made[] {
    return landedCopies(made, this.model);
  }

  /**
   * reverted
   *
   * Args:    keys: the objects an undo or a redo put back, about to be selected
   * Returns: the same without the relations put back with a table of theirs: they are the table's, which
   *          is then selected as a click on it selects it
   */
  reverted(keys: string[]): string[] {
    const { relations } = this.model;
    const back = new Set(keys.map((key) => this.keyOf(key)));

    return keys.filter((key) => {
      const relation = relations.get(key);
      return !relation || !(back.has(relation.from) || back.has(relation.to));
    });
  }

  /**
   * readMarks
   *
   * Returns: the slips of the page as the server holds it now, kept in `marks` too: ask once the edits
   *          are saved
   */
  async readMarks(): Promise<readonly PageMark[]> {
    const { page } = this;
    const read = await readPageDatabase(page);
    const { marks } = read;

    if (page === this.page) {
      this.marks = marks;
      this.told(read);
      this.tell();
    }

    return marks;
  }

  /**
   * update
   *
   * Args:    squares, rect, ratio, background: as DatabaseView.draw's
   * Returns: how many blocks were drawn
   */
  update(
    squares: readonly { cx: number; cy: number }[] | undefined,
    rect: Rect,
    ratio = 1,
    background = 0xffffff,
  ): number {
    return this.view.draw(squares, rect, ratio, background);
  }

  destroy(): void {
    clearTimeout(this.marksTimer);
    this.reading?.abort();
    this.listeners.clear();
    this.view.destroy();
  }

  // The columns joined, by table, worked out again only when a relation changed
  private linked(): Map<string, Set<number>> {
    const { allRelations } = this.store;

    if (this.linkedOf?.of !== allRelations) {
      this.linkedOf = { of: allRelations, by: linkedColumns(allRelations.values()) };
    }

    return this.linkedOf.by;
  }

  private async read(page: number, signal: AbortSignal): Promise<void> {
    // Asked again after each wait: another page may have been shown meanwhile
    const left = (): boolean => signal.aborted;

    while (!left()) {
      try {
        const read = await readPageDatabase(page, signal);

        if (!left()) {
          this.reading = undefined;
          this.marks = read.marks;
          this.readAt = read.seq;
          this.told(read);
          this.store.load(read);
          this.tell();
        }

        return;
      } catch {
        await new Promise((resolve) => {
          setTimeout(resolve, signal.aborted ? 0 : RETRY_MS);
        });
      }
    }
  }

  // The changes of an edit and those of the page itself, one step together
  private make(changes: EditChange[], page: PageDef): boolean {
    const { definition } = this;
    const before = definition.def;

    if (page === before) {
      return changes.length === 0 || this.apply(changes);
    }

    // Too long, or too many: the server would refuse it
    if (!readPageDef(writePageDef(page))) {
      return false;
    }

    const { history } = this.host;

    // A step under way is one of the blocks alone: closed, for this one to be undone by itself
    if (history.recording) {
      history.end();
    }

    const { last } = history;

    if (changes.length > 0 && !this.apply(changes)) {
      return false;
    }

    const step = {
      undo: () => {
        definition.merge(page, before);
      },
      redo: () => {
        definition.merge(before, page);
      },
    };

    if (history.last === last) {
      history.record(step);
    } else {
      history.attach(step);
    }

    definition.set(page);
    return true;
  }

  // The blocks to change that the page does not hold, with their boxes
  private away(changes: readonly EditChange[], { free }: DatabaseDraft): [string, Rect][] {
    const away = new Map<string, Rect>();

    for (const change of changes) {
      if ('kind' in change || change.op === 'create') {
        continue;
      }

      const key = String(change.id);
      const { tables, types, views, groups } = this.model;
      const [x = 0, y = 0, width = 0, height = 0] = free.get(key)?.from ?? [];
      const block =
        tables.get(key) ??
        types.get(key) ??
        views.get(key) ??
        groups.get(key) ??
        (free.has(key) ? { x, y, width, height } : undefined);

      if (block && this.host.editor.fieldsOf(key) === undefined) {
        const { x, y, width, height } = block;
        away.set(key, { minX: x, minY: y, maxX: x + width, maxY: y + height });
      }
    }

    return [...away];
  }

  // The changes made, one step, each object named as the board knows it now
  private apply(changes: EditChange[]): boolean {
    const { editor } = this.host;
    const target = (id: number | string): number | string => {
      const key = editor.keyNow(String(id));
      return key.startsWith('#') ? Number(key.slice(1)) : arrowTarget(key);
    };

    try {
      this.host.apply(
        changes.map((change) =>
          change.op === 'create' ? change : { ...change, id: target(change.id) },
        ),
      );
    } catch {
      return false;
    }

    return true;
  }

  private tell(): void {
    this.view.changed();

    for (const listener of this.listeners) {
      listener();
    }

    this.host.redraw();
  }
}

// The box around some
function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));

  return { x, y, width: right - x, height: bottom - y };
}
