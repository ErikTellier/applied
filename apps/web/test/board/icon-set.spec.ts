// The icon library's icons (docs/specs/icon-library.md, Tests: "search ranking; the placement;
// the icons' script output"): icons.json as `pnpm icons` wrote it (names unique and of an icon
// name's form, path data of SVG's commands alone, categories that hold icons); the search ranked
// name first, then tags, by chip and Recent; Recent kept; an icon placed about its point.
import { ICON_SIDE, isIconName, SHAPE_ICON } from '@applied/contracts/brick';
import { brickRule } from '@applied/contracts/change';
import data from '@applied/icons/icons.json';
import { describe, expect, it } from 'vitest';
import {
  ALL,
  iconBrick,
  iconSetOf,
  iconsNamed,
  SUGGESTED_ICONS,
  RECENT,
  RECENT_COUNT,
  searchIcons,
  withRecent,
  type IconEntry,
  type IconSet,
} from '../../src/board/icon-set.js';

const library = iconSetOf(data);

// A small library: names, tags and categories as given
function setOf(icons: [string, string[], number[]][]): IconSet {
  return iconSetOf({
    version: 'test',
    categories: ['Development', 'People'],
    icons: icons.map(([n, t, c]): IconEntry => ({ n, t, c, d: ['M0 0'] })),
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
