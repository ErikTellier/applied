// What the page does with prefabs (docs/specs/variables-and-prefabs.md, steps 3 and 4): a selection
// made a prefab (Ctrl+Alt+K), a prefab placed from Insert by a click on the board or a drag, the
// page's copies' links read again when the prefabs' revision moves, and what the inspector's
// "Prefab" section shows and does: go to the original, give back the original's values (all, or
// one field), give my changes to the original, detach, choose a variant, add one, rename. A copy
// placed is made of the page's own creates, one step of the history; an action done on the server
// is recorded as a step whose undo asks the server to put back what it answered. The engine
// creates one and calls it; the UI reads `state` and listens with `subscribe`.
import { ORDER_TOP } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  actOnCopy,
  addVariant,
  changePrefab,
  fetchPageParts,
  fetchPart,
  fetchTemplate,
  listPrefabs,
  makePrefab,
  restorePrefabs,
  unmakePrefab,
  type PartInfo,
  type PrefabList,
  type TemplateBrick,
} from '../api/prefabs.js';
import type { BoardEditor, EditChange } from './board-editor.js';
import type { Point } from './camera.js';
import type { History } from './history.js';
import { keyOf } from './live-layer.js';
import type { Link, PlayEvent } from './play.js';
import { lockedContent } from './prefab-parts.js';

/**
 * PrefabHost
 *
 * Usage:  what the actions need of the engine: the editor and the history, the bricks selected and
 * selecting, the page shown, a reference for a brick created, a point of the screen on the board,
 * and flying to a brick or a page.
 */
export interface PrefabHost {
  editor: BoardEditor;
  history: History;
  selected: () => string[];
  selectOnly: (keys: string[]) => void;
  pageId: () => number;
  nextRef: () => string;
  toBoard: (point?: Point) => Point;
  showBlock: (key: string) => void;
  openPage: (id: number) => void;
}

/**
 * PrefabState
 *
 * Usage:  what the UI shows: the project's prefabs, what the brick selected is (a copy, an
 * original, none), the prefab being placed by clicks, and the last refusal.
 */
export interface PrefabState {
  list: PrefabList | undefined;
  info: PartInfo | undefined;
  placing: number | undefined;
  notice: string | undefined;
}

// How long a selection's bricks are waited for to be saved before a prefab is made of them, in ms
const SAVE_WAIT_MS = 5_000;

// The fields that are a copy's links, by their event
const LINK_FIELDS: readonly (readonly [PlayEvent, string])[] = [
  ['press', 'pressLink'],
  ['hover', 'hoverLink'],
];

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * PrefabActions
 *
 * Usage:  see the file's head.
 */
export class PrefabActions {
  private current: PrefabState = {
    list: undefined,
    info: undefined,
    placing: undefined,
    notice: undefined,
  };
  private readonly listeners = new Set<() => void>();
  // The page and the prefabs' revision last read
  private readPage = -1;
  private readRev = -1;
  private reading = false;
  // The brick whose info was asked last
  private infoOf: number | undefined;
  private infoAsked = 0;

  constructor(private readonly host: PrefabHost) {}

  /** What the UI shows. */
  get state(): PrefabState {
    return this.current;
  }

  /** Told of each change of the state; gives what stops it. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: Partial<PrefabState>): void {
    this.current = { ...this.current, ...next };

    // The names the board's labels show (selection-overlay.ts)
    if (next.list) {
      this.host.editor.prefabs.name(
        new Map(
          next.list.prefabs.flatMap((prefab) =>
            prefab.variants.map((variant) => [variant.brick, prefab.name] as const),
          ),
        ),
      );
    }

    for (const listener of this.listeners) {
      listener();
    }
  }

  // A refusal shown for a moment
  private refuse(error: unknown): void {
    const notice = error instanceof Error ? error.message : String(error);
    this.set({ notice });
    setTimeout(() => {
      if (this.current.notice === notice) {
        this.set({ notice: undefined });
      }
    }, 4_000);
  }

  /**
   * sync
   *
   * Args:    rev: the prefabs' revision the description gives
   * Purpose: the page's links and the list read again when the page or the revision moved; the
   *          selection's info with them
   */
  sync(rev: number): void {
    const page = this.host.pageId();

    if (this.reading || (rev === this.readRev && page === this.readPage)) {
      return;
    }

    this.reading = true;
    void Promise.all([fetchPageParts(page), listPrefabs()])
      .then(([parts, list]) => {
        this.host.editor.prefabs.load(parts);
        this.readRev = rev;
        this.readPage = page;
        this.set({ list });
        this.askInfo(true);
      })
      .catch(() => undefined)
      .finally(() => {
        this.reading = false;
      });
  }

