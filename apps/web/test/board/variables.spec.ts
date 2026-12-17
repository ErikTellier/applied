// The variables' and the colours' logic without a GPU (docs/specs/variables-and-prefabs.md, step
// 2): the colours a selection paints with, at any depth, and what recolours them; a colour
// variable's dark value and a colour shown while its picker is dragged in the palette; the
// Colours section's rows, the variables first; the Variables panel's groups; a name kept free; and
// the variable the pipette takes, from the object under its point or from the colour alone.
import { SHAPE_ICON } from '@applied/contracts/brick';
import { formatStyle, parseStyle } from '@applied/contracts/style-more';
import type { BrickFields } from '@applied/contracts/change';
import { describe, expect, it } from 'vitest';
import type { Variable } from '../../src/api/variables.js';
import {
  colourUses,
  recolourArrowEdits,
  recolourEdits,
  seenPaints,
} from '../../src/board/colour-usage.js';
import { newBrick } from '../../src/board/creation.js';
import { BoardPaints, COLOR_ROW, FILL_ROW } from '../../src/board/palette-glsl.js';
import { freeVariableName, groupOf, variablePicked } from '../../src/board/variables.js';
import { colourRows } from '../../src/ui/inspector/colours-section.js';
import { groupsOf } from '../../src/ui/variables-panel.js';

const ORANGE = 12;
const BRAND = 0x7c3aedff;
const GREEN = 0x16a34aff;

// A box filled with a paint, written in another
function box(fill: number, color = 0, more: Partial<BrickFields> = {}): BrickFields {
  return { ...newBrick({ x: 0, y: 0 }, { x: 0, y: 0 }, false), fill, color, ...more };
}

// A variable as the description gives it
function variable(id: number, name: string, more: Partial<Variable> = {}): Variable {
  return { id, name, kind: 'colour', ord: id, ...more };
}

describe('colourUses', () => {
  it('counts the colours of the selection and all it holds, a look and the arrows with them', () => {
    const gradient = formatStyle({
      fills: [
        {
          kind: 'linear',
          angle: 0,
          stops: [
            { place: 0, color: ORANGE, opacity: 100 },
            { place: 100, color: 13, opacity: 100 },
          ],
        },
      ],
    });
    const uses = colourUses(
      [
        { key: '#1', fields: box(ORANGE) },
        { key: '#2', fields: box(3, ORANGE) },
        { key: '#3', fields: box(3, 0, { styleMore: gradient }) },
      ],
      [{ key: 'a#9', color: ORANGE }],
    );

    // The orange is one row, whatever holds it: a fill, a text, a stop and an arrow
    expect(uses[0]).toEqual({ paint: ORANGE, row: 'own', keys: ['#1', '#2', '#3', 'a#9'] });
    // The theme's fill 3 and its text colour 0 are rows apart, read in their own rows
    expect(uses.find((use) => use.paint === 3)?.row).toBe('fill');
    expect(uses.find((use) => use.paint === 0)?.row).toBe('color');
  });
});

describe('recolourEdits', () => {
  it('gives every brick using a colour the new one, its look included, a locked one left', () => {
    const gradient = formatStyle({
      fills: [{ kind: 'colour', color: ORANGE, opacity: 100 }],
    });
    const edits = recolourEdits(
      [
        { key: '#1', fields: box(ORANGE, ORANGE) },
        { key: '#2', fields: box(3, 0, { styleMore: gradient }) },
        { key: '#3', fields: box(ORANGE, 0, { locked: true }) },
        { key: '#4', fields: box(3) },
      ],
      { paint: ORANGE, row: 'own' },
      { fill: 20, line: 20 },
    );

    const updates = edits.flatMap((edit) => (edit.op === 'update' ? [edit] : []));
    expect(updates.map((edit) => edit.id)).toEqual([1, 2]);
    expect(updates[0]?.fields).toEqual({ fill: 20, color: 20 });
    expect(parseStyle(updates[1]?.fields.styleMore).fills).toEqual([
      { kind: 'colour', color: 20, opacity: 100 },
    ]);
  });

  it("leaves an arrow alone for a theme's fill", () => {
    const arrows = [{ key: 'a#1', color: 3 }];
    expect(recolourArrowEdits(arrows, { paint: 3, row: 'fill' }, 20)).toEqual([]);
    expect(recolourArrowEdits(arrows, { paint: 3, row: 'color' }, 20)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { color: 20 } },
    ]);
  });
});

