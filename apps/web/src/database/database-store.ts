// The database of the page shown, kept in step with the board (docs/specs/database-diagram.md): read
// whole from the server when the page opens, as the chunks the page holds are those in view alone, then
// from the bricks and the arrows as they change, by this page or another; and read again when changes were
// baked meanwhile, as those made elsewhere may never have been live here. The bricks stay the only
// truth: nothing is written here, and what is undone, refused or changed by an agent is seen the same
// way as an edit.
import type { BrickFields } from '@applied/contracts/change';
import {
  NO_PAGE,
  readDefinition,
  type Level,
  type PageDef,
  type RelationDef,
} from '@applied/contracts/database';
import type { PageBlock, PageDatabase } from '../api/database.js';
import type { PageArrow } from '../board/arrows.js';
import { keyOf, type LiveBrick } from '../board/live-layer.js';
import type {
  Block,
  DatabaseModel,
  GroupBlock,
  Relation,
  TableBlock,
  TypeBlock,
  ViewBlock,
} from './model.js';

/** What the store reads of the board: the live bricks, a brick's fields and saved id by its key, the
 * relations' arrows, how many times they changed, and the region a point is in. */
export interface StoreBoard {
  live: () => Iterable<LiveBrick>;
  fieldsOf: (key: string) => BrickFields | undefined;
  idOf: (key: string) => number | undefined;
  relationKeys: () => string[];
  arrowOf: (key: string) => PageArrow | undefined;
  relationEdits: () => number;
  regionAt: (x: number, y: number) => number;
}

/**
 * DatabaseStore
 *
 * Usage:  open() with the page shown, load() with what the server answered for it, refresh() after each
 *         change of the board; `model` is then the page's database, a new one each time it changed.
 */
export class DatabaseStore {
  private tables = new Map<string, TableBlock>();
  private types = new Map<string, TypeBlock>();
  private views = new Map<string, ViewBlock>();
  private groups = new Map<string, GroupBlock>();
  private page: PageDef = NO_PAGE;
  private region = 0;
  private level: Level = 'all';
  // The live bricks read, by the key they had, with the fields they had then: one that has not changed
  // is not read again
  private readonly seen = new Map<string, { fields: BrickFields | null; key: string }>();
  private arrowsAt = -1;
  // The relations of the whole board, the arrows not saying their page; and those of the page
  private relations = new Map<string, Relation>();
  private made: DatabaseModel | undefined;

  constructor(private readonly board: StoreBoard) {}

  /** The page's database now. */
  get model(): DatabaseModel {
    this.made ??= {
      level: this.level,
      tables: this.tables,
      types: this.types,
      views: this.views,
      groups: this.groups,
      relations: new Map([...this.relations].filter(([, { from }]) => this.tables.has(from))),
      page: this.page,
    };

    return this.made;
  }

  /** Every relation the board holds, those of a page still being read too. */
  get allRelations(): ReadonlyMap<string, Relation> {
    return this.relations;
  }

  /**
   * open
   *
   * Args:    region: the region of the page shown; level: its level of detail
   * Purpose: nothing of the page before is left; the live bricks of this one are read
   */
  open(region: number, level: Level): void {
    this.region = region;
    this.level = level;
    this.tables = new Map();
    this.types = new Map();
    this.views = new Map();
    this.groups = new Map();
    this.page = NO_PAGE;
    this.seen.clear();
    this.arrowsAt = -1;
    this.made = undefined;
    this.refresh();
  }

  /** The page's level of detail changed. */
  setLevel(level: Level): boolean {
    const changed = level !== this.level;

    if (changed) {
      this.level = level;
      this.made = undefined;
    }

    return changed;
  }

  /** What the page holds that is no block changed: page-definition.ts keeps it. */
  setPage(page: PageDef): void {
    if (page !== this.page) {
      this.page = page;
      this.made = undefined;
    }
  }

  /**
   * load
   *
   * Args:    read: the server's answer for the page open, no older than what the chunks hold
   * Returns: whether the page's database changed
   * Purpose: what the live bricks say, which may be newer, is kept over it; what it no longer holds is gone
   */
  load(read: PageDatabase): boolean {
    const block = ({ id, x, y, width, height, color, parent, locked }: PageBlock) => ({
      key: keyOf(id),
      x,
      y,
      width,
      height,
      color,
      parent: parent === null ? undefined : keyOf(parent),
      locked,
    });
    // A live brick is not read over, deleted or not
    const met = new Set([...this.seen.values()].map(({ key }) => key));
    let changed = false;

    for (const one of [...read.tables, ...read.types, ...read.views, ...read.groups]) {
      const def = definitionOf(one.definition);

      if (def && def.kind !== 'relation' && !met.has(keyOf(one.id))) {
        met.add(keyOf(one.id));
        changed = this.put(block(one), def, one.name ?? '') || changed;
      }
    }

    for (const key of this.blocks.flatMap((blocks) => [...blocks.keys()])) {
      changed = (!met.has(key) && this.drop(key)) || changed;
    }

    return changed;
  }

