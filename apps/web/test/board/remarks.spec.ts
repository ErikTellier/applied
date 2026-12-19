// The remarks of the page shown (src/board/remarks.ts): where each mark stands and follows its
// object, which remarks have one, the halfway point of an arrow, and the store's carry of remarks
// onto copies and onto objects an undo re-created, which waits for their ids.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Remark } from '../../src/api/remarks.js';
import { marksOf, RemarkStore, routeMiddle, type RemarkWorld } from '../../src/board/remarks.js';
import { authorOf, dayOf } from '../../src/ui/remarks.js';

const remark = (id: number, values: Partial<Remark> = {}): Remark => ({
  id,
  page: 1,
  brick: null,
  arrow: null,
  x: null,
  y: null,
  text: `Remark ${String(id)}`,
  author: '',
  agent: false,
  day: '2026-12-17T10:42:00.000Z',
  done: false,
  answers: null,
  ...values,
});

// A page holding brick #5 at (100, 50), 120 × 60, and arrow a#9 from (0, 0) to (100, 0)
const world = (values: Partial<RemarkWorld> = {}): RemarkWorld => ({
  page: () => 1,
  boxOf: (key) => (key === '#5' ? { minX: 100, minY: 50, maxX: 220, maxY: 110 } : undefined),
  arrowMiddle: (key) => (key === 'a#9' ? { x: 50, y: 0 } : undefined),
  idOf: (key) => (key.startsWith('#') ? Number(key.slice(1)) : undefined),
  resolve: (key) => key,
  ...values,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('marksOf', () => {
  it('puts a mark at its brick’s top right corner, its arrow’s middle, its place', () => {
    const marks = marksOf(
      [
        remark(1, { brick: 5 }),
        remark(2, { arrow: 9 }),
        remark(3, { x: -40, y: 12 }),
        remark(4, { brick: 5 }),
      ],
      world(),
    );

    expect(marks.map((mark) => [mark.remark.id, mark.at, mark.rank])).toEqual([
      [1, { x: 220, y: 50 }, 0],
      [2, { x: 50, y: 0 }, 0],
      [3, { x: -40, y: 12 }, 0],
      [4, { x: 220, y: 50 }, 1],
    ]);
  });

  it('leaves out the answers, the remarks done and those whose object the page does not hold', () => {
    const marks = marksOf(
      [
        remark(1, { brick: 5 }),
        remark(2, { brick: 5, answers: 1 }),
        remark(3, { brick: 5, done: true }),
        remark(4, { brick: 77 }),
      ],
      world(),
    );

    expect(marks.map((mark) => mark.remark.id)).toEqual([1]);
  });

  it('follows its object through the keys the page knows it by', () => {
    const marks = marksOf(
      [remark(1, { brick: 3 })],
      world({ resolve: (key) => (key === '#3' ? '#5' : key) }),
    );

    expect(marks[0]?.at).toEqual({ x: 220, y: 50 });
  });
});

describe('routeMiddle', () => {
  it('gives the point halfway along the route', () => {
    expect(routeMiddle([0, 0, 100, 0, 100, 100], 3)).toEqual({ x: 100, y: 0 });
    expect(routeMiddle([0, 0, 40, 0], 2)).toEqual({ x: 20, y: 0 });
    expect(routeMiddle([7, 8], 1)).toEqual({ x: 7, y: 8 });
    expect(routeMiddle([], 0)).toBeUndefined();
  });
});

describe('RemarkStore', () => {
  // The API answering: the page's remarks as given, and each call kept
  const api = (remarks: Remark[]) => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
        calls.push({ url, method, body });
        const answer =
          method === 'GET'
            ? { rev: 1, remarks }
            : url.endsWith('/carry')
              ? { carried: 1 }
              : remark(100, { ...(body as object) });
        return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
      }),
    );
    return calls;
  };

  it('reads the page’s remarks, again only when the revision changes', async () => {
    const calls = api([remark(1, { brick: 5 })]);
    const store = new RemarkStore(world());
    store.load(1);
    await vi.waitFor(() => {
      expect(store.get().remarks).toHaveLength(1);
    });
    store.changed(4);
    store.changed(4);
    expect(calls).toHaveLength(1);
    store.changed(5);
    expect(calls).toHaveLength(2);
    expect(store.marks()).toHaveLength(1);
    store.toggleShown();
    expect(store.marks()).toHaveLength(0);
  });

  it('copies the remarks of an object onto its copy once the copy has its id', async () => {
    const calls = api([remark(1, { brick: 5 })]);
    let saved = false;
    const store = new RemarkStore(
      world({ idOf: (key) => (key === 'r1' ? (saved ? 42 : undefined) : Number(key.slice(1))) }),
      { setTimeout: ((done: () => void) => globalThis.setTimeout(done, 1)) as typeof setTimeout },
    );
    store.load(1);
    await vi.waitFor(() => {
      expect(store.get().remarks).toHaveLength(1);
    });

    // An object without a remark asks nothing
    store.copied([['#6', 'r2']]);
    store.copied([['#5', 'r1']]);
    saved = true;
    await vi.waitFor(() => {
      expect(calls.some((call) => call.url === '/v1/remarks/carry')).toBe(true);
    });
    expect(calls.find((call) => call.url === '/v1/remarks/carry')?.body).toEqual({
      page: 1,
      bricks: [[5, 42]],
      arrows: [],
      copy: true,
    });
  });

  it('brings back the remarks of an object an undo re-created', async () => {
    const calls = api([remark(1, { brick: 5 }), remark(2, { arrow: 9 })]);
    const store = new RemarkStore(
      world({
        resolve: (key) => (key === '#5' ? 'r7' : key === 'a#9' ? 'a:8' : key),
        idOf: (key) => (key === 'r7' ? 70 : undefined),
      }),
    );
    store.load(1);
    await vi.waitFor(() => {
      expect(store.get().remarks).toHaveLength(2);
    });
    store.recreated(['r7']);
    await vi.waitFor(() => {
      expect(calls.some((call) => call.url === '/v1/remarks/carry')).toBe(true);
    });
    expect(calls.find((call) => call.url === '/v1/remarks/carry')?.body).toEqual({
      page: 1,
      bricks: [[5, 70]],
      arrows: [],
      copy: false,
    });
  });

  it('copies the remarks of an object re-created an instant before, once it has them back', async () => {
    const calls = api([remark(1, { brick: 5 })]);
    const store = new RemarkStore(
      world({
        resolve: (key) => (key === '#5' ? 'r7' : key),
        idOf: (key) => (key === 'r7' ? 70 : key === 'r8' ? 80 : undefined),
      }),
    );
    store.load(1);
    await vi.waitFor(() => {
      expect(store.get().remarks).toHaveLength(1);
    });
    store.recreated(['r7']);
    store.copied([['r7', 'r8']]);
    const carried = () => calls.filter((call) => call.url === '/v1/remarks/carry');
    await vi.waitFor(() => {
      expect(carried()).toHaveLength(2);
    });
    expect(carried().map((call) => call.body)).toEqual([
      { page: 1, bricks: [[5, 70]], arrows: [], copy: false },
      { page: 1, bricks: [[70, 80]], arrows: [], copy: true },
    ]);
  });

  it('writes a remark started on a place, its card then open on it', async () => {
    const calls = api([]);
    const store = new RemarkStore(world());
    store.load(1);
    store.startDraft({ x: 10, y: 20 });
    expect(store.draftPoint()).toEqual({ x: 10, y: 20 });
    await store.write('  ');
    expect(store.get().draft).toBeDefined();
    const written = await store.write('A title here');
    expect(calls.at(-1)).toMatchObject({
      url: '/v1/pages/1/remarks',
      method: 'POST',
      body: { x: 10, y: 20, text: 'A title here' },
    });
    expect(store.get().draft).toBeUndefined();
    expect(store.get().open).toBe(written?.id);
  });
});

describe('the cards’ words', () => {
  it('says who wrote a remark', () => {
    expect(authorOf({ agent: false, author: '' })).toBe('You');
    expect(authorOf({ agent: true, author: '' })).toBe('Agent');
    expect(authorOf({ agent: true, author: 'Claude' })).toBe('Claude');
  });

  it('says when, shorter for today', () => {
    const now = new Date('2026-12-17T15:00:00');
    expect(dayOf('2026-12-17T10:42:00', now)).toBe('10:42');
    expect(dayOf('2026-03-02T10:42:00', now)).toBe('2 Mar');
    expect(dayOf('2025-03-02T10:42:00', now)).toBe('2 Mar 2025');
  });
});
