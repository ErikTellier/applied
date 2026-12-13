// One database model on several pages, the engine's side (docs/specs/database-model-pages.md):
// the model of the Database page shown, read again whenever the board saved something; what a
// delete does beyond the page (removed from a view, deleted from every page, asked first); the
// undo of what the server did on other pages (a new table's copy on the main page, the copies
// deleted from the model); the model's tables put on a view (the picker, Add related tables); and
// the hints beside a column whose relation's other table is elsewhere. Kept apart from
// board-engine.ts, which gives it what it needs through ModelViewsHost.
import type { BrickFields } from '@applied/contracts/change';
import { readModel, removeFromModel, restoreToModel, type Model } from '../api/models.js';
import type { NotebookPage } from '../api/notebook.js';
import { ROLE_ENUM, ROLE_TABLE } from '../diagrams/database.js';
import { readEnum, readTable } from '../diagrams/database-model.js';
import { columnAt } from '../diagrams/database-relations.js';
import {
  copyOn,
  hintsOf,
  isView,
  keyOfText,
  missingObjects,
  pagesOf,
  placedCopies,
  relatedKeys,
  type ModelHint,
} from '../diagrams/database-model-pages.js';
import type { EditChange } from './board-editor.js';
import type { DatabaseInteraction, ModelDelete } from './database-interaction.js';
import type { History } from './history.js';
import type { ShellStore } from './shell-store.js';

// The gap between the tables selected and the related tables added beside them
const RELATED_GAP = 120;
// Under this zoom the hints are not drawn, as the relations' pills are not
const HINT_MIN_SCALE = 0.35;

/**
 * ModelViewsHost
 *
 * Usage:  what the engine gives ModelViews: the page shown, the board's change sequence and
 * pending saves, the shell, the history, the interaction, the bricks' fields and keys, the view's
 * centre and scale, a board point on the screen, and a page opened on a brick.
 */
export interface ModelViewsHost {
  page: () => NotebookPage;
  seq: () => number;
  pending: () => number;
  shell: ShellStore;
  history: History;
  ui: () => DatabaseInteraction;
  fieldsOf: (key: string) => BrickFields | undefined;
  keyOfId: (id: number) => string;
  idOf: (key: string) => number | undefined;
  selected: () => ReadonlySet<string>;
  center: () => { x: number; y: number };
  scale: () => number;
  toScreen: (x: number, y: number) => { x: number; y: number };
  canvas: HTMLCanvasElement;
  show: (page: number, brick: number) => void;
}

/**
 * ModelCommands
 *
 * Usage:  what the page's UI asks of the engine on a model's page: the picker opened and its
 * tables placed, the related tables added, the pages an object is on and one opened on it, a
 * delete from the model and the answer to its question.
 */
export interface ModelCommands {
  openPicker: (open: boolean) => void;
  place: (keys: readonly number[]) => void;
  related: () => number[];
  addRelated: () => void;
  pagesOf: (brick: string) => { id: number; title: string; here: boolean }[];
  showOn: (page: number, brick: string) => void;
  /** A problem of another page of the model: that page opened on its first brick (item 18). */
  showProblem: (page: number, bricks: readonly number[]) => void;
  deleteFromModel: () => void;
  answer: (yes: boolean) => void;
}

/**
 * ModelViews
 *
 * Usage:  made once by the engine; `poll` after each read of the board and each page shown,
 * `follow` after each view set; its hooks wired in the DatabaseHost.
 */
export class ModelViews {
  private model: Model | undefined;
  // The page and the board's change sequence the model was read at, and a read under way
  private readOf = 0;
  private readAt = -1;
  private reading = false;
  // The answer awaited by the question asked (a delete from the model)
  private yes: (() => void) | undefined;
  private readonly pills: HTMLDivElement;
  private menu: HTMLDivElement | undefined;
  private shown: ModelHint[] = [];
  private pickerWanted = false;
  // The pills' widths, measured once they are laid out, and each hint's row offset in its table
  private widths: number[] = [];
  private rows: ({ text: string; height: number; y: number } | undefined)[] = [];

  constructor(private readonly host: ModelViewsHost) {
    this.pills = document.createElement('div');
    this.pills.dataset['testid'] = 'model-hints';
    Object.assign(this.pills.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '0',
      height: '0',
      zIndex: '30',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.pills);
  }

