// The page's side of prefabs (docs/specs/variables-and-prefabs.md, items 24 to 27): which changes of
// a copy are kept when its original changes, which fields a change marks in a copy, what a
// duplicate or a copy of an original or a copy follows, the contents of a copy kept from a delete,
// and the copies' links carried through the clipboard.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { readClipboard, toClipboard } from '../../src/board/clipboard.js';
import {
  PART_FIELDS,
  PrefabParts,
  copySources,
  fieldsOfMask,
  followed,
  lockedContent,
  touchedMask,
} from '../../src/board/prefab-parts.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 2,
  border: 1,
  dashed: false,
  text: 'Save',
  textSize: 2,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...changes,
});

const bit = (field: (typeof PART_FIELDS)[number]): number => 1 << PART_FIELDS.indexOf(field);

// A page whose original's frame is 10 (prefab 1) holding 11, and whose copy's frame 20 holds 21
const page = (): PrefabParts => {
  const parts = new PrefabParts();
  parts.load({
    rev: 1,
    parts: [
      [20, 10, 20, 0],
      [21, 11, 20, 0],
    ],
    originals: [[10, 1]],
  });
  return parts;
};

describe('followed', () => {
  const sourceRoot = brick({ x: 0, y: 0, width: 300, height: 100 });
  const copyRoot = brick({ x: 1000, y: 500, width: 300, height: 100 });

  it('gives a copy its original values, at its own place within its frame', () => {
    const copy = brick({ x: 1010, y: 510, fill: 2, text: 'Save' });
    const source = brick({ x: 10, y: 20, fill: 5, text: 'Save now' });
    const made = followed(copy, source, 0, false, copyRoot, sourceRoot);

    expect(made.fill).toBe(5);
    expect(made.text).toBe('Save now');
    expect([made.x, made.y]).toEqual([1010, 520]);
  });

  it('keeps every field the copy changed, and nothing else', () => {
    const copy = brick({ x: 1010, y: 510, fill: 3, text: 'Send' });
    const source = brick({ x: 10, y: 10, fill: 5, text: 'Save now', color: 6 });
    const made = followed(copy, source, bit('text'), false, copyRoot, sourceRoot);

    expect(made.text).toBe('Send');
    expect(made.fill).toBe(5);
    expect(made.color).toBe(6);
  });

  it('leaves a copy its frame’s place, name, lock, order and groups', () => {
    const copy = brick({ x: 1000, y: 500, name: 'Mine', locked: true, order: 9, groups: [4] });
    const source = brick({ x: 0, y: 0, name: 'Button', order: 1 });
    const made = followed(copy, source, 0, true, copy, source);

    expect([made.x, made.y]).toEqual([1000, 500]);
    expect(made.name).toBe('Mine');
    expect(made.locked).toBe(true);
    expect(made.order).toBe(9);
    expect(made.groups).toEqual([4]);
  });
});

describe('touchedMask', () => {
  const root = brick({ x: 0, y: 0 });

  it('marks the fields a change touched', () => {
    const before = brick({ x: 10, y: 10 });
    const after = brick({ x: 10, y: 10, fill: 4, text: 'Other' });

    expect(fieldsOfMask(touchedMask(before, after, false, root, root))).toEqual(['fill', 'text']);
  });

  it('marks a brick moved within its copy, but not one carried with its frame', () => {
    const before = brick({ x: 10, y: 10 });
    const moved = brick({ x: 30, y: 10 });
    const carried = brick({ x: 110, y: 10 });
    const rootMoved = brick({ x: 100, y: 0 });

    expect(touchedMask(before, moved, false, root, root)).toBe(bit('place'));
    expect(touchedMask(before, carried, false, root, rootMoved)).toBe(0);
  });

  it('never marks a copy’s frame for its place or its name', () => {
    const before = brick({ x: 0, y: 0, name: 'A' });
    const after = brick({ x: 50, y: 50, name: 'B' });

    expect(touchedMask(before, after, true, before, after)).toBe(0);
  });
});

