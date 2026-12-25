// A colour tried on what is selected (docs/specs/one-simple-app.md, item 5): drawn, then given back as it was,
// but where it was changed meanwhile.
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from '../../src/board/arrows.js';
import type { EditChange } from '../../src/board/board-editor.js';
import { ColourPreview } from '../../src/board/colour-preview.js';

const board = () => {
  const bricks = new Map([
    ['#1', { fill: 2 }],
    ['n-1', { fill: 3 }],
  ] as [string, { fill: number }][]);
  const arrows = new Map([['a#5', { color: 0 }]]);
  const preview = new ColourPreview({
    fieldsOf: (key) => bricks.get(key) as BrickFields | undefined,
    arrowOf: (key) => arrows.get(key) as PageArrow | undefined,
    show: (key, fields) => bricks.set(key, { ...bricks.get(key), ...fields } as { fill: number }),
    showArrow: (key, fields) =>
      arrows.set(key, { ...arrows.get(key), ...fields } as { color: number }),
  });
  return { bricks, arrows, preview };
};
const CHANGES = [
  { op: 'update', id: 1, fields: { fill: 6 } },
  { op: 'update', id: 'n-1', fields: { fill: 6 } },
  { op: 'update', kind: 'arrow', id: 5, fields: { color: 6 } },
] as EditChange[];

describe('ColourPreview', () => {
  it('shows the colour on each object, and gives each its own back', () => {
    const { bricks, arrows, preview } = board();
    preview.show(CHANGES);
    expect([...bricks.values(), ...arrows.values()]).toEqual([
      { fill: 6 },
      { fill: 6 },
      { color: 6 },
    ]);
    expect(preview.on).toBe(true);

    preview.clear();
    expect([...bricks.values(), ...arrows.values()]).toEqual([
      { fill: 2 },
      { fill: 3 },
      { color: 0 },
    ]);
    expect(preview.on).toBe(false);
  });

  it('goes from one colour to the next without keeping the one between', () => {
    const { bricks, preview } = board();
    preview.show(CHANGES);
    preview.show([{ op: 'update', id: 1, fields: { fill: 7 } }] as EditChange[]);
    expect(bricks.get('#1')).toEqual({ fill: 7 });
    expect(bricks.get('n-1')).toEqual({ fill: 3 });
    preview.clear();
    expect(bricks.get('#1')).toEqual({ fill: 2 });
  });

  it('leaves what was changed meanwhile', () => {
    const { bricks, preview } = board();
    preview.show(CHANGES);
    bricks.set('#1', { fill: 5 });
    preview.clear();
    expect(bricks.get('#1')).toEqual({ fill: 5 });
  });
});
