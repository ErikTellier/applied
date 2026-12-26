// The page's last request (docs/specs/live-layer.md, "The page goes"): the batch with no answer again, by the same
// name, then what waited; asked about first when it may not be enough.
import type { Leaving } from '../../src/board/change-queue.js';
import { Saver } from '../../src/board/leaving.js';

const leaving = (more: Partial<Leaving> = {}): Leaving => ({
  unanswered: false,
  changes: [{ op: 'delete', id: 2 }],
  parts: {},
  links: {},
  arrows: {},
  held: false,
  ...more,
});

const calls = (): { url: string; keepalive: boolean; body: Record<string, unknown> }[] =>
  vi.mocked(fetch).mock.calls.map(([url, init]) => ({
    url: url as string,
    keepalive: init?.keepalive ?? false,
    body: JSON.parse(init?.body as string) as Record<string, unknown>,
  }));

describe('Saver', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the batch in flight again by its name, then what waited behind it', () => {
    const saver = new Saver(() => 3);
    void saver.send([{ op: 'delete', id: 1 }]);
    saver.leave(leaving({ unanswered: true }));
    saver.leave(leaving({ unanswered: true, changes: [] }));

    const [first, last, alone] = calls();
    expect(last).toMatchObject({
      url: '/v1/board/3/changes',
      keepalive: true,
      body: { before: first?.body, changes: [{ op: 'delete', id: 2 }] },
    });
    expect(last?.body['batch']).not.toBe(first?.body['batch']);
    expect(alone?.body).toEqual(first?.body);
  });

  it('gives the same name to the same changes tried again, another to the next', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('cut'));
    const saver = new Saver(() => 3);
    const changes = [{ op: 'delete' as const, id: 1 }];
    await expect(saver.send(changes)).rejects.toThrow('cut');
    void saver.send(changes);
    void saver.send([{ op: 'delete', id: 1 }]);

    const [first, again, next] = calls().map(({ body }) => body['batch']);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it('leaves out a batch that was answered', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ seq: 1, ids: {} }));
    const saver = new Saver(() => 3);
    await saver.send([{ op: 'delete', id: 1 }]);
    saver.leave(leaving({ unanswered: true }));
    expect(calls().at(-1)?.body).not.toHaveProperty('before');
  });

  it('asks only when the last request may not save it all', () => {
    const saver = new Saver(() => 3);
    const text = 'x'.repeat(40_000);
    expect(saver.asks(undefined, true)).toBe(false);
    expect(saver.asks(leaving(), false)).toBe(false);
    expect(saver.asks(leaving(), true)).toBe(true);
    expect(saver.asks(leaving({ held: true }), false)).toBe(true);
    expect(
      saver.asks(leaving({ changes: [{ op: 'update', id: 2, fields: { text } }] }), false),
    ).toBe(true);
  });

  it('sends the formulas last, alone when nothing else waits', () => {
    const saver = new Saver(() => 3);
    const blocks = [{ ref: 'a', input: '= 1 +' }];
    void saver.send([{ op: 'delete', id: 1 }]);
    saver.leave(leaving({ unanswered: true, changes: [] }), blocks);
    saver.leave(undefined, blocks);
    saver.leave(undefined);

    const [first, last, alone, ...others] = calls();
    expect(last?.body).toMatchObject({ before: first?.body, changes: [], blocks });
    expect(alone?.body).toMatchObject({ changes: [], blocks });
    expect(others).toEqual([]);
  });

  it('gives way with the formulas typed first, never with the changes, and asks before', () => {
    const saver = new Saver(() => 3);
    const long = (ref: string) => ({ ref, input: `= ${'1 + '.repeat(3_000)}1` });
    const blocks = [long('a'), long('b'), { ref: 'c', input: '= 2' }];
    const text = 'x'.repeat(10_000);
    const waits = leaving({ changes: [{ op: 'update', id: 2, fields: { text } }] });
    expect(saver.asks(waits, false)).toBe(false);
    expect(saver.asks(waits, false, blocks)).toBe(true);
    expect(saver.asks(undefined, false, [{ ref: 'c', input: '= 2' }])).toBe(false);
    saver.leave(waits, blocks);

    const [sent] = calls();
    expect(sent?.body['changes']).toEqual(waits.changes);
    expect((sent?.body['blocks'] as { ref: string }[]).map(({ ref }) => ref)).toEqual(['b', 'c']);
  });

  it('sends it all where the page stays while it sends, in the desktop app', () => {
    vi.stubGlobal('appliedSent', 0);
    const blocks = [{ ref: 'a', input: 'x'.repeat(40_000) }];
    new Saver(() => 3).leave(undefined, blocks);
    expect(calls()[0]?.body['blocks']).toEqual(blocks);
  });
});