  /** The selection changed: what the inspector shows of it asked again. */
  selectionChanged(): void {
    this.askInfo(false);
  }

  // The brick selected alone, by id
  private selectedId(): number | undefined {
    const keys = this.host.selected().filter((key) => !key.startsWith('a'));
    const [one] = keys;
    return keys.length === 1 && one !== undefined ? this.host.editor.idOf(one) : undefined;
  }

  private askInfo(again: boolean): void {
    const id = this.selectedId();

    if (id === this.infoOf && !again) {
      return;
    }

    this.infoOf = id;
    this.infoAsked += 1;
    const asked = this.infoAsked;

    if (id === undefined) {
      this.set({ info: undefined });
      return;
    }

    // Nothing to ask for a brick that is neither a copy's nor an original
    const parts = this.host.editor.prefabs;

    if (parts.linkOf(id) === undefined && parts.prefabOf(id) === undefined) {
      this.set({ info: { role: 'none' } });
      return;
    }

    void fetchPart(id)
      .then((info) => {
        if (asked === this.infoAsked) {
          this.set({ info });
        }
      })
      .catch(() => undefined);
  }

  // The keys given, once each is saved (an id), or undefined past SAVE_WAIT_MS
  private async saved(keys: string[]): Promise<number[] | undefined> {
    const end = performance.now() + SAVE_WAIT_MS;

    for (;;) {
      const ids = keys.flatMap((key) => this.host.editor.idOf(key) ?? []);

      if (ids.length === keys.length && this.host.editor.pending === 0) {
        return ids;
      }

      if (performance.now() > end) {
        return undefined;
      }

      await sleep(50);
    }
  }

  /**
   * make
   *
   * Purpose: the selection made a prefab (Ctrl+Alt+K), put in a frame first when it is not one; one
   *          step of the history, undone by unmaking it
   */
  async make(): Promise<void> {
    const keys = this.host.selected().filter((key) => !key.startsWith('a'));

    if (keys.length === 0) {
      return;
    }

    const ids = await this.saved(keys);

    if (!ids) {
      return;
    }

    try {
      let made = await makePrefab(ids);
      this.host.history.record({
        undo: () => {
          void unmakePrefab(made.prefab).catch((error: unknown) => {
            this.refuse(error);
          });
        },
        redo: () => {
          void makePrefab([made.original])
            .then((again) => {
              made = again;
            })
            .catch((error: unknown) => {
              this.refuse(error);
            });
        },
      });
      this.host.selectOnly([keyOf(made.original)]);
    } catch (error) {
      this.refuse(error);
    }
  }

  /** A prefab to place by clicks on the board, until Escape; undefined to stop. */
  startPlacing(prefab: number | undefined): void {
    this.set({ placing: prefab });
  }

  /** Whether a press on the board places a prefab. */
  get placing(): boolean {
    return this.current.placing !== undefined;
  }

  /** A press on the board while placing: a copy there. */
  placeAt(point: Point): void {
    const prefab = this.current.placing;

    if (prefab !== undefined) {
      void this.place(prefab, point);
    }
  }

  /**
   * place
   *
   * Args:    prefab: its id; point: a point of the screen, none for the view's centre; variant:
   *          an original of it, none for its first
   * Returns: once a copy is placed there, centred on it, and selected: one step of the history
   */
  async place(prefab: number, point?: Point, variant?: number): Promise<void> {
    let template: { original: number; bricks: TemplateBrick[] };

    try {
      template = await fetchTemplate(prefab, variant);
    } catch (error) {
      this.refuse(error);
      return;
    }

    const at = this.host.toBoard(point);
    const creates = copyCreates(template.bricks, at, () => this.host.nextRef());
    const root = creates[0];

    if (!root) {
      return;
    }

    for (const create of creates) {
      this.host.editor.prefabs.expect(create.ref, create.source);
    }

    try {
      this.host.history.apply(creates.map(({ op, ref, brick }) => ({ op, ref, brick })));
    } catch (error) {
      this.refuse(error);
      return;
    }

    this.host.selectOnly([root.ref]);
  }

