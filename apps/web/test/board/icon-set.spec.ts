// The icon library's icons (docs/specs/icon-library.md, Tests: "search ranking; the placement;
// the icons' script output"): icons.json as `pnpm icons` wrote it (names unique and of an icon
// name's form, path data of SVG's commands alone, categories that hold icons); the search ranked
// name first, then tags, by chip and Recent; Recent kept; an icon placed about its point. And the
// other sets (docs/specs/icon-sets.md, Validation): the set of a name by its prefix, the logos and
// the cloud packs loaded as their own sets, their kinds, the search by title, the tint.
import { COLOR_INK, ICON_SIDE, isIconName, SHAPE_ICON } from '@applied/contracts/brick';
import { brickRule } from '@applied/contracts/change';
import data from '@applied/icons/icons.json';
import { describe, expect, it } from 'vitest';
import {
  ALL,
  CLOUD_PROVIDERS,
  iconBrick,
  iconSetOf,
  iconsNamed,
  iconTinted,
  iconTitle,
  installedCloudProviders,
  loadIconSet,
  loadIcons,
  setOfName,
  SUGGESTED_ICONS,
  RECENT,
  RECENT_COUNT,
  searchIcons,
  withRecent,
  type IconEntry,
  type IconSet,
  type IconSource,
} from '../../src/board/icon-set.js';

const library = iconSetOf(data);

// A small library: names, tags and categories as given
function setOf(icons: [string, string[], number[]][]): IconSet {
  return iconSetOf({
    version: 'test',
    categories: ['Development', 'People'],
    icons: icons.map(([n, t, c]): IconSource => ({ n, t, c, d: ['M0 0'] })),
  });
}

const names = (icons: IconEntry[]): string[] => icons.map((icon) => icon.n);

describe('icons.json', () => {
  it('holds Lucide icons, each once, named in form, drawn with path data alone', () => {
    expect(library.icons.length).toBeGreaterThan(1500);
    expect(new Set(library.icons.map((icon) => icon.n)).size).toBe(library.icons.length);

    for (const icon of library.icons) {
      expect(isIconName(icon.n), icon.n).toBe(true);
      expect(icon.d.length, icon.n).toBeGreaterThan(0);

      for (const d of icon.d) {
        // SVG path data: its commands and numbers, nothing else
        expect(d, icon.n).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/);
        expect(d, icon.n).toMatch(/^[Mm]/);
      }
    }
  });

  it('has the icons a diagram needs, and categories that hold some', () => {
    for (const name of ['database', 'server', 'user', 'cloud', 'file', 'lock']) {
      expect(library.byName.has(name), name).toBe(true);
    }

    library.categories.forEach((_, index) => {
      expect(library.icons.some((icon) => icon.c.includes(index))).toBe(true);
    });
  });
});

describe('searchIcons', () => {
  const set = setOf([
    ['database', ['storage', 'sql'], [0]],
    ['hard-drive', ['storage', 'data'], [0]],
    ['metadata', [], []],
    ['user', ['person', 'account'], [1]],
    ['users', ['people'], [1]],
  ]);

  it('ranks the names starting with the query, then holding it, then the tags', () => {
    expect(names(searchIcons(set, 'data', ALL, []))).toEqual([
      'database',
      'metadata',
      'hard-drive',
    ]);
    expect(names(searchIcons(set, 'stor', ALL, []))).toEqual(['database', 'hard-drive']);
    expect(names(searchIcons(set, 'hard drive', ALL, []))).toEqual(['hard-drive']);
  });

  it('ignores case and spaces around, and gives every icon for no query', () => {
    expect(names(searchIcons(set, '  USER ', ALL, []))).toEqual(['user', 'users']);
    expect(searchIcons(set, '', ALL, [])).toHaveLength(5);
    expect(searchIcons(set, 'zebra', ALL, [])).toEqual([]);
  });

  it('keeps to the chip: a category, or Recent in the order placed', () => {
    expect(names(searchIcons(set, '', 1, []))).toEqual(['user', 'users']);
    expect(names(searchIcons(set, 'stor', 1, []))).toEqual([]);
    expect(names(searchIcons(set, '', RECENT, ['users', 'gone', 'database']))).toEqual([
      'users',
      'database',
    ]);
  });

  it('finds the database first for "data" among Lucide\'s icons', () => {
    expect(searchIcons(library, 'data', ALL, [])[0]?.n).toBe('database');
  });
});

