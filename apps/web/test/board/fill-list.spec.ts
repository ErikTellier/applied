// The fills of a box as one list (docs/specs/inspector-looks.md, items 1 to 3), read from its columns
// and its style and put back there; a gradient's stops added, moved past one another, removed and
// turned round; and what the inspector shows of several bricks, "Mixed" when they differ.
import { SHAPE_ELLIPSE, SHAPE_NOTE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { packFreeLook } from '@applied/contracts/look';
import { formatStyle, parseStyle, type Fill } from '@applied/contracts/style-more';
import {
  asKind,
  fillAdded,
  fillsChanged,
  opacityOf,
  pictureOver,
  readFills,
  stopAdded,
  stopMoved,
  stopRemoved,
  turnedRound,
  withOpacity,
  writeFills,
} from '../../src/board/fill-list.js';
import { lookStateOf } from '../../src/board/look-state.js';

const IMAGE = 'ab'.repeat(32);
const opacity = (percent: number): number =>
  packFreeLook({ radius: 8, slant: 0, points: 0, opacity: percent });

const box = (more: Partial<BrickFields> = {}): BrickFields => ({
  x: 0,
  y: 0,
  width: 160,
  height: 80,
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
  order: 1,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  ...more,
});

const read = (fields: BrickFields): Fill[] => readFills(fields, parseStyle(fields.styleMore));

// The fields a box has once its list is this one
function written(fields: BrickFields, fills: readonly Fill[]): BrickFields {
  const change = writeFills(fields, parseStyle(fields.styleMore), fills);

  if (!change) {
    throw new Error('refused');
  }

  return { ...fields, ...change.fields, styleMore: formatStyle(change.style) };
}

const GREEN: Fill = { kind: 'colour', color: 3, opacity: 100 };
const GRADIENT: Fill = {
  kind: 'linear',
  angle: 90,
  stops: [
    { place: 0, color: 12, opacity: 100 },
    { place: 100, color: 40, opacity: 50 },
  ],
};

describe('the fills of a box', () => {
  it('are its colour, its picture, then its list', () => {
    expect(read(box())).toEqual([{ kind: 'colour', color: 2, opacity: 100 }]);
    expect(read(box({ image: IMAGE, look: opacity(60), styleMore: 'fills:c,3,100' }))).toEqual([
      { kind: 'colour', color: 2, opacity: 60 },
      { kind: 'picture', opacity: 60 },
      GREEN,
    ]);
    // The picture where the list has it, and no colour seen through whole
    expect(read(box({ image: IMAGE, look: opacity(0), styleMore: 'fills:p,80' }))).toEqual([
      { kind: 'picture', opacity: 80 },
    ]);
  });

  it('go back where they came from, whatever the list', () => {
    const fields = box({ image: IMAGE });
    const colour: Fill = { kind: 'colour', color: 5, opacity: 40 };
    const picture: Fill = { kind: 'picture', opacity: 40 };
    const lists: Fill[][] = [
      [colour],
      [colour, picture],
      [colour, GRADIENT, picture],
      [GRADIENT],
      [picture, GRADIENT],
      [{ ...colour, hidden: true }, GRADIENT],
    ];

    for (const list of lists) {
      expect(read(written(fields, list))).toEqual(list);
    }
  });

  it('keep a box with one colour as it always was', () => {
    const changed = written(box({ styleMore: 'fills:c,3,100 opacity:40' }), [GREEN]);
    expect(changed).toMatchObject({ fill: 3, styleMore: 'opacity:40' });
    // Its picture goes with its row
    expect(written(box({ image: IMAGE }), [GREEN]).image).toBe('');
    expect(read(written(box(), []))).toEqual([]);
  });

  it('are four at most over the first', () => {
    expect(writeFills(box(), {}, [GREEN, GREEN, GREEN, GREEN, GREEN])).toBeDefined();
    expect(writeFills(box(), {}, [GREEN, GREEN, GREEN, GREEN, GREEN, GREEN])).toBeUndefined();
  });

  it('change for each brick from its own', () => {
    const change = fillsChanged((fills) => [...fills, fillAdded(fills)]);
    expect(change({}, box())?.style.fills).toEqual([{ kind: 'colour', color: 1, opacity: 50 }]);
    const bare = change({}, box({ look: opacity(0) }));
    expect(bare?.fields).toMatchObject({ fill: 1 });
    expect(bare?.style.fills).toBeUndefined();
  });

  it('show a picture given to a box whose fills would hide it', () => {
    expect(pictureOver(box())).toBeUndefined();
    expect(pictureOver(box({ styleMore: 'fills:c,3,100' }))?.fills).toHaveLength(2);
    expect(pictureOver(box({ look: opacity(0) }))?.fills).toEqual([
      { kind: 'picture', opacity: 100 },
    ]);
  });

  it('change of kind, keeping what the two share, and of opacity, a gradient by its shares', () => {
    const linear = asKind({ ...GREEN, hidden: true }, 'linear');
    expect(linear).toMatchObject({ kind: 'linear', hidden: true });
    expect(asKind(GRADIENT, 'radial')).toMatchObject({ kind: 'radial', stops: GRADIENT.stops });
    expect(asKind(GRADIENT, 'colour')).toMatchObject({ kind: 'colour', color: 12 });
    expect(opacityOf(GRADIENT)).toBe(100);
    expect(withOpacity(GRADIENT, 50)).toMatchObject({ stops: [{ opacity: 50 }, { opacity: 25 }] });
  });
});

describe("a gradient's stops", () => {
  const { stops } = GRADIENT;

  it('are added as opaque as the gradient is there, six at most', () => {
    const added = stopAdded(stops, 50, 7);
    expect(added).toEqual({
      stops: [stops[0], { place: 50, color: 7, opacity: 75 }, stops[1]],
      index: 1,
    });

    let many = [...stops];

    for (let place = 10; place <= 40; place += 10) {
      many = stopAdded(many, place, 7)?.stops ?? [];
    }

    expect(many).toHaveLength(6);
    expect(stopAdded(many, 50, 7)).toBeUndefined();
  });

  it('pass one another, held between the two ends', () => {
    const three = stopAdded(stops, 50, 7)?.stops ?? [];
    const passed = stopMoved(three, 0, 70);
    expect(passed.index).toBe(1);
    expect(passed.stops.map((stop) => stop.place)).toEqual([50, 70, 100]);
    expect(stopMoved(three, 2, 140).stops[2]?.place).toBe(100);
    // At the place of another it stays on its own side
    expect(stopMoved(three, 0, 50).index).toBe(0);
  });

  it('keep two, and turn round', () => {
    expect(stopRemoved(stops, 0)).toBeUndefined();
    expect(stopRemoved(stopAdded(stops, 50, 7)?.stops ?? [], 1)).toEqual(stops);
    expect(turnedRound(stops)).toEqual([
      { place: 0, color: 40, opacity: 50 },
      { place: 100, color: 12, opacity: 100 },
    ]);
  });
});

describe('what the inspector shows of several bricks', () => {
  it('is common to them, or mixed', () => {
    const one = box({ styleMore: 'fills:c,3,100 corners:24,24,0,0 sides:b opacity:40' });
    expect(lookStateOf([one, box(one)])).toMatchObject({
      fills: [{ color: 2 }, GREEN],
      plain: false,
      corners: [24, 24, 0, 0],
      apart: true,
      sides: 4,
      opacity: 40,
      flip: 0,
    });
    expect(lookStateOf([one, box()])).toMatchObject({
      fills: 'mixed',
      plain: false,
      corners: 'mixed',
      sides: 'mixed',
      opacity: 'mixed',
    });
    expect(lookStateOf([box(), box({ fill: 4 })])).toMatchObject({ fills: 'mixed', plain: true });
  });

  it('leaves out what one of them does not take', () => {
    expect(lookStateOf([box(), box({ shape: SHAPE_ELLIPSE })])).toMatchObject({
      corners: undefined,
      sides: undefined,
      flip: 0,
    });
    expect(lookStateOf([box({ shape: SHAPE_NOTE })]).flip).toBeUndefined();
    expect(lookStateOf([box()]).crop).toBeUndefined();
    expect(lookStateOf([box({ image: IMAGE })]).crop).toBe('yes');
    expect(lookStateOf([box({ image: IMAGE, imageFit: 1 })]).crop).toBe('contained');
  });
});