  /**
   * refresh
   *
   * Returns: whether the page's database changed
   * Purpose: called at each change of the board, before a baked brick leaves the live layer: only what
   *          changed since the last call is read
   */
  refresh(): boolean {
    let changed = this.refreshRelations();
    const live = new Set<string>();

    for (const { key, fields } of this.board.live()) {
      live.add(key);
      const seen = this.seen.get(key);
      const stable = this.stable(key);

      if (seen?.fields === fields && seen.key === stable) {
        continue;
      }

      if (seen && seen.key !== stable) {
        this.drop(seen.key);
      }

      this.seen.set(key, { fields, key: stable });
      changed = this.read(stable, fields) || changed;
    }

    for (const [key, { key: stable }] of this.seen) {
      if (!live.has(key)) {
        // Baked, or put back as it was: its chunk says it, or it stays as last seen
        const now = this.board.fieldsOf(this.stable(key));
        this.seen.delete(key);

        if (now) {
          changed = this.read(this.stable(key), now) || changed;
        } else if (!stable.startsWith('#') && this.board.idOf(key) === undefined) {
          changed = this.drop(stable) || changed;
        }
      }
    }

    return changed;
  }

  /** The key a block or a relation is known by here, from any the board gives it. */
  stable(key: string): string {
    const id = this.board.idOf(key);
    return id === undefined ? key : keyOf(id);
  }

  private refreshRelations(): boolean {
    const edits = this.board.relationEdits();

    if (edits === this.arrowsAt) {
      return false;
    }

    this.arrowsAt = edits;
    const relations = new Map<string, Relation>();
    let same = true;

    for (const key of this.board.relationKeys()) {
      const arrow = this.board.arrowOf(key);
      const def = arrow && relationDefOf(arrow.definition ?? '');

      if (arrow?.start.brick && arrow.end.brick && def) {
        const now: Relation = {
          key,
          from: this.stable(arrow.start.brick),
          to: this.stable(arrow.end.brick),
          locked: arrow.locked,
          def,
        };
        const was = this.relations.get(key);
        const kept =
          was?.def === def &&
          was.from === now.from &&
          was.to === now.to &&
          was.locked === now.locked;
        relations.set(key, kept ? was : now);
        same &&= kept;
      }
    }

    if (same && relations.size === this.relations.size) {
      return false;
    }

    this.relations = relations;
    this.made = undefined;
    return true;
  }

  // A brick's fields read under its key; whether the page's database changed
  private read(key: string, fields: BrickFields | null): boolean {
    const definition = fields?.definition ?? '';

    if (!fields || definition === '' || this.board.regionAt(fields.x, fields.y) !== this.region) {
      return this.drop(key);
    }

    const def = definitionOf(definition);

    if (!def || def.kind === 'relation') {
      return this.drop(key);
    }

    const { x, y, width, height, color, parent, locked } = fields;
    const block = {
      key,
      x,
      y,
      width,
      height,
      color,
      parent:
        parent === undefined || parent === null
          ? undefined
          : this.stable(typeof parent === 'number' ? keyOf(parent) : parent),
      locked,
    };

    return this.put(block, def, fields.text);
  }

  // A block as it is now, `text` its brick's, a group's name; whether that changes it
  private put(
    block: Omit<Block<unknown>, 'def'>,
    def: Exclude<Definition, RelationDef | null>,
    text: string,
  ): boolean {
    const { key } = block;
    const was =
      this.tables.get(key) ?? this.types.get(key) ?? this.views.get(key) ?? this.groups.get(key);

    if (was?.def === def && sameBlock(was, block) && (!('name' in was) || was.name === text)) {
      return false;
    }

    this.renew();

    if (def.kind === 'table') {
      this.tables.set(key, { ...block, def });
    } else if (def.kind === 'enum' || def.kind === 'type') {
      this.types.set(key, { ...block, def });
    } else if (def.kind === 'view') {
      this.views.set(key, { ...block, def });
    } else {
      this.groups.set(key, { ...block, def, name: text });
    }

    return true;
  }

  private drop(key: string): boolean {
    if (!this.blocks.some((blocks) => blocks.has(key))) {
      return false;
    }

    this.renew();
    return this.blocks.some((blocks) => blocks.delete(key));
  }

  private get blocks(): Map<string, Block<unknown>>[] {
    return [this.tables, this.types, this.views, this.groups];
  }

  // Before a change of the blocks: those the last model has are left to it, for who kept it
  private renew(): void {
    if (this.made) {
      this.tables = new Map(this.tables);
      this.types = new Map(this.types);
      this.views = new Map(this.views);
      this.groups = new Map(this.groups);
      this.made = undefined;
    }
  }
}

type Definition = ReturnType<typeof readDefinition>;

// The definitions read, by their text: a block moved, or seen again, is not parsed again, and keeps the
// very object it had. Emptied once it holds many, as each edit makes a text of its own
const READ = new Map<string, Definition>();
const MOST_READ = 5_000;

/** A definition as an object, the same one for the same text. */
export function definitionOf(text: string): Definition {
  let def = READ.get(text);

  if (def === undefined) {
    if (READ.size >= MOST_READ) {
      READ.clear();
    }

    def = readDefinition(text);
    READ.set(text, def);
  }

  return def;
}

function relationDefOf(text: string) {
  const def = definitionOf(text);
  return def?.kind === 'relation' ? def : undefined;
}

const sameBlock = (a: Block<unknown>, b: Omit<Block<unknown>, 'def'>): boolean =>
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height &&
  a.color === b.color &&
  a.parent === b.parent &&
  a.locked === b.locked;
