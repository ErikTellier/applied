// @vitest-environment jsdom
// The client of the API: the board's description read and checked, an error status refused, and
// the preview atlas taken from the bootstrap or fetched and decoded, the URLs of its chunks and
// atlas; the description asked again with its ETag, and the batches of changes posted.
import {
  ChangesRefused,
  chunkUrl,
  fetchDescription,
  fetchDescriptionSince,
  fetchPreview,
  parseDescription,
  postChanges,
  previewUrl,
  saveTitle,
  TitleRefused,
  type BoardDescription,
} from '../../src/api/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchDescription', () => {
  const DESCRIPTION = {
    version: 4,
    title: 'Architecture du paiement',
    titleRev: 2,
    seq: 9,
    baked: 7,
    count: 12,
    orders: { top: 1_048_600, bottom: 1_048_574 },
    bounds: { minX: 0, minY: 1, maxX: 50, maxY: 60 },
    chunks: [
      { cx: 0, cy: 0, count: 5, rev: 0 },
      { cx: 1, cy: 0, count: 7, rev: 7 },
    ],
    preview: { cx: 0, cy: 0, columns: 3, rows: 2, rev: 7 },
    live: [
      { id: 3, seq: 8, brick: null },
      {
        id: 5,
        seq: 9,
        brick: {
          x: 1,
          y: 2,
          width: 40,
          height: 40,
          fill: 1,
          border: 0,
          dashed: true,
          text: 'a',
          textSize: 3,
        },
      },
    ],
    arrows: { rev: 6, count: 2 },
    liveArrows: [
      { id: 4, seq: 9, arrow: null },
      {
        id: 6,
        seq: 8,
        arrow: {
          start: { brick: 5, side: 1, at: 0.5, x: 41, y: 22 },
          end: { brick: null, side: 0, at: 0.5, x: 200, y: 90 },
          width: 1,
          dashed: false,
          heads: 2,
          bends: [],
        },
      },
    ],
    portals: [
      {
        inside: 1,
        frame: 5,
        x: 1,
        y: 2,
        width: 40,
        height: 40,
        title: 'API',
        fill: 2,
        parent: 0,
        count: 3,
        bounds: {
          minX: 1_073_741_824,
          minY: 1_073_741_824,
          maxX: 1_073_742_024,
          maxY: 1_073_741_924,
        },
        thumb: { rev: 4, width: 384, height: 192 },
      },
      {
        inside: 2,
        frame: 7,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        title: '',
        fill: 0,
        parent: 1,
        count: 0,
        bounds: null,
        thumb: null,
      },
    ],
    pageThumbs: [{ region: 1, rev: 4, width: 384, height: 192 }],
  };

  it('reads the description of GET /v1/board, with the signal that aborts it', async () => {
    const signal = new AbortController().signal;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(DESCRIPTION));

    expect(await fetchDescription(signal)).toEqual(DESCRIPTION);
    expect(fetchSpy).toHaveBeenCalledWith('/v1/board', { signal });
  });

  it("takes the bootstrap's request once, then asks again", async () => {
    window.boardDescription = Promise.resolve(Response.json(DESCRIPTION));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ count: 0 }));

    expect(await fetchDescription(new AbortController().signal)).toEqual(DESCRIPTION);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await fetchDescription(new AbortController().signal)).toBeNull();
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('gives null when there is no board', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ count: 0 }));

    expect(await fetchDescription(new AbortController().signal)).toBeNull();
  });

  it('describes an empty board, as the API writes it at its start', async () => {
    // docs/specs/interface-shell.md, Key functionality 9: no brick, its background's preview
    const empty = {
      ...DESCRIPTION,
      count: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      chunks: [],
      preview: { cx: 0, cy: 0, columns: 1, rows: 1, rev: 1 },
      live: [],
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(empty));

    expect(await fetchDescription(new AbortController().signal)).toEqual(empty);
  });

  it('throws on an error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));

    await expect(fetchDescription(new AbortController().signal)).rejects.toThrow('answered 500');
  });

  it('reads an API older than the arrows as a board without any', async () => {
    const older: Record<string, unknown> = { ...DESCRIPTION };
    delete older['arrows'];
    delete older['liveArrows'];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(older));

    expect(await fetchDescription(new AbortController().signal)).toEqual({
      ...older,
      arrows: { rev: 0, count: 0 },
      liveArrows: [],
    });
  });

  it('reads an API older than the stacking order as orders from 2^20 (docs/specs/stacking-order.md)', async () => {
    const older: Record<string, unknown> = { ...DESCRIPTION };
    delete older['orders'];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(older));

    expect(await fetchDescription(new AbortController().signal)).toEqual({
      ...older,
      orders: { top: 2 ** 20, bottom: 2 ** 20 },
    });
  });

  it('reads an API older than the portals as a board without any (docs/specs/portals.md)', async () => {
    const older: Record<string, unknown> = { ...DESCRIPTION };
    delete older['portals'];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(older));

    expect(await fetchDescription(new AbortController().signal)).toEqual({ ...older, portals: [] });
  });

  it("reads an API older than the pages' thumbnails as none (docs/specs/page-thumbs.md)", async () => {
    const older: Record<string, unknown> = { ...DESCRIPTION };
    delete older['pageThumbs'];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(older));

    expect(await fetchDescription(new AbortController().signal)).toEqual({
      ...older,
      pageThumbs: [],
    });
  });

  it.each([
    ['not an object', 'board'],
    ['orders not integers', { ...DESCRIPTION, orders: { top: 1.5, bottom: 0 } }],
    ['no version', { ...DESCRIPTION, version: undefined }],
    ['a count not an integer', { ...DESCRIPTION, count: 1.5 }],
    ['no bounds', { ...DESCRIPTION, bounds: null }],
    ['a side missing', { ...DESCRIPTION, bounds: { minX: 0, minY: 0, maxX: 1 } }],
    ['no chunk list', { ...DESCRIPTION, chunks: {} }],
    ['a portal without its count', { ...DESCRIPTION, portals: [{ inside: 1, frame: 1 }] }],
    [
      'a portal thumbnail without its revision',
      {
        ...DESCRIPTION,
        portals: [{ ...DESCRIPTION.portals[0], thumb: { width: 1, height: 1 } }],
      },
    ],
    [
      "a page's thumbnail without its revision",
      { ...DESCRIPTION, pageThumbs: [{ region: 1, width: 1, height: 1 }] },
    ],
    ['a chunk without count', { ...DESCRIPTION, chunks: [{ cx: 0, cy: 0 }] }],
    ['arrows without a revision', { ...DESCRIPTION, arrows: { count: 1 } }],
    [
      'a live arrow by a reference',
      {
        ...DESCRIPTION,
        liveArrows: [
          {
            id: 1,
            seq: 1,
            arrow: {
              start: { brick: 'n1', side: 1, at: 0.5, x: 0, y: 0 },
              end: { brick: null, side: 0, at: 0.5, x: 1, y: 1 },
              width: 1,
              dashed: false,
              heads: 0,
              bends: [],
            },
          },
        ],
      },
    ],
    ['a chunk not an object', { ...DESCRIPTION, chunks: [3] }],
    ['no preview', { ...DESCRIPTION, preview: undefined }],
    ['a preview without rows', { ...DESCRIPTION, preview: { cx: 0, cy: 0, columns: 3, rev: 0 } }],
    ['a chunk without revision', { ...DESCRIPTION, chunks: [{ cx: 0, cy: 0, count: 1 }] }],
    ['no last change', { ...DESCRIPTION, seq: undefined }],
    ['no live list', { ...DESCRIPTION, live: undefined }],
    ['a live brick out of limits', { ...DESCRIPTION, live: [{ id: 1, seq: 1, brick: { x: 0 } }] }],
  ])('refuses a body with %s', (_, body) => {
    expect(() => parseDescription(body)).toThrow('another shape');
  });
});

