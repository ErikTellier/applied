// A Database page's focus and path (docs/specs/database-detail-levels.md, items 9 to 13): F on
// tables or enums selected fades everything more than N relations away from them; F again widens
// (1, 2, 3, every one reachable); F on exactly two shows the shortest chain of relations between
// them, its relations in the accent. A view only: nothing saved, nothing in the history, never
// seen by agents. The graph is built from the page (diagrams/database-focus.ts) when the focus is
// asked and again after each edit while it is on (the engine's notify: never per frame); what
// fades is handed to the renderer as sets of keys (the blocks' veils, the relations' faded flag).
import { ROLE_ENUM, ROLE_GROUP, ROLE_RELATION, ROLE_TABLE } from '../diagrams/database.js';
import {
  fadedBy,
  neighbourhood,
  schemaGraph,
  shortestPath,
  type SchemaEdge,
  type SchemaGraph,
  type SchemaPath,
} from '../diagrams/database-focus.js';
import { readEnum, readRelation, type TableDef } from '../diagrams/database-model.js';
import { tableOfText } from '../diagrams/database-relations.js';
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from './arrows.js';

/** The depths F steps through, the last every table reachable. */
export const FOCUS_DEPTHS: readonly number[] = [1, 2, 3, Infinity];

/**
 * FocusHost
 *
 * Usage:  what the focus reads of the page and the engine, by live keys.
 */
export interface FocusHost {
  /** Whether the page shown is a Database page. */
  page: () => boolean;
  /** The page's bricks' keys. */
  bricks: () => string[];
  fieldsOf: (key: string) => BrickFields | undefined;
  arrowOf: (key: string) => PageArrow | undefined;
  /** The arrows with an end on a brick. */
  anchoredTo: (key: string) => string[];
  /** Every key a brick goes by (its reference, its live key, `#id` once saved). */
  keysOf: (key: string) => string[];
  /** The keys selected. */
  selected: () => ReadonlySet<string>;
  /** The blocks faded (every key each goes by), the relations faded and lit; none for none. */
  show: (bricks: ReadonlySet<string> | undefined, faded: string[], lit: string[]) => void;
  /** The view brought to boxes some of which are out of it, never zooming in. */
  reveal: (boxes: { x: number; y: number; width: number; height: number }[]) => void;
  /** A short message to the user. */
  notice: (text: string) => void;
}

/**
 * FocusState
 *
 * Usage:  what the focus shows: nothing, the neighbours of its centres at a depth, or the path
 * between two tables (undefined when none joins them).
 */
export type FocusState =
  | { kind: 'none' }
  | { kind: 'focus'; centres: string[]; depth: number }
  | { kind: 'path'; from: string; to: string; path: SchemaPath | undefined };

/** A step of a path as the side panel lists it: a relation's two ends, `table.column` each. */
export interface PathStep {
  from: { table: string; key: string; column: string };
  to: { table: string; key: string; column: string };
}

/**
 * DatabaseFocus
 *
 * Usage:  made once by the engine; press() for F, end() for Escape, refresh() after each edit or
 * page change, watch() for the ribbon and the panel.
 */
export class DatabaseFocus {
  private current: FocusState = { kind: 'none' };
  private readonly listeners = new Set<() => void>();
  // What was last shown, so an unchanged refresh sends nothing
  private shown = '';

  constructor(private readonly host: FocusHost) {}

  /** What the focus shows now. */
  state(): FocusState {
    return this.current;
  }

  /**
   * watch
   *
   * Args:    listener: called when the focus changes
   * Returns: the unsubscribe
   */
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * press
   *
   * Returns: whether F was taken: with exactly two tables or enums selected, their path (again:
   *          ended); with some selected, their neighbours at 1 relation, or one more when the
   *          focus is already on them; with none, the focus ended (false when there was none)
   */
  press(): boolean {
    if (!this.host.page()) {
      return false;
    }

    const selected = this.objectsSelected();
    const now = this.current;

    if (selected.length === 0) {
      if (now.kind === 'none') {
        return false;
      }

      this.end();
      return true;
    }

    if (selected.length === 2) {
      const [from = '', to = ''] = selected;

      if (now.kind === 'path' && sameSet([now.from, now.to], selected)) {
        this.end();
        return true;
      }

      this.setPath(from, to);
      return true;
    }

    if (now.kind === 'focus' && sameSet(now.centres, selected)) {
      const at = FOCUS_DEPTHS.indexOf(now.depth);
      this.focusOn(selected, FOCUS_DEPTHS[Math.min(at + 1, FOCUS_DEPTHS.length - 1)] ?? 1);
      return true;
    }

    this.focusOn(selected, 1);
    return true;
  }

