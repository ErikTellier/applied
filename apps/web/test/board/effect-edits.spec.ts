// The Effects section's list (docs/specs/inspector-looks.md, items 9 to 12): a brick's column and its
// look read as one; what the bricks selected share; the list written back, its first shadow in the
// column whenever it can be held there; the colours it needs; a kind changed, a place changed.
import {
  NO_SHADOW,
  packShadow,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { effectColours, effectEdits, type EffectItem } from '../../src/board/effect-edits.js';
import { effectsStateOf } from '../../src/board/effect-state.js';
import {
  effectItems,
  kindsLeft,
  moved,
  presetItem,
  withKind,
} from '../../src/board/effect-list.js';
import { FIRST_PRESET } from '../../src/board/shadow-edits.js';

const SHADOW = packShadow({ x: 2, y: 4, blur: 12, color: 9 });

const fields = (over: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 120,
  height: 60,
  fill: 2,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: SHAPE_RECTANGLE,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...over,
});
const picked = (...bricks: Partial<BrickFields>[]) =>
  bricks.map((brick, i) => ({ key: `#${String(i + 1)}`, fields: fields(brick) }));

// Paint 9 is the ink at 15 %, 6 an opaque red, 11 the ink alone
const PAINTS = new Map([
  [9, 0x1d212626],
  [6, 0xc0392bff],
  [11, 0x1d2126ff],
]);
const colour = (paint: number): number => PAINTS.get(paint) ?? 0xff;
const paintOf = (rgba: number): number =>
  [...PAINTS].find(([, other]) => other === rgba)?.[0] ?? -1;

const MEDIUM = presetItem(FIRST_PRESET);
const red = (over: object = {}): EffectItem => ({
  kind: 'drop',
  x: 0,
  y: 0,
  blur: 8,
  spread: 0,
  color: 6,
  rgba: 0xc0392bff,
  opacity: 40,
  ...over,
});

describe('the list of a brick', () => {
  it('is its column’s shadow, then those of its look, each with its whole opacity', () => {
    const state = effectsStateOf([
      fields({ shadow: SHADOW, styleMore: 'effects:-i,1,2,3,4,6,50;l,8' }),
    ]);
    const list = state?.list;

    expect(list).not.toBe('mixed');
    expect(effectItems(list === 'mixed' || !list ? [] : list, colour)).toEqual([
      { kind: 'drop', x: 2, y: 4, blur: 12, spread: 0, color: 9, rgba: 0x1d2126ff, opacity: 15 },
      {
        kind: 'inner',
        x: 1,
        y: 2,
        blur: 3,
        spread: 4,
        color: 6,
        rgba: 0xc0392bff,
        opacity: 50,
        hidden: true,
      },
      { kind: 'layer', blur: 8 },
    ]);
  });

  it('is mixed when the bricks differ, those that take none left out', () => {
    expect(effectsStateOf([fields({ shape: SHAPE_TEXT })])).toBeUndefined();
    expect(effectsStateOf([fields(), fields({ shadow: SHADOW })])?.list).toBe('mixed');
    expect(effectsStateOf([fields(), fields({ shape: SHAPE_TEXT })])?.list).toEqual([]);
  });

  it('takes the kinds every brick does', () => {
    const image = 'ab'.repeat(32);
    const kinds = (...bricks: Partial<BrickFields>[]) => effectsStateOf(bricks.map(fields))?.kinds;

    expect(kinds({})).toEqual(['drop', 'inner', 'layer', 'background']);
    expect(kinds({ shape: SHAPE_NOTE }, { shape: SHAPE_IMAGE, image })).toEqual(['drop', 'inner']);
    expect(kinds({}, { shape: SHAPE_ICON })).toEqual(['drop']);
    // A box filled with a picture is not softened
    expect(kinds({ image })).toEqual(['drop', 'inner', 'background']);
  });
});

describe('a list written', () => {
  it('keeps its first shadow in the column, its opacity in its paint', () => {
    expect(effectColours([MEDIUM, red()])).toEqual([0x1d212626, 0xc0392bff]);
    expect(effectEdits(picked({}), [MEDIUM, red()], paintOf)).toEqual([
      {
        op: 'update',
        id: 1,
        fields: {
          shadow: packShadow({ x: 0, y: 4, blur: 12, color: 9 }),
          styleMore: 'effects:d,0,0,8,0,6,40',
        },
      },
    ]);
  });

  it('holds a first shadow with a spread, or hidden, in the text alone', () => {
    const after = (item: EffectItem) =>
      effectEdits(picked({ shadow: SHADOW }), [item], paintOf).map((edit) =>
        'fields' in edit ? edit.fields : undefined,
      );

    expect(after(red({ spread: 6 }))).toEqual([
      { shadow: NO_SHADOW, styleMore: 'effects:d,0,0,8,6,6,40' },
    ]);
    expect(after(red({ hidden: true }))).toEqual([
      { shadow: NO_SHADOW, styleMore: 'effects:-d,0,0,8,0,6,40' },
    ]);
  });

  it('keeps the rest of a look, leaves alone the locked and those that take none', () => {
    const bricks = picked(
      { styleMore: 'corners:1,2,3,4 effects:l,8 lines:2' },
      { locked: true },
      { shape: SHAPE_TEXT },
      { shadow: SHADOW },
    );

    expect(effectEdits(bricks, [], paintOf)).toEqual([
      { op: 'update', id: 1, fields: { styleMore: 'corners:1,2,3,4 lines:2' } },
      { op: 'update', id: 4, fields: { shadow: NO_SHADOW } },
    ]);
  });

  it('reads back the same', () => {
    const items = [MEDIUM, red({ spread: -3 }), { kind: 'background', blur: 5 } as const];
    const [edit] = effectEdits(picked({}), items, paintOf);
    const state = effectsStateOf([fields(edit && 'fields' in edit ? edit.fields : {})]);

    expect(
      effectItems(state?.list as Exclude<typeof state, undefined>['list'] & [], colour),
    ).toEqual(items.map((item, i) => (i === 0 ? { ...item, color: 9 } : item)));
  });
});

describe('an effect', () => {
  it('becomes another kind, a shadow keeping its settings, a blur its blur', () => {
    expect(withKind(red({ hidden: true }), 'inner', FIRST_PRESET)).toEqual(
      red({ kind: 'inner', hidden: true }),
    );
    expect(withKind(red(), 'layer', FIRST_PRESET)).toEqual({ kind: 'layer', blur: 8 });
    expect(withKind({ kind: 'layer', blur: 20 }, 'background', FIRST_PRESET)).toEqual({
      kind: 'background',
      blur: 20,
    });
    expect(withKind({ kind: 'layer', blur: 20 }, 'drop', FIRST_PRESET)).toEqual(MEDIUM);
  });

  it('is a blur of a kind no other one is', () => {
    const items: EffectItem[] = [{ kind: 'layer', blur: 1 }, red()];
    const all = ['drop', 'inner', 'layer', 'background'] as const;
    expect(kindsLeft(items, 1, all)).toEqual(['drop', 'inner', 'background']);
    expect(kindsLeft(items, 0, all)).toEqual(all);
  });

  it('is moved to another place', () => {
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
  });
});