describe('BoardPaints with variables', () => {
  it('draws a colour variable in its dark value on a dark page, and the same without one', () => {
    const paints = new BoardPaints();
    paints.setOwn([
      [8, BRAND],
      [9, GREEN],
    ]);
    paints.setNamed([
      [8, 0x111827ff],
      [9, undefined],
    ]);

    expect(paints.rgba(FILL_ROW, 8)).toBe(BRAND);
    paints.setDark(true);
    expect(paints.rgba(FILL_ROW, 8)).toBe(0x111827ff);
    expect(paints.rgba(COLOR_ROW, 9)).toBe(GREEN);
    expect(paints.lightRgba(FILL_ROW, 8)).toBe(BRAND);
    // A variable's colour is no plain colour: a picker's plain list and its lookup leave it out
    expect(paints.colours()).toEqual([]);
    expect(paints.idOf(GREEN)).toBeUndefined();
  });

  it('shows a colour in another value while it is dragged, then gives it back', () => {
    const paints = new BoardPaints();
    paints.setOwn([[8, BRAND]]);
    paints.show(undefined, 8, GREEN);
    expect(paints.rgba(FILL_ROW, 8)).toBe(GREEN);
    expect(paints.rgba(COLOR_ROW, 8)).toBe(GREEN);
    paints.show(FILL_ROW, 3, GREEN);
    expect(paints.rgba(FILL_ROW, 3)).toBe(GREEN);
    expect(paints.rgba(COLOR_ROW, 3)).not.toBe(GREEN);

    paints.show(undefined, 8, undefined);
    paints.show(FILL_ROW, 3, undefined);
    expect(paints.rgba(FILL_ROW, 8)).toBe(BRAND);
    expect(paints.shownAny).toBe(false);
  });
});

describe('colourRows', () => {
  it("lists the variables first, the page's own even unused, then the others, most used first", () => {
    const variables = [
      variable(1, 'Checkout/Brand', { colour: 8, rgba: BRAND, page: 5 }),
      variable(2, 'Checkout/Unused', { colour: 9, rgba: GREEN, page: 5 }),
      variable(3, 'Other/Ink', { colour: 10, rgba: 0x000000ff }),
    ];
    const rows = colourRows(
      [
        { colour: { paint: 3, row: 'fill' }, count: 2 },
        { colour: { paint: 8, row: 'own' }, count: 4 },
        { colour: { paint: 11, row: 'own' }, count: 7 },
      ],
      variables,
      5,
      () => 0,
    );

    expect(rows.variables.map((row) => [row.variable?.name, row.count])).toEqual([
      ['Checkout/Brand', 4],
      ['Checkout/Unused', 0],
    ]);
    expect(rows.others.map((row) => [row.colour.paint, row.count])).toEqual([
      [11, 7],
      [3, 2],
    ]);
  });
});

describe('names and groups', () => {
  it('reads a group from its name and keeps a name free', () => {
    expect(groupOf('Brand/Main')).toEqual({ group: 'Brand', own: 'Main' });
    expect(groupOf('Main')).toEqual({ group: '', own: 'Main' });
    expect(freeVariableName('Colour', [variable(1, 'Colour'), variable(2, 'Colour 2')])).toBe(
      'Colour 3',
    );
    expect(
      groupsOf([variable(1, 'Brand/Main'), variable(2, 'Radius'), variable(3, 'Brand/Soft')]).map(
        ([group, list]) => [group, list.map((one) => one.id)],
      ),
    ).toEqual([
      ['Brand', [1, 3]],
      ['', [2]],
    ]);
  });
});