  /**
   * setDepth
   *
   * Args:    depth: 1, 2, 3 or Infinity
   * Purpose: the focus at that depth, on its centres, or on the tables selected when it is off
   * (the Focus button's menu)
   */
  setDepth(depth: number): void {
    const centres = this.current.kind === 'focus' ? this.current.centres : this.objectsSelected();

    if (centres.length > 0) {
      this.focusOn(centres, depth);
    }
  }

  /**
   * end
   *
   * Returns: whether a focus or a path was on (Escape takes it then, before the selection)
   */
  end(): boolean {
    if (this.current.kind === 'none') {
      return false;
    }

    this.current = { kind: 'none' };
    this.draw(undefined);
    this.changed();
    return true;
  }

  /**
   * refresh
   *
   * Purpose: after an edit, an undo or a page change: the focus drawn again from the page as it
   * now is (a relation made may bring a table in reach), or ended off a Database page
   */
  refresh(): void {
    if (this.current.kind === 'none') {
      return;
    }

    if (!this.host.page()) {
      this.end();
      return;
    }

    if (this.current.kind === 'path') {
      const { from, to } = this.current;

      if (!this.host.fieldsOf(from) || !this.host.fieldsOf(to)) {
        this.end();
        return;
      }

      const graph = this.graph();
      this.current = { kind: 'path', from, to, path: shortestPath(graph, from, to) };
      this.draw(graph);
      return;
    }

    this.draw(this.graph());
  }

  /**
   * pathSteps
   *
   * Returns: the path shown, as the side panel lists it: each relation's two ends with their
   *          tables' names, keys and columns' names, in the path's order; empty for none
   */
  pathSteps(): PathStep[] {
    const now = this.current;

    if (now.kind !== 'path' || !now.path) {
      return [];
    }

    return now.path.edges.flatMap((edge) => {
      const arrow = edge.key === undefined ? undefined : this.host.arrowOf(edge.key);
      const end = (brick: string | null, column: number) => {
        const key = brick === null ? '' : this.liveKey(brick);
        const fields = this.host.fieldsOf(key);
        const table = fields?.role === ROLE_TABLE ? tableOfText(fields.text) : undefined;
        const enumeration = fields?.role === ROLE_ENUM ? readEnum(fields.text) : undefined;
        return {
          table: table?.name ?? enumeration?.name ?? '',
          key,
          column: table?.columns.find((item) => item.id === column)?.name ?? '',
        };
      };

      if (!arrow) {
        // An enum's link: the table and the enum
        const a = end(edge.a, 0);
        const b = end(edge.b, 0);
        return [{ from: a, to: b }];
      }

      const relation = readRelation(arrow.text);
      return [
        { from: end(arrow.start.brick, relation.from), to: end(arrow.end.brick, relation.to) },
      ];
    });
  }

  // The tables and enums selected, by their live keys
  private objectsSelected(): string[] {
    return [...this.host.selected()].filter((key) => {
      const role = this.host.fieldsOf(key)?.role;
      return role === ROLE_TABLE || role === ROLE_ENUM;
    });
  }

  private focusOn(centres: string[], depth: number): void {
    this.current = { kind: 'focus', centres, depth };
    const graph = this.graph();
    this.draw(graph);
    this.revealKept(neighbourhood(graph, centres, depth));
    this.changed();
  }

  private setPath(from: string, to: string): void {
    const graph = this.graph();
    const path = shortestPath(graph, from, to);
    this.current = { kind: 'path', from, to, path };

    if (!path) {
      const name = (key: string): string => graph.nodes.get(key)?.name ?? key;
      this.host.notice(`No path between ${name(from)} and ${name(to)}`);
    }

    this.draw(graph);
    this.changed();
  }