  /**
   * commands
   *
   * Args:    deleteFromModel: the selection deleted from the model (the interaction's)
   * Returns: the commands the page's UI wires (ModelCommands)
   */
  commands(deleteFromModel: () => void): ModelCommands {
    return {
      openPicker: (open) => {
        this.host.shell.set({ picker: open && this.current !== undefined });
      },
      place: (keys) => {
        this.place(keys);
      },
      related: () => this.related(),
      addRelated: () => {
        this.addRelated();
      },
      pagesOf: (brick) => this.pagesOf(brick),
      showOn: (page, brick) => {
        this.showOn(page, brick);
      },
      showProblem: (page, bricks) => {
        const first = bricks[0];

        if (first !== undefined) {
          this.host.show(page, first);
        }
      },
      deleteFromModel,
      answer: (yes) => {
        this.answer(yes);
      },
    };
  }

  /** The model of the page shown, when it is a Database page and it was read. */
  get current(): Model | undefined {
    return this.model !== undefined && this.readOf === this.host.page().id ? this.model : undefined;
  }

  /**
   * poll
   *
   * Purpose: the model read again when the page shown is another, or the board changed and
   *          everything is saved; dropped on a page of another kind
   */
  poll(): void {
    const page = this.host.page();

    if (page.diagram !== 'database') {
      if (this.model) {
        this.model = undefined;
        this.changed();
      }

      return;
    }

    const seq = this.host.seq();

    if (this.reading || (this.readOf === page.id && this.readAt === seq)) {
      return;
    }

    if (this.readOf === page.id && this.host.pending() > 0) {
      return;
    }

    if (this.readOf !== page.id && this.model) {
      this.model = undefined;
      this.changed();
    }

    this.reading = true;
    readModel(page.id)
      .then((model) => {
        this.reading = false;

        if (this.host.page().id !== page.id) {
          this.poll();
          return;
        }

        this.model = model;
        this.readOf = page.id;
        this.readAt = seq;
        this.changed();

        if (this.pickerWanted) {
          this.pickerWanted = false;
          this.host.shell.set({ picker: model !== undefined && model.id !== page.id });
        }
      })
      .catch(() => {
        this.reading = false;
      });
  }

  /** The picker opened once the model of the page shown is read (a view just made, item 2). */
  pickerOnRead(): void {
    this.pickerWanted = true;
  }

  /** Read again at the next poll (after a change the description has not shown yet). */
  stale(): void {
    this.readAt = -1;
  }

  /** The names of the model's objects not on this page (item 15). */
  names(): string[] {
    const model = this.current;
    return model ? missingObjects(model, this.host.page().id).map((object) => object.name) : [];
  }

  /** The model's enums not on this page, for the Type list (item 15). */
  enums(): { key: string; name: string; values: string[] }[] {
    const model = this.current;

    if (!model) {
      return [];
    }

    return missingObjects(model, this.host.page().id).flatMap((object) => {
      const enumeration = object.role === ROLE_ENUM ? readEnum(object.text) : undefined;
      return enumeration
        ? [
            {
              key: `model:${String(object.key)}`,
              name: enumeration.name,
              values: enumeration.values.map((value) => value.name),
            },
          ]
        : [];
    });
  }

  /**
   * deleteOf
   *
   * Args:    texts: the definitions of the tables and enums deleted; fromModel: Delete from model
   * Returns: what the delete does beyond the page (item 11), undefined for nothing
   */
  deleteOf(texts: readonly string[], fromModel: boolean): ModelDelete | undefined {
    const model = this.current;
    const page = this.host.page().id;

    if (!model || model.pages.length < 2) {
      return undefined;
    }

    if (isView(model, page) && !fromModel) {
      return { pageOnly: true, keys: [] };
    }

    const keys = texts
      .map((text) => keyOfText(text))
      .filter((key): key is number => key !== undefined)
      .filter((key) => pagesOf(model, key).some((other) => other.id !== page));

    if (keys.length === 0) {
      return undefined;
    }

    const names = keys.map((key) => model.objects.find((object) => object.key === key)?.name ?? '');
    const pages = model.pages
      .filter((one) => keys.some((key) => copyOn(model, key, one.id) !== undefined))
      .map((one) => one.title);
    const what = names.length === 1 ? (names[0] ?? '') : `${String(names.length)} tables`;

    return {
      pageOnly: false,
      keys,
      ask: `Delete ${what} from the model? ${names.length === 1 ? 'It is' : 'They are'} on ${listed(pages)}.`,
    };
  }