  /** A prefab's first original, shown on its whiteboard. */
  goTo({ page, original }: { page: number; original: number }): void {
    if (page !== this.host.pageId() && page !== 0) {
      this.host.openPage(page);
    }

    this.host.showBlock(keyOf(original));
  }

  /** The original of the copy holding the brick shown, its page opened when it is another. */
  goToOriginal(): void {
    const info = this.current.info;

    if (info?.role !== 'copy') {
      return;
    }

    if (info.originalPage !== this.host.pageId() && info.originalPage !== 0) {
      this.host.openPage(info.originalPage);
    }

    this.host.showBlock(keyOf(info.original));
  }

  /**
   * giveBack
   *
   * Args:    field: one field, given back on every brick of the copy that changed it; none for
   *          every change of the copy
   * Purpose: the original's values given back, one step of the history
   */
  giveBack(field?: string): void {
    const info = this.current.info;

    if (info?.role !== 'copy') {
      return;
    }

    const changes: EditChange[] = [];
    const links: { brick: number; event: PlayEvent; now: Link | null; back: Link | null }[] = [];

    for (const changed of info.changed) {
      for (const [event, name] of LINK_FIELDS) {
        const link = changed.links?.[event];

        if (link && (field === undefined || field === name)) {
          links.push({ brick: changed.brick, event, ...link });
        }
      }

      const fields: Partial<BrickFields> = {};

      for (const [name, back] of Object.entries(changed.back)) {
        if (field === undefined || name === field) {
          // Where a brick is and what it is grouped with stay the copy's own
          const rest: Partial<BrickFields> = { ...back };
          delete rest.parent;
          delete rest.order;
          delete rest.groups;
          Object.assign(fields, rest);
        }
      }

      if (Object.keys(fields).length > 0 && this.host.editor.fieldsOf(keyOf(changed.brick))) {
        changes.push({ op: 'update', id: changed.brick, fields });
      }
    }

    if (changes.length > 0) {
      this.host.history.apply(changes);
    }

    if (links.length === 0) {
      return;
    }

    // The links are no values of the bricks: written apart, in the same step
    const write = (which: 'now' | 'back'): void => {
      // Play's own code, which the first script leaves out
      void import('../api/play.js')
        .then(({ putLinks }) =>
          Promise.all(links.map((link) => putLinks(link.brick, { [link.event]: link[which] }))),
        )
        .catch((error: unknown) => {
          this.refuse(error);
        });
    };
    const step = {
      undo: () => {
        write('now');
      },
      redo: () => {
        write('back');
      },
    };
    write('back');

    if (changes.length > 0) {
      this.host.history.attach(step);
    } else {
      this.host.history.record(step);
    }
  }

  // A copy's action on the server, recorded as a step undone by what it answered
  private async act(action: 'detach' | 'push'): Promise<void> {
    const info = this.current.info;

    if (info?.role !== 'copy') {
      return;
    }

    try {
      const undo = await actOnCopy(info.root, action);
      this.host.history.record({
        undo: () => {
          void restorePrefabs(undo).catch((error: unknown) => {
            this.refuse(error);
          });
        },
        redo: () => {
          void actOnCopy(info.root, action).catch((error: unknown) => {
            this.refuse(error);
          });
        },
      });
      this.askInfo(true);
    } catch (error) {
      this.refuse(error);
    }
  }

  /** The copy shown made ordinary objects again. */
  detach(): Promise<void> {
    return this.act('detach');
  }

  /** The copy's changes given to its original, which its other copies then follow. */
  push(): Promise<void> {
    return this.act('push');
  }