describe('withRecent', () => {
  it('puts the icon placed first, once, and keeps RECENT_COUNT', () => {
    expect(withRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);

    const many = Array.from({ length: RECENT_COUNT }, (_, i) => `icon-${String(i)}`);
    const kept = withRecent(many, 'new');
    expect(kept).toHaveLength(RECENT_COUNT);
    expect(kept[0]).toBe('new');
    expect(kept).not.toContain(`icon-${String(RECENT_COUNT - 1)}`);
  });
});

describe('iconBrick', () => {
  it('is ICON_SIDE square about its point, in Ink, an icon the rules accept', () => {
    const brick = iconBrick('database', { x: 100.4, y: -50 });
    expect(brick).toMatchObject({
      shape: SHAPE_ICON,
      text: 'database',
      x: 68,
      y: -82,
      width: ICON_SIDE,
      height: ICON_SIDE,
      fill: 0,
      border: 0,
      color: 0,
    });
    expect(brickRule(brick)).toBeUndefined();
  });

  it('names the suggested icons, each in the library, in their order', () => {
    const suggested = iconsNamed(library, SUGGESTED_ICONS);
    expect(suggested.map((icon) => icon.n)).toEqual(SUGGESTED_ICONS);
    expect(iconsNamed(library, ['server', 'no-such-icon', 'cloud']).map((icon) => icon.n)).toEqual([
      'server',
      'cloud',
    ]);
  });
});

describe('setOfName', () => {
  it("finds an icon's set by its name's prefix, Lucide's for any other", () => {
    expect(setOfName('logo-postgresql')).toBe('logos');
    expect(setOfName('aws-lambda')).toBe('cloud-aws');
    expect(setOfName('azure-virtual-machine')).toBe('cloud-azure');
    expect(setOfName('gcp-cloud-run')).toBe('cloud-gcp');
    expect(setOfName('k8s-pod')).toBe('cloud-k8s');
    expect(setOfName('database')).toBe('icons');
    // A Lucide name that only holds a prefix's word further in stays Lucide's
    expect(setOfName('cloud-logo')).toBe('icons');
  });

  it("finds no Lucide icon named like another set's", () => {
    for (const icon of library.icons) {
      expect(setOfName(icon.n), icon.n).toBe('icons');
    }
  });
});

describe('the sets', () => {
  it("loads Lucide's icons once, as loadIcons did, every one stroked", async () => {
    const icons = await loadIcons();
    expect(await loadIconSet('icons')).toBe(icons);
    expect(icons.id).toBe('icons');
    expect(icons.icons.every((icon) => icon.kind === 'stroke')).toBe(true);
  });

  it('loads the logos: filled, a brand colour each, named logo-, in their chips', async () => {
    const logos = await loadIconSet('logos');
    expect(logos?.id).toBe('logos');
    expect(logos?.icons.length).toBeGreaterThan(3000);
    expect(logos?.categories).toEqual([
      'Languages',
      'Frameworks',
      'Databases',
      'DevOps',
      'Tools',
      'Services',
    ]);

    const postgres = logos?.byName.get('logo-postgresql');
    expect(postgres).toMatchObject({ title: 'PostgreSQL', hex: '4169E1', kind: 'fill' });
    expect(postgres?.d).toHaveLength(1);
    expect(postgres?.c).toEqual([2]);
    expect(logos?.byName.get('logo-docker')?.c).toEqual([3]);
    expect(logos?.licence).toMatch(/trademark/);

    for (const icon of logos?.icons ?? []) {
      expect(isIconName(icon.n), icon.n).toBe(true);
      expect(setOfName(icon.n), icon.n).toBe('logos');
      expect(icon.hex, icon.n).toMatch(/^[0-9A-F]{6}$/);
    }
  });

  it('loads each cloud pack built: images, named by its prefix, in its categories', async () => {
    const installed = installedCloudProviders();
    expect(CLOUD_PROVIDERS.map((provider) => provider.id)).toEqual(
      expect.arrayContaining(installed),
    );

    for (const provider of CLOUD_PROVIDERS) {
      const set = await loadIconSet(provider.set);

      if (!installed.includes(provider.id)) {
        expect(set).toBeNull();
        continue;
      }

      expect(set?.icons.length, provider.id).toBeGreaterThan(0);

      for (const icon of set?.icons ?? []) {
        expect(isIconName(icon.n), icon.n).toBe(true);
        expect(setOfName(icon.n), icon.n).toBe(provider.set);
        expect(icon.kind).toBe('image');
        expect(icon.svg, icon.n).toMatch(/^<svg /);
        expect(icon.svg, icon.n).not.toMatch(/<script|foreignObject|\son\w+=/i);
        expect(icon.c.length, icon.n).toBeGreaterThan(0);
      }
    }
  });
});