  /** A question asked: shown by the page, answered by `answer`. */
  confirm(message: string, yes: () => void): void {
    this.yes = yes;
    this.host.shell.set({ modelAsk: message });
  }

  /** The question answered: the delete done on yes, dropped on no. */
  answer(yes: boolean): void {
    const done = this.yes;
    this.yes = undefined;
    this.host.shell.set({ modelAsk: undefined });

    if (yes) {
      done?.();
    }
  }

  /**
   * removed
   *
   * Args:    keys: objects deleted from this page in the last step, to delete from the others
   * Purpose: their copies elsewhere deleted, the step's undo giving them back (item 17)
   */
  removed(keys: readonly number[]): void {
    const page = this.host.page().id;
    let restore: unknown[] = [];
    const remove = (): Promise<void> =>
      removeFromModel(page, { keys: [...keys], except: page })
        .then((changes) => {
          restore = changes;
          this.stale();
        })
        .catch(() => undefined);
    let removing = remove();

    this.host.history.attach({
      undo: () => {
        void removing.then(() => restoreToModel(page, restore)).catch(() => undefined);
        this.stale();
      },
      redo: () => {
        removing = remove();
      },
    });
  }

  /**
   * applied
   *
   * Args:    changes: a step just applied on the page shown
   * Purpose: on a view, the new tables and enums it made (keyless: the server gives them a key
   *          and a copy on the main page, item 14) are also taken off the main page by its undo
   */
  applied(changes: readonly EditChange[]): void {
    const model = this.current;
    const page = this.host.page().id;

    if (!model || !isView(model, page)) {
      return;
    }

    const refs = changes.flatMap((change) =>
      change.op === 'create' &&
      'brick' in change &&
      (change.brick.role === ROLE_TABLE || change.brick.role === ROLE_ENUM) &&
      keyOfText(change.brick.text) === undefined
        ? [change.ref]
        : [],
    );

    if (refs.length === 0) {
      return;
    }

    this.host.history.attach({
      undo: () => {
        const bricks = refs
          .map((ref) => this.host.idOf(ref))
          .filter((id): id is number => id !== undefined);

        if (bricks.length > 0) {
          void removeFromModel(page, { bricks, except: page }).catch(() => undefined);
          this.stale();
        }
      },
      // Made again keyless, the server gives them a copy on the main page again
      redo: () => undefined,
    });
  }

  /**
   * place
   *
   * Args:    keys: the model's objects to put on this page; at: the point their whole is
   *          centred on, else the view's centre
   * Returns: their references, selected (item 8)
   */
  place(keys: readonly number[], at = this.host.center()): string[] {
    const model = this.current;

    if (!model) {
      return [];
    }

    const page = this.host.page().id;
    const missing = keys.filter((key) => copyOn(model, key, page) === undefined);
    const corners = placedCopies(model, missing, at);
    const copies = missing.flatMap((key) => {
      const object = model.objects.find((one) => one.key === key);
      const corner = corners.get(key);
      return object && corner ? [{ ...object, ...corner }] : [];
    });
    const refs = this.host.ui().placeCopies(copies);

    if (refs.length > 0) {
      this.stale();
    }

    this.host.shell.set({ picker: false });
    return refs;
  }

  /** The keys of the tables one relation away from those selected, not on this page (item 9). */
  related(): number[] {
    const model = this.current;

    if (!model) {
      return [];
    }

    const page = this.host.page().id;
    return relatedKeys(model, this.selectedKeys()).filter(
      (key) => copyOn(model, key, page) === undefined,
    );
  }

  /** Add related tables (item 9): beside the selection, to its right. */
  addRelated(): void {
    const keys = this.related();
    const boxes = [...this.host.selected()]
      .map((key) => this.host.fieldsOf(key))
      .filter((fields): fields is BrickFields => fields !== undefined);
    const model = this.current;

    if (keys.length === 0 || boxes.length === 0 || !model) {
      return;
    }

    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const top = Math.min(...boxes.map((box) => box.y));
    // Laid out around the origin first, then moved to the selection's right
    const corners = placedCopies(model, keys, { x: 0, y: 0 });
    const left = Math.min(...[...corners.values()].map((corner) => corner.x));
    const high = Math.min(...[...corners.values()].map((corner) => corner.y));
    const width = Math.max(
      ...keys.map(
        (key) =>
          (corners.get(key)?.x ?? 0) +
          (model.objects.find((object) => object.key === key)?.width ?? 0),
      ),
    );
    const height = Math.max(
      ...keys.map(
        (key) =>
          (corners.get(key)?.y ?? 0) +
          (model.objects.find((object) => object.key === key)?.height ?? 0),
      ),
    );
    this.place(keys, {
      x: right + RELATED_GAP + (width - left) / 2,
      y: top + (height - high) / 2,
    });
  }