  /**
   * chooseVariant
   *
   * Args:    property: one of the prefab's; value: one of its values
   * Purpose: the copy shown following the variant that has that value and its others as they are
   *          (the most of them); one step of the history
   */
  async chooseVariant(property: number, value: string): Promise<void> {
    const info = this.current.info;

    if (info?.role !== 'copy' || !info.prefab) {
      return;
    }

    const wanted = info.variant.map((now, i) => (i === property ? value : now));
    const scored = info.prefab.variants
      .map((variant) => ({
        variant,
        score:
          variant.values[property] === value
            ? 1 + variant.values.filter((one, i) => one === wanted[i]).length
            : 0,
      }))
      .sort((a, b) => b.score - a.score);
    const target = scored[0];

    if (!target || target.score === 0) {
      return;
    }

    try {
      const was = await actOnCopy(info.root, 'variant', target.variant.brick);
      const root = info.root;
      const back = was.original;
      this.host.history.record({
        undo: () => {
          if (back !== undefined) {
            void actOnCopy(root, 'variant', back).catch(() => undefined);
          }
        },
        redo: () => {
          void actOnCopy(root, 'variant', target.variant.brick).catch(() => undefined);
        },
      });
      this.askInfo(true);
    } catch (error) {
      this.refuse(error);
    }
  }

  /** The original shown made again beside it as a new variant. */
  async addVariant(): Promise<void> {
    const info = this.current.info;

    if (info?.role !== 'original' || !info.prefab) {
      return;
    }

    try {
      await addVariant(info.prefab.id, info.brick);
      this.askInfo(true);
    } catch (error) {
      this.refuse(error);
    }
  }

  /**
   * rename
   *
   * Args:    prefab: its id; change: its name, its group, or its properties and their values
   * Purpose: kept on the server, the list read again
   */
  async change(
    prefab: number,
    change: {
      name?: string;
      group?: string;
      properties?: string[];
      values?: Record<string, string[]>;
    },
  ): Promise<void> {
    try {
      await changePrefab(prefab, change);
      this.set({ list: await listPrefabs() });
      this.askInfo(true);
    } catch (error) {
      this.refuse(error);
    }
  }

  /**
   * guarded
   *
   * Args:    keys: the bricks a delete, a duplicate or a drag into a frame takes
   * Returns: whether it may go: a copy's contents are its original's alone (the copy's frame taken
   *          whole is fine); a refusal shown otherwise
   */
  guarded(keys: Iterable<string>): boolean {
    const locked = lockedContent(
      keys,
      (key) => this.host.editor.idOf(key),
      this.host.editor.prefabs,
    );

    if (locked.length === 0) {
      return true;
    }

    this.refuse(
      new Error('Objects are added or removed in the original, or the copy detached first.'),
    );
    return false;
  }
}

/**
 * copyCreates
 *
 * Args:    bricks: a template, the original's frame first; at: the board point the copy is centred
 *          on; ref: gives a reference of the page
 * Returns: the creates of a copy: each brick moved with the frame, in the copy of its frame, on top
 *          in its order, with the original's brick it follows
 */
function copyCreates(
  bricks: readonly TemplateBrick[],
  at: Point,
  ref: () => string,
): { op: 'create'; ref: string; brick: BrickFields; source: number }[] {
  const root = bricks[0];

  if (!root) {
    return [];
  }

  const width = root.fields.width ?? 0;
  const height = root.fields.height ?? 0;
  const dx = Math.round(at.x - width / 2) - (root.fields.x ?? 0);
  const dy = Math.round(at.y - height / 2) - (root.fields.y ?? 0);
  const refs = new Map(bricks.map((brick) => [brick.source, ref()]));

  return bricks.map((brick, i) => {
    const { parent, ...fields } = brick.fields;
    const frame = i === 0 || parent === undefined ? undefined : refs.get(parent);
    const made = {
      points: '',
      image: '',
      ...fields,
      x: (fields.x ?? 0) + dx,
      y: (fields.y ?? 0) + dy,
      order: ORDER_TOP,
      groups: [],
      locked: false,
      ...(frame === undefined ? {} : { parent: frame }),
    } as BrickFields;

    return {
      op: 'create' as const,
      ref: refs.get(brick.source) ?? ref(),
      brick: made,
      source: brick.source,
    };
  });
}