  // The page's schema as a graph: its tables and enums, its relations between them, and each
  // enum joined to the tables with a column of its type
  private graph(): SchemaGraph {
    const nodes: { key: string; name: string }[] = [];
    const tables: { key: string; table: TableDef }[] = [];
    const enums = new Map<string, string>();
    const bricks = this.host.bricks();
    this.readLiveKeys(bricks);

    for (const key of bricks) {
      const fields = this.host.fieldsOf(key);

      if (fields?.role === ROLE_TABLE) {
        const table = tableOfText(fields.text);

        if (table) {
          nodes.push({ key, name: table.name });
          tables.push({ key, table });
        }
      } else if (fields?.role === ROLE_ENUM) {
        const enumeration = readEnum(fields.text);

        if (enumeration) {
          nodes.push({ key, name: enumeration.name });
          enums.set(enumeration.name.toLowerCase(), key);
        }
      }
    }

    const edges: SchemaEdge[] = [];
    const seen = new Set<string>();

    for (const { key } of tables) {
      for (const arrowKey of this.host.anchoredTo(key)) {
        const arrow = this.host.arrowOf(arrowKey);

        if (
          seen.has(arrowKey) ||
          arrow?.role !== ROLE_RELATION ||
          arrow.start.brick === null ||
          arrow.end.brick === null
        ) {
          continue;
        }

        seen.add(arrowKey);
        edges.push({
          key: arrowKey,
          a: this.liveKey(arrow.start.brick),
          b: this.liveKey(arrow.end.brick),
        });
      }
    }

    if (enums.size > 0) {
      for (const { key, table } of tables) {
        const used = new Set<string>();

        for (const column of table.columns) {
          const name = column.type.toLowerCase().replace(/\[\]$/, '').replace(/\?$/, '').trim();
          const enumeration = enums.get(name);

          if (enumeration !== undefined && !used.has(enumeration)) {
            used.add(enumeration);
            edges.push({ key: undefined, a: key, b: enumeration });
          }
        }
      }
    }

    return schemaGraph(nodes, edges);
  }

  // A brick's key as the page lists it: an arrow's end may name it by its reference or its id.
  // The page's keys by their saved key, made once a graph (not once an end)
  private liveKeys = new Map<string, string>();

  private liveKey(key: string): string {
    return this.liveKeys.get(key) ?? key;
  }

  private readLiveKeys(bricks: readonly string[]): void {
    this.liveKeys.clear();

    for (const one of bricks) {
      for (const other of this.host.keysOf(one)) {
        if (other !== one) {
          this.liveKeys.set(other, one);
        }
      }
    }
  }

  // What the focus or the path fades, handed to the renderer when it changed; the groups faded
  // unless they hold a table kept
  private draw(graph: SchemaGraph | undefined): void {
    const now = this.current;

    if (!graph || now.kind === 'none') {
      if (this.shown !== '') {
        this.shown = '';
        this.host.show(undefined, [], []);
      }

      return;
    }

    let kept: Set<string>;
    let keptEdges: Set<SchemaEdge> | undefined;
    let lit: string[] = [];

    if (now.kind === 'path') {
      if (!now.path) {
        if (this.shown !== '') {
          this.shown = '';
          this.host.show(undefined, [], []);
        }

        return;
      }

      kept = new Set(now.path.nodes);
      keptEdges = new Set(now.path.edges);
      lit = now.path.edges.flatMap((edge) => (edge.key === undefined ? [] : [edge.key]));
    } else {
      kept = neighbourhood(graph, now.centres, now.depth);
    }

    const faded = fadedBy(graph, kept, keptEdges);
    const bricks = new Set<string>();

    for (const key of faded.nodes) {
      this.addKeys(bricks, key);
    }

    for (const group of this.fadedGroups(kept)) {
      this.addKeys(bricks, group);
    }

    const relations = [...faded.relations];
    const seen = JSON.stringify([[...bricks].sort(), relations.sort(), lit.sort()]);

    if (seen !== this.shown) {
      this.shown = seen;
      this.host.show(bricks, relations, lit);
    }
  }

  // The groups holding no table kept: a table belongs to the group whose box holds it whole
  private fadedGroups(kept: ReadonlySet<string>): string[] {
    const keptBoxes = [...kept].flatMap((key) => {
      const fields = this.host.fieldsOf(key);
      return fields ? [fields] : [];
    });

    return this.host.bricks().filter((key) => {
      const group = this.host.fieldsOf(key);

      if (group?.role !== ROLE_GROUP) {
        return false;
      }

      return !keptBoxes.some(
        (box) =>
          box.x >= group.x &&
          box.y >= group.y &&
          box.x + box.width <= group.x + group.width &&
          box.y + box.height <= group.y + group.height,
      );
    });
  }

  // Every key a brick goes by, as the blocks' layer may name it (a chunk's by its id)
  private addKeys(into: Set<string>, key: string): void {
    for (const one of this.host.keysOf(key)) {
      into.add(one);
    }
  }

  // The view brought to the tables kept when some are out of it
  private revealKept(kept: ReadonlySet<string>): void {
    const boxes = [...kept].flatMap((key) => {
      const fields = this.host.fieldsOf(key);
      return fields
        ? [{ x: fields.x, y: fields.y, width: fields.width, height: fields.height }]
        : [];
    });

    if (boxes.length > 0) {
      this.host.reveal(boxes);
    }
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

// Whether two lists hold the same keys
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key) => b.includes(key));
}