  /** The pages an object of this page is on (the side panel's Pages line, item 3). */
  pagesOf(brick: string): { id: number; title: string; here: boolean }[] {
    const model = this.current;
    const key = keyOfText(this.host.fieldsOf(brick)?.text ?? '');

    if (!model || key === undefined || model.pages.length < 2) {
      return [];
    }

    const page = this.host.page().id;
    return pagesOf(model, key).map((one) => ({
      id: one.id,
      title: one.title,
      here: one.id === page,
    }));
  }

  /** Opens a page of the model on an object's copy there (a Pages link, a hint's Show). */
  showOn(page: number, brick: string): void {
    const model = this.current;
    const key = keyOfText(this.host.fieldsOf(brick)?.text ?? '');
    const id = model && key !== undefined ? copyOn(model, key, page) : undefined;

    if (id !== undefined) {
      this.host.show(page, id);
    }
  }

  /**
   * follow
   *
   * Purpose: the hints placed again over their tables after the view moved, hidden at a low
   *          zoom or off a view of a model
   */
  follow(): void {
    // Nothing to place (every page but a model's with views): no layout read on a hot path
    if (this.shown.length === 0 && !this.menu) {
      return;
    }

    const canvas = this.host.canvas.getBoundingClientRect();
    const scale = this.host.scale();
    const visible = scale >= HINT_MIN_SCALE;
    const children = this.pills.children;

    this.shown.forEach((hint, index) => {
      const pill = children[index] as HTMLButtonElement | undefined;
      const fields = this.host.fieldsOf(this.host.keyOfId(hint.brick));

      if (!pill) {
        return;
      }

      // The row's offset read again only when the table's definition or height changed: no
      // parse while the view moves
      let row = this.rows[index];

      if (fields && (row?.text !== fields.text || row.height !== fields.height)) {
        const table = readTable(fields.text);
        row = {
          text: fields.text,
          height: fields.height,
          y: table ? columnAt(table, hint.column, fields.height) * fields.height : -1,
        };
        this.rows[index] = row;
      }

      if (!fields || !row || row.y < 0 || !visible) {
        pill.style.display = 'none';
        return;
      }

      const y = fields.y + row.y;
      const x = hint.outgoing ? fields.x + fields.width : fields.x;
      const at = this.host.toScreen(x, y);
      const width = this.widths[index] ?? 0;
      const left = canvas.left + at.x + (hint.outgoing ? 6 : -6 - width);
      const top = canvas.top + at.y - 10;

      // Only over the board: never over the lists or the side panel beside it
      if (
        left < canvas.left ||
        left + width > canvas.right ||
        top < canvas.top ||
        top + 20 > canvas.bottom
      ) {
        pill.style.display = 'none';
        return;
      }

      Object.assign(pill.style, {
        display: 'block',
        left: `${String(left)}px`,
        top: `${String(top)}px`,
      });
    });

    if (this.menu && !visible) {
      this.closeMenu();
    }
  }

  /** Removes the hints' elements (the board stopped). */
  stop(): void {
    this.closeMenu();
    this.pills.remove();
  }

  // The keys of the objects selected on this page
  private selectedKeys(): number[] {
    return [...this.host.selected()]
      .map((key) => keyOfText(this.host.fieldsOf(key)?.text ?? ''))
      .filter((key): key is number => key !== undefined);
  }