describe('PrefabParts', () => {
  it('knows the copies, their frames and the originals, and keeps a deleted copy’s link', () => {
    const parts = page();

    expect(parts.isCopyRoot(20)).toBe(true);
    expect(parts.isCopyRoot(21)).toBe(false);
    expect(parts.prefabOf(10)).toBe(1);
    expect(parts.copiesOf(11)).toEqual([21]);

    parts.mark(21, bit('fill'));
    expect(parts.linkOf(21)?.changed).toBe(bit('fill'));

    parts.load({ rev: 2, parts: [], originals: [[10, 1]] });
    expect(parts.linkOf(21)).toBeUndefined();
    expect(parts.formerLinkOf(21)?.source).toBe(11);
  });
});

describe('copySources', () => {
  const keys: Record<string, number> = { '#10': 10, '#11': 11, '#20': 20, '#21': 21 };
  const frames: Record<string, string> = { '#11': '#10', '#21': '#20' };
  const idOf = (key: string): number | undefined => keys[key];
  const frameOf = (key: string): string | undefined => frames[key];

  it('makes a duplicate of an original a copy of it', () => {
    const sources = copySources(['#10', '#11'], idOf, frameOf, page());

    expect([...sources]).toEqual([
      ['#10', 10],
      ['#11', 11],
    ]);
  });

  it('makes a duplicate of a copy a copy of the same original', () => {
    const sources = copySources(['#20', '#21'], idOf, frameOf, page());

    expect([...sources]).toEqual([
      ['#20', 10],
      ['#21', 11],
    ]);
  });

  it('leaves a brick of an original taken alone an ordinary brick', () => {
    expect(copySources(['#11'], idOf, frameOf, page()).size).toBe(0);
  });
});

describe('lockedContent', () => {
  const idOf = (key: string): number | undefined => Number(key.slice(1));

  it('refuses a copy’s contents taken without its frame', () => {
    expect(lockedContent(['#21'], idOf, page())).toEqual(['#21']);
  });

  it('lets a copy go whole, and any other brick', () => {
    expect(lockedContent(['#20', '#21', '#11'], idOf, page())).toEqual([]);
  });
});

describe('the links of the bricks created', () => {
  it('are those of the brick each was copied from, until it is sent', () => {
    const parts = page();

    // A copy placed has its original's links, a copy duplicated its own
    parts.expect('placed', 11);
    parts.expect('again', 11, 21);
    parts.expectLinks('undone', 5);

    expect(parts.linksOf('placed')).toBeUndefined();
    expect(parts.linksOf('again')).toBe(21);
    expect(parts.pendingOf('again')).toBe(11);
    expect(parts.linksOf('undone')).toBe(5);
    expect(parts.pendingOf('undone')).toBeUndefined();
  });

  it('are counted as a change of the copy, and are no fields of the brick', () => {
    expect(fieldsOfMask(bit('pressLink'))).toEqual(['pressLink']);
    expect(PART_FIELDS.indexOf('hoverLink')).toBe(28);
  });
});

describe('the clipboard', () => {
  it('carries which bricks are a copy’s, and what each follows', () => {
    const text = toClipboard(
      [
        { key: '#20', fields: brick({ order: 1, text: 'Frame', shape: SHAPE_FRAME }) },
        { key: '#21', fields: brick({ order: 2, text: 'Label' }) },
        { key: '#5', fields: brick({ order: 3, text: 'Other' }) },
      ],
      [],
      (key) => (key === '#21' ? '#20' : undefined),
      (key) => ({ '#20': 10, '#21': 11 })[key],
    );
    const clipped = readClipboard(text);
    const followed = (text: string): number | undefined => {
      const index = clipped?.bricks.findIndex((one) => one.text === text) ?? -1;
      return clipped?.parts?.get(index);
    };

    expect(followed('Frame')).toBe(10);
    expect(followed('Label')).toBe(11);
    expect(followed('Other')).toBeUndefined();
  });
});
