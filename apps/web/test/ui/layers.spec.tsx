// @vitest-environment jsdom
// The layers' panel (docs/specs/layers-and-modes.md, items 20 to 30) on a page held by a stand-in of the
// engine: its rows read from the server and named, a press, Shift and Ctrl selecting on the board,
// a name typed, the eye and the padlock, the keyboard, a long page drawing the rows in view alone,
// a row dragged taking another's place or a frame, each change through the history.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { LayerRow } from '../../src/api/layers.js';
import type { BoardEngine } from '../../src/board/board-engine.js';
import { PrefabParts } from '../../src/board/prefab-parts.js';
import { LayersPanel } from '../../src/ui/shell/layers.js';

type Fields = Record<string, unknown> & { order: number; text: string };

const BOX: [number, number, number, number] = [0, 0, 10, 10];
const row = (id: number, text: string, more: object = {}): LayerRow => ({
  id,
  shape: 0,
  order: id,
  box: BOX,
  text,
  ...more,
});

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = (): void => undefined;
      disconnect = (): void => undefined;
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A page: a frame that holds one brick, and two bricks over it
async function opened(lists: Record<string, LayerRow[]>, total?: number) {
  const bricks = new Map<string, Fields>(
    Object.values(lists).flatMap((rows) =>
      rows.flatMap((one) =>
        'id' in one
          ? [
              [
                `#${String(one.id)}`,
                {
                  ...{ x: 0, y: 0, width: 10, height: 10, groups: [], layout: 0, locked: false },
                  shape: one.shape,
                  order: one.order,
                  text: one.text ?? '',
                },
              ] as [string, Fields],
            ]
          : [],
      ),
    ),
  );
  const children = new Map(
    Object.entries(lists)
      .filter(([list]) => list !== '')
      .map(([list, rows]) => [
        `#${list}`,
        rows.flatMap((one) => ('id' in one ? [`#${String(one.id)}`] : [])),
      ]),
  );
  const frameOf = (key: string): string | undefined =>
    [...children].find(([, held]) => held.includes(key))?.[0];
  const selected = new Set<string>();
  const apply = vi.fn();
  const listeners = new Set<() => void>();
  const engine = {
    editor: {
      edits: 0,
      arrows: { byIdOf: () => undefined, get: () => undefined },
      arrowOf: () => undefined,
      fieldsOf: (key: string) => bricks.get(key),
      keysOf: (key: string) => [key],
      renamed: () => undefined,
      idOf: (key: string) => Number(key.slice(1)),
      inGroup: () => [],
      groupsOf: () => [],
      frameOf,
      childrenOf: (key: string) => children.get(key) ?? [],
      orders: () => ({ top: 100 }),
      prefabs: new PrefabParts(),
    },
    selection: {
      selected,
      busy: false,
      isLocked: (key: string) => bricks.get(key)?.['locked'] === true,
      hoverRow: vi.fn(),
      selectRows: (keys: string[]) => {
        selected.clear();
        keys.forEach((key) => selected.add(key));
        listeners.forEach((tell) => {
          tell();
        });
      },
      meeting: (_: unknown, { min, max }: { min: number; max: number }) =>
        [...bricks].flatMap(([key, { order }]) =>
          order >= min && order <= max ? [{ key, rank: order, x: 0, y: 0 }] : [],
        ),
    },
    history: { apply },
    reach: () => Promise.resolve(true),
    zoomToSelection: vi.fn(),
    lockedOut: () => false,
    level: 0,
    pageBounds: () => ({ minX: 0, minY: 0, maxX: 100, maxY: 100 }),
    onObjects: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openContextMenu: vi.fn(),
    focus: vi.fn(),
  };
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const from = Number(searchParams.get('from') ?? 0);
    const rows = lists[searchParams.get('in') ?? ''] ?? [];
    const body = pathname.endsWith('/layers')
      ? { total: total ?? rows.length, from, rows: from === 0 ? rows : [] }
      : pathname.endsWith('/arrows')
        ? {}
        : [];
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  render(<LayersPanel engine={engine as unknown as BoardEngine} page={1} saves={0} />);
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  await settle();

  return { engine, selected, apply, asked, settle };
}

const PAGE = {
  '': [row(30, 'Over'), row(20, 'Under'), row(10, 'Phone', { shape: SHAPE_FRAME, holds: 1 })],
  '10': [row(12, 'Button')],
};
const names = (): (string | null)[] =>
  screen.getAllByRole('treeitem').map((item) => item.getAttribute('aria-label'));
const item = (name: string): HTMLElement => screen.getByRole('treeitem', { name });