  // The model read: the shell told, the hints made again
  private changed(): void {
    this.host.shell.set({ model: this.current });
    this.closeMenu();
    const model = this.current;
    this.shown = model && model.pages.length > 1 ? hintsOf(model, this.host.page().id) : [];
    this.pills.replaceChildren(
      ...this.shown.map((hint) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.textContent = hint.label;
        pill.className = 'model-hint';
        pill.dataset['testid'] = 'model-hint';
        Object.assign(pill.style, {
          position: 'fixed',
          display: 'none',
          padding: '1px 7px',
          border: '1px solid #d4d4d8',
          borderRadius: '999px',
          background: '#fafafa',
          color: '#71717a',
          font: '500 11px Inter, sans-serif',
          whiteSpace: 'nowrap',
          cursor: 'pointer',
        } satisfies Partial<CSSStyleDeclaration>);
        pill.addEventListener('pointerdown', (event) => {
          event.stopPropagation();
          // The board keeps the focus, so its keys (Ctrl+Z, Delete) still reach it
          event.preventDefault();
        });
        pill.addEventListener('click', (event) => {
          event.stopPropagation();
          this.openMenu(hint, pill);
        });
        return pill;
      }),
    );
    this.rows = [];
    // Laid out once in the document, shown hidden, so their widths are read once
    for (const pill of this.pills.children) {
      (pill as HTMLElement).style.visibility = 'hidden';
      (pill as HTMLElement).style.display = 'block';
    }

    requestAnimationFrame(() => {
      this.widths = [...this.pills.children].map((pill) => (pill as HTMLElement).offsetWidth);

      for (const pill of this.pills.children) {
        (pill as HTMLElement).style.visibility = '';
      }

      this.follow();
    });
  }

  // A hint's menu: each other table added to this page, or shown where it is
  private openMenu(hint: ModelHint, pill: HTMLElement): void {
    this.closeMenu();
    const model = this.current;

    if (!model) {
      return;
    }

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.dataset['testid'] = 'model-hint-menu';
    const box = pill.getBoundingClientRect();
    Object.assign(menu.style, {
      position: 'fixed',
      left: `${String(box.left)}px`,
      top: `${String(box.bottom + 4)}px`,
      zIndex: '41',
      padding: '4px',
      borderRadius: '8px',
      background: '#ffffff',
      boxShadow: '0 4px 16px rgba(0, 0, 0, 0.16)',
      font: '13px Inter, sans-serif',
    } satisfies Partial<CSSStyleDeclaration>);
    const item = (label: string, act: () => void): HTMLButtonElement => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = label;
      Object.assign(button.style, {
        display: 'block',
        width: '100%',
        padding: '5px 10px',
        border: 'none',
        borderRadius: '5px',
        background: 'transparent',
        color: '#18181b',
        textAlign: 'left',
        font: 'inherit',
        cursor: 'pointer',
      } satisfies Partial<CSSStyleDeclaration>);
      button.addEventListener('pointerenter', () => {
        button.style.background = '#f4f4f5';
      });
      button.addEventListener('pointerleave', () => {
        button.style.background = 'transparent';
      });
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
      });
      button.addEventListener('click', () => {
        this.closeMenu();
        // Back to the board: the menu's button gone, the focus would fall to the page's body
        this.host.canvas.focus({ preventScroll: true });
        act();
      });
      return button;
    };
    const here = this.host.fieldsOf(this.host.keyOfId(hint.brick));

    for (const key of hint.others) {
      const object = model.objects.find((one) => one.key === key);

      if (!object) {
        continue;
      }

      menu.append(
        item(`Add ${object.name} to this page`, () => {
          const at = here
            ? {
                x: hint.outgoing
                  ? here.x + here.width + RELATED_GAP + object.width / 2
                  : here.x - RELATED_GAP - object.width / 2,
                y: here.y + object.height / 2,
              }
            : undefined;
          this.place([key], at);
        }),
      );
      const where = pagesOf(model, key)[0];

      if (where) {
        menu.append(
          item(`Show ${object.name} on ${where.title}`, () => {
            const id = copyOn(model, key, where.id);

            if (id !== undefined) {
              this.host.show(where.id, id);
            }
          }),
        );
      }
    }

    document.body.append(menu);
    this.menu = menu;
    // A press elsewhere closes it
    setTimeout(() => {
      document.addEventListener('pointerdown', this.outside, true);
    });
  }

  private readonly outside = (event: PointerEvent): void => {
    if (this.menu && event.target instanceof Node && this.menu.contains(event.target)) {
      return;
    }

    this.closeMenu();
  };

  private closeMenu(): void {
    document.removeEventListener('pointerdown', this.outside, true);
    this.menu?.remove();
    this.menu = undefined;
  }
}

// Names listed in a sentence: `A`, `A and B`, `A, B and C`
function listed(names: readonly string[]): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}