describe('fetchPreview', () => {
  // An image as the bootstrap or createImageBitmap gives it, named after where it comes from
  function image(name: string, close = vi.fn()): ImageBitmap {
    return { name, close } as unknown as ImageBitmap;
  }

  // createImageBitmap faked: the image of a fetched body is named after the body's text
  beforeEach(() => {
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => image(await blob.text()));
  });

  it("takes the bootstrap's image of the same version once, then asks again", async () => {
    const early = image('early');
    window.boardPreview = Promise.resolve({ path: '/v1/board/3/preview/5.png?v=2', image: early });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('again'));

    expect(await fetchPreview(3, 5, new AbortController().signal)).toBe(early);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await fetchPreview(3, 5, new AbortController().signal)).toMatchObject({ name: 'again' });
    expect(fetchSpy).toHaveBeenCalledWith('/v1/board/3/preview/5.png?v=2', expect.anything());
  });

  it("asks again when the bootstrap's image is of another version, closing it, or failed", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('mine')));
    const close = vi.fn();
    const other = image('other', close);

    window.boardPreview = Promise.resolve({ path: '/v1/board/2/preview/5.png?v=2', image: other });
    expect(await fetchPreview(3, 5, new AbortController().signal)).toMatchObject({ name: 'mine' });
    expect(close).toHaveBeenCalled();
    window.boardPreview = Promise.reject(new Error('offline'));
    expect(await fetchPreview(3, 5, new AbortController().signal)).toMatchObject({ name: 'mine' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('throws on an error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));

    await expect(fetchPreview(3, 5, new AbortController().signal)).rejects.toThrow('answered 404');
  });
});

describe('chunkUrl and previewUrl', () => {
  it("name a chunk and the preview atlas under the board's version, by revision", () => {
    expect(chunkUrl(3, -1, 2, 7)).toBe('/v1/board/3/chunks/-1/2/7');
    expect(previewUrl(3, 7)).toBe('/v1/board/3/preview/7.png?v=2');
  });
});

