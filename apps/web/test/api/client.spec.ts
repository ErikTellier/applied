// @vitest-environment jsdom
// The client of the API: the board's description read and checked, an error status refused, and
// the preview atlas taken from the bootstrap or fetched and decoded, the URLs of its chunks and
// atlas.
import {
  chunkUrl,
  fetchDescription,
  fetchPreview,
  parseDescription,
  previewUrl,
} from '../../src/api/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchDescription', () => {
  const DESCRIPTION = {
    version: 4,
    count: 12,
    bounds: { minX: 0, minY: 1, maxX: 50, maxY: 60 },
    chunks: [
      { cx: 0, cy: 0, count: 5 },
      { cx: 1, cy: 0, count: 7 },
    ],
    preview: { cx: 0, cy: 0, columns: 3, rows: 2 },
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

  it('gives null for an empty board', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ count: 0 }));

    expect(await fetchDescription(new AbortController().signal)).toBeNull();
  });

  it('throws on an error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));

    await expect(fetchDescription(new AbortController().signal)).rejects.toThrow('answered 500');
  });

  it.each([
    ['not an object', 'board'],
    ['no version', { ...DESCRIPTION, version: undefined }],
    ['a count not an integer', { ...DESCRIPTION, count: 1.5 }],
    ['no bounds', { ...DESCRIPTION, bounds: null }],
    ['a side missing', { ...DESCRIPTION, bounds: { minX: 0, minY: 0, maxX: 1 } }],
    ['no chunk list', { ...DESCRIPTION, chunks: {} }],
    ['a chunk without count', { ...DESCRIPTION, chunks: [{ cx: 0, cy: 0 }] }],
    ['a chunk not an object', { ...DESCRIPTION, chunks: [3] }],
    ['no preview', { ...DESCRIPTION, preview: undefined }],
    ['a preview without rows', { ...DESCRIPTION, preview: { cx: 0, cy: 0, columns: 3 } }],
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
    window.boardPreview = Promise.resolve({ path: '/v1/board/3/preview.png', image: early });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('again'));

    expect(await fetchPreview(3, new AbortController().signal)).toBe(early);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await fetchPreview(3, new AbortController().signal)).toMatchObject({ name: 'again' });
    expect(fetchSpy).toHaveBeenCalledWith('/v1/board/3/preview.png', expect.anything());
  });

  it("asks again when the bootstrap's image is of another version, closing it, or failed", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('mine')));
    const close = vi.fn();
    const other = image('other', close);

    window.boardPreview = Promise.resolve({ path: '/v1/board/2/preview.png', image: other });
    expect(await fetchPreview(3, new AbortController().signal)).toMatchObject({ name: 'mine' });
    expect(close).toHaveBeenCalled();
    window.boardPreview = Promise.reject(new Error('offline'));
    expect(await fetchPreview(3, new AbortController().signal)).toMatchObject({ name: 'mine' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('throws on an error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));

    await expect(fetchPreview(3, new AbortController().signal)).rejects.toThrow('answered 404');
  });
});

describe('chunkUrl and previewUrl', () => {
  it("name a chunk and the preview atlas under the board's version", () => {
    expect(chunkUrl(3, -1, 2)).toBe('/v1/board/3/chunks/-1/2');
    expect(previewUrl(3)).toBe('/v1/board/3/preview.png');
  });
});