describe('variablePicked', () => {
  const RED = 0xe11d48ff;
  const NIGHT = 0x1e1b4bff;
  // Brand and its twin of the same value, the page 7's own; Red, with a dark value; a plain green
  const brand = variable(1, 'Brand', { colour: 20, rgba: BRAND });
  const twin = variable(2, 'Home/Violet', { colour: 21, rgba: BRAND, page: 7 });
  const red = variable(3, 'Red', { colour: 22, rgba: RED, dark: NIGHT });
  const size = variable(4, 'Size', { kind: 'number', number: 12 });
  const all = [size, brand, twin, red];
  const PLAIN = 23;

  function paints(dark = false): BoardPaints {
    const board = new BoardPaints();
    board.setOwn([
      [20, BRAND],
      [21, BRAND],
      [22, RED],
      [PLAIN, GREEN],
    ]);
    board.setNamed([
      [20, undefined],
      [21, undefined],
      [22, NIGHT],
    ]);
    board.setDark(dark);
    return board;
  }

  const picked = (
    rgba: number,
    more: { fields?: BrickFields; page?: number; dark?: boolean } = {},
  ): string | undefined =>
    variablePicked({ rgba, object: more.fields && seenPaints(more.fields) }, all, {
      page: more.page,
      paints: paints(more.dark),
    })?.name;

  it('takes the variable of the object under the point, whatever else has its value', () => {
    expect(picked(BRAND, { fields: box(21) })).toBe('Home/Violet');
    expect(picked(BRAND, { fields: box(20), page: 7 })).toBe('Brand');
    // Its line's, where the line is what is seen
    expect(picked(RED, { fields: box(21, 22) })).toBe('Red');
  });

  it('takes the fill’s variable where the colour seen is mixed, not where a plain one is', () => {
    // An edge, an opacity: no colour of the object's, yet its fill is what is seen
    expect(picked(0xbe9ef6ff, { fields: box(21) })).toBe('Home/Violet');
    // A plain text on it: the text's colour is taken, no variable has it
    expect(picked(GREEN, { fields: box(21, PLAIN) })).toBeUndefined();
    // The edge of a letter: the nearer of the text and the fill
    const lettered = box(21, 22, { text: 'Pay' });
    expect(picked(0xc72a68ff, { fields: lettered })).toBe('Red');
    expect(picked(0x9035c5ff, { fields: lettered })).toBe('Home/Violet');
    expect(picked(0x2d9065ff, { fields: box(21, PLAIN, { text: 'Pay' }) })).toBeUndefined();
    // A picture over the fill: its own pixels
    expect(picked(0x123456ff, { fields: box(21, 0, { image: 'a'.repeat(64) }) })).toBeUndefined();
    // An icon is its colour
    expect(picked(0xbe9ef6ff, { fields: box(0, 20, { shape: SHAPE_ICON }) })).toBe('Brand');
  });

  it('without an object’s variable, takes one of that value: the page’s own, then the first', () => {
    expect(picked(BRAND)).toBe('Brand');
    expect(picked(BRAND, { page: 7 })).toBe('Home/Violet');
    expect(picked(BRAND, { fields: box(3) })).toBe('Brand');
    expect(picked(GREEN)).toBeUndefined();
  });

  it('on a Dark page, knows a variable by its dark value alone', () => {
    expect(picked(NIGHT, { dark: true })).toBe('Red');
    expect(picked(RED, { dark: true })).toBeUndefined();
    expect(picked(NIGHT)).toBeUndefined();
    expect(picked(NIGHT, { dark: true, fields: box(22) })).toBe('Red');
    // One without a dark value is the same on both
    expect(picked(BRAND, { dark: true })).toBe('Brand');
  });
});