describe('fetchDescriptionSince', () => {
  // Of more parts than the description's own fields tell: only the API says what it is made of
  const ETAG = '"4.9.7.7.2.0.2.3.47104.5"';
  const KNOWN = {
    etag: ETAG,
    version: 4,
    titleRev: 2,
    seq: 9,
    baked: 7,
    preview: { rev: 7 },
  } as BoardDescription;
  const line = (id: number, value: number): unknown => ({
    id,
    name: `x${String(id)}`,
    kind: 'number',
    ord: id,
    value,
  });
  // A description as the API answers it, with its ETag
  const described = (more: object, etag = ETAG): Response =>
    Response.json(
      {
        version: 4,
        title: 'Board',
        titleRev: 2,
        seq: 9,
        baked: 7,
        count: 0,
        bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        chunks: [],
        preview: { cx: 0, cy: 0, columns: 1, rows: 1, rev: 7 },
        live: [],
        ...more,
      },
      { headers: { ETag: etag } },
    );

  it('asks with the ETag of the description it has, and gives undefined for a 304', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 304 }));

    expect(await fetchDescriptionSince(KNOWN, new AbortController().signal)).toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/v1/board',
      expect.objectContaining({ headers: { 'If-None-Match': ETAG }, cache: 'no-store' }),
    );
  });

  it('names the variables it has, and puts those that differ in their places', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        described({ variablesStamp: 'a1', variables: [line(1, 10), line(2, 20)] }),
      )
      .mockResolvedValueOnce(
        described({ variablesStamp: 'b2', variablesChanged: [line(2, 25)] }, '"5"'),
      )
      .mockResolvedValueOnce(described({ variablesStamp: 'b2', variablesChanged: [] }, '"6"'));
    const { signal } = new AbortController();
    const first = await fetchDescription(signal);
    const second = first && (await fetchDescriptionSince(first, signal));
    const third = second && (await fetchDescriptionSince(second, signal));

    expect(first?.etag).toBe(ETAG);
    expect(fetchSpy.mock.calls.slice(1).map(([, init]) => init?.headers)).toEqual([
      { 'If-None-Match': ETAG, 'X-Variables-Known': 'a1' },
      { 'If-None-Match': '"5"', 'X-Variables-Known': 'b2' },
    ]);
    expect(second?.variables?.map(({ number }) => number)).toEqual([10, 25]);
    // The others are the same objects: nothing that shows them is drawn again
    expect(second?.variables?.[0]).toBe(first?.variables?.[0]);
    expect(third?.variables).toEqual(second?.variables);
  });

  it('asks for the whole list again after a line it could not read', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        described({ variablesStamp: 'a1', variables: [line(1, 10), { id: 2, kind: 'matrix' }] }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const { signal } = new AbortController();
    const first = await fetchDescription(signal);
    expect(first && (await fetchDescriptionSince(first, signal))).toBeUndefined();

    expect(fetchSpy.mock.calls[1]?.[1]?.headers).toEqual({ 'If-None-Match': ETAG });
  });

  it('gives the new description when it changed', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ count: 0 }));

    expect(await fetchDescriptionSince(KNOWN, new AbortController().signal)).toBeNull();
  });
});

describe('saveTitle', () => {
  it('puts the title and gives the one saved', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ title: 'Flux de commande' }));

    expect(await saveTitle(' Flux de commande ')).toBe('Flux de commande');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/v1/board/title',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ title: ' Flux de commande ' }),
      }),
    );
  });

  it('throws a TitleRefused on a 4xx, another error on a 5xx or another body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 400 }));
    await expect(saveTitle('')).rejects.toBeInstanceOf(TitleRefused);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
    await expect(saveTitle('a')).rejects.toThrow('answered 503');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ name: 'a' }));
    await expect(saveTitle('a')).rejects.toThrow('another shape');
  });
});

describe('postChanges', () => {
  it('posts the batch to the version and gives its last change and ids', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ seq: 12, ids: { a: 40 } }));

    expect(await postChanges(4, { batch: 'page-1', changes: [{ op: 'delete', id: 3 }] })).toEqual({
      seq: 12,
      ids: { a: 40 },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/v1/board/4/changes',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ batch: 'page-1', changes: [{ op: 'delete', id: 3 }] }),
      }),
    );
  });

  it('throws a ChangesRefused on a 4xx, another error on a 5xx', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    await expect(
      postChanges(4, { batch: 'page-1', changes: [{ op: 'delete', id: 3 }] }),
    ).rejects.toBeInstanceOf(ChangesRefused);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));
    await expect(
      postChanges(4, { batch: 'page-1', changes: [{ op: 'delete', id: 3 }] }),
    ).rejects.toThrow('answered 500');
  });
});
