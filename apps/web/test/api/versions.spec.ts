// The versions' client (docs/specs/variables-and-prefabs.md, step 6): the version a page shows, read
// from its address; where a version's page sends its requests (the version's own address, the
// versions' own routes left to today's project); a version's size and day in words; and the
// requests that save, list, delete and go back to a version, a refusal said in the server's words.
import {
  apiAddress,
  fetchVersions,
  goBackTo,
  saveVersion,
  VersionRefused,
  versionAddress,
  versionDay,
  versionSize,
  viewedVersion,
} from '../../src/api/versions.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('viewedVersion', () => {
  it('reads the version from the address, none for today’s project', () => {
    expect(viewedVersion('?version=12')).toBe(12);
    expect(viewedVersion('?stats&version=3')).toBe(3);
    expect(viewedVersion('?stats')).toBeUndefined();
    expect(viewedVersion('?version=0')).toBeUndefined();
    expect(viewedVersion('?version=abc')).toBeUndefined();
    expect(viewedVersion('?version=1.5')).toBeUndefined();
  });
});

describe('apiAddress', () => {
  it('sends a version’s requests to its own address', () => {
    expect(apiAddress('/v1/board', 4)).toBe('/v1/versions/4/view/board');
    expect(apiAddress('/v1/board/7/chunks/0/1/9', 4)).toBe(
      '/v1/versions/4/view/board/7/chunks/0/1/9',
    );
    expect(apiAddress('/v1/search?q=a', 4)).toBe('/v1/versions/4/view/search?q=a');
  });

  it('leaves today’s project, the versions’ own routes and other addresses alone', () => {
    expect(apiAddress('/v1/board', undefined)).toBe('/v1/board');
    expect(apiAddress('/v1/versions', 4)).toBe('/v1/versions');
    expect(apiAddress('/v1/versions/2/back', 4)).toBe('/v1/versions/2/back');
    expect(apiAddress('/v1/versions/4/view/board', 4)).toBe('/v1/versions/4/view/board');
    expect(apiAddress('/assets/x.js', 4)).toBe('/assets/x.js');
  });
});

describe('versionSize and versionDay', () => {
  it('says a size in KB below a megabyte, in MB above', () => {
    expect(versionSize(10)).toBe('1 KB');
    expect(versionSize(820 * 1024)).toBe('820 KB');
    expect(versionSize(12.44 * 1024 * 1024)).toBe('12.4 MB');
    expect(versionSize(512 * 1024 * 1024)).toBe('512 MB');
  });

  it('says a day with its year, and gives back what it cannot read', () => {
    expect(versionDay('2026-12-17T15:04:00.000Z', 'en-GB')).toMatch(/17 Dec 2026/);
    expect(versionDay('not a day')).toBe('not a day');
  });

  it('gives a version’s page its address', () => {
    expect(versionAddress(9)).toBe('/?version=9');
  });
});

describe('the requests', () => {
  it('lists, saves and goes back to versions', async () => {
    const version = { id: 2, name: 'Before', made: '2026-12-17T15:04:00Z', size: 1, by: 'person' };
    const fetch = vi.fn((path: string, init?: RequestInit) => {
      const body =
        path === '/v1/versions' && init?.method === 'GET'
          ? { versions: [version] }
          : path.endsWith('/back')
            ? { saved: { ...version, id: 3 } }
            : version;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetch);

    expect(await fetchVersions()).toEqual([version]);
    expect(await saveVersion('Before')).toEqual(version);
    expect(fetch).toHaveBeenLastCalledWith('/v1/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Before' }),
    });
    expect((await goBackTo(2)).id).toBe(3);
    expect(fetch).toHaveBeenLastCalledWith('/v1/versions/2/back', { method: 'POST' });
  });

  it('throws the server’s words when it refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ message: 'name: a version needs a name' }), {
            status: 400,
          }),
        ),
      ),
    );

    const refused = await saveVersion('').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(VersionRefused);
    expect((refused as VersionRefused).status).toBe(400);
    expect((refused as VersionRefused).message).toBe('name: a version needs a name');
  });
});