describe('the layers of a page', () => {
  it('lists them, and unfolds a frame', async () => {
    const { settle } = await opened(PAGE);
    expect(names()).toEqual(['Over', 'Under', 'Phone']);
    expect(item('Phone').getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Unfold Phone' }));
    await settle();
    expect(names()).toEqual(['Over', 'Under', 'Phone', 'Button']);
    expect(item('Button').getAttribute('aria-level')).toBe('2');
  });

  it('selects on the board: one, those between with Shift, one more or less with Ctrl', async () => {
    const { selected, settle } = await opened(PAGE);
    fireEvent.click(item('Over'));
    await settle();
    expect([...selected]).toEqual(['#30']);
    expect(item('Over').getAttribute('aria-selected')).toBe('true');

    fireEvent.click(item('Phone'), { shiftKey: true });
    await settle();
    expect([...selected]).toEqual(['#30', '#20', '#10']);

    fireEvent.click(item('Under'), { ctrlKey: true });
    await settle();
    expect([...selected]).toEqual(['#30', '#10']);
  });

  it('names a row by F2, a frame by its title, and leaves it on Escape', async () => {
    const { apply, settle } = await opened(PAGE);
    const tree = screen.getByRole('tree');

    const rename = async (name: string, given: string, key: string): Promise<void> => {
      fireEvent.click(item(name));
      await settle();
      fireEvent.keyDown(tree, { key: 'F2' });
      const field = within(tree).getByRole('textbox');
      fireEvent.change(field, { target: { value: given } });
      fireEvent.keyDown(field, { key });
      await settle();
    };

    await rename('Over', 'Card', 'Enter');
    expect(apply).toHaveBeenLastCalledWith([{ op: 'update', id: 30, fields: { name: 'Card' } }]);
    await rename('Phone', 'Home', 'Enter');
    expect(apply).toHaveBeenLastCalledWith([{ op: 'update', id: 10, fields: { text: 'Home' } }]);
    await rename('Under', 'Nothing', 'Escape');
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('hides and locks the rows selected together', async () => {
    const { apply, settle } = await opened(PAGE);
    fireEvent.click(item('Over'));
    await settle();
    fireEvent.click(item('Under'), { ctrlKey: true });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Hide Under' }));
    await settle();
    expect(apply).toHaveBeenLastCalledWith([
      { op: 'update', id: 30, fields: { hidden: true } },
      { op: 'update', id: 20, fields: { hidden: true } },
    ]);

    // One that is not selected, alone
    fireEvent.click(screen.getByRole('button', { name: 'Lock Phone' }));
    await settle();
    expect(apply).toHaveBeenLastCalledWith([{ op: 'update', id: 10, fields: { locked: true } }]);
  });

  it('is driven by the keyboard', async () => {
    const { selected, settle } = await opened(PAGE);
    const tree = screen.getByRole('tree');
    const key = async (name: string): Promise<void> => {
      fireEvent.keyDown(tree, { key: name });
      await settle();
    };

    await key('End');
    await key('ArrowRight');
    expect(names()).toContain('Button');
    await key('ArrowDown');
    await key('Enter');
    expect([...selected]).toEqual(['#12']);
    await key('ArrowLeft');
    await key('ArrowLeft');
    expect(names()).not.toContain('Button');
  });

  it('draws the rows in view alone on a page of a million, and reads one block', async () => {
    const { asked } = await opened(PAGE, 1_000_000);
    expect(screen.getByRole('tree').querySelectorAll('li').length).toBeLessThan(40);
    expect(asked.filter((url) => url.includes('/layers?'))).toHaveLength(1);
  });
});

describe('a row dragged', () => {
  const drop = (from: string, to: string, part: number): void => {
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      get types() {
        return [...data.keys()];
      },
      effectAllowed: '',
      dropEffect: '',
    };
    const tree = screen.getByRole('tree');
    const clientY = (names().indexOf(to) + part) * 28;
    fireEvent.dragStart(item(from), { dataTransfer });
    // jsdom's drag events carry no place of their own
    const over = (type: 'dragover' | 'drop'): void => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      fireEvent(tree, event);
    };
    over('dragover');
    over('drop');
  };

  it('takes the place of another in the order', async () => {
    const { apply, settle } = await opened(PAGE);
    drop('Under', 'Over', 0.1);
    await settle();
    const [changes] = apply.mock.calls[0] as [{ id: number; fields: { order: number } }[]];
    expect(changes).toHaveLength(1);
    expect(changes[0]?.id).toBe(20);
    expect(changes[0]?.fields.order).toBeGreaterThan(100);
  });

  it('goes in a frame, over it', async () => {
    const { apply, settle } = await opened(PAGE);
    drop('Over', 'Phone', 0.5);
    await settle();
    expect(apply).toHaveBeenLastCalledWith([
      { op: 'update', id: 30, fields: { parent: 10, order: 13 } },
    ]);
  });

  it('does nothing dropped on itself', async () => {
    const { apply, settle } = await opened(PAGE);
    drop('Phone', 'Phone', 0.5);
    await settle();
    expect(apply).not.toHaveBeenCalled();
  });
});
