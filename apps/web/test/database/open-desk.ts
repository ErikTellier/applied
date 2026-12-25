// A database page opened for the tests, without a board: the desk (src/database/editing/desk.ts) over the
// board's own editor and its history, the server, the selection and the shell answered for. The view is at
// 100 %, its corner at the board's.
import type { KeyInput } from '../../src/board/board-controls.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import type { PointerInput } from '../../src/board/selection.js';
import { ShellStore, type ShellState, type Tool } from '../../src/board/shell-store.js';
import { BoardDatabase } from '../../src/database/board-database.js';
import { DatabaseDesk } from '../../src/database/editing/desk.js';
import { pointedAt, type Placed, type Held } from '../../src/database/hover.js';
import { layoutOf, linkedColumns, type TableBlock } from '../../src/database/model.js';

/** A page opened: its parts, and what a test does with them. */
export interface OpenDesk {
  desk: DatabaseDesk;
  history: History;
  shell: ShellStore;
  tables: BoardDatabase;
  notices: string[];
  selection: { selectOnly: (keys: string[]) => void };
  key: (name: string, more?: Partial<KeyInput>) => boolean;
  write: (text: string, way: 'enter' | 'tab') => void;
  drag: (from: [number, number], to: [number, number]) => void;
  press: (x: number, y: number) => boolean;
  table: (name: string) => TableBlock | undefined;
  undo: () => void;
}

// No frame is drawn here: what is under a point is asked of the blocks as the drawing would place them, the
// last table pointed at having its handles out
function drawn(tables: BoardDatabase): void {
  const placed = (): Placed[] =>
    [...tables.model.tables.values()].map((block) => ({
      block: { ...block, rank: 0 } as unknown as Placed['block'],
      layout: layoutOf(
        block.def,
        tables.model.level,
        linkedColumns(tables.model.relations.values()).get(block.key),
      ),
    }));
  const ground = {
    blocks: placed,
    block: (key: string) => placed().find(({ block }) => block.key === key),
    topAt: () => 0,
    relationAt: () => undefined,
  };
  let held: Held | undefined;
  vi.spyOn(tables.view, 'partAtPoint').mockImplementation((x, y, handles = true) => {
    const near = placed().find(
      ({ block, layout }) =>
        x >= block.x - 20 &&
        x < block.x + layout.width + 20 &&
        y >= block.y &&
        y < block.y + layout.height + 20,
    );
    const row =
      near && 'handles' in near.layout
        ? near.layout.rows.find(({ box }) => {
            const inside = y - near.block.y;
            return inside >= box.y && inside < box.y + box.height;
          })
        : undefined;
    held ??= near && { key: near.block.key, column: row?.column ?? null };
    const under = pointedAt(ground, x, y, handles ? 1 : 0, held ? [held] : []);
    held = undefined;
    return under;
  });
}

/**
 * opened
 *
 * Returns: the desk of an empty page and what a test does with it: a key, a text written, a drag, an undo;
 *          closed, and `fetch` given back, once the test ends
 */
export async function opened(): Promise<OpenDesk> {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      Response.json({
        seq: 0,
        level: 'all',
        tables: [],
        types: [],
        groups: [],
        relations: [],
        marks: [],
        views: [],
        page: '',
        pageRev: 0,
      }),
    ),
  );
  const live = new LiveLayer();
  const editor = new BoardEditor(live, () => new Promise(() => undefined));
  const history = new History(editor);
  let made = 0;
  const ref = (): string => `n${String((made += 1))}`;
  const listeners = new Set<() => void>();
  const tell = (): void => {
    listeners.forEach((listener) => {
      listener();
    });
  };
  const tables = new BoardDatabase({
    editor,
    live,
    history,
    apply: (changes) => {
      history.apply(changes);
    },
    ref,
    reach: () => Promise.resolve(false),
    redraw: () => undefined,
    setLevel: () => undefined,
    saved: () => Promise.resolve(),
    go: () => undefined,
  });
  drawn(tables);
  editor.onChange = () => {
    tables.changed();
    tell();
  };
  tables.show({ id: 1, region: 0 });
  await tables.ready;
  const shell = new ShellStore({
    tool: 'select',
    page: 1,
    notebook: { pages: [], sections: [] },
  } as unknown as ShellState);
  const selected = new Set<string>();
  const notices: string[] = [];
  const selection = {
    selected,
    version: 0,
    get alone(): string | undefined {
      return selected.size === 1 ? [...selected][0] : undefined;
    },
    selectOnly: (keys: string[]): void => {
      selected.clear();
      keys.forEach((key) => selected.add(key));
      selection.version += 1;
      tell();
    },
    busy: false,
    editing: undefined,
    isLocked: (): boolean => false,
  };
  const desk = new DatabaseDesk({
    tables,
    editor,
    selection,
    shell,
    history,
    view: () => ({ centerX: 500, centerY: 400, scale: 1 }),
    viewport: () => ({ width: 1000, height: 800 }),
    setView: () => undefined,
    setTool: (tool: Tool) => {
      shell.set({ tool });
    },
    onObjects: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    focus: () => undefined,
    notice: (message) => notices.push(message),
    go: () => undefined,
  });
  // Or the marks asked for 350 ms after the last edit are asked of the next file's server
  onTestFinished(() => {
    vi.unstubAllGlobals();
    desk.destroy();
    tables.destroy();
    editor.stop();
  });
  const input = (x: number, y: number): PointerInput => ({
    board: { x, y },
    screen: { x, y },
    scale: 1,
    shift: false,
  });
  const key = (name: string, more: Partial<KeyInput> = {}): boolean =>
    desk.key({ key: name, code: '', shift: false, ctrl: false, ...more });
  const write = (text: string, way: 'enter' | 'tab'): void => {
    const { field } = desk.get();

    if (field) {
      desk.write(field, text, way);
    }
  };

  return {
    desk,
    history,
    shell,
    tables,
    notices,
    selection,
    key,
    write,
    drag: (from: [number, number], to: [number, number]): void => {
      desk.press(input(...from));
      desk.move(input((from[0] + to[0]) / 2, (from[1] + to[1]) / 2));
      desk.move(input(...to));
      desk.release(input(...to));
    },
    press: (x: number, y: number): boolean => desk.press(input(x, y)),
    table: (name: string): TableBlock | undefined =>
      [...tables.model.tables.values()].find(({ def }) => def.name === name),
    undo: (): void => {
      editor.apply(history.undo(ref)?.changes ?? [], true);
    },
  };
}