describe('searchIcons on the logos', () => {
  const logos = iconSetOf(
    {
      version: 'test',
      categories: ['Languages', 'Databases'],
      icons: [
        { n: 'logo-mysql', title: 'MySQL', hex: '4479A1', d: 'M0 0', c: [1] },
        { n: 'logo-postgresql', title: 'PostgreSQL', hex: '4169E1', d: 'M0 0', c: [1] },
        { n: 'logo-python', title: 'Python', hex: '3776AB', d: 'M0 0', c: [0] },
        { n: 'logo-dotnet', title: '.NET', hex: '512BD4', d: 'M0 0', c: [] },
      ],
    },
    'logos',
  );

  it('matches the title and the name without its prefix, never the prefix alone', () => {
    expect(names(searchIcons(logos, 'p', ALL, []))).toEqual(['logo-postgresql', 'logo-python']);
    expect(names(searchIcons(logos, 'sql', ALL, []))).toEqual(['logo-mysql', 'logo-postgresql']);
    expect(names(searchIcons(logos, '.net', ALL, []))).toEqual(['logo-dotnet']);
    expect(names(searchIcons(logos, 'dotnet', ALL, []))).toEqual(['logo-dotnet']);
    expect(searchIcons(logos, 'logo', ALL, [])).toEqual([]);
    expect(names(searchIcons(logos, 'sql', 0, []))).toEqual([]);
  });

  it('makes each a filled entry, its path in a list, and shows its title', () => {
    const mysql = logos.byName.get('logo-mysql');
    expect(mysql).toMatchObject({ kind: 'fill', d: ['M0 0'], t: [] });
    expect(mysql && iconTitle(mysql)).toBe('MySQL');
    expect(iconTitle({ n: 'database', t: [], c: [], d: [], kind: 'stroke' })).toBe('database');
  });

  it("finds PostgreSQL first for 'postgres' among the real logos", async () => {
    const set = await loadIconSet('logos');
    expect(set && searchIcons(set, 'postgres', ALL, [])[0]?.n).toBe('logo-postgresql');
  });
});

describe('iconTinted', () => {
  const lucide: IconEntry = { n: 'database', t: [], c: [], d: ['M0 0'], kind: 'stroke' };
  const logo: IconEntry = { n: 'logo-x', t: [], c: [], d: ['M0 0'], hex: '000000', kind: 'fill' };
  const cloud: IconEntry = { n: 'aws-x', t: [], c: [], d: [], svg: '<svg/>', kind: 'image' };

  it("tints Lucide's icons and unknown names always, a logo or a cloud icon but in Ink", () => {
    expect(iconTinted(lucide, COLOR_INK)).toBe(true);
    expect(iconTinted(lucide, 3)).toBe(true);
    expect(iconTinted(undefined, COLOR_INK)).toBe(true);
    expect(iconTinted(logo, COLOR_INK)).toBe(false);
    expect(iconTinted(logo, 3)).toBe(true);
    expect(iconTinted(cloud, COLOR_INK)).toBe(false);
    expect(iconTinted(cloud, 5)).toBe(true);
  });
});
